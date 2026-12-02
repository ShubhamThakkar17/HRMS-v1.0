import { CheckCircle2, IdCard, Laptop, Send } from 'lucide-react';
import { requireUser } from '@/server/current-user';
import { db } from '@/server/db';
import {
  acknowledgeAssetAction,
  cancelAssetRequestAction,
  requestAssetAction,
} from '@/server/actions/assets';
import { fmtDate, fmtDateTime } from '@/lib/dates';
import { ASSET_CATEGORIES, CONDITION_LABEL, REQUEST_KIND_LABEL } from '@/lib/assets';
import { ActionButton, ActionForm, Submit } from '@/components/forms';
import { Card, Empty, PageHead, Pill, Stack, StatusPill, Table, Two } from '@/components/ui';

export const metadata = { title: 'My assets' };

export default async function MyAssets() {
  const user = await requireUser();
  const [held, requests] = await Promise.all([
    db.assetAssignment.findMany({
      where: { employeeId: user.id, returnedAt: null },
      include: { asset: true, assignedBy: { select: { name: true } } },
      orderBy: { assignedAt: 'desc' },
    }),
    db.assetRequest.findMany({
      where: { employeeId: user.id },
      include: { asset: { select: { tag: true } }, decider: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 20,
    }),
  ]);
  const toAck = held.filter((h) => !h.acknowledgedAt);
  return (
    <Stack>
      <PageHead
        title="My assets"
        lead="Company property in your care, and requests for new items, replacements, repairs or an ID card."
      />
      {toAck.length ? (
        <Card
          title="Please acknowledge"
          icon={<CheckCircle2 />}
          sub="Confirm you received these, or note anything wrong"
        >
          <div className="grid gap-3">
            {toAck.map((h) => (
              <ActionForm
                key={h.id}
                action={acknowledgeAssetAction}
                className="grid gap-2 rounded-xl border border-warn/40 bg-warn-bg/40 p-3 md:grid-cols-[1fr_1fr_auto] md:items-end"
              >
                <input type="hidden" name="id" value={h.id} />
                <div>
                  <div className="font-semibold">
                    {h.asset.name} <span className="font-mono text-[13px] text-muted">{h.asset.tag}</span>
                  </div>
                  <div className="text-[13px] text-muted">
                    Given {fmtDateTime(h.assignedAt)} by {h.assignedBy?.name ?? 'HR'} · condition{' '}
                    {CONDITION_LABEL[h.conditionOut]}
                    {h.asset.serial ? ` · serial ${h.asset.serial}` : ''}
                  </div>
                </div>
                <label className="field">
                  Anything wrong? (optional)
                  <input name="note" maxLength={300} placeholder="e.g. small scratch on the lid" />
                </label>
                <Submit>I have received it</Submit>
              </ActionForm>
            ))}
          </div>
        </Card>
      ) : null}
      <Card title="With me" icon={<Laptop />}>
        {held.length ? (
          <Table rows={held.length} head={['Tag', 'Item', 'Since', 'Condition', '']}>
            {held.map((h) => (
              <tr key={h.id}>
                <td className="font-mono text-[13px]">{h.asset.tag}</td>
                <td>
                  {h.asset.name}
                  <div className="text-[13px] text-muted">
                    {h.asset.category}
                    {h.asset.serial ? ` · ${h.asset.serial}` : ''}
                  </div>
                </td>
                <td className="whitespace-nowrap">{fmtDate(h.assignedAt.toISOString().slice(0, 10))}</td>
                <td>{CONDITION_LABEL[h.conditionOut]}</td>
                <td>
                  {h.acknowledgedAt ? (
                    <Pill tone="good">Acknowledged</Pill>
                  ) : (
                    <Pill tone="warn">To acknowledge</Pill>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty icon={<Laptop />}>Nothing assigned to you.</Empty>
        )}
      </Card>
      <Two>
        <Card title="Request something" icon={<Send />}>
          <ActionForm action={requestAssetAction} className="grid gap-3">
            <label className="field">
              What do you need?
              <select name="kind" defaultValue="NEW">
                {Object.entries(REQUEST_KIND_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Category (for a new asset)
              <select name="category" defaultValue="Laptop">
                {ASSET_CATEGORIES.filter((c) => c !== 'ID card').map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="field">
              Which of your items? (replacement or repair)
              <select name="assetId" defaultValue="">
                <option value="">Not applicable</option>
                {held.map((h) => (
                  <option key={h.assetId} value={h.assetId}>
                    {h.asset.tag} · {h.asset.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Reason
              <input
                name="reason"
                required
                minLength={3}
                maxLength={500}
                placeholder="e.g. battery no longer holds charge"
              />
            </label>
            <div>
              <Submit>Send request</Submit>
            </div>
            <p className="flex items-center gap-1.5 text-xs text-muted">
              <IdCard className="size-3.5" /> For a new or lost ID card choose “ID card”; HR prints it with
              your profile photo.
            </p>
          </ActionForm>
        </Card>
        <Card title="My requests">
          <Table rows={requests.length} head={['ID', 'Request', 'Status', '']} empty="No requests yet.">
            {requests.map((r) => (
              <tr key={r.id}>
                <td className="font-mono text-[13px]">{r.code}</td>
                <td>
                  {REQUEST_KIND_LABEL[r.kind]} · {r.category}
                  {r.asset ? <span className="text-muted"> · {r.asset.tag}</span> : null}
                  <div className="text-[13px] text-muted">{r.reason}</div>
                  {r.comment ? (
                    <div className="text-[13px] text-muted">
                      {r.decider?.name}: {r.comment}
                    </div>
                  ) : null}
                </td>
                <td>
                  <StatusPill status={r.status} />
                </td>
                <td>
                  {r.status === 'PENDING' ? (
                    <ActionButton
                      action={cancelAssetRequestAction}
                      fields={{ id: r.id }}
                      label="Cancel"
                      className="btn btn-sm btn-ghost"
                    />
                  ) : null}
                </td>
              </tr>
            ))}
          </Table>
        </Card>
      </Two>
    </Stack>
  );
}
