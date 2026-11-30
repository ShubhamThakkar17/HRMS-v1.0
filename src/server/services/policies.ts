import 'server-only';
import type { PenaltyTrigger } from '@prisma/client';
import { db } from '../db';
import { writeAudit } from './audit';
import { rebuildAttendanceDay, attendanceForMany } from './attendance';
import { ensureBalances, pendingDays } from './leave';
import { requirePermission, type CurrentUser } from '../rbac';
import { NotFoundError, UserError } from '../errors';
import { businessDate, eachDay, isHHMM, minutesOf, monthRange, toDbDate, fromDbDate } from '@/lib/dates';
import { allocatePenalties, summariseMonth, type MonthSummary, type RuleLike } from '@/lib/penalties';

export interface PolicyInput {
  id?: string;
  name: string;
  start: string;
  end: string;
  graceMin: number;
  earlyGraceMin: number;
  fullDayHours: number;
  halfDayHours: number;
  weeklyOff: number[];
  isDefault: boolean;
}

export async function listPolicies() {
  return db.shiftPolicy.findMany({
    orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    include: { rules: { orderBy: { trigger: 'asc' } }, _count: { select: { employees: true } } },
  });
}

/** Rebuild this month's days (up to today) for everyone a policy applies to, so flags follow the new rules. */
async function rebuildMonthFor(policyId: string, isDefault: boolean) {
  const today = businessDate();
  const { from } = monthRange(today.slice(0, 7));
  const emps = await db.employee.findMany({
    where: {
      status: 'ACTIVE',
      OR: [{ shiftPolicyId: policyId }, ...(isDefault ? [{ shiftPolicyId: null }] : [])],
    },
    select: { id: true },
  });
  for (const e of emps)
    for (const d of eachDay(from, today))
      await db.$transaction((tx) => rebuildAttendanceDay(tx, e.id, d, { finalise: d < today }));
}

export async function upsertPolicy(user: CurrentUser, input: PolicyInput) {
  requirePermission(user, 'attendance.policy');
  if (![input.start, input.end].every(isHHMM)) throw new UserError('Times must be HH:mm.');
  if (minutesOf(input.end) <= minutesOf(input.start))
    throw new UserError('The shift must end after it starts.');
  if (input.halfDayHours > input.fullDayHours)
    throw new UserError('Half-day hours cannot be more than full-day hours.');
  if (input.weeklyOff.some((d) => d < 0 || d > 6)) throw new UserError('Choose valid weekly offs.');
  const p = await db.$transaction(async (tx) => {
    const { id, ...data } = input;
    const clash = await tx.shiftPolicy.findUnique({ where: { name: data.name } });
    if (clash && clash.id !== id) throw new UserError('Another policy has that name.');
    const before = id ? await tx.shiftPolicy.findUnique({ where: { id } }) : null;
    if (id && !before) throw new NotFoundError('Policy');
    if (before?.isDefault && !data.isDefault) throw new UserError('Make another policy the default first.');
    if (data.isDefault)
      await tx.shiftPolicy.updateMany({
        where: { isDefault: true, NOT: { id } },
        data: { isDefault: false },
      });
    const p = id
      ? await tx.shiftPolicy.update({ where: { id }, data })
      : await tx.shiftPolicy.create({ data });
    await writeAudit(tx, user, id ? 'policy.update' : 'policy.create', 'ShiftPolicy', p.id, {
      before,
      after: p,
    });
    return p;
  });
  await rebuildMonthFor(p.id, p.isDefault);
  return p;
}

export async function deletePolicy(user: CurrentUser, id: string) {
  requirePermission(user, 'attendance.policy');
  await db.$transaction(async (tx) => {
    const p = await tx.shiftPolicy.findUnique({
      where: { id },
      include: { _count: { select: { employees: true } } },
    });
    if (!p) throw new NotFoundError('Policy');
    if (p.isDefault) throw new UserError('The default policy cannot be deleted.');
    if (p._count.employees)
      throw new UserError(`${p._count.employees} people use this policy. Move them first.`);
    await tx.shiftPolicy.delete({ where: { id } });
    await writeAudit(tx, user, 'policy.delete', 'ShiftPolicy', id, { name: p.name });
  });
}

