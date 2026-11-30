import { redirect } from 'next/navigation';
import { Building2, Users } from 'lucide-react';
import { requireUser } from '@/server/current-user';
import { db } from '@/server/db';
import { getSetting } from '@/server/settings';
import { listSites } from '@/server/services/sites';
import { siteStaffAction } from '@/server/actions/sites';
import { ActionForm, Submit } from '@/components/forms';
import { SiteEditor, SiteToggle, type SiteRow } from '@/components/site-editor';
import { SITE_KIND_LABEL } from '@/lib/sites';
import { GeoMap } from '@/components/map/geo-map';
import { fmtDistance } from '@/lib/geo';
import { Card, PageHead, Pill, Stack } from '@/components/ui';

export const metadata = { title: 'Work sites' };

export default async function SitesPage() {
  const user = await requireUser();
  if (!user.permissions.has('sites.manage')) redirect('/');
  const [sites, { defaultRadiusM }, people] = await Promise.all([
    listSites(),
    getSetting('sites'),
    db.employee.findMany({
      where: { status: 'ACTIVE' },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        code: true,
        officeId: true,
        fieldStaff: true,
        sites: { select: { officeId: true } },
      },
    }),
  ]);
  const rows: SiteRow[] = sites.map((s) => ({
    id: s.id,
    code: s.code,
    name: s.name,
    kind: s.kind,
    address: s.address,
    lat: s.lat,
    lng: s.lng,
    radiusM: s.radiusM,
    faceEnabled: s.faceEnabled,
    active: s.active,
  }));
  return (
    <Stack>
      <PageHead
        title="Work sites"
        lead="Head office, branches and plants. Each site has a geofence; people punch at the sites they are assigned to."
      />
      <Card>
        <GeoMap
          className="h-80"
          circles={rows
            .filter((r) => r.active)
            .map((r) => ({ lat: r.lat, lng: r.lng, radiusM: r.radiusM, label: r.name }))}
          markers={rows
            .filter((r) => r.active)
            .map((r) => ({
              lat: r.lat,
              lng: r.lng,
              size: 12,
              label: `${r.name} (${fmtDistance(r.radiusM)})`,
            }))}
        />
      </Card>
      {sites.map((s) => {
        const homeHere = people.filter((p) => p.officeId === s.id);
        return (
          <Card
            key={s.id}
            title={s.name}
            icon={<Building2 />}
            sub={`${s.code} · ${SITE_KIND_LABEL[s.kind]} · ${s._count.employees} based here, ${s._count.assigned} assigned`}
            extra={s.active ? null : <Pill tone="grey">Inactive</Pill>}
          >
            <p className="text-[13px] text-muted">
              {s.address ? `${s.address} · ` : ''}
              {s.lat.toFixed(5)}, {s.lng.toFixed(5)} · {fmtDistance(s.radiusM)} radius
              {s.faceEnabled ? '' : ' · Smart Punch off'}
            </p>
            <div className="mt-3">
              <SiteToggle label="Edit site and geofence">
                <SiteEditor
                  site={rows.find((r) => r.id === s.id)}
                  defaultRadiusM={defaultRadiusM}
                  others={rows.filter((r) => r.id !== s.id && r.active)}
                />
              </SiteToggle>
            </div>
            <details className="mt-3 rounded-xl border border-line p-3">
              <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
                <Users className="size-4" /> Who can punch here
              </summary>
              <ActionForm action={siteStaffAction} reset={false} className="mt-3 grid gap-3">
                <input type="hidden" name="officeId" value={s.id} />
                <p className="text-[13px] text-muted">
                  People based here ({homeHere.length}) can always punch here. Tick others who also work at
                  this site.
                </p>
                <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                  {people
                    .filter((p) => p.officeId !== s.id)
                    .map((p) => (
                      <label key={p.id} className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          name="employeeIds"
                          value={p.id}
                          defaultChecked={p.sites.some((x) => x.officeId === s.id)}
                        />
                        {p.name} <span className="text-xs text-muted">{p.code}</span>
                        {p.fieldStaff ? <span className="text-xs text-brand">field</span> : null}
                      </label>
                    ))}
                </div>
                <div>
                  <Submit>Save assignments</Submit>
                </div>
              </ActionForm>
            </details>
          </Card>
        );
      })}
      <Card
        title="Add a work site"
        sub={`New sites start with a ${defaultRadiusM} m radius (change the default in Settings).`}
      >
        <SiteToggle label="Add a site">
          <SiteEditor defaultRadiusM={defaultRadiusM} others={rows.filter((r) => r.active)} />
        </SiteToggle>
      </Card>
    </Stack>
  );
}
