import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import {
  CalendarHeart,
  CheckCheck,
  ClipboardEdit,
  IdCard,
  Laptop,
  Luggage,
  MapPinned,
  Paperclip,
  ReceiptText,
  Wallet,
} from 'lucide-react';
import { FLAG_LABEL, type PolicyFlag } from '@/lib/expense-policy';
import { REQUEST_KIND_LABEL } from '@/lib/assets';
import { requireUser } from '@/server/current-user';
import { approvalsInbox } from '@/server/services/approvals';
import { decideAction, reimburseAction } from '@/server/actions/requests';
import { canSeeApprovals } from '@/lib/permissions';
import { businessDate, fmtDate, fmtShort, fromDbDate, istTime } from '@/lib/dates';
import { fmtDistance } from '@/lib/geo';
import { METHOD_LABEL } from '@/lib/attendance-rules';
import { SPOOF_LABEL } from '@/lib/spoof';
import { formatINR } from '@/lib/money';
import { ActionButton, DecideButtons } from '@/components/forms';
import { Avatar, Empty, PageHead, Stack } from '@/components/ui';

export const metadata = { title: 'Approvals' };

function ClaimNote({
  x,
}: {
  x: {
    id: string;
    note: string;
    receiptKey: string | null;
    policyFlags: string[];
    distanceKm: number | null;
  };
}) {
  return (
    <>
      {x.note}
      {x.distanceKm ? <span className="text-muted"> · {x.distanceKm} km</span> : null}{' '}
      {x.receiptKey ? (
        <a
          href={`/api/receipts/${x.id}`}
          target="_blank"
          rel="noopener"
          className="ml-1 inline-flex items-center gap-1"
        >
          <Paperclip className="size-3.5" /> View receipt
        </a>
      ) : (
        <span className="text-muted">· no receipt</span>
      )}
      {x.policyFlags.length ? (
        <div className="text-[13px] text-warn">
          {x.policyFlags.map((f) => FLAG_LABEL[f as PolicyFlag] ?? f).join(', ')}
        </div>
      ) : null}
    </>
  );
}

const REVIEW_LABEL: Record<string, string> = {
  OUTSIDE_GEOFENCE: 'Outside site',
  SPOOF_SIGNAL: 'Location check',
  FACE_FAILED: 'No Face ID',
};

function Request({
  name,
  dept,
  kind,
  icon,
  title,
  detail,
  note,
  actions,
}: {
  name: string;
  dept: string;
  kind: string;
  icon: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  note?: ReactNode;
  actions: ReactNode;
}) {
  return (
    <article className="card card-hover grid gap-4 !p-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
      <div className="flex min-w-0 gap-3">
        <Avatar name={name} size={42} />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <strong>{name}</strong>
            <span className="text-muted">{dept}</span>
            <span className="chip bg-soft text-muted [&>svg]:size-3.5">
              {icon}
              {kind}
            </span>
          </div>
          <div className="mt-1 text-[15px] font-semibold">{title}</div>
          {detail ? <div className="text-sm text-muted">{detail}</div> : null}
          {note ? <div className="mt-1 text-sm">{note}</div> : null}
        </div>
      </div>
      <div className="md:justify-self-end">{actions}</div>
    </article>
  );
}

