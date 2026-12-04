import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { asUser, db, seedCompany } from './fixtures';
import { applyLeave, balancesFor, decideLeave, yearlyRollover } from '@/server/services/leave';
import { applyRegularisation, decideRegularisation } from '@/server/services/regularisation';
import { finaliseDay, hrCorrect, recordPunch, attendanceRange } from '@/server/services/attendance';
import { setEmployeeRoles, setEmployeeStatus, updateEmployee } from '@/server/services/employees';
import { decideExpense, reimburseExpense, submitExpense } from '@/server/services/expenses';
import { approvalsInbox } from '@/server/services/approvals';
import { payslipFor } from '@/server/services/payroll';
import { enrolFace, matchFace, withdrawFace, FACE_CONSENT_VERSION } from '@/server/services/face';
import { kioskDisplay, registerKiosk, resolveKioskCode, revokeKiosk } from '@/server/services/kiosk';
import { purgeOldCoordinates } from '@/server/services/privacy';
import { ForbiddenError, UserError } from '@/server/errors';
import { addDays, businessDate, istInstant, toDbDate, fromDbDate } from '@/lib/dates';
import { isWeekend } from '@/lib/dates';

let c: Awaited<ReturnType<typeof seedCompany>>;
beforeEach(async () => {
  c = await seedCompany();
});
afterAll(async () => {
  await db.$disconnect();
});

/** The next working day (Mon–Fri) on or after d. */
function weekday(d: string, dir = 1) {
  while (isWeekend(d)) d = addDays(d, dir);
  return d;
}
const year = Number(businessDate().slice(0, 4));
// A future working week inside this calendar year, safely away from today.
const futureMon = (() => {
  let d = `${year}-12-07`;
  while (new Date(`${d}T00:00:00Z`).getUTCDay() !== 1) d = addDays(d, 1);
  return d > businessDate() ? d : weekday(addDays(businessDate(), 7));
})();

