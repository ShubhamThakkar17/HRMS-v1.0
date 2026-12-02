import 'server-only';
import type { AssetCondition, AssetRequestKind } from '@prisma/client';
import { db, type Tx } from '../db';
import { writeAudit } from './audit';
import { nextCode } from './codes';
import { notifyLater } from './notify';
import { requirePermission, type CurrentUser } from '../rbac';
import { ForbiddenError, NotFoundError, UserError } from '../errors';
import { toDbDate, type ISODate } from '@/lib/dates';
import { ASSET_CATEGORIES, assetTagPrefix } from '@/lib/assets';

async function nextTag(tx: Tx, category: string) {
  const prefix = assetTagPrefix(category);
  const rows = await tx.asset.findMany({
    where: { tag: { startsWith: `${prefix}-` } },
    select: { tag: true },
  });
  const max = rows.reduce((m, r) => Math.max(m, Number(r.tag.slice(prefix.length + 1)) || 0), 0);
  return `${prefix}-${String(max + 1).padStart(4, '0')}`;
}

export interface AssetInput {
  name: string;
  category: string;
  serial: string | null;
  purchasedOn: ISODate | null;
  costPaise: number | null;
  condition: AssetCondition;
  notes: string | null;
}

export async function createAsset(user: CurrentUser, input: AssetInput) {
  requirePermission(user, 'assets.manage');
  if (!ASSET_CATEGORIES.includes(input.category)) throw new UserError('Choose a category.');
  return db.$transaction(async (tx) => {
    const tag = await nextTag(tx, input.category);
    const a = await tx.asset.create({
      data: {
        tag,
        name: input.name.trim(),
        category: input.category,
        serial: input.serial,
        purchasedOn: input.purchasedOn ? toDbDate(input.purchasedOn) : null,
        costPaise: input.costPaise != null ? BigInt(input.costPaise) : null,
        condition: input.condition,
        notes: input.notes,
      },
    });
    await writeAudit(tx, user, 'asset.create', 'Asset', a.id, { tag, ...input });
    return a;
  });
}

/** Hand an asset to someone. They acknowledge it from My assets. */
export async function assignAsset(
  user: CurrentUser,
  assetId: string,
  employeeId: string,
  note: string | null,
) {
  requirePermission(user, 'assets.manage');
  const out = await db.$transaction(async (tx) => {
    const a = await tx.asset.findUnique({ where: { id: assetId } });
    if (!a) throw new NotFoundError('Asset');
    if (a.status !== 'IN_STOCK') throw new UserError(`${a.tag} is not in stock.`);
    const e = await tx.employee.findUnique({ where: { id: employeeId } });
    if (!e || e.status !== 'ACTIVE') throw new UserError('Choose an active person.');
    const asg = await tx.assetAssignment.create({
      data: {
        assetId,
        employeeId,
        assignedById: user.id,
        conditionOut: a.condition,
        ackNote: null,
        returnNote: note,
      },
    });
    await tx.asset.update({ where: { id: assetId }, data: { status: 'ASSIGNED' } });
    await writeAudit(tx, user, 'asset.assign', 'Asset', assetId, {
      tag: a.tag,
      to: e.code,
      condition: a.condition,
    });
    return { a, e, asg };
  });
  notifyLater([
    {
      to: out.e.email,
      subject: `${out.a.name} (${out.a.tag}) has been assigned to you`,
      text: `Please check it and acknowledge it under My assets.`,
      link: '/my/assets',
    },
  ]);
  return out.asg;
}

/** The holder confirms they received the asset in the stated condition (or notes what is wrong). */
export async function acknowledgeAsset(user: CurrentUser, assignmentId: string, note: string) {
  return db.$transaction(async (tx) => {
    const asg = await tx.assetAssignment.findUnique({
      where: { id: assignmentId },
      include: { asset: true },
    });
    if (!asg || asg.employeeId !== user.id || asg.returnedAt) throw new NotFoundError('Asset');
    if (asg.acknowledgedAt) throw new UserError('Already acknowledged.');
    await tx.assetAssignment.update({
      where: { id: assignmentId },
      data: { acknowledgedAt: new Date(), ackNote: note.trim() || null },
    });
    await writeAudit(tx, user, 'asset.acknowledge', 'Asset', asg.assetId, { tag: asg.asset.tag, note });
  });
}