export async function upsertRule(
  user: CurrentUser,
  input: {
    id?: string;
    policyId: string;
    trigger: PenaltyTrigger;
    threshold: number;
    deductDays: number;
    leaveTypeCode: string | null;
    active: boolean;
  },
) {
  requirePermission(user, 'attendance.policy');
  if (input.leaveTypeCode && !(await db.leaveType.findUnique({ where: { code: input.leaveTypeCode } })))
    throw new UserError('Choose a valid leave type.');
  return db.$transaction(async (tx) => {
    const { id, ...data } = input;
    const before = id ? await tx.penaltyRule.findUnique({ where: { id } }) : null;
    if (id && !before) throw new NotFoundError('Rule');
    const r = id
      ? await tx.penaltyRule.update({ where: { id }, data })
      : await tx.penaltyRule.create({ data });
    await writeAudit(tx, user, id ? 'penalty.rule.update' : 'penalty.rule.create', 'PenaltyRule', r.id, {
      before,
      after: r,
    });
    return r;
  });
}

export async function deleteRule(user: CurrentUser, id: string) {
  requirePermission(user, 'attendance.policy');
  await db.$transaction(async (tx) => {
    const r = await tx.penaltyRule.findUnique({ where: { id }, include: { penalties: true } });
    if (!r) throw new NotFoundError('Rule');
    // Give back any leave this rule took.
    for (const p of r.penalties)
      await restoreLeave(tx, p.employeeId, p.month, p.leaveTypeCode, p.fromLeaveDays);
    await tx.penaltyRule.delete({ where: { id } });
    await writeAudit(tx, user, 'penalty.rule.delete', 'PenaltyRule', id, {
      trigger: r.trigger,
      policyId: r.policyId,
    });
  });
}

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];

async function restoreLeave(tx: Tx, employeeId: string, month: string, code: string | null, days: number) {
  if (!code || !days) return;
  await tx.leaveBalance.updateMany({
    where: { employeeId, leaveTypeCode: code, year: Number(month.slice(0, 4)) },
    data: { used: { decrement: days } },
  });
}

export interface SummaryRow extends MonthSummary {
  employee: { id: string; code: string; name: string; dept: string };
  policy: string;
  penaltyDays: number;
  fromLeaveDays: number;
  lopDays: number;
}

/** Monthly attendance summary per person: days, late marks, early leaving, missing punches, shortage, penalties. */
export async function monthSummary(ym: string, employeeIds?: string[]): Promise<SummaryRow[]> {
  const { from, to } = monthRange(ym);
  const emps = await db.employee.findMany({
    where: {
      status: 'ACTIVE',
      joinedOn: { lte: toDbDate(to) },
      ...(employeeIds ? { id: { in: employeeIds } } : {}),
    },
    orderBy: { code: 'asc' },
    select: {
      id: true,
      code: true,
      name: true,
      dept: true,
      joinedOn: true,
      officeId: true,
      shiftPolicyId: true,
    },
  });
  const ids = emps.map((e) => e.id);
  const [days, flags, policies, penalties] = await Promise.all([
    attendanceForMany(emps, from, to),
    db.attendanceDay.findMany({
      where: { employeeId: { in: ids }, businessDate: { gte: toDbDate(from), lte: toDbDate(to) } },
      select: {
        employeeId: true,
        businessDate: true,
        late: true,
        earlyLeave: true,
        missingPunch: true,
        shortfall: true,
      },
    }),
    db.shiftPolicy.findMany({ select: { id: true, name: true, isDefault: true } }),
    db.attendancePenalty.findMany({ where: { month: ym, employeeId: { in: ids } } }),
  ]);
  const flagBy = new Map(flags.map((f) => [`${f.employeeId}|${fromDbDate(f.businessDate)}`, f]));
  const def = policies.find((p) => p.isDefault);
  return emps.map((e) => {
    const s = summariseMonth(
      (days.get(e.id) ?? []).map((d) => {
        const f = flagBy.get(`${e.id}|${d.date}`);
        return {
          status: d.status,
          hours: d.hours,
          late: f?.late,
          earlyLeave: f?.earlyLeave,
          missingPunch: f?.missingPunch,
          shortfall: f?.shortfall,
        };
      }),
    );
    const mine = penalties.filter((p) => p.employeeId === e.id);
    return {
      ...s,
      employee: { id: e.id, code: e.code, name: e.name, dept: e.dept },
      policy: policies.find((p) => p.id === e.shiftPolicyId)?.name ?? def?.name ?? 'Default',
      penaltyDays: mine.reduce((a, p) => a + p.days, 0),
      fromLeaveDays: mine.reduce((a, p) => a + p.fromLeaveDays, 0),
      lopDays: mine.reduce((a, p) => a + p.lopDays, 0),
    };
  });
}