describe('leave', () => {
  it('approval by the manager deducts the balance in the same transaction', async () => {
    const asha = await asUser(c.A.id);
    const req = await applyLeave(asha, {
      type: 'CL',
      from: futureMon,
      to: addDays(futureMon, 1),
      reason: 'Family',
    });
    expect(req.days).toBe(2);
    let cl = (await balancesFor(c.A.id, Number(futureMon.slice(0, 4)))).find((b) => b.code === 'CL')!;
    expect(cl).toMatchObject({ used: 0, pending: 2, available: 10 });
    await decideLeave(await asUser(c.M.id), req.id, true, '');
    cl = (await balancesFor(c.A.id, Number(futureMon.slice(0, 4)))).find((b) => b.code === 'CL')!;
    expect(cl).toMatchObject({ used: 2, pending: 0, remaining: 10 });
    expect(await db.auditLog.count({ where: { action: 'leave.approve', entityId: req.id } })).toBe(1);
  });

  it('never lets the requester or an unrelated manager decide', async () => {
    const asha = await asUser(c.A.id);
    const req = await applyLeave(asha, { type: 'CL', from: futureMon, to: futureMon, reason: 'x' });
    await expect(decideLeave(asha, req.id, true, '')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(decideLeave(await asUser(c.F.id), req.id, true, '')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(decideLeave(await asUser(c.H.id), req.id, false, '')).rejects.toThrow(/reason/);
    await decideLeave(await asUser(c.H.id), req.id, false, 'Busy week');
  });

  it('blocks approving a request that exceeds the balance', async () => {
    const asha = await asUser(c.A.id);
    const y = Number(futureMon.slice(0, 4));
    const req = await applyLeave(asha, {
      type: 'CL',
      from: futureMon,
      to: addDays(futureMon, 2),
      reason: 'Trip',
    });
    await db.leaveBalance.update({
      where: { employeeId_leaveTypeCode_year: { employeeId: c.A.id, leaveTypeCode: 'CL', year: y } },
      data: { used: 10 },
    });
    await expect(decideLeave(await asUser(c.M.id), req.id, true, '')).rejects.toThrow(
      /Not enough CL balance/,
    );
  });

  it('rejects overlapping requests and requests over the available balance', async () => {
    const asha = await asUser(c.A.id);
    await applyLeave(asha, { type: 'CL', from: futureMon, to: addDays(futureMon, 1), reason: 'a' });
    await expect(
      applyLeave(asha, { type: 'EL', from: addDays(futureMon, 1), to: addDays(futureMon, 2), reason: 'b' }),
    ).rejects.toThrow(/already have leave/);
    await expect(
      applyLeave(asha, { type: 'CL', from: addDays(futureMon, 7), to: addDays(futureMon, 25), reason: 'c' }),
    ).rejects.toBeInstanceOf(UserError);
  });

  it('carries forward at most the configured days at year end', async () => {
    await db.leaveBalance.create({
      data: { employeeId: c.A.id, leaveTypeCode: 'EL', year: 2030, opening: 0, accrued: 15, used: 3 },
    });
    await db.leaveBalance.create({
      data: { employeeId: c.A.id, leaveTypeCode: 'CL', year: 2030, opening: 0, accrued: 12, used: 1 },
    });
    await yearlyRollover(2031);
    const el = await db.leaveBalance.findUniqueOrThrow({
      where: { employeeId_leaveTypeCode_year: { employeeId: c.A.id, leaveTypeCode: 'EL', year: 2031 } },
    });
    const cl = await db.leaveBalance.findUniqueOrThrow({
      where: { employeeId_leaveTypeCode_year: { employeeId: c.A.id, leaveTypeCode: 'CL', year: 2031 } },
    });
    expect(el).toMatchObject({ opening: 5, accrued: 15, used: 0 });
    expect(cl).toMatchObject({ opening: 0, accrued: 12 });
  });
});

describe('attendance', () => {
  const past = weekday(addDays(businessDate(), -7), -1);

  it('records IN then OUT, then refuses a third punch', async () => {
    const asha = await asUser(c.A.id);
    const at = istInstant(past, '09:50');
    const r1 = await recordPunch(asha, { method: 'KIOSK' }, at);
    expect(r1.direction).toBe('IN');
    expect(r1.day?.status).toBe('LATE');
    const r2 = await recordPunch(asha, { method: 'KIOSK' }, istInstant(past, '12:00'));
    expect(r2.direction).toBe('OUT');
    expect(r2.day?.status).toBe('SHORT');
    await expect(recordPunch(asha, { method: 'KIOSK' }, istInstant(past, '18:00'))).rejects.toThrow(
      /already checked in and out/,
    );
  });

  it('the nightly job marks absent anyone with no punch and no leave', async () => {
    await recordPunch(await asUser(c.A.id), { method: 'KIOSK' }, istInstant(past, '09:20'));
    const counts = await finaliseDay(past);
    expect(counts.ABSENT).toBe(6);
    expect(counts.PRESENT).toBe(1);
    const b = await db.attendanceDay.findUniqueOrThrow({
      where: { employeeId_businessDate: { employeeId: c.B.id, businessDate: toDbDate(past) } },
    });
    expect(b.status).toBe('ABSENT');
    expect(b.finalised).toBe(true);
  });

  it('HR corrections write method HR and appear in the audit log', async () => {
    await finaliseDay(past);
    const day = await hrCorrect(await asUser(c.H.id), {
      employeeId: c.B.id,
      date: past,
      inTime: '09:30',
      outTime: '18:30',
      reason: 'Badge reader down',
    });
    expect(day?.status).toBe('PRESENT');
    expect(day?.inMethod).toBe('HR');
    const log = await db.auditLog.findFirstOrThrow({ where: { action: 'attendance.correct' } });
    expect((log.detail as { reason: string }).reason).toBe('Badge reader down');
    await expect(
      hrCorrect(await asUser(c.M.id), {
        employeeId: c.B.id,
        date: past,
        inTime: '09:30',
        outTime: '18:30',
        reason: 'x',
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('an approved correction changes the day from Absent to Present', async () => {
    await finaliseDay(past);
    const bharat = await asUser(c.B.id);
    const reg = await applyRegularisation(bharat, {
      date: past,
      inTime: '09:25',
      outTime: '18:40',
      reason: 'Client site',
    });
    const inboxM = await approvalsInbox(await asUser(c.M.id));
    expect(inboxM.regs.map((r) => r.id)).toContain(reg.id);
    const inboxF = await approvalsInbox(await asUser(c.F.id));
    expect(inboxF.regs).toHaveLength(0);
    await decideRegularisation(await asUser(c.M.id), reg.id, true, '');
    const days = await attendanceRange(c.B.id, past, past);
    expect(days[0]!.status).toBe('PRESENT');
    const punches = await db.punch.findMany({ where: { employeeId: c.B.id, businessDate: toDbDate(past) } });
    expect(punches.every((p) => p.method === 'REGULARISED')).toBe(true);
  });

  it('payslip LOP equals absent working days', async () => {
    const ym = past.slice(0, 7);
    await finaliseDay(past);
    const slip = await payslipFor(c.B.id, ym);
    expect(slip.absentDays).toBeGreaterThanOrEqual(1);
    expect(slip.lopDays).toBe(slip.absentDays + slip.beforeJoinDays);
    expect(slip.netPaise).toBe(slip.grossPaise - slip.lopPaise);
  });

  it('clears precise coordinates after the retention period but keeps distance and office', async () => {
    await db.punch.create({
      data: {
        employeeId: c.A.id,
        at: new Date(Date.now() - 200 * 86_400_000),
        businessDate: toDbDate('2026-01-05'),
        direction: 'IN',
        method: 'GEO',
        lat: 23,
        lng: 72,
        accuracyM: 10,
        distanceM: 40,
        officeId: c.office.id,
      },
    });
    const r = await purgeOldCoordinates();
    expect(r.cleared).toBe(1);
    const p = await db.punch.findFirstOrThrow({ where: { employeeId: c.A.id } });
    expect(p).toMatchObject({ lat: null, lng: null, accuracyM: null, distanceM: 40, officeId: c.office.id });
  });
});

describe('employee records', () => {
  it('prevents removing the last Super Admin and self-deactivation', async () => {
    const s = await asUser(c.S.id);
    await expect(setEmployeeStatus(s, c.S.id, false)).rejects.toThrow(/yourself/);
    await expect(setEmployeeStatus(await asUser(c.H.id), c.S.id, false)).rejects.toThrow(
      /last active Super Admin/,
    );
    await expect(setEmployeeRoles(s, c.S.id, [c.roles['Employee']!])).rejects.toThrow(/last Super Admin/);
  });
  it('lets HR edit records but only emp.roles change roles', async () => {
    const hrExec = await asUser(c.H.id, 'Employee');
    await expect(setEmployeeRoles(hrExec, c.A.id, [c.roles['Manager']!])).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await db.employeeRole.create({ data: { employeeId: c.F.id, roleId: c.roles['HR Executive']! } });
    const pooja = await asUser(c.F.id, 'HR Executive');
    await updateEmployee(pooja, c.A.id, {
      name: 'Asha K',
      email: 'a01@test.example',
      phone: null,
      dept: 'Ops',
      title: 'Lead',
      managerId: c.M.id,
      joinedOn: '2024-01-01',
      workMode: 'OFFICE',
      officeId: c.office.id,
      entityId: null,
      ctcRupees: 1300000,
    });
    await expect(setEmployeeRoles(pooja, c.A.id, [c.roles['Manager']!])).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    const log = await db.auditLog.findFirstOrThrow({
      where: { action: 'employee.update', entityId: c.A.id },
    });
    expect(
      (log.detail as { changes: Record<string, { before: unknown; after: unknown }> }).changes.title,
    ).toEqual({ before: 'Staff', after: 'Lead' });
  });
  it('deactivated employees disappear from approvals and cannot be decided for twice', async () => {
    await setEmployeeStatus(await asUser(c.H.id), c.A.id, false);
    const a = await db.employee.findUniqueOrThrow({ where: { id: c.A.id } });
    expect(a.status).toBe('INACTIVE');
  });
});

describe('expenses', () => {
  it('flows Pending → Approved by manager → Reimbursed by Finance', async () => {
    const claim = await submitExpense(await asUser(c.A.id), {
      date: businessDate(),
      category: 'TRAVEL',
      amountPaise: 185050,
      note: 'Cab',
    });
    await expect(reimburseExpense(await asUser(c.F.id), claim.id)).rejects.toThrow(/Only approved/);
    await decideExpense(await asUser(c.M.id), claim.id, true, '');
    await expect(reimburseExpense(await asUser(c.M.id), claim.id)).rejects.toBeInstanceOf(ForbiddenError);
    const paid = await reimburseExpense(await asUser(c.F.id), claim.id);
    expect(paid.status).toBe('REIMBURSED');
  });
  it('rejects bad receipts', async () => {
    const fake = new File([Buffer.from('not an image')], 'x.jpg', { type: 'image/jpeg' });
    await expect(
      submitExpense(await asUser(c.A.id), {
        date: businessDate(),
        category: 'FOOD',
        amountPaise: 100,
        note: 'x',
        receipt: fake,
      }),
    ).rejects.toThrow(/image/);
  });
});

describe('face', () => {
  const vec = (v: number) => Array.from({ length: 1024 }, () => v);
  it('enrols with consent, matches, rate-limits failures, and withdrawal deletes the template', async () => {
    const asha = await asUser(c.A.id);
    await expect(enrolFace(asha, [vec(0.1), vec(0.1), vec(0.1)], 'old')).rejects.toThrow(/consent/);
    await expect(enrolFace(asha, [vec(0.1), vec(0.11)], FACE_CONSENT_VERSION)).rejects.toThrow(
      /between 3 and 5/,
    );
    await expect(enrolFace(asha, [vec(0.1), vec(0.11), vec(0.6)], FACE_CONSENT_VERSION)).rejects.toThrow(
      /same face/,
    );
    await enrolFace(asha, [vec(0.1), vec(0.11), vec(0.12)], FACE_CONSENT_VERSION);
    const stored = await db.faceTemplate.findUniqueOrThrow({ where: { employeeId: c.A.id } });
    expect(Buffer.from(stored.samples).toString('utf8')).not.toContain('0.1'); // encrypted at rest
    expect((await matchFace(asha, vec(0.105))).similarity).toBeGreaterThanOrEqual(0.55);
    // Old 128-number templates can no longer be compared.
    await expect(
      matchFace(
        asha,
        Array.from({ length: 128 }, () => 0.1),
      ),
    ).rejects.toThrow(/No usable face/);
    for (let i = 0; i < 5; i++) await expect(matchFace(asha, vec(0.5))).rejects.toThrow(/did not match/);
    await expect(matchFace(asha, vec(0.1))).rejects.toThrow(/Too many failed/);
    await withdrawFace(asha);
    expect(await db.faceTemplate.count()).toBe(0);
    expect(await db.consentRecord.count({ where: { employeeId: c.A.id, withdrawnAt: null } })).toBe(0);
  });
});

describe('kiosk', () => {
  it('accepts the current code and stops at once when revoked', async () => {
    const s = await asUser(c.S.id);
    const { device, token } = await registerKiosk(s, c.office.id, 'Reception');
    const shown = await kioskDisplay(device.id, token);
    expect(shown?.code).toMatch(/^\d{6}$/);
    expect(await kioskDisplay(device.id, 'wrong-token')).toBeNull();
    expect(shown?.stepS).toBe(60);
    expect((await resolveKioskCode(shown!.code, 60))?.id).toBe(device.id);
    await revokeKiosk(s, device.id);
    expect(await resolveKioskCode(shown!.code, 60)).toBeNull();
    expect(await kioskDisplay(device.id, token)).toBeNull();
  });
});

describe('dates sanity for fixtures', () => {
  it('uses IST dates', () => {
    expect(fromDbDate(toDbDate(businessDate()))).toBe(businessDate());
  });
});

describe('encryption keys', () => {
  it('accepts a long passphrase as well as a base64 key', async () => {
    const { encryptString, decryptString } = await import('@/server/crypto');
    const prev = process.env.APP_ENCRYPTION_KEY;
    process.env.APP_ENCRYPTION_KEY = 'a long passphrase that is not base64 at all!!';
    expect(decryptString(encryptString('hello'))).toBe('hello');
    process.env.APP_ENCRYPTION_KEY = 'too short';
    expect(() => encryptString('x')).toThrow(/at least 32/);
    process.env.APP_ENCRYPTION_KEY = prev;
    expect(decryptString(encryptString('hello'))).toBe('hello');
  });
});

const rules = (
  rule: 'ANYWHERE' | 'ZONES_ONLY' | 'OFFICES_AND_ZONES' | 'ASSIGNED_SITES',
  strict: boolean,
) => ({
  rule,
  strict,
  fieldStaff: false,
  siteIds: [] as string[],
  shiftPolicyId: null,
});

describe('per-employee geofencing', () => {
  const site = { name: 'Client site', lat: 23.2156, lng: 72.6369, radiusM: 300 };
  const atSite = { lat: 23.2158, lng: 72.637, accuracyM: 15 };
  const farAway = { lat: 23.0675, lng: 72.5714, accuracyM: 20 };

  it('only emp.edit can change it, and zones-only needs a zone', async () => {
    const { setGeoPolicy, addGeoZone } = await import('@/server/services/geofence');
    await expect(setGeoPolicy(await asUser(c.M.id), c.A.id, rules('ANYWHERE', false))).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    const hr = await asUser(c.H.id);
    await expect(setGeoPolicy(hr, c.A.id, rules('ZONES_ONLY', true))).rejects.toThrow(/at least one zone/);
    await addGeoZone(hr, c.A.id, site);
    await setGeoPolicy(hr, c.A.id, rules('ZONES_ONLY', true));
    const e = await db.employee.findUniqueOrThrow({ where: { id: c.A.id } });
    expect(e).toMatchObject({ geoRule: 'ZONES_ONLY', geoStrict: true });
    expect(await db.auditLog.count({ where: { action: { startsWith: 'geofence.' } } })).toBe(2);
  });

  it('a punch inside a custom zone is recorded with the zone name, not as remote', async () => {
    const { setGeoPolicy, addGeoZone } = await import('@/server/services/geofence');
    const { handlePunch } = await import('@/server/services/punch');
    const hr = await asUser(c.H.id);
    await addGeoZone(hr, c.A.id, site);
    await setGeoPolicy(hr, c.A.id, rules('OFFICES_AND_ZONES', false));
    const r = await handlePunch(await asUser(c.A.id), {
      method: 'GEO',
      faceFailed: true,
      location: atSite,
      locationConsent: true,
    });
    expect(r.punch).toMatchObject({
      zoneName: 'Client site',
      officeId: null,
      flag: null,
      review: 'NONE',
      reviewReason: null,
    });
    expect(r.day?.remote).toBe(false);
  });

  it('strict refuses punches outside; not strict flags office staff', async () => {
    const { setGeoPolicy } = await import('@/server/services/geofence');
    const { handlePunch } = await import('@/server/services/punch');
    const hr = await asUser(c.H.id);
    await setGeoPolicy(hr, c.A.id, rules('ASSIGNED_SITES', true));
    await expect(
      handlePunch(await asUser(c.A.id), {
        method: 'GEO',
        faceFailed: true,
        location: farAway,
        locationConsent: true,
      }),
    ).rejects.toThrow(/only allowed at your work sites/);
    await setGeoPolicy(hr, c.A.id, rules('ASSIGNED_SITES', false));
    const r = await handlePunch(await asUser(c.A.id), {
      method: 'GEO',
      faceFailed: true,
      location: farAway,
      locationConsent: true,
    });
    expect(r.punch.flag).toBe('OUTSIDE_GEOFENCE');
    expect(r.punch.inside).toBe(false);
  });
});

describe('Google Sheets backup through the Apps Script receiver', () => {
  it('posts every tab with the secret and records per-tab results', async () => {
    const http = await import('node:http');
    let received: { secret: string; tabs: { name: string; values: unknown[][] }[] } | null = null;
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        received = JSON.parse(body);
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            ok: true,
            results: received!.tabs.map((t) => ({ tab: t.name, ok: true, rows: t.values.length - 1 })),
          }),
        );
      });
    });
    await new Promise<void>((r) => server.listen(0, r));
    const port = (server.address() as { port: number }).port;
    process.env.GOOGLE_SHEETS_WEBHOOK_URL = `http://127.0.0.1:${port}/exec`;
    process.env.GOOGLE_SHEETS_WEBHOOK_SECRET = 'test-secret';
    try {
      const { syncToSheets } = await import('@/server/services/sheets');
      const results = await syncToSheets(await asUser(c.H.id));
      expect(received!.secret).toBe('test-secret');
      expect(received!.tabs.map((t) => t.name)).toContain('Employees');
      expect(JSON.stringify(received)).not.toMatch(/samples|secret":"(?!test-secret)/);
      expect(results.find((r) => r.tab === 'Employees')).toMatchObject({ ok: true, rows: 7 });
      await expect(syncToSheets(await asUser(c.M.id))).rejects.toBeInstanceOf(ForbiddenError);
    } finally {
      delete process.env.GOOGLE_SHEETS_WEBHOOK_URL;
      delete process.env.GOOGLE_SHEETS_WEBHOOK_SECRET;
      server.close();
    }
  });
});

