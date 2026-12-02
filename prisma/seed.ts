/* Loads the same sample company as the prototype. All people and figures are invented. */
import { type PunchMethod, type Prisma } from '@prisma/client';
import { createPrismaClient } from '../src/server/prisma-client';
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import {
  DEFAULT_POLICY,
  rebuildDay,
  type AttendancePolicy,
  type PunchLike,
} from '../src/lib/attendance-rules';
import { allocatePenalties, summariseMonth } from '../src/lib/penalties';
import { addDays, businessDate, eachDay, istInstant, toDbDate, type ISODate } from '../src/lib/dates';
import { haversineM } from '../src/lib/geo';
import { holidaySetFor, countWorkingDays, isWorkingDay } from '../src/lib/leave-rules';
import { DEFAULT_ROLES, ROLE_ORDER } from '../src/lib/permissions';
import { newKioskSecret } from '../src/lib/kiosk';
import { COMPANY_PEOPLE, COMPANY_PEOPLE_JOINED, ENTITIES } from '../src/lib/company-people';

const db = createPrismaClient();

function fnv(str: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hm(m: number) {
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
function encryptForApp(s: string): string {
  const raw = process.env.APP_ENCRYPTION_KEY;
  if (!raw) throw new Error('APP_ENCRYPTION_KEY is not set');
  // Same key rule as src/server/crypto.ts.
  const b = Buffer.from(raw, 'base64');
  const key =
    b.length === 32 && /^[A-Za-z0-9+/]{43}=$/.test(raw)
      ? b
      : createHash('sha256').update(raw, 'utf8').digest();
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(Buffer.from(s)), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}

type Mode = 'OFFICE' | 'HYBRID' | 'REMOTE';
const PEOPLE: [string, string, string, string, string, string, string, Mode, string, string[], number][] = [
  [
    'E001',
    'Meera Shah',
    'meera',
    'Leadership',
    'Director',
    '',
    '2019-04-01',
    'OFFICE',
    'HO',
    ['Director', 'Employee'],
    3600000,
  ],
  [
    'E002',
    'Aditya Parikh',
    'aditya',
    'Technology',
    'IT Administrator',
    'E001',
    '2021-02-15',
    'OFFICE',
    'HO',
    ['Super Admin', 'Employee'],
    1200000,
  ],
  [
    'E003',
    'Priya Desai',
    'priya',
    'HR',
    'HR Manager',
    'E001',
    '2021-04-12',
    'OFFICE',
    'HO',
    ['HR Admin', 'Employee'],
    1500000,
  ],
  [
    'E004',
    'Pooja Bhatt',
    'pooja',
    'HR',
    'HR Executive',
    'E003',
    '2023-07-03',
    'OFFICE',
    'HO',
    ['HR Executive', 'Employee'],
    600000,
  ],
  [
    'E005',
    'Neha Kapoor',
    'neha',
    'Finance',
    'Accounts Manager',
    'E001',
    '2022-09-02',
    'OFFICE',
    'HO',
    ['Finance', 'Employee'],
    1100000,
  ],
  [
    'E006',
    'Rohan Mehta',
    'rohan',
    'Marketing',
    'Team Lead, Marketing',
    'E001',
    '2022-01-10',
    'HYBRID',
    'HO',
    ['Manager', 'Employee'],
    1400000,
  ],
  [
    'E007',
    'Ananya Iyer',
    'ananya',
    'Marketing',
    'Marketing Executive',
    'E006',
    '2024-06-03',
    'OFFICE',
    'HO',
    ['Employee'],
    540000,
  ],
  [
    'E008',
    'Kunal Joshi',
    'kunal',
    'Marketing',
    'Graphic Designer',
    'E006',
    '2023-02-20',
    'OFFICE',
    'HO',
    ['Employee'],
    600000,
  ],
  [
    'E009',
    'Sneha Patel',
    'sneha',
    'Marketing',
    'Copywriter',
    'E006',
    '2023-08-14',
    'HYBRID',
    'HO',
    ['Employee'],
    560000,
  ],
  [
    'E010',
    'Arjun Nair',
    'arjun',
    'Media',
    'Social Media Executive',
    'E006',
    '2024-01-08',
    'HYBRID',
    'HO',
    ['Employee'],
    480000,
  ],
  [
    'E011',
    'Divya Rao',
    'divya',
    'Media',
    'Video Editor',
    'E006',
    '2025-03-17',
    'OFFICE',
    'VDR',
    ['Employee'],
    520000,
  ],
  [
    'E012',
    'Vikram Trivedi',
    'vikram',
    'Operations',
    'Operations Head',
    'E001',
    '2020-07-01',
    'OFFICE',
    'HO',
    ['Manager', 'Employee'],
    1800000,
  ],
  [
    'E013',
    'Manish Solanki',
    'manish',
    'Operations',
    'Operations Executive',
    'E012',
    '2023-11-06',
    'OFFICE',
    'VDR',
    ['Employee'],
    450000,
  ],
  [
    'E014',
    'Harsh Vyas',
    'harsh',
    'Sales',
    'Field Sales Executive',
    'E012',
    '2024-10-14',
    'REMOTE',
    'HO',
    ['Employee'],
    500000,
  ],
];

const HOLIDAYS: [string, string][] = [
  ['2026-01-26', 'Republic Day'],
  ['2026-08-15', 'Independence Day'],
  ['2026-10-02', 'Gandhi Jayanti'],
  ['2026-12-25', 'Christmas'],
  ['2027-01-01', 'New Year’s Day'],
  ['2027-01-14', 'Uttarayan'],
  ['2027-01-26', 'Republic Day'],
];

async function main() {
  const t = businessDate();
  const year = Number(t.slice(0, 4));
  const r = rng(fnv(`silver-touch-${t.slice(0, 7)}`));
  console.log(`Seeding sample company for ${t} (IST)…`);

  // Wipe in dependency order (one transaction, so a failure leaves the old data in place).
  await db.$transaction(
    async (tx) => {
      await tx.auditLog.deleteMany();
      await tx.rateEvent.deleteMany();
      await tx.locationPing.deleteMany();
      await tx.attendancePenalty.deleteMany();
      await tx.penaltyRule.deleteMany();
      await tx.employeeSite.deleteMany();
      await tx.verificationCode.deleteMany();
      await tx.punch.deleteMany();
      await tx.attendanceDay.deleteMany();
      await tx.leaveBalance.deleteMany();
      await tx.leaveRequest.deleteMany();
      await tx.regularisation.deleteMany();
      await tx.expenseClaim.deleteMany();
      await tx.expenseReport.deleteMany();
      await tx.assetRequest.deleteMany();
      await tx.assetAssignment.deleteMany();
      await tx.asset.deleteMany();
      await tx.announcement.deleteMany();
      await tx.faceTemplate.deleteMany();
      await tx.consentRecord.deleteMany();
      await tx.kioskDevice.deleteMany();
      await tx.employeeRole.deleteMany();
      await tx.employee.deleteMany();
      await tx.role.deleteMany();
      await tx.holiday.deleteMany();
      await tx.office.deleteMany();
      await tx.shiftPolicy.deleteMany();
      await tx.leaveType.deleteMany();
      await tx.setting.deleteMany();
    },
    // The database may be far from the build machine: allow time for many round trips.
    { timeout: 120_000, maxWait: 30_000 },
  );

  const roles = new Map<string, string>();
  for (const [i, name] of ROLE_ORDER.entries()) {
    const role = await db.role.create({
      data: { name, permissions: DEFAULT_ROLES[name] ?? [], isSystem: true, sortOrder: i },
    });
    roles.set(name, role.id);
  }

  const ho = await db.office.create({
    data: {
      code: 'HO',
      name: 'Head office, Ahmedabad',
      kind: 'HEAD_OFFICE',
      lat: 23.0225,
      lng: 72.5714,
      radiusM: 150,
      address: 'Ashram Road, Ahmedabad',
    },
  });
  const vdr = await db.office.create({
    data: { code: 'VDR', name: 'Vadodara branch', kind: 'BRANCH', lat: 22.3072, lng: 73.1812, radiusM: 150 },
  });
  // Three sample plants in Gujarat (invented sites at real industrial towns).
  const snd = await db.office.create({
    data: {
      code: 'PLT-SND',
      name: 'Sanand plant',
      kind: 'PLANT',
      lat: 22.9926,
      lng: 72.3816,
      radiusM: 300,
      address: 'Sanand GIDC',
    },
  });
  const hll = await db.office.create({
    data: {
      code: 'PLT-HLL',
      name: 'Halol plant',
      kind: 'PLANT',
      lat: 22.5027,
      lng: 73.4719,
      radiusM: 300,
      address: 'Halol GIDC',
    },
  });
  await db.office.create({
    data: {
      code: 'PLT-DHJ',
      name: 'Dahej plant',
      kind: 'PLANT',
      lat: 21.7051,
      lng: 72.584,
      radiusM: 400,
      address: 'Dahej SEZ',
    },
  });
  const offices = { HO: ho, VDR: vdr } as const;

  // Attendance policies: the general office shift (default) and an early plant shift.
  const general = await db.shiftPolicy.create({
    data: {
      name: 'General shift',
      start: '09:30',
      end: '18:30',
      graceMin: 15,
      earlyGraceMin: 15,
      fullDayHours: 8,
      halfDayHours: 4.5,
      weeklyOff: [0, 6],
      isDefault: true,
    },
  });
  const plantShift = await db.shiftPolicy.create({
    data: {
      name: 'Plant shift',
      start: '08:00',
      end: '17:00',
      graceMin: 10,
      earlyGraceMin: 10,
      fullDayHours: 8,
      halfDayHours: 4.5,
      weeklyOff: [0, 6],
    },
  });
  const policyOf: Record<string, AttendancePolicy> = { [general.id]: general, [plantShift.id]: plantShift };

  await db.leaveType.createMany({
    data: [
      { code: 'CL', name: 'Casual leave', annualDays: 12, carryForward: 0 },
      { code: 'SL', name: 'Sick leave', annualDays: 8, carryForward: 0 },
      { code: 'EL', name: 'Earned leave', annualDays: 15, carryForward: 5 },
    ],
  });
  await db.holiday.createMany({ data: HOLIDAYS.map(([date, name]) => ({ date: toDbDate(date), name })) });
  // Every 3 late arrivals in a month: half a day from casual leave (loss of pay when it runs out).
  const lateRule = await db.penaltyRule.create({
    data: { policyId: general.id, trigger: 'LATE', threshold: 3, deductDays: 0.5, leaveTypeCode: 'CL' },
  });
  await db.penaltyRule.create({
    data: { policyId: plantShift.id, trigger: 'LATE', threshold: 3, deductDays: 0.5, leaveTypeCode: 'CL' },
  });
  const holidays = holidaySetFor(
    HOLIDAYS.map(([date]) => ({ date, officeId: null })),
    null,
  );

  await db.setting.createMany({
    data: [
      { key: 'company', value: { name: 'Silver Touch' } },
      {
        key: 'punch',
        value: {
          face: true,
          kiosk: true,
          faceMinSimilarity: 0.55,
          fallbackAccuracyM: 50,
          kioskStepS: 60,
          challenges: ['BLINK', 'TURN', 'SMILE'],
          challengeTimeoutS: 5,
        },
      },
      { key: 'tracking', value: { intervalMin: 10, retentionDays: 90, stopMinutes: 15 } },
      { key: 'sites', value: { defaultRadiusM: 100 } },
      // Fresh v3 data needs none of the upgrade steps in scripts/data-migrations.ts.
      {
        key: 'dataMigrations',
        value: [
          'v3-demo-reseed',
          'v4-company-people',
          'v3-role-permissions',
          'v4-role-permissions',
          'v3-delete-web-punches',
          'v3-reset-old-face-templates',
          'v3-punch-settings',
          'v3-default-late-rule',
        ],
      },
      { key: 'retention', value: { coordsDays: 90 } },
      {
        key: 'sheets',
        value: {
          sheetId: process.env.GOOGLE_SHEET_ID ?? '1bUB7J6GZZHG7sVV68fCjJ5h07TShwe10hIdWK7L_uEc',
          lastSyncAt: '',
          lastSyncBy: '',
          lastResults: [],
        },
      },
    ],
  });

  // The group's companies (kept across reseeds; the people below are assigned to them).
  for (const ent of ENTITIES)
    await db.legalEntity.upsert({ where: { id: ent.id }, create: { ...ent }, update: {} });
  const ids = new Map<string, string>();
  for (const p of PEOPLE) {
    const e = await db.employee.create({
      data: {
        code: p[0],
        name: p[1],
        email: `${p[2]}@demo.example`,
        phone: `+91 98250 ${String(10201 + PEOPLE.indexOf(p)).slice(-5)}`,
        dept: p[3],
        title: p[4],
        joinedOn: toDbDate(p[6]),
        workMode: p[7],
        officeId: offices[p[8] as 'HO' | 'VDR'].id,
        entityId: 'ent_st',
        ctcPaise: BigInt(p[10] * 100),
        roles: { create: p[9].map((n) => ({ roleId: roles.get(n)! })) },
      },
    });
    ids.set(p[0], e.id);
  }
  for (const p of PEOPLE)
    if (p[5])
      await db.employee.update({ where: { id: ids.get(p[0])! }, data: { managerId: ids.get(p[5])! } });
  const id = (code: string) => ids.get(code)!;
  // Harsh works in the field; Manish runs the plants on the plant shift; Vikram can punch at every plant.
  await db.employee.update({ where: { id: id('E014') }, data: { fieldStaff: true, geoRule: 'ANYWHERE' } });
  await db.employee.update({ where: { id: id('E013') }, data: { shiftPolicyId: plantShift.id } });
  await db.employeeSite.createMany({
    data: [
      { employeeId: id('E013'), officeId: snd.id },
      { employeeId: id('E013'), officeId: hll.id },
      { employeeId: id('E012'), officeId: snd.id },
      { employeeId: id('E012'), officeId: hll.id },
    ],
  });
  // Real Silver Touch Green colleagues (no demo password: HR issues them a temporary password).
  for (const p of COMPANY_PEOPLE) {
    const e = await db.employee.create({
      data: {
        code: p.code,
        name: p.name,
        email: p.email,
        dept: p.dept,
        title: p.title,
        joinedOn: toDbDate(COMPANY_PEOPLE_JOINED),
        workMode: 'OFFICE',
        officeId: ho.id,
        entityId: 'ent_stg',
        roles: { create: p.roles.map((n) => ({ roleId: roles.get(n)! })) },
      },
    });
    ids.set(p.code, e.id);
  }
  const policyFor = (code: string) => (code === 'E013' ? plantShift : general);

  // Leave balances for this year (and last year, so the 1 January carry-forward has data).
  const types = await db.leaveType.findMany();
  for (const code of ids.keys()) {
    for (const lt of types) {
      for (const y of [year - 1, year]) {
        await db.leaveBalance.create({
          data: {
            employeeId: id(code),
            leaveTypeCode: lt.code,
            year: y,
            opening: y === year && lt.carryForward ? Math.min(lt.carryForward, 3) : 0,
            accrued: lt.annualDays,
            used: y === year - 1 ? Math.floor(r() * lt.annualDays * 0.8) : 0,
          },
        });
      }
    }
  }

  function workdayNear(d: ISODate, dir: 1 | -1 = 1) {
    let g = 0;
    while (!isWorkingDay(d, holidays) && g++ < 10) d = addDays(d, dir);
    return d;
  }
  const approvedLeave: { emp: string; from: ISODate; to: ISODate }[] = [];
  async function lv(
    code: string,
    emp: string,
    type: string,
    from: ISODate,
    to: ISODate,
    status: 'PENDING' | 'APPROVED' | 'REJECTED',
    reason: string,
    approver?: string,
    comment?: string,
  ) {
    from = workdayNear(from);
    to = workdayNear(to);
    if (to < from) to = from;
    if (from.slice(0, 4) !== to.slice(0, 4)) to = `${from.slice(0, 4)}-12-31`;
    const days = countWorkingDays(from, to, holidays);
    await db.leaveRequest.create({
      data: {
        code,
        employeeId: id(emp),
        type,
        from: toDbDate(from),
        to: toDbDate(to),
        days,
        reason,
        status,
        approverId: approver ? id(approver) : null,
        comment: comment ?? null,
        decidedAt: status === 'PENDING' ? null : new Date(),
        createdAt: istInstant(addDays(from, -3) < t ? addDays(from, -3) : addDays(t, -1), '10:00'),
      },
    });
    if (status === 'APPROVED') {
      approvedLeave.push({ emp, from, to });
      await db.leaveBalance.update({
        where: {
          employeeId_leaveTypeCode_year: {
            employeeId: id(emp),
            leaveTypeCode: type,
            year: Number(from.slice(0, 4)),
          },
        },
        data: { used: { increment: days } },
      });
    }
  }
  await lv('LR-001', 'E007', 'CL', addDays(t, 2), addDays(t, 3), 'PENDING', 'Family function');
  await lv('LR-002', 'E010', 'SL', addDays(t, -4), addDays(t, -4), 'APPROVED', 'Fever', 'E006');
  await lv('LR-003', 'E013', 'EL', addDays(t, 7), addDays(t, 10), 'PENDING', 'Family wedding');
  await lv(
    'LR-004',
    'E009',
    'CL',
    addDays(t, -12),
    addDays(t, -12),
    'REJECTED',
    'Personal work',
    'E006',
    'Launch week, please pick another date.',
  );
  await lv('LR-005', 'E008', 'SL', addDays(t, -14), addDays(t, -13), 'APPROVED', 'Dental procedure', 'E006');
  await lv('LR-006', 'E004', 'CL', addDays(t, -7), addDays(t, -7), 'APPROVED', 'Bank work', 'E003');
  await lv('LR-007', 'E012', 'EL', addDays(t, 27), addDays(t, 30), 'PENDING', 'Year-end travel');
  const onLeave = (emp: string, d: ISODate) =>
    approvedLeave.some((l) => l.emp === emp && l.from <= d && l.to >= d);

  // Punches: about six weeks of history plus this morning's check-ins.
  const client = { lat: 23.2156, lng: 72.6369 }; // sample client site, Gandhinagar
  function jitter(o: { lat: number; lng: number }, metres: number) {
    const lat = +(o.lat + ((r() - 0.5) * 2 * metres) / 111000).toFixed(5);
    const lng = +(o.lng + ((r() - 0.5) * 2 * metres) / 102000).toFixed(5);
    return { lat, lng, accuracyM: 12 + Math.floor(r() * 25) };
  }
  type P = Prisma.PunchCreateManyInput;
  const punches: P[] = [];
  function punchMeta(
    mode: Mode,
    officeCode: 'HO' | 'VDR',
    remoteDay: boolean,
  ): Omit<P, 'employeeId' | 'at' | 'businessDate' | 'direction'> {
    const o = offices[officeCode];
    if (mode === 'REMOTE') {
      const c = jitter(client, 300);
      return {
        method: 'FACE',
        ...c,
        distanceM: haversineM(c.lat, c.lng, ho.lat, ho.lng),
        officeId: null,
        inside: false,
        faceScore: +(0.62 + r() * 0.3).toFixed(2),
      };
    }
    if (remoteDay) {
      const h = jitter({ lat: ho.lat + 0.03, lng: ho.lng + 0.02 }, 80);
      return {
        method: 'FACE',
        ...h,
        distanceM: haversineM(h.lat, h.lng, ho.lat, ho.lng),
        officeId: null,
        inside: false,
        faceScore: +(0.62 + r() * 0.3).toFixed(2),
      };
    }
    const x = r();
    if (x < 0.7) {
      const j = jitter(o, 60);
      return {
        method: 'FACE',
        ...j,
        distanceM: haversineM(j.lat, j.lng, o.lat, o.lng),
        officeId: o.id,
        inside: true,
        faceScore: +(0.62 + r() * 0.3).toFixed(2),
      };
    }
    return {
      method: 'KIOSK',
      lat: o.lat,
      lng: o.lng,
      accuracyM: 0,
      distanceM: 0,
      officeId: o.id,
      inside: true,
    };
  }
  const start = addDays(t, -45);
  // Penalty scenario: Sneha is late on four working days this month (3 lates = half a day of CL).
  const sneLate = new Set(
    eachDay(`${t.slice(0, 7)}-01`, addDays(t, -1))
      .filter((d) => isWorkingDay(d, holidays))
      .slice(0, 4),
  );
  for (const p of PEOPLE) {
    const [code, , , , , , joined, mode, officeCode] = p;
    for (const d of eachDay(start, addDays(t, -1))) {
      if (!isWorkingDay(d, holidays) || joined > d || onLeave(code, d)) continue;
      if (r() < 0.05) continue; // the odd absence
      let meta = punchMeta(mode, officeCode as 'HO' | 'VDR', mode === 'HYBRID' && r() < 0.3);
      const pol = policyFor(code);
      const startMin = Number(pol.start.slice(0, 2)) * 60 + Number(pol.start.slice(3));
      const endMin = Number(pol.end.slice(0, 2)) * 60 + Number(pol.end.slice(3));
      // On time (up to 10 min before or after the start), with the odd late arrival.
      let inMin = startMin - 20 + Math.floor(r() * 30);
      if (r() < 0.04) inMin = startMin + pol.graceMin + 5 + Math.floor(r() * 30);
      if (code === 'E009' && sneLate.has(d)) inMin = startMin + pol.graceMin + 8 + Math.floor(r() * 25);
      const outMin = endMin + Math.floor(r() * 50) - (r() < 0.03 ? 45 : 0);
      if (code === 'E013') {
        const site = r() < 0.6 ? snd : hll;
        const j = jitter(site, 120);
        meta = {
          method: 'FACE',
          ...j,
          distanceM: haversineM(j.lat, j.lng, site.lat, site.lng),
          officeId: site.id,
          inside: true,
          faceScore: +(0.62 + r() * 0.3).toFixed(2),
        };
      }
      const inAt = istInstant(d, hm(inMin));
      const outAt = istInstant(d, hm(outMin));
      punches.push({ employeeId: id(code), at: inAt, businessDate: toDbDate(d), direction: 'IN', ...meta });
      punches.push({
        employeeId: id(code),
        at: outAt,
        businessDate: toDbDate(d),
        direction: 'OUT',
        ...meta,
        faceScore: meta.faceScore ? +(0.62 + r() * 0.3).toFixed(2) : null,
      });
    }
    const todayIn = istInstant(
      t,
      hm(Number(policyFor(code).start.slice(0, 2)) * 60 - 15 + Math.floor(r() * 25)),
    );
    if (
      isWorkingDay(t, holidays) &&
      !['E007', 'E011', 'E013', 'E014'].includes(code) &&
      !onLeave(code, t) &&
      todayIn <= new Date()
    ) {
      const meta = punchMeta(mode, officeCode as 'HO' | 'VDR', false);
      punches.push({
        employeeId: id(code),
        at: todayIn,
        businessDate: toDbDate(t),
        direction: 'IN',
        ...meta,
      });
    }
  }
  // One office-based punch from far away, to show the geofence flag on Team overview.
  const farDay = workdayNear(addDays(t, -3), -1);
  const far = punches.find(
    (x) =>
      x.employeeId === id('E008') &&
      (x.businessDate as Date).getTime() === toDbDate(farDay).getTime() &&
      x.direction === 'IN',
  );
  if (far)
    Object.assign(far, {
      method: 'FACE' as PunchMethod,
      lat: 23.07,
      lng: 72.61,
      accuracyM: 18,
      distanceM: haversineM(23.07, 72.61, ho.lat, ho.lng),
      officeId: null,
      inside: false,
      flag: 'OUTSIDE_GEOFENCE',
      review: 'PENDING',
      reviewReason: 'OUTSIDE_GEOFENCE',
      faceScore: 0.81,
    });

  // Regularisations (and the punch gaps they explain).
  const rg1 = workdayNear(addDays(t, -6), -1);
  const rg2 = workdayNear(addDays(t, -5), -1);
  const drop = (emp: string, d: ISODate, dir?: 'OUT') => {
    for (let i = punches.length - 1; i >= 0; i--) {
      const x = punches[i]!;
      if (
        x.employeeId === id(emp) &&
        (x.businessDate as Date).getTime() === toDbDate(d).getTime() &&
        (!dir || x.direction === dir)
      )
        punches.splice(i, 1);
    }
  };
  drop('E008', rg1, 'OUT');
  drop('E013', rg2);

  // Manish could not use Face ID at the Sanand plant this morning: punched with manager approval.
  const manishIn = istInstant(t, '07:52');
  if (isWorkingDay(t, holidays) && manishIn <= new Date()) {
    const j = jitter(snd, 80);
    punches.push({
      employeeId: id('E013'),
      at: manishIn,
      businessDate: toDbDate(t),
      direction: 'IN',
      method: 'GEO',
      ...j,
      distanceM: haversineM(j.lat, j.lng, snd.lat, snd.lng),
      officeId: snd.id,
      inside: true,
      review: 'PENDING',
      reviewReason: 'FACE_FAILED',
    });
  }

  // Harsh (field sales): live-location pings on his last working day and today so far, with client
  // visits (stops over 15 minutes) and one gap where his phone was asleep ("tracking paused").
  const pings: Prisma.LocationPingCreateManyInput[] = [];
  const HARSH_STOPS = [
    { lat: 23.0225, lng: 72.5714, name: 'Head office' },
    { lat: 23.2156, lng: 72.6369, name: 'Client, Gandhinagar' },
    { lat: 23.1013, lng: 72.5407, name: 'Client, Chandkheda' },
    { lat: 23.0469, lng: 72.5301, name: 'Client, Navrangpura' },
  ];
  function harshDay(d: ISODate, until: Date) {
    const startAt = istInstant(d, '09:05');
    if (startAt > until) return;
    let at = startAt.getTime();
    let battery = 92;
    const out: Prisma.LocationPingCreateManyInput[] = [];
    const add = (lat: number, lng: number) => {
      if (at > until.getTime()) return false;
      out.push({
        employeeId: id('E014'),
        at: new Date(at),
        businessDate: toDbDate(d),
        lat: +(lat + (r() - 0.5) * 0.0004).toFixed(6),
        lng: +(lng + (r() - 0.5) * 0.0004).toFixed(6),
        accuracyM: 8 + Math.floor(r() * 20),
        speedMps: null,
        battery: Math.max(15, Math.round(battery)),
        charging: false,
      });
      battery -= 0.9;
      at += 10 * 60_000;
      return true;
    };
    for (let k = 0; k < HARSH_STOPS.length; k++) {
      const a = HARSH_STOPS[k]!;
      // Stay 30-50 minutes at each place.
      const stay = 3 + Math.floor(r() * 3);
      for (let i = 0; i < stay; i++) if (!add(a.lat, a.lng)) return pings.push(...out);
      const b = HARSH_STOPS[(k + 1) % HARSH_STOPS.length]!;
      // Travel to the next place over three pings. After the second visit the phone sleeps for 40 minutes.
      if (k === 1) at += 40 * 60_000;
      for (let i = 1; i <= 3; i++)
        if (!add(a.lat + ((b.lat - a.lat) * i) / 4, a.lng + ((b.lng - a.lng) * i) / 4))
          return pings.push(...out);
    }
    pings.push(...out);
  }
  const harshPrev = workdayNear(addDays(t, -1), -1);
  harshDay(harshPrev, istInstant(harshPrev, '18:30'));
  // His punches that day match the route.
  drop('E014', harshPrev);
  const harshPrevPings = pings.filter(
    (x) => (x.businessDate as Date).getTime() === toDbDate(harshPrev).getTime(),
  );
  const fp = harshPrevPings[0]!;
  const lp = harshPrevPings[harshPrevPings.length - 1]!;
  punches.push(
    {
      employeeId: id('E014'),
      at: fp.at as Date,
      businessDate: toDbDate(harshPrev),
      direction: 'IN',
      method: 'FACE',
      lat: fp.lat,
      lng: fp.lng,
      accuracyM: fp.accuracyM,
      distanceM: 0,
      officeId: ho.id,
      inside: true,
      faceScore: 0.84,
    },
    {
      employeeId: id('E014'),
      at: new Date((lp.at as Date).getTime() + 60_000),
      businessDate: toDbDate(harshPrev),
      direction: 'OUT',
      method: 'FACE',
      lat: lp.lat,
      lng: lp.lng,
      accuracyM: lp.accuracyM,
      distanceM: haversineM(lp.lat, lp.lng, ho.lat, ho.lng),
      officeId: null,
      inside: false,
      faceScore: 0.79,
    },
  );
  if (isWorkingDay(t, holidays)) {
    const before = pings.length;
    harshDay(t, new Date());
    const first = pings[before];
    if (first)
      punches.push({
        employeeId: id('E014'),
        at: new Date((first.at as Date).getTime() - 60_000),
        businessDate: toDbDate(t),
        direction: 'IN',
        method: 'FACE',
        lat: first.lat,
        lng: first.lng,
        accuracyM: first.accuracyM,
        distanceM: 0,
        officeId: ho.id,
        inside: true,
        faceScore: 0.86,
      });
  }
  await db.locationPing.createMany({ data: pings });
  await db.punch.createMany({ data: punches });

  await db.regularisation.createMany({
    data: [
      {
        code: 'RG-001',
        employeeId: id('E008'),
        date: toDbDate(rg1),
        inTime: '09:20',
        outTime: '18:35',
        reason: 'Forgot to punch out',
        status: 'PENDING',
      },
      {
        code: 'RG-002',
        employeeId: id('E013'),
        date: toDbDate(rg2),
        inTime: '09:30',
        outTime: '18:30',
        reason: 'At a vendor site all day, missed the punch',
        status: 'PENDING',
      },
      {
        code: 'RG-003',
        employeeId: id('E010'),
        date: toDbDate(workdayNear(addDays(t, -8), -1)),
        inTime: '09:35',
        outTime: '18:40',
        reason: 'Phone battery died at check-in',
        status: 'APPROVED',
        approverId: id('E006'),
        decidedAt: new Date(),
      },
    ],
  });

  // Build AttendanceDay rows from the punches (finalised for past days).
  const all = await db.punch.findMany();
  const byKey = new Map<string, PunchLike[]>();
  for (const p of all) {
    const k = `${p.employeeId}|${p.businessDate.toISOString().slice(0, 10)}`;
    const list = byKey.get(k) ?? [];
    list.push(p);
    byKey.set(k, list);
  }
  const dayRows: Prisma.AttendanceDayCreateManyInput[] = [];
  for (const p of PEOPLE) {
    const [code, , , , , , joined] = p;
    for (const d of eachDay(start, t)) {
      if (joined > d) continue;
      const ps = byKey.get(`${id(code)}|${d}`) ?? [];
      const res = rebuildDay(ps, {
        date: d,
        policy: policyOf[policyFor(code).id] ?? DEFAULT_POLICY,
        isHoliday: holidays.has(d),
        onLeave: onLeave(code, d),
        closed: d < t,
      });
      if (d === t && !ps.length && res.status === 'ABSENT') continue;
      dayRows.push({
        employeeId: id(code),
        businessDate: toDbDate(d),
        firstIn: res.firstIn,
        lastOut: res.lastOut,
        hours: res.hours,
        status: res.status,
        inMethod: res.inMethod as PunchMethod | null,
        outMethod: res.outMethod as PunchMethod | null,
        officeId: res.officeId,
        remote: res.remote,
        flagged: res.flagged,
        late: res.late,
        lateMin: res.lateMin,
        earlyLeave: res.earlyLeave,
        earlyMin: res.earlyMin,
        missingPunch: res.missingPunch,
        shortfall: res.shortfall,
        finalised: d < t,
      });
    }
  }
  await db.attendanceDay.createMany({ data: dayRows });

  // Attendance penalties for last month and this month so far (late marks → half a day of CL).
  for (const ym of [addDays(`${t.slice(0, 7)}-01`, -1).slice(0, 7), t.slice(0, 7)]) {
    for (const p of PEOPLE) {
      const code = p[0];
      const rows = dayRows.filter(
        (x) => x.employeeId === id(code) && (x.businessDate as Date).toISOString().startsWith(ym),
      );
      const counts = summariseMonth(
        rows.map((x) => ({
          status: x.status as string,
          late: !!x.late,
          earlyLeave: !!x.earlyLeave,
          missingPunch: !!x.missingPunch,
          shortfall: !!x.shortfall,
        })),
      );
      const rule =
        code === 'E013'
          ? await db.penaltyRule.findFirstOrThrow({ where: { policyId: plantShift.id } })
          : lateRule;
      const bal = await db.leaveBalance.findUniqueOrThrow({
        where: {
          employeeId_leaveTypeCode_year: {
            employeeId: id(code),
            leaveTypeCode: 'CL',
            year: Number(ym.slice(0, 4)),
          },
        },
      });
      const [a] = allocatePenalties(counts, [{ ...rule, trigger: 'LATE' }], {
        CL: bal.opening + bal.accrued - bal.used,
      });
      if (!a || a.days <= 0) continue;
      await db.attendancePenalty.create({
        data: {
          employeeId: id(code),
          ruleId: rule.id,
          month: ym,
          occurrences: a.occurrences,
          days: a.days,
          fromLeaveDays: a.fromLeaveDays,
          lopDays: a.lopDays,
          leaveTypeCode: 'CL',
        },
      });
      if (a.fromLeaveDays)
        await db.leaveBalance.update({
          where: {
            employeeId_leaveTypeCode_year: {
              employeeId: id(code),
              leaveTypeCode: 'CL',
              year: Number(ym.slice(0, 4)),
            },
          },
          data: { used: { increment: a.fromLeaveDays } },
        });
    }
  }

  // Consent: everyone has agreed to the punch-time location notice; Harsh also to live tracking.
  await db.consentRecord.createMany({
    data: [
      ...PEOPLE.map((p) => ({
        employeeId: id(p[0]),
        kind: 'LOCATION' as const,
        version: 'location-v2-2026-11',
        givenAt: istInstant(start, '09:00'),
      })),
      {
        employeeId: id('E014'),
        kind: 'TRACKING' as const,
        version: 'tracking-v1-2026-11',
        givenAt: istInstant(start, '09:00'),
      },
    ],
  });

  // Expense claims.
  const ex = (
    code: string,
    emp: string,
    d: ISODate,
    category: string,
    rupees: number,
    note: string,
    status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'REIMBURSED',
    approver?: string,
    paidBy?: string,
    comment?: string,
  ) => ({
    code,
    employeeId: id(emp),
    date: toDbDate(d),
    category,
    amountPaise: BigInt(rupees * 100),
    note,
    status,
    approverId: approver ? id(approver) : null,
    paidById: paidBy ? id(paidBy) : null,
    comment: comment ?? null,
    decidedAt: status === 'PENDING' ? null : new Date(),
    paidAt: status === 'REIMBURSED' ? new Date() : null,
  });
  await db.expenseClaim.createMany({
    data: [
      ex(
        'EX-001',
        'E014',
        addDays(t, -2),
        'Travel (bus, train, flight, cab)',
        1850,
        'Client visits, Gandhinagar',
        'PENDING',
      ),
      ex(
        'EX-002',
        'E006',
        addDays(t, -5),
        'Client meeting',
        2400,
        'Lunch with campaign client',
        'APPROVED',
        'E001',
      ),
      ex(
        'EX-003',
        'E010',
        addDays(t, -9),
        'Internet',
        799,
        'Home broadband, remote days',
        'REIMBURSED',
        'E006',
        'E005',
      ),
      ex('EX-004', 'E007', addDays(t, -1), 'Food', 650, 'Team lunch on shoot day', 'PENDING'),
      ex(
        'EX-005',
        'E008',
        addDays(t, -11),
        'Travel (bus, train, flight, cab)',
        420,
        'Cab to print vendor',
        'REJECTED',
        'E006',
        undefined,
        'Please attach the cab receipt.',
      ),
    ],
  });

  // A trip for Harsh waiting for his manager (over Rs 10,000, so a second approval follows), and a big
  // single claim already approved by its manager that waits for the second approver.
  const tripFrom = workdayNear(addDays(t, -6), -1);
  const trip = await db.expenseReport.create({
    data: {
      code: 'TR-001',
      employeeId: id('E014'),
      title: 'Vadodara and Halol client visits',
      purpose: 'Rooftop solar surveys for two industrial clients',
      from: toDbDate(tripFrom),
      to: toDbDate(addDays(tripFrom, 2)),
      status: 'PENDING',
      needsSecond: true,
      submittedAt: new Date(),
      totalPaise: 0n,
    },
  });
  const tripItems = [
    {
      code: 'EX-006',
      date: tripFrom,
      category: '4-wheeler (per km)',
      paise: 180_000,
      km: 200,
      note: 'Ahmedabad to Vadodara and back',
    },
    {
      code: 'EX-007',
      date: tripFrom,
      category: 'Hotel',
      paise: 760_000,
      km: null,
      note: 'Hotel, Vadodara (2 nights)',
      flags: ['OVER_LIMIT'],
    },
    { code: 'EX-008', date: tripFrom, category: 'Food', paise: 42_000, km: null, note: 'Dinner' },
    {
      code: 'EX-009',
      date: addDays(tripFrom, 1),
      category: 'Food',
      paise: 61_000,
      km: null,
      note: 'Lunch with client team',
      flags: ['OVER_LIMIT'],
    },
    {
      code: 'EX-010',
      date: addDays(tripFrom, 1),
      category: 'Travel (bus, train, flight, cab)',
      paise: 95_000,
      km: null,
      note: 'Cab to Halol plant',
    },
  ];
  for (const it of tripItems)
    await db.expenseClaim.create({
      data: {
        code: it.code,
        employeeId: id('E014'),
        reportId: trip.id,
        date: toDbDate(it.date),
        category: it.category,
        amountPaise: BigInt(Math.round(it.paise)),
        distanceKm: it.km,
        policyFlags: it.flags ?? [],
        note: it.note,
        status: 'PENDING',
      },
    });
  await db.expenseReport.update({
    where: { id: trip.id },
    data: { totalPaise: BigInt(tripItems.reduce((a, i) => a + Math.round(i.paise), 0)) },
  });
  await db.expenseClaim.create({
    data: {
      code: 'EX-011',
      employeeId: id('E012'),
      date: toDbDate(addDays(t, -3)),
      category: 'Client meeting',
      amountPaise: 1_240_000n,
      note: 'Plant handover dinner with client leadership (12 people)',
      policyFlags: ['OVER_LIMIT', 'NO_RECEIPT'],
      needsSecond: true,
      stage: 2,
      approverId: id('E001'),
      status: 'PENDING',
    },
  });

  // Assets: laptops and phones with acknowledgements, some in stock and in repair, and open requests.
  const mkAsset = (
    tag: string,
    name: string,
    category: string,
    serial: string,
    cost: number,
    condition: 'NEW' | 'GOOD' | 'FAIR' | 'DAMAGED' = 'GOOD',
    status: 'IN_STOCK' | 'ASSIGNED' | 'IN_REPAIR' = 'IN_STOCK',
  ) =>
    db.asset.create({
      data: {
        tag,
        name,
        category,
        serial,
        costPaise: BigInt(cost * 100),
        condition,
        status,
        purchasedOn: toDbDate(addDays(t, -400)),
      },
    });
  const holders: [string, string, string][] = [
    ['E002', 'Dell Latitude 5440', 'Laptop'],
    ['E003', 'Dell Latitude 5440', 'Laptop'],
    ['E006', 'MacBook Air M3', 'Laptop'],
    ['E007', 'Lenovo ThinkPad E14', 'Laptop'],
    ['E008', 'Lenovo ThinkPad E14', 'Laptop'],
    ['E011', 'MacBook Pro 14', 'Laptop'],
    ['E014', 'Samsung Galaxy A35', 'Phone'],
    ['E014', 'Jio business SIM', 'SIM'],
  ];
  let lap = 0;
  let phn = 0;
  let sim = 0;
  for (const [code, name, category] of holders) {
    const tag =
      category === 'Laptop'
        ? `LAP-${String(++lap).padStart(4, '0')}`
        : category === 'Phone'
          ? `PHN-${String(++phn).padStart(4, '0')}`
          : `SIM-${String(++sim).padStart(4, '0')}`;
    const a = await mkAsset(
      tag,
      name,
      category,
      `SN${1000 + lap + phn + sim}`,
      category === 'Laptop' ? 78_000 : category === 'Phone' ? 24_000 : 0,
      'GOOD',
      'ASSIGNED',
    );
    await db.assetAssignment.create({
      data: {
        assetId: a.id,
        employeeId: id(code),
        assignedById: id('E003'),
        assignedAt: istInstant(addDays(t, -120), '11:00'),
        conditionOut: 'GOOD',
        acknowledgedAt: code === 'E008' ? null : istInstant(addDays(t, -119), '10:00'),
      },
    });
  }
  await mkAsset(
    `LAP-${String(++lap).padStart(4, '0')}`,
    'Dell Latitude 5450',
    'Laptop',
    'SN2001',
    82_000,
    'NEW',
  );
  await mkAsset(
    `LAP-${String(++lap).padStart(4, '0')}`,
    'Lenovo ThinkPad E14',
    'Laptop',
    'SN2002',
    64_000,
    'DAMAGED',
    'IN_REPAIR',
  );
  await mkAsset(
    `PHN-${String(++phn).padStart(4, '0')}`,
    'Samsung Galaxy A35',
    'Phone',
    'SN2003',
    24_000,
    'NEW',
  );
  const kunalLap = await db.asset.findFirstOrThrow({
    where: { assignments: { some: { employeeId: id('E008') } } },
  });
  await db.assetRequest.createMany({
    data: [
      {
        code: 'AR-001',
        employeeId: id('E011'),
        kind: 'ID_CARD',
        category: 'ID card',
        reason: 'Lost my ID card at the client site',
      },
      {
        code: 'AR-002',
        employeeId: id('E008'),
        kind: 'REPLACEMENT',
        category: 'Laptop',
        assetId: kunalLap.id,
        reason: 'Keyboard keys failing',
        status: 'APPROVED',
        deciderId: id('E003'),
        decidedAt: new Date(),
      },
      {
        code: 'AR-003',
        employeeId: id('E013'),
        kind: 'NEW',
        category: 'Phone',
        reason: 'Need a phone for plant shift coordination',
      },
    ],
  });

  await db.announcement.createMany({
    data: [
      {
        title: 'Welcome to Silver Touch HRMS',
        body: 'This system is loaded with sample data. Try the different demo profiles to see what each role can do.',
        authorId: id('E003'),
        pinned: true,
        publishedAt: istInstant(addDays(t, -3), '10:00'),
      },
      {
        title: 'Smart Punch is here',
        body: 'Set up Face ID once under My profile (five quick angles), then check in with face and location in one tap. Web check-in has been retired.',
        authorId: id('E002'),
        publishedAt: istInstant(addDays(t, -2), '10:00'),
      },
      {
        title: 'Submit expense claims by month end',
        body: 'Claims approved by your manager are reimbursed in the next pay cycle.',
        authorId: id('E005'),
        publishedAt: istInstant(addDays(t, -1), '10:00'),
      },
    ],
  });

  // A demo reception kiosk for the head office.
  const kioskToken = 'demo-kiosk-token';
  const kiosk = await db.kioskDevice.create({
    data: {
      officeId: ho.id,
      name: 'Head office reception',
      secret: encryptForApp(newKioskSecret()),
      tokenHash: createHash('sha256').update(kioskToken).digest('hex'),
    },
  });

  await db.auditLog.create({
    data: {
      role: 'system',
      action: 'seed',
      entity: 'System',
      entityId: null,
      detail: { employees: PEOPLE.length, punches: all.length, days: dayRows.length, pings: pings.length },
    },
  });
  console.log(`Done: ${PEOPLE.length} employees, ${all.length} punches, ${dayRows.length} attendance days.`);
  console.log(`Demo kiosk: /kiosk/${kiosk.id}?k=${kioskToken}`);
  console.log(
    'Demo sign-in (AUTH_DEMO=true): any @demo.example profile such as priya@demo.example, password demo123',
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