function Section({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return (
    <section className="grid gap-3">
      <h2 className="flex items-center gap-2">
        {title}
        <span className={`chip ${count ? 'bg-brand text-white' : 'bg-soft text-muted'}`}>{count}</span>
      </h2>
      {children}
    </section>
  );
}

export default async function Approvals() {
  const user = await requireUser();
  if (!canSeeApprovals(user.permissions)) redirect('/');
  const inbox = await approvalsInbox(user);
  const assetPending = inbox.assetRequests.filter((r) => r.status === 'PENDING');
  const assetToHandOver = inbox.assetRequests.filter((r) => r.status === 'APPROVED');
  const today = businessDate();
  const scope = user.permissions.has('leave.approve_all') ? 'everyone' : 'your direct reports';
  const decides = user.permissions.has('approve.team') || user.permissions.has('leave.approve_all');
  return (
    <Stack>
      <PageHead
        title="Approvals"
        lead={`Requests from ${scope}. You never approve your own. Rejecting asks for a short reason.`}
      />
      {inbox.count === 0 && !assetToHandOver.length ? (
        <div className="card">
          <Empty icon={<CheckCheck />}>All caught up. Nothing waits for you.</Empty>
        </div>
      ) : null}
      {decides && inbox.punches.length ? (
        <Section title="Punches to review" count={inbox.punches.length}>
          {inbox.punches.map((p) => (
            <Request
              key={p.id}
              name={p.employee.name}
              dept={p.employee.dept}
              kind={REVIEW_LABEL[p.reviewReason ?? ''] ?? 'Review'}
              icon={<MapPinned />}
              title={`${p.direction === 'IN' ? 'Check-in' : 'Check-out'} ${fmtShort(fromDbDate(p.businessDate))} at ${istTime(p.at)}`}
              detail={[
                METHOD_LABEL[p.method],
                p.distanceM != null
                  ? `${fmtDistance(p.distanceM)} from ${p.office?.name ?? 'the nearest site'}`
                  : null,
                p.accuracyM != null ? `GPS ±${p.accuracyM} m` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
              note={
                <>
                  {p.spoofSignals.length ? (
                    <span className="text-bad">
                      {p.spoofSignals.map((s) => (SPOOF_LABEL as Record<string, string>)[s] ?? s).join(', ')}
                      .{' '}
                    </span>
                  ) : null}
                  {p.lat != null && p.lng != null ? (
                    <a
                      href={`https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lng}#map=16/${p.lat}/${p.lng}`}
                      target="_blank"
                      rel="noopener"
                    >
                      See on map
                    </a>
                  ) : null}
                </>
              }
              actions={<DecideButtons action={decideAction} kind="punch" id={p.id} />}
            />
          ))}
        </Section>
      ) : null}
      {decides && inbox.leaves.length ? (
        <Section title="Leave" count={inbox.leaves.length}>
          {inbox.leaves.map((l) => (
            <Request
              key={l.id}
              name={l.employee.name}
              dept={l.employee.dept}
              kind={l.type}
              icon={<CalendarHeart />}
              title={`${fmtShort(fromDbDate(l.from))}${l.from.getTime() !== l.to.getTime() ? ` – ${fmtDate(fromDbDate(l.to))}` : ''} · ${l.days} day${l.days === 1 ? '' : 's'}`}
              detail={
                fromDbDate(l.from) < today ? (
                  <>
                    {l.code} · <span className="text-warn">Backdated</span>
                  </>
                ) : (
                  l.code
                )
              }
              note={l.reason}
              actions={<DecideButtons action={decideAction} kind="leave" id={l.id} />}
            />
          ))}
        </Section>
      ) : null}
      {decides && inbox.regs.length ? (
        <Section title="Attendance corrections" count={inbox.regs.length}>
          {inbox.regs.map((r) => (
            <Request
              key={r.id}
              name={r.employee.name}
              dept={r.employee.dept}
              kind="Correction"
              icon={<ClipboardEdit />}
              title={`${fmtDate(fromDbDate(r.date))} · ${r.inTime}–${r.outTime}`}
              detail={r.code}
              note={r.reason}
              actions={<DecideButtons action={decideAction} kind="reg" id={r.id} />}
            />
          ))}
        </Section>
      ) : null}
      {decides && inbox.trips.length ? (
        <Section title="Trips" count={inbox.trips.length}>
          {inbox.trips.map((t) => (
            <Request
              key={t.id}
              name={t.employee.name}
              dept={t.employee.dept}
              kind={`${t._count.items} expenses`}
              icon={<Luggage />}
              title={`${t.title} · ${formatINR(t.totalPaise)}`}
              detail={`${t.code} · ${fmtShort(fromDbDate(t.from))} – ${fmtShort(fromDbDate(t.to))}${t.needsSecond ? ' · needs a second approval after you' : ''}`}
              note={
                <>
                  {t.purpose} <Link href={`/my/expenses/trips/${t.id}`}>See expenses and receipts</Link>
                </>
              }
              actions={<DecideButtons action={decideAction} kind="trip" id={t.id} />}
            />
          ))}
        </Section>
      ) : null}
      {decides && inbox.expenses.length ? (
        <Section title="Expense claims" count={inbox.expenses.length}>
          {inbox.expenses.map((x) => (
            <Request
              key={x.id}
              name={x.employee.name}
              dept={x.employee.dept}
              kind={x.category}
              icon={<ReceiptText />}
              title={`${formatINR(x.amountPaise)} · ${fmtShort(fromDbDate(x.date))}`}
              detail={`${x.code}${x.needsSecond ? ' · needs a second approval after you' : ''}`}
              note={<ClaimNote x={x} />}
              actions={<DecideButtons action={decideAction} kind="expense" id={x.id} />}
            />
          ))}
        </Section>
      ) : null}
      {inbox.secondClaims.length || inbox.secondTrips.length ? (
        <Section
          title="Second approval (large amounts)"
          count={inbox.secondClaims.length + inbox.secondTrips.length}
        >
          {inbox.secondTrips.map((t) => (
            <Request
              key={t.id}
              name={t.employee.name}
              dept={t.employee.dept}
              kind="Trip"
              icon={<Luggage />}
              title={`${t.title} · ${formatINR(t.totalPaise)}`}
              detail={`${t.code} · approved by ${t.approver?.name ?? 'manager'}`}
              note={<Link href={`/my/expenses/trips/${t.id}`}>See expenses and receipts</Link>}
              actions={<DecideButtons action={decideAction} kind="trip" id={t.id} />}
            />
          ))}
          {inbox.secondClaims.map((x) => (
            <Request
              key={x.id}
              name={x.employee.name}
              dept={x.employee.dept}
              kind={x.category}
              icon={<ReceiptText />}
              title={`${formatINR(x.amountPaise)} · ${fmtShort(fromDbDate(x.date))}`}
              detail={`${x.code} · approved by ${x.approver?.name ?? 'manager'}`}
              note={<ClaimNote x={x} />}
              actions={<DecideButtons action={decideAction} kind="expense" id={x.id} />}
            />
          ))}
        </Section>
      ) : null}
      {user.permissions.has('expense.pay') && (inbox.toPay.length || inbox.tripsToPay.length) ? (
        <Section title="Approved, to reimburse" count={inbox.toPay.length + inbox.tripsToPay.length}>
          {inbox.tripsToPay.map((t) => (
            <Request
              key={t.id}
              name={t.employee.name}
              dept={t.employee.dept}
              kind="Trip"
              icon={<Wallet />}
              title={`${t.title} · ${formatINR(t.totalPaise)}`}
              detail={t.code}
              note={<Link href={`/my/expenses/trips/${t.id}`}>{t._count.items} expenses</Link>}
              actions={
                <ActionButton
                  action={reimburseAction}
                  fields={{ id: t.id, kind: 'trip' }}
                  label="Mark reimbursed"
                />
              }
            />
          ))}
          {inbox.toPay.map((x) => (
            <Request
              key={x.id}
              name={x.employee.name}
              dept={x.employee.dept}
              kind={x.category}
              icon={<Wallet />}
              title={`${formatINR(x.amountPaise)} · ${fmtShort(fromDbDate(x.date))}`}
              detail={x.code}
              note={<ClaimNote x={x} />}
              actions={
                <ActionButton action={reimburseAction} fields={{ id: x.id }} label="Mark reimbursed" />
              }
            />
          ))}
        </Section>
      ) : null}
      {/* Decisions and hand-overs are listed apart so each heading's count matches its cards (QA-09). */}
      {assetPending.length ? (
        <Section title="Asset and ID card requests" count={assetPending.length}>
          {assetPending.map((r) => (
            <Request
              key={r.id}
              name={r.employee.name}
              dept={r.employee.dept}
              kind={REQUEST_KIND_LABEL[r.kind]}
              icon={r.kind === 'ID_CARD' ? <IdCard /> : <Laptop />}
              title={r.kind === 'ID_CARD' ? 'ID card' : `${r.category}${r.asset ? ` · ${r.asset.tag}` : ''}`}
              detail={r.code}
              note={r.reason}
              actions={<DecideButtons action={decideAction} kind="asset" id={r.id} />}
            />
          ))}
        </Section>
      ) : null}
      {assetToHandOver.length ? (
        <Section title="Approved, waiting to be handed over" count={assetToHandOver.length}>
          {assetToHandOver.map((r) => (
            <Request
              key={r.id}
              name={r.employee.name}
              dept={r.employee.dept}
              kind={REQUEST_KIND_LABEL[r.kind]}
              icon={r.kind === 'ID_CARD' ? <IdCard /> : <Laptop />}
              title={r.kind === 'ID_CARD' ? 'ID card' : `${r.category}${r.asset ? ` · ${r.asset.tag}` : ''}`}
              detail={`${r.code} · approved`}
              note={r.reason}
              actions={
                <Link className="btn btn-sm" href={`/hr/assets?request=${r.id}`}>
                  Hand over
                </Link>
              }
            />
          ))}
        </Section>
      ) : null}
    </Stack>
  );
}