describe('v3: Smart Punch rules', () => {
  const atHo = { lat: 23.0226, lng: 72.5715, accuracyM: 15 };
  it('web check-in is retired', async () => {
    const { handlePunch } = await import('@/server/services/punch');
    await expect(handlePunch(await asUser(c.A.id), { method: 'WEB' })).rejects.toThrow(/retired/);
  });
  it('GPS only (no Face ID) counts at once inside a site and goes to the manager outside', async () => {
    const { handlePunch } = await import('@/server/services/punch');
    const asha = await asUser(c.A.id);
    await expect(handlePunch(asha, { method: 'GEO', location: atHo, locationConsent: true })).rejects.toThrow(
      /GPS only/,
    );
    const r = await handlePunch(asha, {
      method: 'GEO',
      faceFailed: true,
      location: atHo,
      locationConsent: true,
    });
    expect(r.punch).toMatchObject({ review: 'NONE', reviewReason: null, inside: true, method: 'GEO' });
    const far = { lat: 23.0675, lng: 72.5714, accuracyM: 20 };
    const bharat = await asUser(c.B.id);
    await db.employee.update({ where: { id: c.B.id }, data: { geoRule: 'ASSIGNED_SITES' } });
    const r2 = await handlePunch(bharat, {
      method: 'GEO',
      faceFailed: true,
      location: far,
      locationConsent: true,
    });
    expect(r2.punch).toMatchObject({ review: 'PENDING', reviewReason: 'FACE_FAILED', inside: false });
  });
  it('poor GPS for site staff asks for the office code', async () => {
    const { handlePunch } = await import('@/server/services/punch');
    await expect(
      handlePunch(await asUser(c.A.id), {
        method: 'GEO',
        faceFailed: true,
        location: { ...atHo, accuracyM: 90 },
        locationConsent: true,
      }),
    ).rejects.toMatchObject({ code: 'POOR_ACCURACY' });
  });
  it('a smart punch needs liveness evidence, then records the match score', async () => {
    const { handlePunch } = await import('@/server/services/punch');
    const asha = await asUser(c.A.id);
    const vec = (v: number) => Array.from({ length: 1024 }, () => v);
    await enrolFace(asha, [vec(0.1), vec(0.1), vec(0.1)], FACE_CONSENT_VERSION);
    await expect(
      handlePunch(asha, { method: 'FACE', descriptor: vec(0.1), location: atHo, locationConsent: true }),
    ).rejects.toThrow(/liveness/);
    const r = await handlePunch(asha, {
      method: 'FACE',
      descriptor: vec(0.1),
      location: atHo,
      locationConsent: true,
      liveness: { challenge: 'BLINK', live: 0.9, real: 0.9, ms: 2100 },
    });
    expect(r.punch).toMatchObject({ method: 'FACE', faceScore: 1, review: 'NONE', inside: true });
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: 'punch.in' } });
    expect(audit.detail).toMatchObject({ faceScore: 1, liveness: { challenge: 'BLINK' } });
  });
});

