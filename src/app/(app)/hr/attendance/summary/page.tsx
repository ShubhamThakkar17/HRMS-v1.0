import { redirect } from 'next/navigation';
import { Download, Gavel } from 'lucide-react';
import { requireUser } from '@/server/current-user';
import { monthSummary } from '@/server/services/policies';
import { applyPenaltiesAction } from '@/server/actions/policies';
import { businessDate, fmtMonth, isValidMonth } from '@/lib/dates';
import { ActionForm, Submit } from '@/components/forms';
import { Card, Kpi, Kpis, MonthNav, PageHead, Stack, Table } from '@/components/ui';

export const metadata = { title: 'Monthly attendance summary' };

export default async function SummaryPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const user = await requireUser();
  if (!user.permissions.has('att.all')) redirect('/');
  const sp = await searchParams;
  const today = businessDate();
  const ym =
    sp.month && isValidMonth(sp.month) && sp.month <= today.slice(0, 7) ? sp.month : today.slice(0, 7);
  const rows = await monthSummary(ym);
  const sum = (k: 'late' | 'earlyLeave' | 'missingPunch' | 'absent' | 'penaltyDays' | 'lopDays') =>
    rows.reduce((a, r) => a + r[k], 0);
  const canApply = user.permissions.has('attendance.policy');
  return (
    <Stack>
      <PageHead
        title="Monthly attendance summary"
        lead="Late marks, early leaving, missing punches, shortage and penalties per person. This feeds the payroll preview."
        actions={
          <>
            <MonthNav ym={ym} label={fmtMonth(ym)} base="/hr/attendance/summary" />
            <a className="btn btn-ghost" href={`/api/export/attendance-summary?month=${ym}`}>
              <Download className="size-4" /> CSV
            </a>
          </>
        }
      />
      <Kpis>
        <Kpi label="Late marks" value={sum('late')} />
        <Kpi label="Early leaving" value={sum('earlyLeave')} />
        <Kpi label="Missing punches" value={sum('missingPunch')} />
        <Kpi label="Penalty days" value={sum('penaltyDays')} sub={`${sum('lopDays')} as loss of pay`} />
      </Kpis>
      {canApply ? (
        <Card
          title="Penalties"
          icon={<Gavel />}
          sub="Runs automatically on the 1st for the month before. Safe to run again: it replaces the month’s penalties."
        >
          <ActionForm
            action={applyPenaltiesAction}
            reset={false}
            className="flex flex-wrap items-center gap-3"
          >
            <input type="hidden" name="month" value={ym} />
            <Submit>Work out penalties for {fmtMonth(ym)}</Submit>
          </ActionForm>
        </Card>
      ) : null}
      <Card>
        <Table
          rows={rows.length}
          head={[
            'Person',
            'Policy',
            'Present',
            'Leave',
            'Absent',
            'Late',
            'Early',
            'Missing',
            'Short',
            'Hours',
            'Penalty',
            'LOP',
          ]}
        >
          {rows.map((r) => (
            <tr key={r.employee.id}>
              <td className="whitespace-nowrap">
                <a href={`/hr/attendance?employee=${r.employee.id}&month=${ym}`}>{r.employee.name}</a>
                <div className="text-[13px] text-muted">
                  {r.employee.code} · {r.employee.dept}
                </div>
              </td>
              <td className="text-[13px] whitespace-nowrap">{r.policy}</td>
              <td className="num">{r.present}</td>
              <td className="num">{r.leave}</td>
              <td className="num">{r.absent || ''}</td>
              <td className={`num ${r.late >= 3 ? 'font-semibold text-warn' : ''}`}>{r.late || ''}</td>
              <td className="num">{r.earlyLeave || ''}</td>
              <td className="num">{r.missingPunch || ''}</td>
              <td className="num">{r.shortfall || ''}</td>
              <td className="num">{r.hours}</td>
              <td className="num">
                {r.penaltyDays ? (
                  <span title={`${r.fromLeaveDays} from leave, ${r.lopDays} loss of pay`}>
                    {r.penaltyDays}
                  </span>
                ) : (
                  ''
                )}
              </td>
              <td className="num">{r.lopDays || ''}</td>
            </tr>
          ))}
        </Table>
      </Card>
    </Stack>
  );
}
