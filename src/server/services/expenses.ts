import 'server-only';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { db, type Tx } from '../db';
import { writeAudit } from './audit';
import { nextCode } from './codes';
import { notifyLater } from './notify';
import { getSetting } from '../settings';
import { MAX_RECEIPT_BYTES, RECEIPT_TYPES, putObject, sniffType } from './storage';
import { canDecide, requirePermission, type CurrentUser } from '../rbac';
import { ForbiddenError, NotFoundError, UserError } from '../errors';
import { businessDate, fromDbDate, monthRange, toDbDate, type ISODate } from '@/lib/dates';
import { formatINR } from '@/lib/money';
import { approvalSteps, checkPolicy, claimAmount, type CategoryPolicy } from '@/lib/expense-policy';

// ---------- Categories and policy ----------

export async function expenseCategories(
  includeInactive = false,
): Promise<(CategoryPolicy & { active: boolean; sortOrder: number })[]> {
  return db.expenseCategory.findMany({
    where: includeInactive ? {} : { active: true },
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
  });
}

async function categoryFor(tx: Tx, codeOrName: string) {
  const c = await tx.expenseCategory.findFirst({
    where: { OR: [{ code: codeOrName }, { name: codeOrName }], active: true },
  });
  if (!c) throw new UserError('Choose a category.');
  return c;
}

/** Already claimed this calendar month in a category (pending, approved, paid, and unsent trip items). */
async function monthSoFar(tx: Tx, employeeId: string, category: string, date: ISODate, excludeId?: string) {
  const { from, to } = monthRange(date.slice(0, 7));
  const r = await tx.expenseClaim.aggregate({
    where: {
      employeeId,
      category,
      date: { gte: toDbDate(from), lte: toDbDate(to) },
      status: { in: ['DRAFT', 'PENDING', 'APPROVED', 'REIMBURSED'] },
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    _sum: { amountPaise: true },
  });
  return Number(r._sum.amountPaise ?? 0n);
}

async function saveReceipt(user: CurrentUser, file: File | null | undefined) {
  if (!file || file.size === 0) return null;
  if (file.size > MAX_RECEIPT_BYTES) throw new UserError('Receipts must be 10 MB or smaller.');
  const buf = Buffer.from(await file.arrayBuffer());
  const type = sniffType(buf);
  if (!type || !RECEIPT_TYPES[type])
    throw new UserError('Receipts must be an image (JPG, PNG, WebP, HEIC) or a PDF.');
  const key = `${user.id}/${randomUUID()}.${RECEIPT_TYPES[type]}`;
  await putObject(key, buf, type);
  return { key, name: file.name.slice(0, 120), type };
}

export interface ExpenseInput {
  date: ISODate;
  /** Category code (or name). */
  category: string;
  amountPaise?: number | null;
  km?: number | null;
  note: string;
  receipt?: File | null;
}

/** Validate one expense against its category's policy; returns what to store. */
async function prepareItem(
  tx: Tx,
  user: CurrentUser,
  input: ExpenseInput,
  hasReceipt: boolean,
  excludeId?: string,
) {
  if (input.date > businessDate()) throw new UserError('The expense date cannot be in the future.');
  const cat = await categoryFor(tx, input.category);
  if (cat.kind === 'DISTANCE' && !(input.km && input.km > 0 && input.km <= 5000))
    throw new UserError('Enter the distance in km.');
  const amountPaise = claimAmount(cat, { amountPaise: input.amountPaise, km: input.km });
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) throw new UserError('Enter an amount above zero.');
  if (amountPaise > 100_000_000) throw new UserError('That amount is too large for a claim.');
  const soFar = await monthSoFar(tx, user.id, cat.name, input.date, excludeId);
  const policy = checkPolicy(cat, amountPaise, hasReceipt, soFar, (p) => formatINR(p));
  if (policy.block) throw new UserError(policy.block);
  return { cat, amountPaise, flags: policy.flags, km: cat.kind === 'DISTANCE' ? input.km! : null };
}

// ---------- Single claims ----------

