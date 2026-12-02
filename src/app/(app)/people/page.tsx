import { redirect } from 'next/navigation';
import { Building2, CalendarRange, Clock, PieChart, TrendingUp, Users } from 'lucide-react';
import { requireUser } from '@/server/current-user';
import { peopleDashboard } from '@/server/services/people-dashboard';
import { fmtDate, businessDate } from '@/lib/dates';
import { BarList, Columns, Donut, Legend, PALETTE } from '@/components/charts';
import { Card, Kpi, Kpis, PageHead, Stack, Table, Two } from '@/components/ui';

export const metadata = { title: 'People dashboard' };

const colour = <T extends { label: string; value: number }>(xs: T[]) =>
  xs.map((x, i) => ({ ...x, color: PALETTE[i % PALETTE.length] }));

/** Largest five, the rest as "Other", so every slice has its own colour. */
const top = (xs: { label: string; value: number }[]) =>
  xs.length <= PALETTE.length
    ? colour(xs)
    : colour([
        ...xs.slice(0, PALETTE.length - 1),
        {
          label: `Other (${xs.length - PALETTE.length + 1} teams)`,
          value: xs.slice(PALETTE.length - 1).reduce((s, x) => s + x.value, 0),
        },
      ]);

export default async function PeopleDashboard({
  searchParams,
}: {
  searchParams: Promise<{ dept?: string; entity?: string; manager?: string }>;
}) {
  const user = await requireUser();
  const ok = ['emp.view', 'dash.exec', 'team.view'].some((p) => user.permissions.has(p as never));
  if (!ok) redirect('/');
  const sp = await searchParams;
  const d = await peopleDashboard(user, {
    dept: sp.dept || undefined,
    entityId: sp.entity || undefined,
    managerId: sp.manager || undefined,
  });
  const today = [
    { label: 'In office', value: d.status.in, color: 'var(--good)' },
    { label: 'Remote / field', value: d.status.remote, color: 'var(--c2)' },
    { label: 'On leave', value: d.status.leave, color: 'var(--c4)' },
    { label: 'Not in yet', value: d.status.notIn, color: 'var(--c6)' },
    ...(d.status.off
      ? [{ label: 'Weekly off / holiday', value: d.status.off, color: 'var(--soft-ink, #cbd5e1)' }]
      : []),
  ];
  const checkedIn = d.status.in + d.status.remote;
  const expected = d.headcount - d.status.off - d.status.leave;
  const filtered = sp.dept || sp.entity || sp.manager;
  return (
    <Stack>
      <PageHead
        eyebrow={fmtDate(businessDate())}
        title="People dashboard"
        lead={
          d.filters.all
            ? 'Everyone in the company. Pick a team, company or manager to narrow it down.'
            : 'Your team.'
        }
      />
      <form action="/people" className="card flex flex-wrap items-end gap-3 !p-4">
        <label className="field min-w-44 flex-1">
          Team
          <select name="dept" defaultValue={sp.dept ?? ''}>
            <option value="">All teams</option>
            {d.filters.depts.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        </label>
        {d.filters.all && d.filters.entities.length > 1 ? (
          <label className="field min-w-44 flex-1">
            Company
            <select name="entity" defaultValue={sp.entity ?? ''}>
              <option value="">All companies</option>
              {d.filters.entities.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.shortName}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {d.filters.all ? (
          <label className="field min-w-44 flex-1">
            Manager
            <select name="manager" defaultValue={sp.manager ?? ''}>
              <option value="">Any manager</option>
              {d.filters.managers.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <button className="btn" type="submit">
          Show
        </button>
        {filtered ? (
          <a className="btn btn-ghost" href="/people">
            Clear
          </a>
        ) : null}
      </form>
      <Kpis>
        <Kpi label="Headcount" value={d.headcount} icon={<Users />} />
        <Kpi
          label="Checked in today"
          value={`${checkedIn}/${Math.max(expected, 0)}`}
          sub={
            expected > 0
              ? `${Math.round((checkedIn / expected) * 100)}% of those expected`
              : 'Nobody expected today'
          }
          icon={<Clock />}
        />
        <Kpi label="Late marks this month" value={d.lateMarks} tone={d.lateMarks ? 'warn' : undefined} />
        <Kpi label="Average hours a day" value={d.avgHours || '—'} sub="This month" />
      </Kpis>
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        <Card title="Today" icon={<PieChart />}>
          <div className="grid justify-items-center gap-4">
            <Donut segments={today} center={checkedIn} sub="checked in" size={160} />
            <Legend items={today} values />
          </div>
        </Card>
        <Card title="By team" icon={<Users />}>
          <div className="grid justify-items-center gap-4">
            <Donut segments={top(d.byDept)} center={d.headcount} sub="people" size={160} />
            <Legend items={top(d.byDept)} values />
          </div>
        </Card>
        <Card
          title={d.filters.entities.length > 1 ? 'By company and work mode' : 'By work mode'}
          icon={<Building2 />}
        >
          <div className="grid justify-items-center gap-4">
            <Donut segments={colour(d.byMode)} center={d.headcount} sub="people" size={160} />
            <Legend items={colour(d.byMode)} values />
            {d.filters.entities.length > 1 ? (
              <div className="w-full border-t border-line pt-3">
                <BarList
                  rows={d.byEntity.map((x) => ({ label: x.label, value: x.value, display: String(x.value) }))}
                />
              </div>
            ) : null}
          </div>
        </Card>
      </div>
      <Card
        title="Attendance, last 14 days"
        sub="Share of people expected at work who checked in"
        icon={<TrendingUp />}
      >
        <div className="overflow-x-auto">
          <Columns bars={d.trend} max={100} suffix="%" highlightLast />
        </div>
      </Card>
      <Two>
        <Card title="Late marks by team" sub="This month">
          <BarList
            color="var(--warn)"
            rows={d.teams.map((t) => ({
              label: t.label,
              value: t.late,
              display: String(t.late),
              hint: t.early ? `${t.early} early` : undefined,
            }))}
          />
        </Card>
        <Card title="Leave taken by team" sub="Approved days this month">
          <BarList rows={d.teams.map((t) => ({ label: t.label, value: t.leave, display: `${t.leave} d` }))} />
        </Card>
      </Two>
      <Two>
        <Card title="Time with the company" icon={<CalendarRange />}>
          <div className="overflow-x-auto">
            <Columns bars={d.tenure} />
          </div>
        </Card>
        <Card title="Joiners, last 12 months">
          <div className="overflow-x-auto">
            <Columns bars={d.joiners} highlightLast />
          </div>
        </Card>
      </Two>
      <Card title="Teams at a glance">
        <Table rows={d.teams.length} head={['Team', 'Late', 'Early leaving', 'Leave days', 'Avg hours']}>
          {d.teams.map((t) => (
            <tr key={t.label}>
              <td>
                <a href={`/people?dept=${encodeURIComponent(t.label)}`}>{t.label}</a>
              </td>
              <td className="num">{t.late}</td>
              <td className="num">{t.early}</td>
              <td className="num">{t.leave}</td>
              <td className="num">{t.avgHours || '—'}</td>
            </tr>
          ))}
        </Table>
      </Card>
    </Stack>
  );
}