/** Take an asset back, recording its condition. Damaged goes to repair; lost is retired. */
export async function returnAsset(
  user: CurrentUser,
  assignmentId: string,
  condition: AssetCondition,
  note: string | null,
) {
  requirePermission(user, 'assets.manage');
  return db.$transaction(async (tx) => {
    const asg = await tx.assetAssignment.findUnique({
      where: { id: assignmentId },
      include: { asset: true, employee: true },
    });
    if (!asg || asg.returnedAt) throw new NotFoundError('Assignment');
    await tx.assetAssignment.update({
      where: { id: assignmentId },
      data: { returnedAt: new Date(), conditionIn: condition, returnNote: note },
    });
    const status = condition === 'LOST' ? 'RETIRED' : condition === 'DAMAGED' ? 'IN_REPAIR' : 'IN_STOCK';
    await tx.asset.update({ where: { id: asg.assetId }, data: { status, condition } });
    await writeAudit(tx, user, 'asset.return', 'Asset', asg.assetId, {
      tag: asg.asset.tag,
      from: asg.employee.code,
      conditionOut: asg.conditionOut,
      conditionIn: condition,
      note,
    });
  });
}

export async function setAssetStatus(
  user: CurrentUser,
  assetId: string,
  status: 'IN_STOCK' | 'IN_REPAIR' | 'RETIRED',
  condition?: AssetCondition,
) {
  requirePermission(user, 'assets.manage');
  return db.$transaction(async (tx) => {
    const a = await tx.asset.findUnique({ where: { id: assetId } });
    if (!a) throw new NotFoundError('Asset');
    if (a.status === 'ASSIGNED') throw new UserError('Take the asset back first.');
    await tx.asset.update({ where: { id: assetId }, data: { status, ...(condition ? { condition } : {}) } });
    await writeAudit(tx, user, 'asset.status', 'Asset', assetId, {
      tag: a.tag,
      before: a.status,
      after: status,
      condition,
    });
  });
}

// ---------- Requests (new, replacement, repair, ID card) ----------

export async function requestAsset(
  user: CurrentUser,
  input: { kind: AssetRequestKind; category: string; assetId: string | null; reason: string },
) {
  if (input.kind !== 'ID_CARD' && !ASSET_CATEGORIES.includes(input.category))
    throw new UserError('Choose a category.');
  if (['REPLACEMENT', 'REPAIR'].includes(input.kind)) {
    const held = input.assetId
      ? await db.assetAssignment.findFirst({
          where: { assetId: input.assetId, employeeId: user.id, returnedAt: null },
        })
      : null;
    if (!held) throw new UserError('Choose the asset you hold that needs replacing or repair.');
  }
  return db.$transaction(async (tx) => {
    const open = await tx.assetRequest.findFirst({
      where: {
        employeeId: user.id,
        kind: input.kind,
        category: input.category,
        status: { in: ['PENDING', 'APPROVED'] },
      },
    });
    if (open) throw new UserError(`You already have an open request (${open.code}).`);
    const code = await nextCode(tx, 'assetRequest');
    const r = await tx.assetRequest.create({
      data: {
        code,
        employeeId: user.id,
        kind: input.kind,
        category: input.kind === 'ID_CARD' ? 'ID card' : input.category,
        assetId: input.assetId,
        reason: input.reason.trim(),
      },
    });
    await writeAudit(tx, user, 'asset.request', 'AssetRequest', r.id, {
      code,
      kind: input.kind,
      category: r.category,
    });
    return r;
  });
}

export async function cancelAssetRequest(user: CurrentUser, id: string) {
  return db.$transaction(async (tx) => {
    const r = await tx.assetRequest.findUnique({ where: { id } });
    if (!r || r.employeeId !== user.id) throw new NotFoundError('Request');
    if (r.status !== 'PENDING') throw new UserError('Only pending requests can be cancelled.');
    await tx.assetRequest.update({ where: { id }, data: { status: 'CANCELLED' } });
    await writeAudit(tx, user, 'asset.request.cancel', 'AssetRequest', id, { code: r.code });
  });
}

