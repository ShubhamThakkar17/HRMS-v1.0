import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Luggage, Send } from 'lucide-react';
import { requireUser } from '@/server/current-user';
import { db } from '@/server/db';
import { expenseCategories } from '@/server/services/expenses';
import {
  addTripItemAction,
  deleteTripAction,
  removeTripItemAction,
  submitTripAction,
} from '@/server/actions/expenses';
import { businessDate, fmtDate, fmtShort, fromDbDate } from '@/lib/dates';
import { formatINR } from '@/lib/money';
import { FLAG_LABEL, stageLabel, type PolicyFlag } from '@/lib/expense-policy';
import { ActionButton } from '@/components/forms';
import { ExpenseItemForm } from '@/components/expense-item-form';
import { BarList } from '@/components/charts';
import { Card, Facts, PageHead, Pill, Stack, StatusPill, Table, Two } from '@/components/ui';

export const metadata = { title: 'Trip expenses' };

export default async function TripPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const t = await db.expenseReport.findUnique({
    where: { id },
    include: {
      items: { orderBy: [{ date: 'asc' }, { createdAt: 'asc' }] },
      employee: true,
      approver: true,
      secondApprover: true,
      paidBy: true,
    },
  });
  // The claimant, their manager and Finance/approvers can open a trip.
  const canSee =
    t &&
    (t.employeeId === user.id ||
      t.employee.managerId === user.id ||
      ['expense.pay', 'expense.approve2', 'leave.approve_all'].some((p) => user.permissions.has(p as never)));
  if (!t || !canSee) notFound();
  const mine = t.employeeId === user.id;
  const draft = t.status === 'DRAFT' && mine;
  const categories = draft ? await expenseCategories() : [];
  const byCat = new Map<string, number>();
  for (const i of t.items) byCat.set(i.category, (byCat.get(i.category) ?? 0) + Number(i.amountPaise));
  const today = businessDate();
  const to = fromDbDate(t.to);
  return (
    <Stack>
      <PageHead
        eyebrow={t.code}
        title={t.title}
        lead={t.purpose}
        actions={
          <Link className="btn btn-ghost" href={mine ? '/my/expenses' : '/approvals'}>
            <ArrowLeft className="size-4" /> Back
          </Link>
        }
      />
      <Two>
        <Card
          title="Trip"
          icon={<Luggage />}
          extra={t.status === 'DRAFT' ? <Pill tone="grey">Draft</Pill> : <StatusPill status={t.status} />}
        >
          <Facts
            items={[
              ['Who', t.employee.name],
              ['Dates', `${fmtDate(fromDbDate(t.from))} – ${fmtDate(to)}`],
              ['Expenses', String(t.items.length)],
              ['Total', formatINR(t.totalPaise)],
              ...(stageLabel(t) ? ([['Approval', stageLabel(t)!]] as [string, string][]) : []),
              ...(t.approver ? ([['Manager approval', t.approver.name]] as [string, string][]) : []),
              ...(t.secondApprover
                ? ([['Second approval', t.secondApprover.name]] as [string, string][])
                : []),
              ...(t.paidBy ? ([['Reimbursed by', t.paidBy.name]] as [string, string][]) : []),
              ...(t.comment ? ([['Comment', t.comment]] as [string, string][]) : []),
            ]}
          />
          {draft ? (
            <div className="mt-4 flex flex-wrap gap-2">
              <ActionButton
                action={submitTripAction}
                fields={{ id: t.id }}
                label={
                  <>
                    <Send className="size-4" /> Send for approval
                  </>
                }
                confirm={`Send ${t.items.length} expenses (${formatINR(t.totalPaise)}) for approval? You cannot change them afterwards.`}
              />
              <ActionButton
                action={deleteTripAction}
                fields={{ id: t.id }}
                label="Delete trip"
                className="btn btn-ghost"
                confirm="Delete this trip and its expenses?"
              />
            </div>
          ) : null}
        </Card>
        <Card title="By category">
          <BarList
            rows={[...byCat.entries()].map(([label, v]) => ({ label, value: v, display: formatINR(v) }))}
          />
        </Card>
      </Two>
      {draft ? (
        <Card title="Add an expense to this trip">
          <ExpenseItemForm
            action={addTripItemAction}
            categories={categories}
            hidden={{ reportId: t.id }}
            minDate={fromDbDate(t.from)}
            maxDate={to < today ? to : today}
            defaultDate={to < today ? to : today}
            submit="Add to trip"
          />
        </Card>
      ) : null}
      <Card title="Expenses">
        <Table
          rows={t.items.length}
          head={['Date', 'Category', '#Amount', 'Details', 'Receipt', '']}
          empty="No expenses yet. Add the hotel, travel and food above."
        >
          {t.items.map((i) => (
            <tr key={i.id}>
              <td className="whitespace-nowrap">{fmtShort(fromDbDate(i.date))}</td>
              <td>
                {i.category}
                {i.distanceKm ? <div className="text-[13px] text-muted">{i.distanceKm} km</div> : null}
              </td>
              <td className="num">{formatINR(i.amountPaise)}</td>
              <td>
                {i.note}
                {i.policyFlags.length ? (
                  <div className="text-[13px] text-warn">
                    {i.policyFlags.map((f) => FLAG_LABEL[f as PolicyFlag] ?? f).join(', ')}
                  </div>
                ) : null}
              </td>
              <td>
                {i.receiptKey ? (
                  <a href={`/api/receipts/${i.id}`} target="_blank" rel="noopener">
                    View
                  </a>
                ) : (
                  <span className="text-muted">None</span>
                )}
              </td>
              <td>
                {draft ? (
                  <ActionButton
                    action={removeTripItemAction}
                    fields={{ id: i.id }}
                    label="Remove"
                    className="btn btn-sm btn-ghost"
                  />
                ) : null}
              </td>
            </tr>
          ))}
        </Table>
      </Card>
    </Stack>
  );
}
