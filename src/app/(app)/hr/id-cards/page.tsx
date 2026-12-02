import Link from 'next/link';
import { redirect } from 'next/navigation';
import { IdCard, Printer } from 'lucide-react';
import { requireUser } from '@/server/current-user';
import { db } from '@/server/db';
import { Card, PageHead, Pill, Stack, Table } from '@/components/ui';

export const metadata = { title: 'ID cards' };

export default async function IdCardsPage({
  searchParams,
}: {
  searchParams: Promise<{ entity?: string; dept?: string }>;
}) {
  const user = await requireUser();
  if (!user.permissions.has('assets.manage')) redirect('/');
  const sp = await searchParams;
  const [people, entities, issued] = await Promise.all([
    db.employee.findMany({
      where: {
        status: 'ACTIVE',
        ...(sp.entity ? { entityId: sp.entity } : {}),
        ...(sp.dept ? { dept: sp.dept } : {}),
      },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        code: true,
        name: true,
        title: true,
        dept: true,
        photoKey: true,
        bloodGroup: true,
        emergencyPhone: true,
        entity: { select: { shortName: true } },
      },
    }),
    db.legalEntity.findMany({ where: { active: true }, select: { id: true, shortName: true } }),
    db.assetAssignment.findMany({
      where: { returnedAt: null, asset: { category: 'ID card' } },
      select: { employeeId: true, assignedAt: true, asset: { select: { tag: true } } },
    }),
  ]);
  const depts = [
    ...new Set(
      (
        await db.employee.findMany({
          where: { status: 'ACTIVE' },
          select: { dept: true },
          distinct: ['dept'],
        })
      ).map((d) => d.dept),
    ),
  ].sort();
  const card = new Map(issued.map((i) => [i.employeeId, i]));
  const ready = people.filter((p) => p.photoKey);
  const q = new URLSearchParams({
    ...(sp.entity ? { entity: sp.entity } : {}),
    ...(sp.dept ? { dept: sp.dept } : {}),
  }).toString();
  return (
    <Stack>
      <PageHead
        title="ID cards"
        lead="Print branded ID cards with photo and a QR code that guards can scan to check the card. Employees ask for new or lost cards from My assets."
        actions={
          <Link className="btn" href={`/id-cards/print${q ? `?${q}` : ''}`} target="_blank">
            <Printer className="size-4" /> Print {people.length} card{people.length === 1 ? '' : 's'}
          </Link>
        }
      />
      <form className="card flex flex-wrap items-end gap-3 !p-4" action="/hr/id-cards">
        <label className="field min-w-44">
          Company
          <select name="entity" defaultValue={sp.entity ?? ''}>
            <option value="">All</option>
            {entities.map((e) => (
              <option key={e.id} value={e.id}>
                {e.shortName}
              </option>
            ))}
          </select>
        </label>
        <label className="field min-w-44">
          Team
          <select name="dept" defaultValue={sp.dept ?? ''}>
            <option value="">All</option>
            {depts.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </label>
        <button className="btn btn-ghost" type="submit">
          Show
        </button>
      </form>
      <Card title={`${people.length} people · ${ready.length} with a photo`} icon={<IdCard />}>
        <Table rows={people.length} head={['Person', 'Company', 'Photo', 'Card details', 'Card issued', '']}>
          {people.map((p) => (
            <tr key={p.id}>
              <td>
                <Link href={`/hr/employees/${p.id}`}>{p.name}</Link>
                <div className="text-[13px] text-muted">
                  {p.code} · {p.title}
                </div>
              </td>
              <td>{p.entity?.shortName ?? '—'}</td>
              <td>{p.photoKey ? <Pill tone="good">Yes</Pill> : <Pill tone="warn">Missing</Pill>}</td>
              <td className="text-[13px]">
                {p.bloodGroup ?? '—'} · {p.emergencyPhone ?? 'no emergency contact'}
              </td>
              <td className="text-[13px]">
                {card.get(p.id) ? card.get(p.id)!.asset.tag : <span className="text-muted">Not issued</span>}
              </td>
              <td>
                <Link className="btn btn-sm btn-ghost" href={`/id-cards/print?ids=${p.id}`} target="_blank">
                  Print
                </Link>
              </td>
            </tr>
          ))}
        </Table>
      </Card>
    </Stack>
  );
}
