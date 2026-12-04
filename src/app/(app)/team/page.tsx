import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CalendarHeart, ClipboardCheck, MapPin, MapPinOff, Users } from 'lucide-react';
import { requireUser } from '@/server/current-user';
import { db } from '@/server/db';
import { statusOn } from '@/server/services/attendance';
import { teamWhere } from '@/server/services/team';
import { addDays, businessDate, fmtDate, fmtShort, fromDbDate, istTime, toDbDate } from '@/lib/dates';
import { fmtDistance } from '@/lib/geo';
import { METHOD_LABEL, STATUS_LABEL } from '@/lib/attendance-rules';
import { Avatar, Card, DayPill, Empty, PageHead, Stack, StatusPill, Two } from '@/components/ui';
import { Donut, Legend } from '@/components/charts';
import { plural } from '@/lib/text';

export const metadata = { title: 'Team overview' };

export default async function Team() {
  const user = await requireUser();
  if (!user.permissions.has('team.view')) redirect('/');
  const today = businessDate();
  const everyone = user.permissions.has('att.all');
  const team = await db.employee.findMany({
    where: teamWhere(user),
    orderBy: { name: 'asc' },
    include: { office: true },
  });
  const ids = team.map((t) => t.id);
  const [status, flagged, pending, onLeaveSoon, todayIns] = await Promise.all([
    statusOn(ids, today),
    db.punch.findMany({
      where: {
        employeeId: { in: ids },
        flag: 'OUTSIDE_GEOFENCE',
        businessDate: { gte: toDbDate(addDays(today, -14)) },
      },
      include: { employee: true },
      orderBy: { at: 'desc' },
      take: 20,
    }),
    Promise.all([
      db.leaveRequest.count({ where: { employeeId: { in: ids }, status: 'PENDING' } }),
      db.regularisation.count({ where: { employeeId: { in: ids }, status: 'PENDING' } }),
      db.expenseClaim.count({ where: { employeeId: { in: ids }, status: 'PENDING' } }),
    ]),
    db.leaveRequest.findMany({
      where: {
        employeeId: { in: ids },
        status: { in: ['APPROVED', 'PENDING'] },
        to: { gte: toDbDate(today) },
        from: { lte: toDbDate(addDays(today, 14)) },
      },
      include: { employee: true },
      orderBy: { from: 'asc' },
    }),
    db.punch.findMany({
      where: { employeeId: { in: ids }, businessDate: toDbDate(today), direction: 'IN' },
      select: {
        employeeId: true,
        method: true,
        zoneName: true,
        distanceM: true,
        inside: true,
        office: { select: { name: true } },
      },
    }),
  ]);
  const where = new Map(
    todayIns.map((p) => [
      p.employeeId,
      p.method === 'KIOSK'
        ? `Office code at ${p.office?.name ?? 'the office'}`
        : (p.office?.name ?? p.zoneName ?? `${fmtDistance(p.distanceM)} from the nearest site`) +
          (p.inside === false ? ' (outside)' : ''),
    ]),
  );
  const vals = [...status.values()];
  const count = (f: (s: (typeof vals)[number]) => boolean) => vals.filter(f).length;
  const seg = [
    { label: 'In', value: count((s) => !!s.row?.firstIn && !s.row?.remote), color: 'var(--good)' },
    { label: 'Remote', value: count((s) => !!s.row?.remote), color: 'var(--c2)' },
    { label: 'On leave', value: count((s) => s.status === 'LEAVE'), color: 'var(--c4)' },
    {
      label: 'Not in',
      value: count(
        (s) => !s.row?.firstIn && s.status !== 'LEAVE' && s.status !== 'WEEKEND' && s.status !== 'HOLIDAY',
      ),
      color: 'var(--c6)',
    },
  ];
  const waiting = pending[0] + pending[1] + pending[2];
  return (
    <Stack>
      <PageHead
        eyebrow="Team"
        title="Team overview"
        lead={`${everyone ? `Everyone in the company: ${plural(team.length, 'person', 'people')}` : plural(team.length, 'direct report')} · ${fmtDate(today)}`}
        actions={
          <>
            {waiting ? (
              <Link className="btn" href="/approvals">
                <ClipboardCheck className="size-4" /> {waiting} to approve
              </Link>
            ) : null}
            <Link className="btn btn-ghost" href="/team/punches">
              Punch locations
            </Link>
            <Link className="btn btn-ghost" href="/team/attendance">
              Month view
            </Link>
          </>
        }
      />
      {team.length ? (
        <>
          <Two wide>
            <Card title="Today" icon={<Users />}>
              <div className="grid gap-3 sm:grid-cols-2">
                {team.map((t) => {
                  const s = status.get(t.id);
                  const r = s?.row;
                  return (
                    <div
                      key={t.id}
                      className="flex items-center gap-3 rounded-2xl border border-line p-3 transition-colors hover:bg-surface-2"
                    >
                      <Avatar name={t.name} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold">{t.name}</div>
                        <div className="truncate text-xs text-muted">
                          {r?.firstIn
                            ? `In ${istTime(r.firstIn)} · ${METHOD_LABEL[r.inMethod ?? ''] ?? ''}${r.lastOut ? ` · out ${istTime(r.lastOut)}` : ''}`
                            : t.title}
                        </div>
                        {r?.firstIn ? (
                          <Link
                            className="block truncate text-xs"
                            href={`/team/punches?date=${today}&employee=${t.id}`}
                          >
                            <MapPin className="mr-0.5 inline size-3" />
                            {where.get(t.id) ?? 'See location'}
                          </Link>
                        ) : null}
                      </div>
                      {s ? (
                        <DayPill
                          status={s.status}
                          label={r?.flagged ? 'Outside' : r?.remote ? 'Remote' : STATUS_LABEL[s.status]}
                        />
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </Card>
            <Card title="Right now">
              <div className="grid justify-items-center gap-4">
                <Donut
                  segments={seg}
                  center={`${seg[0]!.value + seg[1]!.value}/${team.length}`}
                  sub="checked in"
                  size={150}
                />
                <Legend items={seg} values />
              </div>
            </Card>
          </Two>
          <Two>
            <Card title="Outside the work area" sub="Last 14 days" icon={<MapPinOff />}>
              {flagged.length ? (
                <ul className="grid gap-2">
                  {flagged.map((p) => (
                    <li
                      key={p.id}
                      className="flex items-center justify-between gap-3 rounded-xl bg-bad-bg/50 px-3 py-2 text-sm"
                    >
                      <span>
                        <b>{p.employee.name}</b> · {fmtShort(fromDbDate(p.businessDate))} {istTime(p.at)} ·{' '}
                        {p.direction === 'IN' ? 'in' : 'out'}
                      </span>
                      <Link
                        className="chip shrink-0 bg-white text-bad"
                        href={`/team/punches?date=${fromDbDate(p.businessDate)}&employee=${p.employeeId}`}
                      >
                        {fmtDistance(p.distanceM)} away · map
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>No punches outside the work area.</Empty>
              )}
            </Card>
            <Card title="Leave in the next 14 days" icon={<CalendarHeart />}>
              {onLeaveSoon.length ? (
                <ul className="grid gap-2.5">
                  {onLeaveSoon.map((l) => (
                    <li key={l.id} className="flex items-center justify-between gap-3 text-sm">
                      <span className="flex min-w-0 items-center gap-2">
                        <Avatar name={l.employee.name} size={28} />
                        <span className="truncate">
                          <b>{l.employee.name.split(' ')[0]}</b> · {l.type} · {fmtShort(fromDbDate(l.from))}
                          {l.to.getTime() !== l.from.getTime() ? ` – ${fmtShort(fromDbDate(l.to))}` : ''}
                        </span>
                      </span>
                      <StatusPill status={l.status} />
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>No leave coming up.</Empty>
              )}
            </Card>
          </Two>
        </>
      ) : (
        <div className="card">
          <Empty icon={<Users />}>No one reports to you yet.</Empty>
        </div>
      )}
    </Stack>
  );
}
