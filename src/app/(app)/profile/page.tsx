import Link from 'next/link';
import { requireUser } from '@/server/current-user';
import { db } from '@/server/db';
import { faceStatus, FACE_CONSENT_VERSION } from '@/server/services/face';
import { getSetting } from '@/server/settings';
import { fmtDate, fmtDateTime, fromDbDate } from '@/lib/dates';
import { Card, Facts, PageHead, Stack, Two } from '@/components/ui';
import { FaceEnrol } from '@/components/face/face-enrol';
import { ActionForm, Submit } from '@/components/forms';
import { CardDetailsForm } from '@/components/card-details-form';
import { trackingConsentAction } from '@/server/actions/profile';

export const metadata = { title: 'My profile' };

const MODE = { OFFICE: 'Office-based', HYBRID: 'Hybrid', REMOTE: 'Remote or field' } as const;

export default async function Profile() {
  const user = await requireUser();
  const [e, face, punch, tracking] = await Promise.all([
    db.employee.findUniqueOrThrow({ where: { id: user.id }, include: { manager: true, office: true } }),
    faceStatus(user.id),
    getSetting('punch'),
    db.consentRecord.findFirst({ where: { employeeId: user.id, kind: 'TRACKING', withdrawnAt: null } }),
  ]);
  return (
    <Stack>
      <PageHead title="My profile" lead="Ask HR to change any of these details." />
      <Two>
        <Card title="Details">
          <Facts
            items={[
              [
                'Employee ID',
                <span key="c" className="font-mono">
                  {e.code}
                </span>,
              ],
              ['Name', e.name],
              ['Email', e.email],
              ['Phone', e.phone ?? '—'],
              ['Department', e.dept],
              ['Designation', e.title],
              ['Manager', e.manager?.name ?? '—'],
              ['Joined', fmtDate(fromDbDate(e.joinedOn))],
              ['Work mode', MODE[e.workMode]],
              ['Office', e.office?.name ?? '—'],
              ['Roles', user.roleNames.join(', ')],
            ]}
          />
        </Card>
        <Card title="Face ID for Smart Punch">
          {!punch.face ? (
            <p className="text-muted">Smart Punch is turned off for the company.</p>
          ) : face ? (
            <div className="grid gap-3">
              <p>
                Set up with {face.sampleCount} angles on {fmtDateTime(face.consentAt)}. Consent version{' '}
                <span className="font-mono text-[13px]">{face.consentVersion}</span>.
              </p>
              <FaceEnrol consentVersion={FACE_CONSENT_VERSION} enrolled />
            </div>
          ) : (
            <FaceEnrol consentVersion={FACE_CONSENT_VERSION} enrolled={false} />
          )}
        </Card>
      </Two>
      {e.fieldStaff ? (
        <Card title="Live location (field staff)">
          <div className="grid gap-3">
            <p className="max-w-[70ch] text-muted">
              While you are punched in and the app is open, your phone shares its location every few minutes.
              It never runs when you are checked out.{' '}
              {tracking
                ? `You agreed on ${fmtDateTime(tracking.givenAt)}.`
                : 'You have not agreed, so nothing is shared.'}
            </p>
            <ActionForm action={trackingConsentAction} reset={false} className="flex items-center gap-3">
              <input type="hidden" name="give" value={tracking ? 'no' : 'yes'} />
              <Submit>{tracking ? 'Stop sharing my location' : 'Agree to share while on duty'}</Submit>
            </ActionForm>
          </div>
        </Card>
      ) : null}
      <Card title="ID card" sub="Your photo and details printed on your company ID card">
        <CardDetailsForm
          employeeId={e.id}
          photoVersion={e.photoKey ? e.photoKey.slice(-12, -4) : null}
          bloodGroup={e.bloodGroup}
          emergencyPhone={e.emergencyPhone}
        />
      </Card>
      <Card title="Your data">
        <div className="flex flex-wrap items-center gap-3">
          <p className="max-w-[70ch] text-muted">
            Download everything the HRMS holds about you: profile, punches with locations, attendance, leave,
            corrections, claims and consent records.
          </p>
          <a className="btn btn-ghost" href="/api/me/export">
            Download my data (JSON)
          </a>
          <Link href="/account/password">Change password</Link>
          <Link href="/privacy">Privacy notice</Link>
        </div>
      </Card>
    </Stack>
  );
}
