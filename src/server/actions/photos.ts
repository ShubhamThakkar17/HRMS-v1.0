'use server';
import { z } from 'zod';
import { requireUserOrThrow } from '../current-user';
import { act, type ActionState } from '../action';
import { setPhoto } from '../services/id-cards';
import { db } from '../db';
import { writeAudit } from '../services/audit';
import { ForbiddenError } from '../errors';

export async function photoAction(_: ActionState, fd: FormData) {
  return act(async () => {
    const user = await requireUserOrThrow();
    const id = z
      .string()
      .min(1)
      .parse(fd.get('id') || user.id);
    const f = fd.get('photo');
    await setPhoto(user, id, f instanceof File ? f : null);
    return 'Photo saved.';
  });
}

/** Card details: blood group and emergency contact (self, or HR). */
export async function cardDetailsAction(_: ActionState, fd: FormData) {
  return act(async () => {
    const user = await requireUserOrThrow();
    const v = z
      .object({
        id: z.string().min(1),
        bloodGroup: z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^(A|B|AB|O)[+-]$|^$/, 'Blood group like O+ or AB-.'),
        emergencyPhone: z
          .string()
          .trim()
          .regex(/^[+0-9 ()-]{0,20}$/, 'Enter a phone number.'),
      })
      .parse({
        id: fd.get('id') || user.id,
        bloodGroup: fd.get('bloodGroup') ?? '',
        emergencyPhone: fd.get('emergencyPhone') ?? '',
      });
    if (v.id !== user.id && !user.permissions.has('emp.edit') && !user.permissions.has('assets.manage'))
      throw new ForbiddenError();
    await db.$transaction(async (tx) => {
      await tx.employee.update({
        where: { id: v.id },
        data: { bloodGroup: v.bloodGroup || null, emergencyPhone: v.emergencyPhone || null },
      });
      await writeAudit(tx, user, 'employee.card-details', 'Employee', v.id, { self: v.id === user.id });
    });
    return 'Saved.';
  });
}