export async function submitExpense(user: CurrentUser, input: ExpenseInput) {
  const receipt = await saveReceipt(user, input.receipt);
  const { secondApprovalAbovePaise } = await getSetting('expenses');
  const claim = await db.$transaction(async (tx) => {
    const it = await prepareItem(tx, user, input, !!receipt);
    const code = await nextCode(tx, 'expense');
    const c = await tx.expenseClaim.create({
      data: {
        code,
        employeeId: user.id,
        date: toDbDate(input.date),
        category: it.cat.name,
        amountPaise: BigInt(it.amountPaise),
        distanceKm: it.km,
        policyFlags: it.flags,
        needsSecond: approvalSteps(it.amountPaise, secondApprovalAbovePaise) === 2,
        note: input.note.trim(),
        receiptKey: receipt?.key ?? null,
        receiptName: receipt?.name ?? null,
        receiptType: receipt?.type ?? null,
      },
    });
    await writeAudit(tx, user, 'expense.submit', 'ExpenseClaim', c.id, {
      code,
      category: it.cat.name,
      amountPaise: it.amountPaise,
      km: it.km,
      flags: it.flags,
      date: input.date,
    });
    return c;
  });
  await notifyManager(
    user,
    `Expense claim from ${user.name}`,
    `${user.name} claimed ${formatINR(claim.amountPaise)} for ${claim.category}: ${claim.note}`,
  );
  return claim;
}

async function notifyManager(user: CurrentUser, subject: string, text: string) {
  const manager = user.managerId ? await db.employee.findUnique({ where: { id: user.managerId } }) : null;
  if (manager) notifyLater([{ to: manager.email, subject, text, link: '/approvals' }]);
}

/**
 * Approval chain: step 1 is the manager (or leave.approve_all); claims over the threshold then need a
 * second approver (expense.approve2) before Finance can reimburse. Nobody approves their own claim, and the
 * same person cannot give both approvals.
 */
function assertCanApprove(
  user: CurrentUser,
  item: { stage: number; employee: { id: string; managerId: string | null }; approverId: string | null },
) {
  if (item.employee.id === user.id) throw new ForbiddenError('You cannot approve your own claim.');
  if (item.stage === 1) {
    if (!canDecide(user, item.employee)) throw new ForbiddenError('approve.team');
  } else {
    requirePermission(user, 'expense.approve2');
    if (item.approverId === user.id)
      throw new ForbiddenError('A second approval must come from someone else.');
  }
}

export async function decideExpense(user: CurrentUser, id: string, approve: boolean, comment: string) {
  const out = await db.$transaction(async (tx) => {
    const c = await tx.expenseClaim.findUnique({ where: { id }, include: { employee: true } });
    if (!c) throw new NotFoundError('Claim');
    if (c.reportId) throw new UserError('This expense is part of a trip; decide the trip instead.');
    if (c.status !== 'PENDING') throw new UserError('This claim has already been decided.');
    assertCanApprove(user, c);
    if (!approve && comment.trim().length < 3) throw new UserError('Please give a reason for rejecting.');
    const toSecond = approve && c.stage === 1 && c.needsSecond;
    const data: Prisma.ExpenseClaimUpdateInput = !approve
      ? {
          status: 'REJECTED',
          comment: comment.trim(),
          decidedAt: new Date(),
          ...(c.stage === 1
            ? { approver: { connect: { id: user.id } } }
            : { secondApprover: { connect: { id: user.id } } }),
        }
      : toSecond
        ? { stage: 2, approver: { connect: { id: user.id } }, comment: comment.trim() || null }
        : {
            status: 'APPROVED',
            decidedAt: new Date(),
            comment: comment.trim() || c.comment,
            ...(c.stage === 1
              ? { approver: { connect: { id: user.id } } }
              : { secondApprover: { connect: { id: user.id } } }),
          };
    const updated = await tx.expenseClaim.update({ where: { id }, data });
    await writeAudit(
      tx,
      user,
      approve ? (toSecond ? 'expense.approve1' : 'expense.approve') : 'expense.reject',
      'ExpenseClaim',
      id,
      {
        code: c.code,
        stage: c.stage,
        comment,
        before: { status: c.status, stage: c.stage },
        after: { status: updated.status, stage: updated.stage },
      },
    );
    return { c, updated, toSecond };
  });
  notifyLater([
    {
      to: out.c.employee.email,
      subject: `Your expense claim ${out.c.code} was ${approve ? (out.toSecond ? 'approved by your manager' : 'approved') : 'rejected'}`,
      text: `${user.name} ${approve ? 'approved' : 'rejected'} your claim of ${formatINR(out.c.amountPaise)}.${out.toSecond ? ' It now needs a second approval.' : ''}${comment ? `\nComment: ${comment}` : ''}`,
      link: '/my/expenses',
    },
  ]);
  return out.updated;
}

