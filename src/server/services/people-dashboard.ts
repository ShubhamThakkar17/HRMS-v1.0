import 'server-only';
import type { Prisma } from '@prisma/client';
import { db } from '../db';
import { attendanceForMany } from './attendance';
import { ForbiddenError } from '../errors';
import type { CurrentUser } from '../rbac';
import { addDays, businessDate, fromDbDate, toDbDate } from '@/lib/dates';

export interface PeopleFilter {
  dept?: string;
  entityId?: string;
  managerId?: string;
}

/** Who the viewer may see on the people dashboard: everyone (emp.view or dash.exec) or their own team. */
function scope(user: CurrentUser): Prisma.EmployeeWhereInput {
  if (user.permissions.has('emp.view') || user.permissions.has('dash.exec')) return {};
  if (user.permissions.has('team.view')) return { managerId: user.id };
  throw new ForbiddenError('You cannot see the people dashboard.');
}

const count = <T>(xs: T[], key: (x: T) => string) => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(key(x), (m.get(key(x)) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }));
};

export async function peopleDashboard(user: CurrentUser, f: PeopleFilter) {
  const base = scope(user);
  const today = businessDate();
  const from = addDays(today, -13);
  const monthStart = `${today.slice(0, 7)}-01`;
  const [all, entities] = await Promise.all([
    db.employee.findMany({
      where: { status: 'ACTIVE', ...base },
      select: {
        id: true,
        name: true,
        dept: true,
        workMode: true,
        joinedOn: true,
        officeId: true,
        shiftPolicyId: true,
        managerId: true,
        fieldStaff: true,
        entity: { select: { id: true, shortName: true } },
        manager: { select: { id: true, name: true } },
      },
    }),
    db.legalEntity.findMany({ where: { active: true }, select: { id: true, shortName: true } }),
  ]);
  // Filter choices come from everyone in scope; the charts use the filtered set.
  const depts = [...new Set(all.map((e) => e.dept))].sort();
  const managers = [
    ...new Map(all.filter((e) => e.manager).map((e) => [e.manager!.id, e.manager!.name])).entries(),
  ]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const emps = all.filter(
    (e) =>
      (!f.dept || e.dept === f.dept) &&
      (!f.entityId || e.entity?.id === f.entityId) &&
      (!f.managerId || e.managerId === f.managerId),
  );
  const ids = emps.map((e) => e.id);
  const [days, monthFlags, leaveRows] = await Promise.all([
    attendanceForMany(emps, from < monthStart ? from : monthStart, today),
    db.attendanceDay.findMany({
      where: { employeeId: { in: ids }, businessDate: { gte: toDbDate(monthStart), lte: toDbDate(today) } },
      select: { employeeId: true, late: true, earlyLeave: true, hours: true },
    }),
    db.leaveRequest.findMany({
      where: {
        employeeId: { in: ids },
        status: 'APPROVED',
        from: { lte: toDbDate(today) },
        to: { gte: toDbDate(monthStart) },
      },
      select: { employeeId: true, type: true, days: true },
    }),
  ]);
  const deptOf = new Map(emps.map((e) => [e.id, e.dept]));

  // Today
  const todayStatus = emps.map((e) => (days.get(e.id) ?? []).find((d) => d.date === today));
  const status = {
    in: todayStatus.filter((d) => d?.firstIn && !d.remote).length,
    remote: todayStatus.filter((d) => d?.firstIn && d.remote).length,
    leave: todayStatus.filter((d) => d?.status === 'LEAVE').length,
    off: todayStatus.filter((d) => d && ['WEEKEND', 'HOLIDAY'].includes(d.status)).length,
  };
  const notIn = emps.length - status.in - status.remote - status.leave - status.off;

  // Attendance rate per day, last 14 days (working days only).
  const trend = [] as { label: string; value: number; title: string }[];
  for (let d = from; d <= today; d = addDays(d, 1)) {
    const cells = emps.map((e) => (days.get(e.id) ?? []).find((x) => x.date === d)).filter(Boolean);
    const working = cells.filter(
      (c) => !['WEEKEND', 'HOLIDAY', 'NOT_JOINED', 'UPCOMING'].includes(c!.status),
    );
    if (!working.length) continue;
    const present = working.filter((c) => ['PRESENT', 'LATE', 'SHORT'].includes(c!.status)).length;
    const pct = Math.round((present / working.length) * 100);
    trend.push({
      label: d.slice(8),
      value: pct,
      title: `${d}: ${present} of ${working.length} present (${pct}%)`,
    });
  }

  // Per team this month
  const byTeam = new Map<
    string,
    { late: number; early: number; hours: number; days: number; leave: number }
  >();
  const team = (id: string) => {
    const k = deptOf.get(id) ?? '—';
    if (!byTeam.has(k)) byTeam.set(k, { late: 0, early: 0, hours: 0, days: 0, leave: 0 });
    return byTeam.get(k)!;
  };
  for (const r of monthFlags) {
    const t = team(r.employeeId);
    if (r.late) t.late++;
    if (r.earlyLeave) t.early++;
    if (r.hours) {
      t.hours += r.hours;
      t.days++;
    }
  }
  for (const l of leaveRows) team(l.employeeId).leave += l.days;
  const teams = [...byTeam.entries()].sort((a, b) => a[0].localeCompare(b[0]));

  // Tenure and joiners
  const years = (e: (typeof emps)[number]) =>
    (Date.parse(today) - Date.parse(fromDbDate(e.joinedOn))) / (365.25 * 86_400_000);
  const tenure = [
    { label: '< 1 yr', value: emps.filter((e) => years(e) < 1).length },
    { label: '1–2 yrs', value: emps.filter((e) => years(e) >= 1 && years(e) < 2).length },
    { label: '2–3 yrs', value: emps.filter((e) => years(e) >= 2 && years(e) < 3).length },
    { label: '3–5 yrs', value: emps.filter((e) => years(e) >= 3 && years(e) < 5).length },
    { label: '5+ yrs', value: emps.filter((e) => years(e) >= 5).length },
  ];
  const joiners = [] as { label: string; value: number; title: string }[];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 - i, 1));
    const ym = d.toISOString().slice(0, 7);
    const n = emps.filter((e) => fromDbDate(e.joinedOn).startsWith(ym)).length;
    joiners.push({
      label: d.toLocaleString('en-IN', { month: 'short', timeZone: 'UTC' }),
      value: n,
      title: `${ym}: ${n} joined`,
    });
  }

  const totalHours = teams.reduce((s, [, t]) => s + t.hours, 0);
  const totalDays = teams.reduce((s, [, t]) => s + t.days, 0);
  return {
    filters: { depts, managers, entities, all: !('managerId' in base) },
    headcount: emps.length,
    status: { ...status, notIn },
    byDept: count(emps, (e) => e.dept),
    byMode: count(emps, (e) =>
      e.fieldStaff ? 'Field' : { OFFICE: 'Office', HYBRID: 'Hybrid', REMOTE: 'Remote' }[e.workMode],
    ),
    byEntity: count(emps, (e) => e.entity?.shortName ?? 'Not set'),
    trend,
    teams: teams.map(([label, t]) => ({
      label,
      late: t.late,
      early: t.early,
      leave: t.leave,
      avgHours: t.days ? Math.round((t.hours / t.days) * 10) / 10 : 0,
    })),
    tenure,
    joiners,
    avgHours: totalDays ? Math.round((totalHours / totalDays) * 10) / 10 : 0,
    lateMarks: teams.reduce((s, [, t]) => s + t.late, 0),
  };
}
