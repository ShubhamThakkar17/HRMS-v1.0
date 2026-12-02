import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Boxes, HandHelping, Plus } from 'lucide-react';
import { requireUser } from '@/server/current-user';
import { db } from '@/server/db';
import {
  assetStatusAction,
  assignAssetAction,
  createAssetAction,
  fulfilAssetRequestAction,
  returnAssetAction,
} from '@/server/actions/assets';
import { fmtDate, fromDbDate } from '@/lib/dates';
import { formatINR } from '@/lib/money';
import { ASSET_CATEGORIES, ASSET_STATUS_LABEL, CONDITION_LABEL, REQUEST_KIND_LABEL } from '@/lib/assets';
import { ActionForm, Submit } from '@/components/forms';
import { Card, Kpi, Kpis, PageHead, Pill, Stack, Table } from '@/components/ui';

export const metadata = { title: 'Assets' };

const CONDITIONS = Object.entries(CONDITION_LABEL);

export default async function AssetsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; category?: string; q?: string; request?: string }>;
}) {
  const user = await requireUser();
  if (!user.permissions.has('assets.manage')) redirect('/');
  const sp = await searchParams;
  const where = {
    ...(sp.status && sp.status in ASSET_STATUS_LABEL
      ? { status: sp.status as keyof typeof ASSET_STATUS_LABEL }
      : {}),
    ...(sp.category ? { category: sp.category } : {}),
    ...(sp.q
      ? {
          OR: [
            { tag: { contains: sp.q, mode: 'insensitive' as const } },
            { name: { contains: sp.q, mode: 'insensitive' as const } },
            { serial: { contains: sp.q, mode: 'insensitive' as const } },
          ],
        }
      : {}),
  };
  const [assets, counts, people, approved] = await Promise.all([
    db.asset.findMany({
      where,
      orderBy: { tag: 'asc' },
      include: {
        assignments: {
          where: { returnedAt: null },
          include: { employee: { select: { id: true, name: true, code: true } } },
        },
      },
      take: 300,
    }),
    db.asset.groupBy({ by: ['status'], _count: true }),
    db.employee.findMany({
      where: { status: 'ACTIVE' },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, code: true },
    }),
    db.assetRequest.findMany({
      where: { status: 'APPROVED' },
      include: {
        employee: { select: { name: true, code: true } },
        asset: { select: { tag: true, name: true } },
      },
      orderBy: { decidedAt: 'asc' },
    }),
  ]);
  const n = (s: string) => counts.find((c) => c.status === s)?._count ?? 0;
  const stock = await db.asset.findMany({
    where: { status: 'IN_STOCK' },
    orderBy: { tag: 'asc' },
    select: { id: true, tag: true, name: true, category: true },
  });
  return (
    <Stack>
      <PageHead
        title="Assets"
        lead="Laptops, phones, SIMs, ID cards and other company property: who has what, in what condition, and what people have asked for."
        actions={
          <Link className="btn btn-ghost" href="/hr/id-cards">
            ID cards
          </Link>
        }
      />
      <Kpis>
        <Kpi label="Assigned" value={n('ASSIGNED')} />
        <Kpi label="In stock" value={n('IN_STOCK')} />
        <Kpi label="In repair" value={n('IN_REPAIR')} tone={n('IN_REPAIR') ? 'warn' : undefined} />
        <Kpi
          label="Requests to hand over"
          value={approved.length}
          tone={approved.length ? 'warn' : undefined}
        />
      </Kpis>
      {approved.length ? (
        <Card title="Approved requests to hand over" icon={<HandHelping />}>
          <div className="grid gap-3">
            {approved.map((r) => (
              <ActionForm
                key={r.id}
                action={fulfilAssetRequestAction}
                className={`grid gap-2 rounded-xl border p-3 md:grid-cols-[1fr_1fr_auto] md:items-end ${sp.request === r.id ? 'border-brand bg-brand-soft' : 'border-line'}`}
              >
                <input type="hidden" name="id" value={r.id} />
                <div>
                  <div className="font-semibold">
                    {r.employee.name} · {REQUEST_KIND_LABEL[r.kind]} · {r.category}
                  </div>
                  <div className="text-[13px] text-muted">
                    {r.code} · {r.reason}
                    {r.asset ? ` · current: ${r.asset.tag}` : ''}
                  </div>
                </div>
                {r.kind === 'ID_CARD' ? (
                  <p className="text-[13px] text-muted">
                    A new ID card asset is issued (any old card is retired). Print it from ID cards.
                  </p>
                ) : r.kind === 'REPAIR' ? (
                  <p className="text-[13px] text-muted">Mark the repair as done.</p>
                ) : (
                  <label className="field">
                    Hand over
                    <select name="assetId" required defaultValue="">
                      <option value="" disabled>
                        Choose a {r.category} in stock
                      </option>
                      {stock
                        .filter((a) => a.category === r.category)
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.tag} · {a.name}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                <Submit>
                  {r.kind === 'REPAIR' ? 'Repair done' : r.kind === 'ID_CARD' ? 'Issue ID card' : 'Hand over'}
                </Submit>
              </ActionForm>
            ))}
          </div>
        </Card>
      ) : null}
      <form className="card flex flex-wrap items-end gap-3 !p-4" action="/hr/assets">
        <label className="field min-w-40 flex-1">
          Search
          <input name="q" defaultValue={sp.q ?? ''} placeholder="Tag, name or serial" />
        </label>
        <label className="field min-w-36">
          Category
          <select name="category" defaultValue={sp.category ?? ''}>
            <option value="">All</option>
            {ASSET_CATEGORIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label className="field min-w-36">
          Status
          <select name="status" defaultValue={sp.status ?? ''}>
            <option value="">All</option>
            {Object.entries(ASSET_STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <button className="btn btn-ghost" type="submit">
          Show
        </button>
      </form>
      <Card title={`Register (${assets.length})`} icon={<Boxes />}>
        <Table rows={assets.length} head={['Tag', 'Item', 'Status', 'With', '']} empty="No assets match.">
          {assets.map((a) => {
            const now = a.assignments[0];
            return (
              <tr key={a.id}>
                <td className="font-mono text-[13px] whitespace-nowrap">{a.tag}</td>
                <td className="min-w-52">
                  {a.name}
                  <div className="text-[13px] text-muted">
                    {a.category}
                    {a.serial ? ` · ${a.serial}` : ''} · {CONDITION_LABEL[a.condition]}
                    {a.costPaise ? ` · ${formatINR(a.costPaise)}` : ''}
                    {a.purchasedOn ? ` · bought ${fmtDate(fromDbDate(a.purchasedOn))}` : ''}
                  </div>
                </td>
                <td>
                  <Pill
                    tone={
                      a.status === 'ASSIGNED'
                        ? 'info'
                        : a.status === 'IN_STOCK'
                          ? 'good'
                          : a.status === 'IN_REPAIR'
                            ? 'warn'
                            : 'grey'
                    }
                  >
                    {ASSET_STATUS_LABEL[a.status]}
                  </Pill>
                </td>
                <td className="min-w-40">
                  {now ? (
                    <>
                      <Link href={`/hr/employees/${now.employee.id}`}>{now.employee.name}</Link>
                      <div className="text-[13px] text-muted">
                        {now.acknowledgedAt ? 'Acknowledged' : 'Not acknowledged yet'}
                        {now.ackNote ? ` · “${now.ackNote}”` : ''}
                      </div>
                    </>
                  ) : (
                    <span className="text-muted">—</span>
                  )}
                </td>
                <td className="min-w-64">
                  {now ? (
                    <ActionForm action={returnAssetAction} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="id" value={now.id} />
                      <select
                        name="condition"
                        aria-label="Condition on return"
                        defaultValue="GOOD"
                        className="!w-auto"
                      >
                        {CONDITIONS.map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                      <Submit className="btn btn-sm btn-ghost">Take back</Submit>
                    </ActionForm>
                  ) : a.status === 'IN_STOCK' ? (
                    <ActionForm action={assignAssetAction} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="assetId" value={a.id} />
                      <select
                        name="employeeId"
                        aria-label="Assign to"
                        defaultValue=""
                        required
                        className="!w-auto max-w-48"
                      >
                        <option value="" disabled>
                          Assign to…
                        </option>
                        {people.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                      <Submit className="btn btn-sm">Assign</Submit>
                    </ActionForm>
                  ) : a.status === 'IN_REPAIR' ? (
                    <ActionForm action={assetStatusAction} className="flex gap-2">
                      <input type="hidden" name="id" value={a.id} />
                      <input type="hidden" name="status" value="IN_STOCK" />
                      <input type="hidden" name="condition" value="GOOD" />
                      <Submit className="btn btn-sm btn-ghost">Back in stock</Submit>
                    </ActionForm>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </Table>
      </Card>
      <Card title="Add an asset" icon={<Plus />}>
        <ActionForm
          action={createAssetAction}
          className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] items-end gap-3"
        >
          <label className="field">
            Name
            <input name="name" required placeholder="Dell Latitude 5440" />
          </label>
          <label className="field">
            Category
            <select name="category" defaultValue="Laptop">
              {ASSET_CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="field">
            Serial / IMEI
            <input name="serial" maxLength={80} />
          </label>
          <label className="field">
            Bought on
            <input type="date" name="purchasedOn" />
          </label>
          <label className="field">
            Cost (₹)
            <input name="cost" inputMode="decimal" />
          </label>
          <label className="field">
            Condition
            <select name="condition" defaultValue="NEW">
              {CONDITIONS.filter(([k]) => k !== 'LOST').map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label className="field col-span-full">
            Notes
            <input name="notes" maxLength={300} />
          </label>
          <div>
            <Submit>Add asset</Submit>
          </div>
        </ActionForm>
      </Card>
    </Stack>
  );
}