/** Finance marks an approved claim as reimbursed (expense.pay). */
export async function reimburseExpense(user: CurrentUser, id: string) {
  requirePermission(user, 'expense.pay');
  const out = await db.$transaction(async (tx) => {
    const c = await tx.expenseClaim.findUnique({ where: { id }, include: { employee: true } });
    if (!c) throw new NotFoundError('Claim');
    if (c.reportId) throw new UserError('This expense is part of a trip; reimburse the trip.');
    if (c.status !== 'APPROVED') throw new UserError('Only approved claims can be reimbursed.');
    if (c.employeeId === user.id) throw new UserError('You cannot reimburse your own claim.');
    const updated = await tx.expenseClaim.update({
      where: { id },
      data: { status: 'REIMBURSED', paidById: user.id, paidAt: new Date() },
    });
    await writeAudit(tx, user, 'expense.reimburse', 'ExpenseClaim', id, {
      code: c.code,
      amountPaise: c.amountPaise,
      before: { status: 'APPROVED' },
      after: { status: 'REIMBURSED' },
    });
    return { c, updated };
  });
  notifyLater([
    {
      to: out.c.employee.email,
      subject: `Expense claim ${out.c.code} reimbursed`,
      text: `Finance reimbursed ${formatINR(out.c.amountPaise)} for your ${out.c.category} claim.`,
      link: '/my/expenses',
    },
  ]);
  return out.updated;
}

// ---------- Trips (expense reports) ----------

export async function createTrip(
  user: CurrentUser,
  input: { title: string; purpose: string; from: ISODate; to: ISODate },
) {
  if (input.to < input.from) throw new UserError('The trip ends before it starts.');
  if (input.from > businessDate()) throw new UserError('Add the trip once it has started.');
  return db.$transaction(async (tx) => {
    const code = await nextCode(tx, 'trip');
    const r = await tx.expenseReport.create({
      data: {
        code,
        employeeId: user.id,
        title: input.title.trim(),
        purpose: input.purpose.trim(),
        from: toDbDate(input.from),
        to: toDbDate(input.to),
      },
    });
    await writeAudit(tx, user, 'trip.create', 'ExpenseReport', r.id, { code, ...input });
    return r;
  });
}

async function ownDraft(tx: Tx, user: CurrentUser, reportId: string) {
  const r = await tx.expenseReport.findUnique({ where: { id: reportId } });
  if (!r || r.employeeId !== user.id) throw new NotFoundError('Trip');
  if (r.status !== 'DRAFT')
    throw new UserError('This trip has been sent for approval and cannot be changed.');
  return r;
}

