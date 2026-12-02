'use server';
import { z } from 'zod';
import { requireUserOrThrow } from '../current-user';
import { act, formObject, type ActionState } from '../action';
import {
  acknowledgeAsset,
  assignAsset,
  cancelAssetRequest,
  createAsset,
  fulfilAssetRequest,
  requestAsset,
  returnAsset,
  setAssetStatus,
} from '../services/assets';
import { isISODate } from '@/lib/dates';
import { parseRupeesToPaise } from '@/lib/money';

const condition = z.enum(['NEW', 'GOOD', 'FAIR', 'DAMAGED', 'LOST']);

export async function createAssetAction(_: ActionState, fd: FormData) {
  return act(async () => {
    const v = z
      .object({
        name: z.string().trim().min(2, 'Name the asset, e.g. "Dell Latitude 5440".').max(100),
        category: z.string().min(1),
        serial: z.string().trim().max(80).optional(),
        purchasedOn: z.string().optional(),
        cost: z.string().optional(),
        condition,
        notes: z.string().trim().max(300).optional(),
      })
      .parse(formObject(fd));
    const cost = v.cost ? parseRupeesToPaise(v.cost) : null;
    const a = await createAsset(await requireUserOrThrow(), {
      name: v.name,
      category: v.category,
      serial: v.serial || null,
      purchasedOn: v.purchasedOn && isISODate(v.purchasedOn) ? v.purchasedOn : null,
      costPaise: cost,
      condition: v.condition,
      notes: v.notes || null,
    });
    return `Added ${a.tag}.`;
  });
}

export async function assignAssetAction(_: ActionState, fd: FormData) {
  return act(async () => {
    const v = z
      .object({
        assetId: z.string().min(1),
        employeeId: z.string().min(1, 'Choose a person.'),
        note: z.string().max(300).optional(),
      })
      .parse(formObject(fd));
    await assignAsset(await requireUserOrThrow(), v.assetId, v.employeeId, v.note || null);
    return 'Assigned. They will be asked to acknowledge it.';
  });
}

export async function returnAssetAction(_: ActionState, fd: FormData) {
  return act(async () => {
    const v = z
      .object({ id: z.string().min(1), condition, note: z.string().max(300).optional() })
      .parse(formObject(fd));
    await returnAsset(await requireUserOrThrow(), v.id, v.condition, v.note || null);
    return 'Returned.';
  });
}

export async function assetStatusAction(_: ActionState, fd: FormData) {
  return act(async () => {
    const v = z
      .object({
        id: z.string().min(1),
        status: z.enum(['IN_STOCK', 'IN_REPAIR', 'RETIRED']),
        condition: condition.optional(),
      })
      .parse(formObject(fd));
    await setAssetStatus(await requireUserOrThrow(), v.id, v.status, v.condition);
    return 'Updated.';
  });
}

export async function acknowledgeAssetAction(_: ActionState, fd: FormData) {
  return act(async () => {
    await acknowledgeAsset(
      await requireUserOrThrow(),
      z.string().parse(fd.get('id')),
      String(fd.get('note') ?? ''),
    );
    return 'Thanks, acknowledged.';
  });
}

export async function requestAssetAction(_: ActionState, fd: FormData) {
  return act(async () => {
    const v = z
      .object({
        kind: z.enum(['NEW', 'REPLACEMENT', 'REPAIR', 'ID_CARD']),
        category: z.string().optional(),
        assetId: z.string().optional(),
        reason: z.string().trim().min(3, 'Say why you need it.').max(500),
      })
      .parse(formObject(fd));
    const r = await requestAsset(await requireUserOrThrow(), {
      kind: v.kind,
      category: v.category || 'Other',
      assetId: v.assetId || null,
      reason: v.reason,
    });
    return `Request ${r.code} sent to HR.`;
  });
}

export async function cancelAssetRequestAction(_: ActionState, fd: FormData) {
  return act(async () => {
    await cancelAssetRequest(await requireUserOrThrow(), z.string().parse(fd.get('id')));
    return 'Cancelled.';
  });
}

export async function fulfilAssetRequestAction(_: ActionState, fd: FormData) {
  return act(async () => {
    const v = z.object({ id: z.string().min(1), assetId: z.string().optional() }).parse(formObject(fd));
    await fulfilAssetRequest(await requireUserOrThrow(), v.id, v.assetId || null);
    return 'Done. The person will be asked to acknowledge it.';
  });
}
