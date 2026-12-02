/*
 * One-off data migrations that run after `prisma migrate deploy` on every build (idempotent).
 * Each step is recorded in the Setting table ("dataMigrations") and never runs twice.
 * Run with: tsx --conditions=react-server scripts/data-migrations.ts
 */
import { createPrismaClient } from '../src/server/prisma-client';
import { DEFAULT_ROLES } from '../src/lib/permissions';
import { COMPANY_PEOPLE, COMPANY_PEOPLE_JOINED } from '../src/lib/company-people';
import { rebuildDay } from '../src/lib/attendance-rules';
import { businessDate, fromDbDate, toDbDate } from '../src/lib/dates';
import type { PunchMethod } from '@prisma/client';

const db = createPrismaClient();
const KEY = 'dataMigrations';

async function done(): Promise<string[]> {
  const row = await db.setting.findUnique({ where: { key: KEY } });
  return Array.isArray(row?.value) ? (row!.value as string[]) : [];
}
async function mark(id: string) {
  const list = [...new Set([...(await done()), id])];
  await db.setting.upsert({
    where: { key: KEY },
    create: { key: KEY, value: list },
    update: { value: list },
  });
}
async function audit(action: string, detail: Record<string, unknown>) {
  await db.auditLog.create({
    data: { role: 'system', action, entity: 'System', entityId: null, detail: detail as object },
  });
}

/** Give built-in roles the listed permissions they hold by default (custom role edits are kept). */
async function addDefaultPermissions(keys: string[]) {
  const added: Record<string, string[]> = {};
  for (const role of await db.role.findMany()) {
    const want = (DEFAULT_ROLES[role.name] ?? []).filter((p) => keys.includes(p));
    const missing = want.filter((p) => !role.permissions.includes(p));
    if (!missing.length) continue;
    await db.role.update({
      where: { id: role.id },
      data: { permissions: [...role.permissions, ...missing] },
    });
    added[role.name] = missing;
  }
  return { added };
}