export async function addTripItem(user: CurrentUser, reportId: string, input: ExpenseInput) {
  const receipt = await saveReceipt(user, input.receipt);
  return db.$transaction(async (tx) => {
    const r = await ownDraft(tx, user, reportId);
    if (input.date < fromDbDate(r.from) || input.date > fromDbDate(r.to))
      throw new UserError(
        `The date must fall within the trip (${fromDbDate(r.from)} to ${fromDbDate(r.to)}).`,
      );
    const it = await prepareItem(tx, user, input, !!receipt);
    const code = await nextCode(tx, 'expense');
    const c = await tx.expenseClaim.create({
      data: {
        code,
        employeeId: user.id,
        reportId,
        status: 'DRAFT',
        date: toDbDate(input.date),
        category: it.cat.name,
        amountPaise: BigInt(it.amountPaise),
        distanceKm: it.km,
        policyFlags: it.flags,
        note: input.note.trim(),
        receiptKey: receipt?.key ?? null,
        receiptName: receipt?.name ?? null,
        receiptType: receipt?.type ?? null,
      },
    });
    await tx.expenseReport.update({
      where: { id: reportId },
      data: { totalPaise: { increment: c.amountPaise } },
    });
    await writeAudit(tx, user, 'trip.item.add', 'ExpenseReport', reportId, {
      code,
      category: it.cat.name,
      amountPaise: it.amountPaise,
    });
    return c;
  });
}

export async function removeTripItem(user: CurrentUser, itemId: string) {
  return db.$transaction(async (tx) => {
    const c = await tx.expenseClaim.findUnique({ where: { id: itemId } });
    if (!c || !c.reportId || c.employeeId !== user.id) throw new NotFoundError('Expense');
    await ownDraft(tx, user, c.reportId);
    await tx.expenseClaim.delete({ where: { id: itemId } });
    await tx.expenseReport.update({
      where: { id: c.reportId },
      data: { totalPaise: { decrement: c.amountPaise } },
    });
    await writeAudit(tx, user, 'trip.item.remove', 'ExpenseReport', c.reportId, { code: c.code });
  });
}

export async function deleteTrip(user: CurrentUser, reportId: string) {
  await db.$transaction(async (tx) => {
    const r = await ownDraft(tx, user, reportId);
    await tx.expenseReport.delete({ where: { id: reportId } });
    await writeAudit(tx, user, 'trip.delete', 'ExpenseReport', reportId, { code: r.code });
  });
}

export async function submitTrip(user: CurrentUser, reportId: string) {
  const { secondApprovalAbovePaise } = await getSetting('expenses');
  const r = await db.$transaction(async (tx) => {
    const r = await ownDraft(tx, user, reportId);
    const items = await tx.expenseClaim.findMany({ where: { reportId } });
    if (!items.length) throw new UserError('Add at least one expense to the trip first.');
    const total = items.reduce((s, i) => s + i.amountPaise, 0n);
    await tx.expenseClaim.updateMany({ where: { reportId }, data: { status: 'PENDING' } });
    const updated = await tx.expenseReport.update({
      where: { id: reportId },
      data: {
        status: 'PENDING',
        totalPaise: total,
        needsSecond: approvalSteps(Number(total), secondApprovalAbovePaise) === 2,
        submittedAt: new Date(),
      },
    });
    await writeAudit(tx, user, 'trip.submit', 'ExpenseReport', reportId, {
      code: r.code,
      items: items.length,
      totalPaise: total,
    });
    return updated;
  });
  await notifyManager(
    user,
    `Trip expenses from ${user.name}`,
    `${user.name} sent ${r.title} (${formatINR(r.totalPaise)}) for approval.`,
  );
  return r;
}