/**
 * Work out penalties for a month and store them. Idempotent: running it again replaces the month's
 * penalties, giving back leave taken last time before taking it again.
 */
export async function applyPenalties(user: CurrentUser | null, ym: string) {
  if (user) requirePermission(user, 'attendance.policy');
  if (ym > businessDate().slice(0, 7)) throw new UserError('That month has not started yet.');
  const summary = await monthSummary(ym);
  const policies = await db.shiftPolicy.findMany({ include: { rules: { where: { active: true } } } });
  const def = policies.find((p) => p.isDefault);
  const emps = await db.employee.findMany({
    where: { id: { in: summary.map((s) => s.employee.id) } },
    select: { id: true, shiftPolicyId: true },
  });
  const year = Number(ym.slice(0, 4));
  let totalDays = 0;
  let people = 0;
  for (const row of summary) {
    const e = emps.find((x) => x.id === row.employee.id)!;
    const policy = policies.find((p) => p.id === e.shiftPolicyId) ?? def;
    const rules: RuleLike[] = (policy?.rules ?? []).map((r) => ({
      id: r.id,
      trigger: r.trigger,
      threshold: r.threshold,
      deductDays: r.deductDays,
      leaveTypeCode: r.leaveTypeCode,
    }));
    await db.$transaction(async (tx) => {
      // Undo this month's earlier penalties first.
      const old = await tx.attendancePenalty.findMany({ where: { employeeId: e.id, month: ym } });
      for (const p of old) await restoreLeave(tx, e.id, ym, p.leaveTypeCode, p.fromLeaveDays);
      await tx.attendancePenalty.deleteMany({ where: { employeeId: e.id, month: ym } });
      await ensureBalances(tx, e.id, year);
      const codes = [...new Set(rules.map((r) => r.leaveTypeCode).filter((c): c is string => !!c))];
      const available: Record<string, number> = {};
      for (const code of codes) {
        const b = await tx.leaveBalance.findUnique({
          where: { employeeId_leaveTypeCode_year: { employeeId: e.id, leaveTypeCode: code, year } },
        });
        available[code] = b ? b.opening + b.accrued - b.used - (await pendingDays(tx, e.id, code, year)) : 0;
      }
      const alloc = allocatePenalties(row, rules, available).filter((a) => a.days > 0);
      for (const a of alloc) {
        await tx.attendancePenalty.create({
          data: {
            employeeId: e.id,
            ruleId: a.ruleId,
            month: ym,
            occurrences: a.occurrences,
            days: a.days,
            fromLeaveDays: a.fromLeaveDays,
            lopDays: a.lopDays,
            leaveTypeCode: a.leaveTypeCode,
          },
        });
        if (a.leaveTypeCode && a.fromLeaveDays)
          await tx.leaveBalance.update({
            where: {
              employeeId_leaveTypeCode_year: { employeeId: e.id, leaveTypeCode: a.leaveTypeCode, year },
            },
            data: { used: { increment: a.fromLeaveDays } },
          });
      }
      const days = alloc.reduce((s, a) => s + a.days, 0);
      if (days || old.length) {
        await writeAudit(tx, user, 'penalty.apply', 'Employee', e.id, {
          month: ym,
          before: old.map((p) => ({
            ruleId: p.ruleId,
            days: p.days,
            fromLeave: p.fromLeaveDays,
            lop: p.lopDays,
          })),
          after: alloc.map((a) => ({
            ruleId: a.ruleId,
            days: a.days,
            fromLeave: a.fromLeaveDays,
            lop: a.lopDays,
          })),
        });
      }
      if (days) {
        totalDays += days;
        people++;
      }
    });
  }
  return { people, totalDays };
}