const steps: { id: string; run: () => Promise<Record<string, unknown>> }[] = [
  {
    // New v3 permissions go to the built-in roles that hold them by default.
    id: 'v3-role-permissions',
    run: () => addDefaultPermissions(['sites.manage', 'tracking.view', 'attendance.policy']),
  },
  {
    // v4: second expense approval, expense policy, assets.
    id: 'v4-role-permissions',
    run: () => addDefaultPermissions(['expense.approve2', 'expense.policy', 'assets.manage']),
  },
  {
    // Web check-in is retired (no location or IP check). Its punches are deleted and the days rebuilt.
    id: 'v3-delete-web-punches',
    async run() {
      const web = await db.punch.findMany({
        where: { method: 'WEB' },
        select: { employeeId: true, businessDate: true },
      });
      const keys = [...new Set(web.map((p) => `${p.employeeId}|${fromDbDate(p.businessDate)}`))];
      const { count } = await db.punch.deleteMany({ where: { method: 'WEB' } });
      const policy = (await db.shiftPolicy.findFirst({ where: { isDefault: true } })) ?? undefined;
      const today = businessDate();
      for (const k of keys) {
        const [employeeId, date] = k.split('|') as [string, string];
        const emp = await db.employee.findUnique({
          where: { id: employeeId },
          select: { shiftPolicyId: true },
        });
        const pol =
          (emp?.shiftPolicyId && (await db.shiftPolicy.findUnique({ where: { id: emp.shiftPolicyId } }))) ||
          policy;
        if (!pol) continue;
        const punches = await db.punch.findMany({ where: { employeeId, businessDate: toDbDate(date) } });
        const day = await db.attendanceDay.findUnique({
          where: { employeeId_businessDate: { employeeId, businessDate: toDbDate(date) } },
        });
        const r = rebuildDay(punches, {
          date,
          policy: pol,
          isHoliday: day?.status === 'HOLIDAY',
          onLeave: day?.status === 'LEAVE',
          closed: date < today,
        });
        const {
          status,
          firstIn,
          lastOut,
          hours,
          officeId,
          remote,
          flagged,
          late,
          lateMin,
          earlyLeave,
          earlyMin,
          missingPunch,
          shortfall,
        } = r;
        await db.attendanceDay.upsert({
          where: { employeeId_businessDate: { employeeId, businessDate: toDbDate(date) } },
          create: {
            employeeId,
            businessDate: toDbDate(date),
            status,
            firstIn,
            lastOut,
            hours,
            officeId,
            remote,
            flagged,
            late,
            lateMin,
            earlyLeave,
            earlyMin,
            missingPunch,
            shortfall,
            inMethod: r.inMethod as PunchMethod | null,
            outMethod: r.outMethod as PunchMethod | null,
            finalised: date < today,
          },
          update: {
            status,
            firstIn,
            lastOut,
            hours,
            officeId,
            remote,
            flagged,
            late,
            lateMin,
            earlyLeave,
            earlyMin,
            missingPunch,
            shortfall,
            inMethod: r.inMethod as PunchMethod | null,
            outMethod: r.outMethod as PunchMethod | null,
          },
        });
      }
      return { deleted: count, daysRebuilt: keys.length };
    },
  },
  {
    // The new face engine uses different templates: old ones cannot match, so people set up Face ID again.
    id: 'v3-reset-old-face-templates',
    async run() {
      const old = await db.faceTemplate.findMany({
        where: { consentVersion: { startsWith: 'face-v1' } },
        select: { employeeId: true },
      });
      const now = new Date();
      await db.consentRecord.updateMany({
        where: { employeeId: { in: old.map((o) => o.employeeId) }, kind: 'FACE', withdrawnAt: null },
        data: { withdrawnAt: now },
      });
      const { count } = await db.faceTemplate.deleteMany({
        where: { consentVersion: { startsWith: 'face-v1' } },
      });
      return { deleted: count };
    },
  },
  {
    // Old punch settings (web/geo switches, distance threshold) become the v3 shape.
    id: 'v3-punch-settings',
    async run() {
      const row = await db.setting.findUnique({ where: { key: 'punch' } });
      const old = (row?.value ?? {}) as { face?: boolean; kiosk?: boolean };
      const value = {
        face: old.face ?? true,
        kiosk: old.kiosk ?? true,
        faceMinSimilarity: 0.55,
        fallbackAccuracyM: 50,
        kioskStepS: 60,
        challenges: ['BLINK', 'TURN', 'SMILE'],
        challengeTimeoutS: 5,
      };
      await db.setting.upsert({
        where: { key: 'punch' },
        create: { key: 'punch', value },
        update: { value },
      });
      return { before: row?.value ?? null, after: value };
    },
  },
  {
    // A starting penalty rule on the default policy: every 3 late arrivals = half a day of casual leave.
    id: 'v3-default-late-rule',
    async run() {
      const def = await db.shiftPolicy.findFirst({ where: { isDefault: true }, include: { rules: true } });
      const cl = await db.leaveType.findUnique({ where: { code: 'CL' } });
      if (!def || def.rules.length) return { skipped: true };
      await db.shiftPolicy.update({ where: { id: def.id }, data: { graceMin: Math.max(def.graceMin, 15) } });
      await db.penaltyRule.create({
        data: {
          policyId: def.id,
          trigger: 'LATE',
          threshold: 3,
          deductDays: 0.5,
          leaveTypeCode: cl ? 'CL' : null,
        },
      });
      return { policy: def.name, leaveType: cl ? 'CL' : 'loss of pay' };
    },
  },
  {
    // Add the Silver Touch Green colleagues the company asked for (skips anyone whose email already exists).
    id: 'v4-company-people',
    async run() {
      const office = await db.office.findFirst({ where: { code: 'HO' } });
      const roles = new Map((await db.role.findMany()).map((r) => [r.name, r.id]));
      const added: string[] = [];
      for (const p of COMPANY_PEOPLE) {
        if (await db.employee.findFirst({ where: { OR: [{ email: p.email }, { code: p.code }] } })) continue;
        await db.employee.create({
          data: {
            code: p.code,
            name: p.name,
            email: p.email,
            dept: p.dept,
            title: p.title,
            joinedOn: toDbDate(COMPANY_PEOPLE_JOINED),
            workMode: 'OFFICE',
            officeId: office?.id ?? null,
            entityId: 'ent_stg',
            roles: { create: p.roles.filter((n) => roles.has(n)).map((n) => ({ roleId: roles.get(n)! })) },
          },
        });
        added.push(p.code);
      }
      return { added };
    },
  },
];

async function main() {
  // A brand-new database has no tables yet only if migrations failed; nothing to do then.
  const applied = await done();
  for (const s of steps) {
    if (applied.includes(s.id)) continue;
    const detail = await s.run();
    await audit(`data-migration.${s.id}`, detail);
    await mark(s.id);
    console.log(`[data-migrations] ${s.id}:`, JSON.stringify(detail));
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
