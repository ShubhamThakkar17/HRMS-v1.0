'use server';
import { z } from 'zod';
import { requireUserOrThrow } from '../current-user';
import { act, formObject, type ActionState } from '../action';
import { applyPenalties, deletePolicy, deleteRule, upsertPolicy, upsertRule } from '../services/policies';

const hhmm = z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:mm.');

export async function policyAction(_: ActionState, fd: FormData) {
  return act(async () => {
    const v = z
      .object({
        id: z.string().optional(),
        name: z.string().trim().min(2, 'Name the policy.').max(60),
        start: hhmm,
        end: hhmm,
        graceMin: z.coerce.number().int().min(0).max(120),
        earlyGraceMin: z.coerce.number().int().min(0).max(120),
        fullDayHours: z.coerce.number().min(1).max(16),
        halfDayHours: z.coerce.number().min(0.5).max(12),
      })
      .parse(formObject(fd));
    const weeklyOff = fd
      .getAll('weeklyOff')
      .map(Number)
      .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
    await upsertPolicy(await requireUserOrThrow(), {
      ...v,
      id: v.id || undefined,
      weeklyOff,
      isDefault: fd.get('isDefault') === 'on',
    });
    return v.id ? 'Policy saved. This month’s attendance was recalculated.' : 'Policy added.';
  });
}

export async function deletePolicyAction(_: ActionState, fd: FormData) {
  return act(async () => {
    await deletePolicy(await requireUserOrThrow(), z.string().parse(fd.get('id')));
    return 'Policy deleted.';
  });
}

export async function ruleAction(_: ActionState, fd: FormData) {
  return act(async () => {
    const v = z
      .object({
        id: z.string().optional(),
        policyId: z.string().min(1),
        trigger: z.enum(['LATE', 'EARLY_LEAVE', 'MISSING_PUNCH', 'SHORTFALL', 'ABSENT']),
        threshold: z.coerce.number().int().min(1).max(31),
        deductDays: z.coerce.number().min(0.25).max(5),
        leaveTypeCode: z.string().optional(),
      })
      .parse(formObject(fd));
    await upsertRule(await requireUserOrThrow(), {
      ...v,
      id: v.id || undefined,
      leaveTypeCode: v.leaveTypeCode || null,
      active: fd.get('active') !== 'off',
    });
    return 'Rule saved.';
  });
}

export async function deleteRuleAction(_: ActionState, fd: FormData) {
  return act(async () => {
    await deleteRule(await requireUserOrThrow(), z.string().parse(fd.get('id')));
    return 'Rule deleted.';
  });
}

export async function applyPenaltiesAction(_: ActionState, fd: FormData) {
  return act(async () => {
    const ym = z
      .string()
      .regex(/^\d{4}-\d{2}$/)
      .parse(fd.get('month'));
    const r = await applyPenalties(await requireUserOrThrow(), ym);
    return r.people
      ? `Penalties applied: ${r.totalDays} days across ${r.people} people.`
      : 'No penalties this month.';
  });
}
