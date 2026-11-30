'use server';
import { z } from 'zod';
import { requireUserOrThrow } from '../current-user';
import { act, formObject, type ActionState } from '../action';
import { setSiteStaff, upsertSite } from '../services/sites';

export async function siteAction(_: ActionState, fd: FormData) {
  return act(async () => {
    const v = z
      .object({
        id: z.string().optional(),
        code: z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[A-Z0-9-]{2,10}$/, 'Code: 2–10 letters, digits or dashes.'),
        name: z.string().trim().min(2, 'Name the site.').max(80),
        kind: z.enum(['HEAD_OFFICE', 'BRANCH', 'PLANT', 'CLIENT']),
        address: z.string().trim().max(200).optional(),
        lat: z.coerce.number().min(-90).max(90),
        lng: z.coerce.number().min(-180).max(180),
        radiusM: z.coerce.number().int().min(25, 'Radius at least 25 m.').max(5000, 'Radius at most 5 km.'),
      })
      .parse(formObject(fd));
    await upsertSite(await requireUserOrThrow(), {
      ...v,
      id: v.id || undefined,
      address: v.address || null,
      faceEnabled: fd.get('faceEnabled') === 'on',
      active: fd.get('active') === 'on',
    });
    return v.id ? 'Site saved.' : 'Site added.';
  });
}

export async function siteStaffAction(_: ActionState, fd: FormData) {
  return act(async () => {
    const officeId = z.string().min(1).parse(fd.get('officeId'));
    await setSiteStaff(
      await requireUserOrThrow(),
      officeId,
      fd.getAll('employeeIds').map(String).filter(Boolean),
    );
    return 'Assignments saved.';
  });
}
