'use server';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireUserOrThrow } from '../current-user';
import { act, formObject, type ActionState } from '../action';
import { expenseInput } from '../expense-form';
import { setSetting, getSetting } from '../settings';
import { writeAudit } from '../services/audit';
import { db } from '../db';
import { requirePermission } from '../rbac';
import { UserError } from '../errors';
import {
  addTripItem,
  createTrip,
  deleteTrip,
  removeTripItem,
  submitTrip,
  upsertCategory,
} from '../services/expenses';
import { isISODate } from '@/lib/dates';
import { parseRupeesToPaise } from '@/lib/money';

const date = z.string().refine(isISODate, 'Enter a valid date.');

export async function createTripAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let id = '';
  const res = await act(async () => {
    const v = z
      .object({
        title: z.string().trim().min(3, 'Name the trip, e.g. "Mumbai client visit".').max(100),
        purpose: z.string().trim().min(3, 'Say what the trip was for.').max(500),
        from: date,
        to: date,
      })
      .parse(formObject(fd));
    id = (await createTrip(await requireUserOrThrow(), v)).id;
    return 'Trip started.';
  });
  if (res?.ok) redirect(`/my/expenses/trips/${id}`);
  return res;
}

export async function addTripItemAction(_: ActionState, fd: FormData) {
  return act(async () => {
    const c = await addTripItem(
      await requireUserOrThrow(),
      z.string().parse(fd.get('reportId')),
      expenseInput(fd),
    );
    return `Added ${c.code}.`;
  });
}

export async function removeTripItemAction(_: ActionState, fd: FormData) {
  return act(async () => {
    await removeTripItem(await requireUserOrThrow(), z.string().parse(fd.get('id')));
    return 'Removed.';
  });
}

export async function submitTripAction(_: ActionState, fd: FormData) {
  return act(async () => {
    const r = await submitTrip(await requireUserOrThrow(), z.string().parse(fd.get('id')));
    return `${r.code} sent for approval${r.needsSecond ? ' (it will also need a second approval)' : ''}.`;
  });
}

export async function deleteTripAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const res = await act(async () => {
    await deleteTrip(await requireUserOrThrow(), z.string().parse(fd.get('id')));
    return 'Trip deleted.';
  });
  if (res?.ok) redirect('/my/expenses');
  return res;
}

const rupees = (label: string) =>
  z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (!v) return null;
      const p = parseRupeesToPaise(v);
      if (p === null) {
        ctx.addIssue({ code: 'custom', message: `${label}: enter rupees, e.g. 500.` });
        return z.NEVER;
      }
      return p;
    });

export async function categoryAction(_: ActionState, fd: FormData) {
  return act(async () => {
    const v = z
      .object({
        code: z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[A-Z0-9]{2,10}$/, 'Code: 2–10 letters or digits.'),
        name: z.string().trim().min(2).max(60),
        kind: z.enum(['AMOUNT', 'DISTANCE']),
        rate: rupees('Rate per km'),
        maxClaim: rupees('Per-claim limit'),
        maxMonth: rupees('Monthly limit'),
        receiptAbove: rupees('Receipt needed above'),
        sortOrder: z.coerce.number().int().min(0).max(999).default(0),
      })
      .parse(formObject(fd));
    await upsertCategory(await requireUserOrThrow(), {
      code: v.code,
      name: v.name,
      kind: v.kind,
      ratePerKmPaise: v.kind === 'DISTANCE' ? v.rate : null,
      maxPerClaimPaise: v.maxClaim,
      maxPerMonthPaise: v.maxMonth,
      receiptAbovePaise:
        fd.get('receiptMode') === 'always' ? 0 : fd.get('receiptMode') === 'never' ? null : v.receiptAbove,
      hardLimit: fd.get('hardLimit') === 'on',
      active: fd.get('active') === 'on',
      sortOrder: v.sortOrder,
    });
    return 'Category saved.';
  });
}

export async function expenseSettingsAction(_: ActionState, fd: FormData) {
  return act(async () => {
    const user = await requireUserOrThrow();
    requirePermission(user, 'expense.policy');
    const raw = String(fd.get('secondAbove') ?? '').trim();
    const paise = raw ? parseRupeesToPaise(raw) : null;
    if (raw && paise === null) throw new UserError('Enter rupees, e.g. 10000.');
    const before = await getSetting('expenses');
    await db.$transaction(async (tx) => {
      await setSetting('expenses', { secondApprovalAbovePaise: paise }, tx);
      await writeAudit(tx, user, 'settings.expenses', 'Setting', 'expenses', {
        before,
        after: { secondApprovalAbovePaise: paise },
      });
    });
    return 'Approval rule saved.';
  });
}