/** HR (assets.manage) approves or rejects an asset or ID card request. */
export async function decideAssetRequest(user: CurrentUser, id: string, approve: boolean, comment: string) {
  requirePermission(user, 'assets.manage');
  const out = await db.$transaction(async (tx) => {
    const r = await tx.assetRequest.findUnique({ where: { id }, include: { employee: true } });
    if (!r) throw new NotFoundError('Request');
    if (r.employeeId === user.id) throw new ForbiddenError('You cannot decide your own request.');
    if (r.status !== 'PENDING') throw new UserError('This request has already been decided.');
    if (!approve && comment.trim().length < 3) throw new UserError('Please give a reason for rejecting.');
    const updated = await tx.assetRequest.update({
      where: { id },
      data: {
        status: approve ? 'APPROVED' : 'REJECTED',
        deciderId: user.id,
        decidedAt: new Date(),
        comment: comment.trim() || null,
      },
    });
    if (approve && r.kind === 'REPAIR' && r.assetId)
      await tx.assetRequest.update({
        where: { id },
        data: { comment: comment.trim() || 'Approved for repair' },
      });
    await writeAudit(
      tx,
      user,
      approve ? 'asset.request.approve' : 'asset.request.reject',
      'AssetRequest',
      id,
      { code: r.code, comment },
    );
    return { r, updated };
  });
  notifyLater([
    {
      to: out.r.employee.email,
      subject: `Your request ${out.r.code} was ${approve ? 'approved' : 'rejected'}`,
      text: `${out.r.category}: ${approve ? 'approved' : 'rejected'} by ${user.name}.${comment ? `\nComment: ${comment}` : ''}`,
      link: '/my/assets',
    },
  ]);
  return out.updated;
}

/**
 * Close an approved request: hand over a stock asset (or, for an ID card, issue a new card asset);
 * a replacement takes the old asset back as damaged; a repair just completes.
 */
export async function fulfilAssetRequest(user: CurrentUser, id: string, assetId: string | null) {
  requirePermission(user, 'assets.manage');
  const r = await db.assetRequest.findUnique({ where: { id }, include: { employee: true } });
  if (!r) throw new NotFoundError('Request');
  if (r.status !== 'APPROVED') throw new UserError('Approve the request first.');
  let given = assetId;
  if (r.kind === 'ID_CARD') {
    // Retire any card they still hold, then issue a fresh one.
    const old = await db.assetAssignment.findMany({
      where: { employeeId: r.employeeId, returnedAt: null, asset: { category: 'ID card' } },
    });
    for (const o of old) await returnAsset(user, o.id, 'LOST', 'Replaced by a new ID card');
    const card = await createAsset(user, {
      name: `ID card, ${r.employee.name}`,
      category: 'ID card',
      serial: r.employee.code,
      purchasedOn: null,
      costPaise: null,
      condition: 'NEW',
      notes: `Issued for ${r.code}`,
    });
    given = card.id;
  }
  if (r.kind === 'REPLACEMENT' && r.assetId) {
    const old = await db.assetAssignment.findFirst({
      where: { assetId: r.assetId, employeeId: r.employeeId, returnedAt: null },
    });
    if (old) await returnAsset(user, old.id, 'DAMAGED', `Replaced under ${r.code}`);
  }
  if (r.kind !== 'REPAIR') {
    if (!given) throw new UserError('Choose the asset to hand over.');
    await assignAsset(user, given, r.employeeId, `For ${r.code}`);
  }
  await db.$transaction(async (tx) => {
    await tx.assetRequest.update({
      where: { id },
      data: { status: 'FULFILLED', assetId: given ?? r.assetId },
    });
    await writeAudit(tx, user, 'asset.request.fulfil', 'AssetRequest', id, { code: r.code, assetId: given });
  });
}
