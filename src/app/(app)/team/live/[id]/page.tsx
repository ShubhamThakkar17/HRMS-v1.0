import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft, Clock, Route as RouteIcon } from 'lucide-react';
import { requireUser } from '@/server/current-user';
import { routeFor } from '@/server/services/tracking';
import { addDays, businessDate, fmtDate, isISODate, istTime } from '@/lib/dates';
import { fmtDistance } from '@/lib/geo';
import { RoutePlayer } from '@/components/map/route-player';
import { Card, Kpi, Kpis, PageHead, Stack, Table } from '@/components/ui';

export const metadata = { title: 'Route' };

export default async function RoutePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ date?: string }>;
}) {
  const user = await requireUser();
  if (!user.permissions.has('tracking.view')) redirect('/');
  const { id } = await params;
  const sp = await searchParams;
  const today = businessDate();
  const date = sp.date && isISODate(sp.date) && sp.date <= today ? sp.date : today;
  const r = await routeFor(user, id, date);
  const segEnd = (k: number) => r.segments[k]![r.segments[k]!.length - 1]!;
  const gaps = r.gaps.map((g, k) => ({
    from: g.from.toISOString(),
    to: g.to.toISOString(),
    fromPt: segEnd(k),
    toPt: r.segments[k + 1]![0]!,
    minutes: g.minutes,
  }));
  const pausedMin = r.gaps.reduce((a, g) => a + g.minutes, 0);
  return (
    <Stack>
      <PageHead
        eyebrow={r.employee.code}
        title={`${r.employee.name} · ${fmtDate(date)}`}
        lead="Route from live-location pings while punched in. Dashed red lines are times when sharing paused (app closed or phone asleep); no path is guessed there."
        actions={
          <div className="flex gap-2">
            <Link className="btn btn-ghost" href="/team/live">
              <ArrowLeft className="size-4" /> Live map
            </Link>
            <Link className="btn btn-ghost" href={`/team/live/${id}?date=${addDays(date, -1)}`}>
              Previous day
            </Link>
            {date < today ? (
              <Link className="btn btn-ghost" href={`/team/live/${id}?date=${addDays(date, 1)}`}>
                Next day
              </Link>
            ) : null}
          </div>
        }
      />
      <Kpis>
        <Kpi label="Distance tracked" value={fmtDistance(r.distanceM) || '0 m'} />
        <Kpi label="Stops" value={r.stops.length} sub={`over ${15} min each`} />
        <Kpi label="Location updates" value={r.pings.length} />
        <Kpi
          label="Tracking paused"
          value={`${pausedMin} min`}
          sub={`${r.gaps.length} gap${r.gaps.length === 1 ? '' : 's'}`}
        />
      </Kpis>
      <Card>
        <RoutePlayer
          pings={r.pings.map((p) => ({
            lat: p.lat,
            lng: p.lng,
            at: p.at.toISOString(),
            accuracyM: p.accuracyM,
            battery: p.battery,
          }))}
          segments={r.segments}
          gaps={gaps}
          stops={r.stops.map((s) => ({ ...s, from: s.from.toISOString(), to: s.to.toISOString() }))}
          punches={r.punches.map((p) => ({
            direction: p.direction,
            at: p.at.toISOString(),
            lat: p.lat,
            lng: p.lng,
          }))}
          sites={r.offices}
        />
      </Card>
      <Card title="Timeline" icon={<RouteIcon />}>
        <Table rows={r.stops.length + r.gaps.length + r.punches.length} head={['Time', 'What', 'Where']}>
          {[
            ...r.punches.map((p) => ({
              at: p.at,
              what: p.direction === 'IN' ? 'Checked in' : 'Checked out',
              where: p.method,
            })),
            ...r.stops.map((s, k) => ({
              at: s.from,
              what: `Stop ${k + 1}: ${s.minutes} min (until ${istTime(s.to)})`,
              where: s.site ?? `${s.lat.toFixed(4)}, ${s.lng.toFixed(4)}`,
            })),
            ...r.gaps.map((g) => ({
              at: g.from,
              what: `Tracking paused ${g.minutes} min (until ${istTime(g.to)})`,
              where: '',
            })),
          ]
            .sort((a, b) => a.at.getTime() - b.at.getTime())
            .map((row, k) => (
              <tr key={k}>
                <td className="whitespace-nowrap">
                  <Clock className="mr-1 inline size-3.5 text-muted" />
                  {istTime(row.at)}
                </td>
                <td>{row.what}</td>
                <td className="text-[13px] text-muted">{row.where}</td>
              </tr>
            ))}
        </Table>
      </Card>
    </Stack>
  );
}