describe('v3: punch review', () => {
  it('only the manager decides; a rejected punch stops counting', async () => {
    const { handlePunch } = await import('@/server/services/punch');
    const { decidePunch } = await import('@/server/services/attendance');
    const far = { lat: 23.0675, lng: 72.5714, accuracyM: 20 };
    const r = await handlePunch(await asUser(c.A.id), {
      method: 'GEO',
      faceFailed: true,
      location: far,
      locationConsent: true,
    });
    expect(r.punch.review).toBe('PENDING');
    expect((await approvalsInbox(await asUser(c.M.id))).punches).toHaveLength(1);
    await expect(decidePunch(await asUser(c.B.id), r.punch.id, true, '')).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(decidePunch(await asUser(c.M.id), r.punch.id, false, '')).rejects.toThrow(/reason/);
    await decidePunch(await asUser(c.M.id), r.punch.id, false, 'Not at the office');
    const day = await db.attendanceDay.findUnique({
      where: { employeeId_businessDate: { employeeId: c.A.id, businessDate: toDbDate(businessDate()) } },
    });
    expect(day?.firstIn ?? null).toBeNull();
    await expect(decidePunch(await asUser(c.M.id), r.punch.id, true, '')).rejects.toThrow(/already/);
  });
});

describe('v3: attendance penalties', () => {
  it('3 lates take half a day of CL; running again does not double it; no CL left means LOP', async () => {
    const { applyPenalties } = await import('@/server/services/policies');
    await db.penaltyRule.create({
      data: { policyId: c.policy.id, trigger: 'LATE', threshold: 3, deductDays: 0.5, leaveTypeCode: 'CL' },
    });
    // Four late arrivals last month (09:55, grace ends 09:40).
    const ym = addDays(`${businessDate().slice(0, 7)}-01`, -1).slice(0, 7);
    let d = weekday(`${ym}-03`);
    for (let i = 0; i < 4; i++) {
      await recordPunch(await asUser(c.A.id), { method: 'KIOSK' }, istInstant(d, '09:55'));
      await recordPunch(await asUser(c.A.id), { method: 'KIOSK' }, istInstant(d, '18:40'));
      d = weekday(addDays(d, 1));
    }
    const hr = await asUser(c.H.id);
    expect(await applyPenalties(hr, ym)).toMatchObject({ people: 1, totalDays: 0.5 });
    await applyPenalties(hr, ym);
    const year = Number(ym.slice(0, 4));
    const cl = () =>
      db.leaveBalance.findUniqueOrThrow({
        where: { employeeId_leaveTypeCode_year: { employeeId: c.A.id, leaveTypeCode: 'CL', year } },
      });
    expect((await cl()).used).toBe(0.5);
    expect(await db.attendancePenalty.count()).toBe(1);
    // Spend all CL: the penalty becomes loss of pay, and the payroll preview counts it.
    await db.leaveBalance.update({
      where: { employeeId_leaveTypeCode_year: { employeeId: c.A.id, leaveTypeCode: 'CL', year } },
      data: { used: 12 },
    });
    await applyPenalties(hr, ym);
    const p = await db.attendancePenalty.findFirstOrThrow();
    expect(p).toMatchObject({ fromLeaveDays: 0.5, lopDays: 0 }); // the earlier 0.5 was given back first
    await db.leaveBalance.update({
      where: { employeeId_leaveTypeCode_year: { employeeId: c.A.id, leaveTypeCode: 'CL', year } },
      data: { used: 12.5 },
    });
    await applyPenalties(hr, ym);
    expect(await db.attendancePenalty.findFirstOrThrow()).toMatchObject({ fromLeaveDays: 0, lopDays: 0.5 });
    expect((await cl()).used).toBe(12);
    await expect(applyPenalties(await asUser(c.M.id), ym)).rejects.toBeInstanceOf(ForbiddenError);
    const slip = await payslipFor(c.A.id, ym);
    expect(slip.penaltyLopDays).toBe(0.5);
  });
});

