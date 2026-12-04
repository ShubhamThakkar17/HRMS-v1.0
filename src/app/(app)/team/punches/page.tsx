import Link from 'next/link';
import { redirect } from 'next/navigation';
import { MapPin } from 'lucide-react';
import { requireUser } from '@/server/current-user';
import { punchLog } from '@/server/services/punch-log';
import { addDays, businessDate, fmtDate, isISODate, istTime } from '@/lib/dates';
import { fmtDistance } from '@/lib/geo';
import { METHOD_LABEL } from '@/lib/attendance-rules';
import { SPOOF_LABEL } from '@/lib/spoof';
import { GeoMap } from '@/components/map/geo-map';
import { Card, Empty, PageHead, Pill, Stack, Table } from '@/components/ui';

export const metadata = { title: 'Punch locations' };

const initials = (n: string) =>
  n
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export default async function PunchLocations({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; employee?: string }>;
}) {
  const user = await requireUser();
  if (!user.permissions.has('team.view')) redirect('/');
  const sp = await searchParams;
  const today = businessDate();
  const date = sp.date && isISODate(sp.date) && sp.date <= today ? sp.date : today;
  const { people, punches, offices } = await punchLog(user, date, sp.employee || undefined);
  const q = (d: string, e = sp.employee) => `/team/punches?date=${d}${e ? `&employee=${e}` : ''}`;
  const located = punches.filter((p) => p.lat != null && p.lng != null && p.method !== 'KIOSK');
  return (
    <Stack>
      <PageHead
        title="Punch locations"
        lead={`Where each check-in and check-out happened on ${fmtDate(date)}. Location is recorded only at the moment of a punch.`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link className="btn btn-ghost" href={q(addDays(date, -1))}>
              Previous day
            </Link>
            {date < today ? (
              <Link className="btn btn-ghost" href={q(addDays(date, 1))}>
                Next day
              </Link>
            ) : null}
          </div>
        }
      />
      <form className="flex flex-wrap items-end gap-2" action="/team/punches">
        <input type="hidden" name="date" value={date} />
        <label className="field min-w-56">
          Person
          <select name="employee" defaultValue={sp.employee ?? ''}>
            <option value="">Everyone ({people.length})</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.code})
              </option>
            ))}
          </select>
        </label>
        <button className="btn btn-ghost" type="submit">
          Show
        </button>
      </form>
      {/* One empty state when nothing happened that day (QA-12); the map only when there is a GPS punch. */}
      {!punches.length ? (
        <Card>
          <Empty icon={<MapPin />}>No punches on this day.</Empty>
        </Card>
      ) : located.length ? (
        <Card>
          <GeoMap
            className="h-[50vh] min-h-72"
            circles={offices.map((o) => ({
              lat: o.lat,
              lng: o.lng,
              radiusM: o.radiusM,
              label: o.name,
              color: '#94a3b8',
            }))}
            markers={located.map((p) => ({
              lat: p.lat!,
              lng: p.lng!,
              text: initials(p.employee.name),
              size: 30,
              color:
                p.review === 'PENDING'
                  ? '#c2410c'
                  : p.inside === false
                    ? '#b91c1c'
                    : p.direction === 'IN'
                      ? '#0d5c48'
                      : '#7c3aed',
              label: `${p.employee.name} · ${p.direction === 'IN' ? 'in' : 'out'} ${istTime(p.at)}`,
              popup: `<b>${esc(p.employee.name)}</b><br>${p.direction === 'IN' ? 'Check-in' : 'Check-out'} ${esc(istTime(p.at))}<br>±${p.accuracyM ?? '?'} m`,
            }))}
            fitKey={`${date}-${sp.employee ?? ''}`}
          />
        </Card>
      ) : null}
      {punches.length ? (
        <Card>
          {!located.length ? (
            <p className="mb-3 text-sm text-muted">No GPS punches on this day, so there is no map.</p>
          ) : null}
          <Table rows={punches.length} head={['Person', 'Time', 'Method', 'Where', 'GPS', 'Status']}>
            {punches.map((p) => (
              <tr key={p.id}>
                <td className="whitespace-nowrap">
                  {p.employee.name}
                  <div className="text-[13px] text-muted">{p.employee.code}</div>
                </td>
                <td className="whitespace-nowrap">
                  {p.direction === 'IN' ? 'In' : 'Out'} {istTime(p.at)}
                </td>
                <td className="whitespace-nowrap">{METHOD_LABEL[p.method] ?? p.method}</td>
                <td>
                  {p.office?.name ??
                    p.zoneName ??
                    (p.inside === false ? 'Outside every site' : 'Not at a site')}
                  {p.distanceM != null && p.method !== 'KIOSK' ? (
                    <div className="text-[13px] text-muted">
                      {fmtDistance(p.distanceM)}{' '}
                      {p.office || p.zoneName ? 'from its centre' : 'from the nearest site'}
                    </div>
                  ) : null}
                </td>
                <td className="whitespace-nowrap text-[13px]">
                  {p.method === 'KIOSK' ? (
                    'Office code'
                  ) : p.lat != null && p.lng != null ? (
                    <>
                      <a
                        href={`https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lng}#map=17/${p.lat}/${p.lng}`}
                        target="_blank"
                        rel="noopener"
                      >
                        {p.lat.toFixed(5)}, {p.lng.toFixed(5)}
                      </a>
                      <div className="text-muted">±{p.accuracyM} m</div>
                    </>
                  ) : (
                    <span className="text-muted">Cleared after retention</span>
                  )}
                </td>
                <td>
                  <div className="flex flex-wrap gap-1">
                    {p.review === 'PENDING' ? <Pill tone="warn">Waiting for approval</Pill> : null}
                    {p.review === 'REJECTED' ? <Pill tone="bad">Rejected</Pill> : null}
                    {p.review === 'APPROVED' ? <Pill tone="good">Approved</Pill> : null}
                    {p.inside === false ? <Pill tone="bad">Outside site</Pill> : null}
                    {p.spoofSignals.map((s) => (
                      <Pill key={s} tone="bad">
                        {(SPOOF_LABEL as Record<string, string>)[s] ?? s}
                      </Pill>
                    ))}
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        </Card>
      ) : null}
    </Stack>
  );
}
