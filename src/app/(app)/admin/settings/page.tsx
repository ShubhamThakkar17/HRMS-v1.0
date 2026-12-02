import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Building2, ClipboardList, Fingerprint, Navigation, ShieldCheck } from 'lucide-react';
import { requireUser } from '@/server/current-user';
import { CHALLENGES, getSetting } from '@/server/settings';
import { punchSettingsAction } from '@/server/actions/company';
import { ActionForm, Submit } from '@/components/forms';
import { Card, PageHead, Stack } from '@/components/ui';
import { CHALLENGE_PROMPT } from '@/lib/face';

export const metadata = { title: 'Settings' };

function Num({
  name,
  label,
  value,
  min,
  max,
  step = 1,
  help,
}: {
  name: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  help?: string;
}) {
  return (
    <label className="field">
      {label}
      <input type="number" name={name} min={min} max={max} step={step} defaultValue={value} required />
      {help ? <span className="text-xs font-normal text-muted">{help}</span> : null}
    </label>
  );
}

export default async function Settings() {
  const user = await requireUser();
  if (!user.permissions.has('settings.manage')) redirect('/');
  const [punch, tracking, sites, retention, leave] = await Promise.all([
    getSetting('punch'),
    getSetting('tracking'),
    getSetting('sites'),
    getSetting('retention'),
    getSetting('leave'),
  ]);
  return (
    <Stack>
      <PageHead title="Settings" lead="Punch methods, Face ID, live tracking and data retention." />
      <div className="grid gap-3 sm:grid-cols-2">
        <Link href="/admin/sites" className="card flex items-center gap-3 !p-4 hover:border-brand/40">
          <Building2 className="size-5 text-brand" />
          <span>
            <b>Work sites</b>
            <span className="block text-[13px] text-muted">
              Head office, plants, geofences and who works where
            </span>
          </span>
        </Link>
        <Link href="/hr/policies" className="card flex items-center gap-3 !p-4 hover:border-brand/40">
          <ClipboardList className="size-5 text-brand" />
          <span>
            <b>Attendance policies</b>
            <span className="block text-[13px] text-muted">
              Shift timings, grace, late marks and penalties
            </span>
          </span>
        </Link>
      </div>
      <ActionForm action={punchSettingsAction} reset={false} className="grid gap-5">
        <Card title="Smart Punch" icon={<Fingerprint />} sub="Face match with GPS in one step">
          <div className="grid gap-4">
            <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" name="face" defaultChecked={punch.face} /> Smart Punch (face + GPS)
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="kiosk" defaultChecked={punch.kiosk} /> Office code / QR fallback
              </label>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Num
                name="faceMinSimilarity"
                label="Face match needed (0.30–0.95)"
                value={punch.faceMinSimilarity}
                min={0.3}
                max={0.95}
                step={0.01}
                help="Higher is stricter. Default 0.55."
              />
              <Num
                name="fallbackAccuracyM"
                label="Offer office code when GPS is worse than (m)"
                value={punch.fallbackAccuracyM}
                min={10}
                max={150}
                help="Default 50 m. Field staff are not affected."
              />
              <Num
                name="kioskStepS"
                label="Office code changes every (s)"
                value={punch.kioskStepS}
                min={30}
                max={300}
              />
              <Num
                name="challengeTimeoutS"
                label="Time for the liveness challenge (s)"
                value={punch.challengeTimeoutS}
                min={3}
                max={20}
              />
            </div>
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-semibold">
                Liveness challenges (one is picked at random)
              </legend>
              <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
                {CHALLENGES.map((c) => (
                  <label key={c} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      name="challenges"
                      value={c}
                      defaultChecked={punch.challenges.includes(c)}
                    />
                    {CHALLENGE_PROMPT[c]}
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
        </Card>
        <Card
          title="Live tracking (field staff)"
          icon={<Navigation />}
          sub="Only while punched in, and only after consent"
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <Num
              name="intervalMin"
              label="Share location every (minutes)"
              value={tracking.intervalMin}
              min={1}
              max={60}
            />
            <Num
              name="stopMinutes"
              label="Count a stop after (minutes)"
              value={tracking.stopMinutes}
              min={5}
              max={120}
            />
            <Num
              name="retentionDays"
              label="Delete route history after (days)"
              value={tracking.retentionDays}
              min={7}
              max={365}
            />
          </div>
        </Card>
        <Card title="Sites and privacy" icon={<ShieldCheck />}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Num
              name="defaultRadiusM"
              label="Default site radius (m)"
              value={sites.defaultRadiusM}
              min={25}
              max={5000}
            />
            <Num
              name="coordsDays"
              label="Delete precise punch coordinates after (days)"
              value={retention.coordsDays}
              min={7}
              max={3650}
            />
            <Num
              name="backdateDays"
              label="Leave can start up to (days back)"
              value={leave.backdateDays}
              min={0}
              max={90}
              help="0 turns backdated leave off."
            />
          </div>
        </Card>
        <div>
          <Submit>Save settings</Submit>
        </div>
      </ActionForm>
    </Stack>
  );
}