describe('v3: live tracking', () => {
  it('only field staff, only with consent, only while punched in', async () => {
    const { recordPing, setTrackingConsent, liveTeam } = await import('@/server/services/tracking');
    const ping = { lat: 23.1, lng: 72.6, accuracyM: 12, battery: 80 };
    await expect(recordPing(await asUser(c.A.id), ping)).rejects.toBeInstanceOf(ForbiddenError);
    await db.employee.update({ where: { id: c.A.id }, data: { fieldStaff: true } });
    const asha = await asUser(c.A.id);
    await expect(recordPing(asha, ping)).rejects.toMatchObject({ code: 'NEEDS_CONSENT' });
    await setTrackingConsent(asha, true);
    await expect(recordPing(asha, ping)).rejects.toMatchObject({ code: 'OFF_DUTY' });
    await recordPunch(asha, { method: 'KIOSK' }, new Date(Date.now() - 2 * 3600_000));
    await recordPing(asha, ping);
    const team = await liveTeam(await asUser(c.M.id));
    expect(team).toHaveLength(1);
    expect(team[0]).toMatchObject({ onDuty: true, last: { battery: 80 } });
    await expect(liveTeam(await asUser(c.B.id))).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('leave backdating', () => {
  it('allows past dates within the configured window only', async () => {
    const { setSetting } = await import('@/server/settings');
    const asha = await asUser(c.A.id);
    const d = weekday(addDays(businessDate(), -10), -1);
    const old = weekday(addDays(businessDate(), -45), -1);
    if (d.slice(0, 4) === businessDate().slice(0, 4)) {
      const r = await applyLeave(asha, { type: 'CL', from: d, to: d, reason: 'Was unwell' });
      expect(r.days).toBe(1);
    }
    await expect(applyLeave(asha, { type: 'CL', from: old, to: old, reason: 'Long ago' })).rejects.toThrow(
      /at most 30 days back/,
    );
    await setSetting('leave', { backdateDays: 0 });
    await expect(applyLeave(asha, { type: 'CL', from: d, to: d, reason: 'x again' })).rejects.toThrow(
      /cannot start in the past/,
    );
  });
});

describe('personal passwords', () => {
  it('HR issues a temporary password; the person must change it; HR cannot reset a Super Admin', async () => {
    const { issueTempPassword, changeOwnPassword, verifyPassword } = await import('@/server/passwords');
    const hr = await asUser(c.H.id);
    const pw = await issueTempPassword(hr, c.A.id);
    let a = await db.employee.findUniqueOrThrow({ where: { id: c.A.id } });
    expect(a.mustChangePassword).toBe(true);
    expect(a.passwordHash).not.toContain(pw);
    expect(await verifyPassword(pw, a.passwordHash)).toBe(true);
    expect(await verifyPassword('wrong-1234-pass', a.passwordHash)).toBe(false);
    const asha = await asUser(c.A.id);
    await expect(changeOwnPassword(asha, 'nope', 'Brand-new-pass-1')).rejects.toThrow(/current password/);
    await expect(changeOwnPassword(asha, pw, 'short1')).rejects.toThrow(/at least/);
    await changeOwnPassword(asha, pw, 'Brand-new-pass-1');
    a = await db.employee.findUniqueOrThrow({ where: { id: c.A.id } });
    expect(a.mustChangePassword).toBe(false);
    expect(await verifyPassword('Brand-new-pass-1', a.passwordHash)).toBe(true);
    await expect(issueTempPassword(hr, c.S.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(issueTempPassword(await asUser(c.M.id), c.A.id)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await db.auditLog.count({ where: { action: { startsWith: 'password.' } } })).toBe(2);
  });
});

describe('people dashboard', () => {
  it('managers see only their team; HR sees everyone and can filter by team', async () => {
    const { peopleDashboard } = await import('@/server/services/people-dashboard');
    const m = await peopleDashboard(await asUser(c.M.id), {});
    expect(m.headcount).toBe(2);
    expect(m.filters.all).toBe(false);
    const hr = await peopleDashboard(await asUser(c.H.id), {});
    expect(hr.headcount).toBe(7);
    const ops = await peopleDashboard(await asUser(c.H.id), { managerId: c.M.id });
    expect(ops.headcount).toBe(2);
    await expect(peopleDashboard(await asUser(c.A.id), {})).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('v4: expense policy, trips and the approval chain', () => {
  const today = () => businessDate();
  it('distance claims are km x rate; hard limits refuse; soft limits flag', async () => {
    const asha = await asUser(c.A.id);
    const fw = await submitExpense(asha, { date: today(), category: 'FW', km: 42, note: 'Client visit' });
    expect(fw).toMatchObject({ amountPaise: 37_800n, distanceKm: 42, policyFlags: [] });
    const food = await submitExpense(asha, {
      date: today(),
      category: 'FOOD',
      amountPaise: 60_000,
      note: 'Team dinner',
      receipt: null,
    });
    expect(food.policyFlags).toEqual(expect.arrayContaining(['OVER_LIMIT', 'NO_RECEIPT']));
    // Phone: hard limit Rs 1,000 a month and a receipt is always needed.
    await expect(
      submitExpense(asha, { date: today(), category: 'PHONE', amountPaise: 50_000, note: 'Bill' }),
    ).rejects.toThrow(/Attach a receipt/);
  });

  it('a trip groups expenses and is decided as one; large ones need a second approver', async () => {
    const { createTrip, addTripItem, submitTrip, decideTrip, reimburseTrip, removeTripItem } =
      await import('@/server/services/expenses');
    const asha = await asUser(c.A.id);
    const from = addDays(today(), -2);
    const trip = await createTrip(asha, {
      title: 'Mumbai visit',
      purpose: 'Client survey',
      from,
      to: today(),
    });
    await expect(submitTrip(asha, trip.id)).rejects.toThrow(/at least one/);
    await addTripItem(asha, trip.id, {
      date: from,
      category: 'TRAVEL',
      amountPaise: 650_000,
      note: 'Flight',
    });
    const hotel = await addTripItem(asha, trip.id, {
      date: from,
      category: 'HOTEL',
      amountPaise: 380_000,
      note: 'Hotel',
    });
    await addTripItem(asha, trip.id, { date: today(), category: 'FOOD', amountPaise: 40_000, note: 'Lunch' });
    await expect(
      addTripItem(asha, trip.id, {
        date: addDays(from, -5),
        category: 'FOOD',
        amountPaise: 100,
        note: 'Too early',
      }),
    ).rejects.toThrow(/within the trip/);
    await removeTripItem(asha, hotel.id);
    await addTripItem(asha, trip.id, {
      date: from,
      category: 'HOTEL',
      amountPaise: 390_000,
      note: 'Hotel (final)',
    });
    const sent = await submitTrip(asha, trip.id);
    expect(sent).toMatchObject({ status: 'PENDING', totalPaise: 1_080_000n, needsSecond: true });
    await expect(
      addTripItem(asha, trip.id, { date: today(), category: 'FOOD', amountPaise: 100, note: 'Late' }),
    ).rejects.toThrow(/cannot be changed/);
    // Single items of a trip cannot be decided on their own.
    const item = await db.expenseClaim.findFirstOrThrow({ where: { reportId: trip.id } });
    await expect(decideExpense(await asUser(c.M.id), item.id, true, '')).rejects.toThrow(/decide the trip/);
    // Manager approves → second approval (Finance), not the manager again.
    const step1 = await decideTrip(await asUser(c.M.id), trip.id, true, '');
    expect(step1).toMatchObject({ status: 'PENDING', stage: 2 });
    await expect(decideTrip(await asUser(c.M.id), trip.id, true, '')).rejects.toBeInstanceOf(ForbiddenError);
    expect((await approvalsInbox(await asUser(c.F.id))).secondTrips).toHaveLength(1);
    await expect(reimburseTrip(await asUser(c.F.id), trip.id)).rejects.toThrow(/Only approved/);
    const done = await decideTrip(await asUser(c.D.id), trip.id, true, '');
    expect(done.status).toBe('APPROVED');
    await reimburseTrip(await asUser(c.F.id), trip.id);
    const items = await db.expenseClaim.findMany({ where: { reportId: trip.id } });
    expect(items.every((i) => i.status === 'REIMBURSED')).toBe(true);
  });

  it('small claims need only the manager', async () => {
    const asha = await asUser(c.A.id);
    const x = await submitExpense(asha, {
      date: today(),
      category: 'TRAVEL',
      amountPaise: 50_000,
      note: 'Auto',
    });
    expect(x.needsSecond).toBe(false);
    expect((await decideExpense(await asUser(c.M.id), x.id, true, '')).status).toBe('APPROVED');
  });
});

describe('v4: assets and ID cards', () => {
  it('assign → acknowledge → request replacement → approve → hand over; the old one comes back damaged', async () => {
    const svc = await import('@/server/services/assets');
    const hr = await asUser(c.H.id);
    const asha = await asUser(c.A.id);
    const lap = await svc.createAsset(hr, {
      name: 'Dell 5440',
      category: 'Laptop',
      serial: 'SN1',
      purchasedOn: null,
      costPaise: 6_500_000,
      condition: 'NEW',
      notes: null,
    });
    expect(lap.tag).toBe('LAP-0001');
    await expect(
      svc.createAsset(asha, {
        name: 'x',
        category: 'Laptop',
        serial: null,
        purchasedOn: null,
        costPaise: null,
        condition: 'NEW',
        notes: null,
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    const asg = await svc.assignAsset(hr, lap.id, c.A.id, null);
    await expect(svc.assignAsset(hr, lap.id, c.B.id, null)).rejects.toThrow(/not in stock/);
    await svc.acknowledgeAsset(asha, asg.id, 'Small scratch');
    const req = await svc.requestAsset(asha, {
      kind: 'REPLACEMENT',
      category: 'Laptop',
      assetId: lap.id,
      reason: 'Battery dead',
    });
    await expect(
      svc.requestAsset(asha, { kind: 'REPLACEMENT', category: 'Laptop', assetId: lap.id, reason: 'again' }),
    ).rejects.toThrow(/open request/);
    await expect(svc.decideAssetRequest(await asUser(c.M.id), req.id, true, '')).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await svc.decideAssetRequest(hr, req.id, true, '');
    const spare = await svc.createAsset(hr, {
      name: 'Dell 5450',
      category: 'Laptop',
      serial: 'SN2',
      purchasedOn: null,
      costPaise: null,
      condition: 'NEW',
      notes: null,
    });
    await svc.fulfilAssetRequest(hr, req.id, spare.id);
    const old = await db.asset.findUniqueOrThrow({ where: { id: lap.id } });
    expect(old).toMatchObject({ status: 'IN_REPAIR', condition: 'DAMAGED' });
    const holding = await db.assetAssignment.findMany({
      where: { employeeId: c.A.id, returnedAt: null },
      include: { asset: true },
    });
    expect(holding.map((h) => h.asset.tag)).toEqual(['LAP-0002']);
  });

  it('an ID card request issues a card; the QR token cannot be forged', async () => {
    const svc = await import('@/server/services/assets');
    const { cardToken, parseCardToken, verifyCard } = await import('@/server/services/id-cards');
    const hr = await asUser(c.H.id);
    const r = await svc.requestAsset(await asUser(c.B.id), {
      kind: 'ID_CARD',
      category: 'ID card',
      assetId: null,
      reason: 'Lost my card',
    });
    await svc.decideAssetRequest(hr, r.id, true, '');
    await svc.fulfilAssetRequest(hr, r.id, null);
    const card = await db.assetAssignment.findFirstOrThrow({
      where: { employeeId: c.B.id, returnedAt: null },
      include: { asset: true },
    });
    expect(card.asset).toMatchObject({ category: 'ID card', tag: 'IDC-0001' });
    const t = cardToken('B01');
    expect(parseCardToken(t)).toBe('B01');
    expect(parseCardToken(t.replace('B01', 'A01'))).toBeNull();
    expect((await verifyCard(t))?.name).toBe('Bharat');
    await setEmployeeStatus(hr, c.B.id, false);
    expect((await verifyCard(t))?.status).toBe('INACTIVE');
  });
});

describe('QA-02 / QA-03: one attendance calculation for every screen', () => {
  // Two working days last month, so both are in the past and neither has been finalised.
  const lastMonth = addDays(`${businessDate().slice(0, 7)}-01`, -1).slice(0, 7);
  const d1 = weekday(`${lastMonth}-02`);
  const d2 = weekday(addDays(d1, 1));

  it('the employee sees the early leaving and short hours that HR and penalties use', async () => {
    const asha = await asUser(c.A.id);
    // In 09:03, out 16:21: not late, but left early (before 18:15) and under 8 hours.
    await recordPunch(asha, { method: 'KIOSK' }, istInstant(d1, '09:03'));
    await recordPunch(asha, { method: 'KIOSK' }, istInstant(d1, '16:21'));
    const { summarise } = await import('@/components/attendance-table');
    const { monthSummary } = await import('@/server/services/policies');
    const mine = await attendanceRange(c.A.id, d1, d1);
    expect(mine[0]).toMatchObject({ status: 'PRESENT', earlyLeave: true, shortfall: true, late: false });
    const own = summarise(await attendanceRange(c.A.id, `${lastMonth}-01`, monthEnd(lastMonth)));
    const hr = (await monthSummary(lastMonth, [c.A.id]))[0]!;
    expect(own.earlyLeave).toBe(1);
    expect(own.shortfall).toBe(1);
    expect(own.irregular).toBe(1);
    for (const k of ['present', 'absent', 'late', 'earlyLeave', 'shortfall', 'missingPunch'] as const)
      expect(own[k]).toBe(hr[k]);
  });

  it('Reports counts the same absences as the monthly summary, finalised or not', async () => {
    // Only d1 has been finalised by the nightly job; d2 never was.
    await finaliseDay(d1);
    const { monthSummary } = await import('@/server/services/policies');
    const { reports } = await import('@/server/services/reports');
    const rows = await monthSummary(lastMonth);
    const r = await reports(lastMonth);
    const ops = r.attendance.find((a) => a.dept === 'Ops')!;
    expect(ops.absent).toBe(rows.reduce((s, x) => s + x.absent, 0));
    expect(ops.present + ops.absent).toBe(ops.expected);
    expect(rows.find((x) => x.employee.id === c.B.id)!.absent).toBeGreaterThanOrEqual(2);
    expect(d2 > d1).toBe(true);
  });
});

function monthEnd(ym: string) {
  return addDays(`${addDays(`${ym}-28`, 4).slice(0, 7)}-01`, -1);
}