export async function decideTrip(user: CurrentUser, reportId: string, approve: boolean, comment: string) {
  const out = await db.$transaction(async (tx) => {
    const r = await tx.expenseReport.findUnique({ where: { id: reportId }, include: { employee: true } });
    if (!r) throw new NotFoundError('Trip');
    if (r.status !== 'PENDING') throw new UserError('This trip has already been decided.');
    assertCanApprove(user, r);
    if (!approve && comment.trim().length < 3) throw new UserError('Please give a reason for rejecting.');
    const toSecond = approve && r.stage === 1 && r.needsSecond;
    const who = r.stage === 1 ? { approverId: user.id } : { secondApproverId: user.id };
    const status = !approve ? 'REJECTED' : toSecond ? 'PENDING' : 'APPROVED';
    const updated = await tx.expenseReport.update({
      where: { id: reportId },
      data: {
        ...who,
        status,
        stage: toSecond ? 2 : r.stage,
        comment: comment.trim() || r.comment,
        decidedAt: status === 'PENDING' ? null : new Date(),
      },
    });
    if (status !== 'PENDING')
      await tx.expenseClaim.updateMany({
        where: { reportId },
        data: { status, decidedAt: new Date(), ...who },
      });
    await writeAudit(
      tx,
      user,
      approve ? (toSecond ? 'trip.approve1' : 'trip.approve') : 'trip.reject',
      'ExpenseReport',
      reportId,
      {
        code: r.code,
        stage: r.stage,
        comment,
        totalPaise: r.totalPaise,
      },
    );
    return { r, updated, toSecond };
  });
  notifyLater([
    {
      to: out.r.employee.email,
      subject: `Your trip ${out.r.code} was ${approve ? (out.toSecond ? 'approved by your manager' : 'approved') : 'rejected'}`,
      text: `${user.name} ${approve ? 'approved' : 'rejected'} ${out.r.title} (${formatINR(out.r.totalPaise)}).${comment ? `\nComment: ${comment}` : ''}`,
      link: '/my/expenses',
    },
  ]);
  return out.updated;
}

export async function reimburseTrip(user: CurrentUser, reportId: string) {
  requirePermission(user, 'expense.pay');
  return db.$transaction(async (tx) => {
    const r = await tx.expenseReport.findUnique({ where: { id: reportId } });
    if (!r) throw new NotFoundError('Trip');
    if (r.status !== 'APPROVED') throw new UserError('Only approved trips can be reimbursed.');
    if (r.employeeId === user.id) throw new UserError('You cannot reimburse your own trip.');
    const now = new Date();
    await tx.expenseClaim.updateMany({
      where: { reportId },
      data: { status: 'REIMBURSED', paidById: user.id, paidAt: now },
    });
    const updated = await tx.expenseReport.update({
      where: { id: reportId },
      data: { status: 'REIMBURSED', paidById: user.id, paidAt: now },
    });
    await writeAudit(tx, user, 'trip.reimburse', 'ExpenseReport', reportId, {
      code: r.code,
      totalPaise: r.totalPaise,
    });
    return updated;
  });
}

// ---------- Policy administration ----------

export async function upsertCategory(
  user: CurrentUser,
  input: {
    code: string;
    name: string;
    kind: 'AMOUNT' | 'DISTANCE';
    ratePerKmPaise: number | null;
    maxPerClaimPaise: number | null;
    maxPerMonthPaise: number | null;
    receiptAbovePaise: number | null;
    hardLimit: boolean;
    active: boolean;
    sortOrder: number;
  },
) {
  requirePermission(user, 'expense.policy');
  if (input.kind === 'DISTANCE' && !input.ratePerKmPaise)
    throw new UserError('Set a rate per km for distance claims.');
  return db.$transaction(async (tx) => {
    const before = await tx.expenseCategory.findUnique({ where: { code: input.code } });
    const clash = await tx.expenseCategory.findUnique({ where: { name: input.name } });
    if (clash && clash.code !== input.code) throw new UserError('Another category has that name.');
    const c = await tx.expenseCategory.upsert({ where: { code: input.code }, create: input, update: input });
    await writeAudit(
      tx,
      user,
      before ? 'expense.category.update' : 'expense.category.create',
      'ExpenseCategory',
      c.code,
      { before, after: c },
    );
    return c;
  });
}

// ---------- Receipts ----------

/** Receipts are viewable by the claimant, their manager, second approvers, Finance and admins. */
export async function assertCanViewReceipt(user: CurrentUser, claimId: string) {
  const c = await db.expenseClaim.findUnique({ where: { id: claimId }, include: { employee: true } });
  if (!c || !c.receiptKey) throw new NotFoundError('Receipt');
  const ok =
    c.employeeId === user.id ||
    c.employee.managerId === user.id ||
    user.permissions.has('expense.pay') ||
    user.permissions.has('expense.approve2') ||
    user.permissions.has('leave.approve_all');
  if (!ok) throw new ForbiddenError();
  return c;
}
