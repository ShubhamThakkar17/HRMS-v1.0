import Link from 'next/link';
import { Luggage, Plus, Receipt } from 'lucide-react';
import { requireUser } from '@/server/current-user';
import { db } from '@/server/db';
import { expenseCategories } from '@/server/services/expenses';
import { submitExpenseAction } from '@/server/actions/requests';
import { createTripAction } from '@/server/actions/expenses';
import { businessDate, fmtDate, fmtShort, fromDbDate } from '@/lib/dates';
import { formatINR } from '@/lib/money';
import { FLAG_LABEL, stageLabel, type PolicyFlag } from '@/lib/expense-policy';
import { ActionForm, Submit } from '@/components/forms';
import { ExpenseItemForm } from '@/components/expense-item-form';
import { Card, Kpi, Kpis, PageHead, Pill, Stack, StatusPill, Table, Two } from '@/components/ui';

export const metadata = { title: 'My expenses' };

export default async function MyExpenses() {
  const user = await requireUser();
  const [claims, trips, categories] = await Promise.all([
    db.expenseClaim.findMany({
      where: { employeeId: user.id, reportId: null },
      orderBy: { date: 'desc' },
      include: { approver: true, paidBy: true },
    }),
    db.expenseReport.findMany({
      where: { employeeId: user.id },
      orderBy: { from: 'desc' },
      include: { _count: { select: { items: true } } },
    }),
    expenseCategories(),
  ]);
  const sum = (s: string) =>
    claims.filter((c) => c.status === s).reduce((t, c) => t + Number(c.amountPaise), 0) +
    trips.filter((t) => t.status === s).reduce((t, r) => t + Number(r.totalPaise), 0);
  const today = businessDate();
  return (
    <Stack>
      <PageHead
        title="My expenses"
        lead="Claim one expense, or put a whole trip (hotel, travel, food) together and send it once. Your manager approves, large amounts get a second approval, then Finance reimburses."
      />
      <Kpis>
        <Kpi label="Waiting for approval" value={formatINR(sum('PENDING'))} />
        <Kpi label="Approved, to be paid" value={formatINR(sum('APPROVED'))} />
        <Kpi label="Reimbursed" value={formatINR(sum('REIMBURSED'))} />
      </Kpis>
      <Two>
        <Card title="Single expense" icon={<Receipt />} sub="One bill, sent straight for approval">
          <ExpenseItemForm
            action={submitExpenseAction}
            categories={categories}
            maxDate={today}
            defaultDate={today}
            submit="Submit claim"
          />
        </Card>
        <Card
          title="Trip or event"
          icon={<Luggage />}
          sub="Many expenses under one umbrella, approved together"
        >
          <ActionForm action={createTripAction} className="grid grid-cols-2 gap-3">
            <label className="field col-span-2">
              Trip name
              <input name="title" required minLength={3} maxLength={100} placeholder="Mumbai client visit" />
            </label>
            <label className="field col-span-2">
              Purpose
              <input
                name="purpose"
                required
                minLength={3}
                maxLength={500}
                placeholder="Solar plant site survey with the client"
              />
            </label>
            <label className="field">
              From
              <input type="date" name="from" max={today} defaultValue={today} required />
            </label>
            <label className="field">
              To
              <input type="date" name="to" defaultValue={today} required />
            </label>
            <div className="col-span-2">
              <Submit>
                <Plus className="size-4" /> Start trip and add expenses
              </Submit>
            </div>
          </ActionForm>
        </Card>
      </Two>
      <Card title="My trips">
        <Table
          rows={trips.length}
          head={['ID', 'Trip', 'Dates', 'Items', '#Total', 'Status']}
          empty="No trips yet."
        >
          {trips.map((t) => (
            <tr key={t.id}>
              <td className="font-mono text-[13px]">{t.code}</td>
              <td className="min-w-52">
                <Link href={`/my/expenses/trips/${t.id}`}>{t.title}</Link>
                <div className="text-[13px] text-muted">{t.purpose}</div>
              </td>
              <td className="whitespace-nowrap">
                {fmtShort(fromDbDate(t.from))} – {fmtShort(fromDbDate(t.to))}
              </td>
              <td className="num">{t._count.items}</td>
              <td className="num">{formatINR(t.totalPaise)}</td>
              <td>
                {t.status === 'DRAFT' ? <Pill tone="grey">Draft</Pill> : <StatusPill status={t.status} />}
                {stageLabel(t) ? <div className="text-[13px] text-muted">{stageLabel(t)}</div> : null}
              </td>
            </tr>
          ))}
        </Table>
      </Card>
      <Card title="My single claims">
        <Table
          rows={claims.length}
          head={['ID', 'Date', 'Category', '#Amount', 'Details', 'Receipt', 'Status']}
          empty="No claims yet."
        >
          {claims.map((c) => (
            <tr key={c.id}>
              <td className="font-mono text-[13px]">{c.code}</td>
              <td className="whitespace-nowrap">{fmtDate(fromDbDate(c.date))}</td>
              <td className="min-w-36">
                {c.category}
                {c.distanceKm ? <div className="text-[13px] text-muted">{c.distanceKm} km</div> : null}
              </td>
              <td className="num">{formatINR(c.amountPaise)}</td>
              <td className="min-w-48">
                {c.note}
                {c.policyFlags.length ? (
                  <div className="text-[13px] text-warn">
                    {c.policyFlags.map((f) => FLAG_LABEL[f as PolicyFlag] ?? f).join(', ')}
                  </div>
                ) : null}
                {c.comment ? (
                  <div className="text-[13px] text-muted">
                    {c.approver?.name}: {c.comment}
                  </div>
                ) : null}
              </td>
              <td>
                {c.receiptKey ? (
                  <a href={`/api/receipts/${c.id}`} target="_blank" rel="noopener">
                    View
                  </a>
                ) : (
                  <span className="text-muted">None</span>
                )}
              </td>
              <td>
                <StatusPill status={c.status} />
                {stageLabel(c) ? <div className="text-[13px] text-muted">{stageLabel(c)}</div> : null}
                {c.paidBy ? <div className="text-[13px] text-muted">by {c.paidBy.name}</div> : null}
              </td>
            </tr>
          ))}
        </Table>
      </Card>
    </Stack>
  );
}
