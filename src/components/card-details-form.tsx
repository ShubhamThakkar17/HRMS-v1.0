'use client';
import { ActionForm, Submit } from './forms';
import { cardDetailsAction, photoAction } from '@/server/actions/photos';

/** Photo and card details for the ID card (used on My profile and by HR). */
export function CardDetailsForm({
  employeeId,
  photoVersion,
  bloodGroup,
  emergencyPhone,
}: {
  employeeId: string;
  /** Changes when a new photo is uploaded (cache buster); null when there is none. */
  photoVersion: string | null;
  bloodGroup: string | null;
  emergencyPhone: string | null;
}) {
  return (
    <div className="grid gap-4 md:grid-cols-[auto_1fr]">
      <div className="grid justify-items-center gap-2">
        {photoVersion ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`/api/photos/${employeeId}?v=${photoVersion}`}
            alt="ID card photo"
            className="h-32 w-26 rounded-xl object-cover"
          />
        ) : (
          <div className="grid h-32 w-26 place-items-center rounded-xl bg-soft text-xs text-muted">
            No photo
          </div>
        )}
      </div>
      <div className="grid gap-3">
        <ActionForm action={photoAction} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="id" value={employeeId} />
          <label className="field">
            ID card photo (JPG, PNG or WebP, up to 3 MB; plain background, face the camera)
            <input type="file" name="photo" accept="image/jpeg,image/png,image/webp" required />
          </label>
          <Submit className="btn btn-sm">Upload</Submit>
        </ActionForm>
        <ActionForm action={cardDetailsAction} reset={false} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="id" value={employeeId} />
          <label className="field w-28">
            Blood group
            <input name="bloodGroup" defaultValue={bloodGroup ?? ''} placeholder="O+" maxLength={3} />
          </label>
          <label className="field">
            Emergency contact
            <input
              name="emergencyPhone"
              defaultValue={emergencyPhone ?? ''}
              placeholder="+91 98250 12345"
              maxLength={20}
            />
          </label>
          <Submit className="btn btn-sm btn-ghost">Save</Submit>
        </ActionForm>
      </div>
    </div>
  );
}
