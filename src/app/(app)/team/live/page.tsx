import Link from 'next/link';
import { redirect } from 'next/navigation';
import { BatteryCharging, BatteryLow, BatteryMedium, MapPin, Navigation } from 'lucide-react';
import { requireUser } from '@/server/current-user';
import { liveTeam } from '@/server/services/tracking';
import { db } from '@/server/db';
import { getSetting } from '@/server/settings';
import { businessDate, istTime } from '@/lib/dates';
import { GeoMap } from '@/components/map/geo-map';
import { AutoRefresh } from '@/components/map/auto-refresh';
import { Avatar, Card, Empty, PageHead, Pill, Stack } from '@/components/ui';

export const metadata = { title: 'Live map' };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const initials = (n: string) =>
  n
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

function ago(d: Date) {
  const m = Math.round((Date.now() - d.getTime()) / 60_000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ${m % 60} min ago`;
}

export default async function LiveMap() {
  const user = await requireUser();
  if (!user.permissions.has('tracking.view')) redirect('/');
  const [team, sites] = await Promise.all([
    liveTeam(user),
    db.office.findMany({
      where: { active: true },
      select: { name: true, lat: true, lng: true, radiusM: true },
    }),
  ]);
  const { intervalMin } = await getSetting('tracking');
  const today = businessDate();
  const withPos = team.filter((t) => t.last);
  return (
    <Stack>
      <AutoRefresh seconds={60} />
      <PageHead
        title="Live map"
        lead={`Field staff who are punched in share their location every ${intervalMin} minutes while their app is open. Nobody is tracked off duty.`}
      />
      <Card>
        {withPos.length ? (
          <GeoMap
            className="h-[60vh] min-h-80"
            circles={sites.map((s) => ({
              lat: s.lat,
              lng: s.lng,
              radiusM: s.radiusM,
              label: s.name,
              color: '#94a3b8',
            }))}
            markers={withPos.map((t) => ({
              lat: t.last!.lat,
              lng: t.last!.lng,
              text: initials(t.name),
              size: 32,
              color: !t.onDuty ? '#94a3b8' : t.paused ? '#c2410c' : '#0d5c48',
              label: `${t.name} · ${istTime(t.last!.at)}`,
              popup: `<b>${esc(t.name)}</b><br>Last seen ${esc(istTime(t.last!.at))} (±${t.last!.accuracyM} m)${t.last!.battery != null ? `<br>Battery ${t.last!.battery}%` : ''}<br><a href="/team/live/${t.id}?date=${today}">Route today</a>`,
            }))}
          />
        ) : (
          <Empty icon={<MapPin />}>No live locations yet today.</Empty>
        )}
      </Card>
      <Card title="Field staff" icon={<Navigation />}>
        {team.length ? (
          <ul className="grid gap-2">
            {team.map((t) => (
              <li key={t.id} className="flex items-center gap-3 rounded-xl border border-line p-3">
                <Avatar name={t.name} size={36} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-sm font-semibold">{t.name}</span>
                    {!t.consented ? (
                      <Pill tone="grey">No consent</Pill>
                    ) : !t.onDuty ? (
                      <Pill tone="grey">Off duty</Pill>
                    ) : t.paused ? (
                      <Pill tone="warn">Tracking paused</Pill>
                    ) : (
                      <Pill tone="good">On duty</Pill>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[13px] text-muted">
                    <span>
                      {t.last ? `Last ping ${istTime(t.last.at)} (${ago(t.last.at)})` : 'No location today'}
                    </span>
                    {t.inAt ? <span>In {istTime(t.inAt)}</span> : null}
                    {t.outAt ? <span>Out {istTime(t.outAt)}</span> : null}
                    {t.last?.battery != null ? (
                      <span className="inline-flex items-center gap-1">
                        {t.last.charging ? (
                          <BatteryCharging className="size-4" />
                        ) : t.last.battery < 20 ? (
                          <BatteryLow className="size-4 text-bad" />
                        ) : (
                          <BatteryMedium className="size-4" />
                        )}
                        {t.last.battery}%
                      </span>
                    ) : null}
                  </div>
                </div>
                <Link className="btn btn-sm btn-ghost shrink-0" href={`/team/live/${t.id}?date=${today}`}>
                  Route
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <Empty icon={<Navigation />}>
            No field staff. Turn on “Field staff” for a person under Employee records, Punch rules.
          </Empty>
        )}
      </Card>
    </Stack>
  );
}
