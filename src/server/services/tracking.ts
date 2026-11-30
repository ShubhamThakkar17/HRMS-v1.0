import 'server-only';
import { db } from '../db';
import { writeAudit } from './audit';
import { getSetting } from '../settings';
import { rateLimit } from '../ratelimit';
import { requirePermission, type CurrentUser } from '../rbac';
import { ForbiddenError, NotFoundError, UserError } from '../errors';
import { businessDate, toDbDate, type ISODate } from '@/lib/dates';
import { spoofSignals } from '@/lib/spoof';
import { analyseRoute } from '@/lib/route';
import { haversineM } from '@/lib/geo';

export const TRACKING_CONSENT_VERSION = 'tracking-v1-2026-11';

/** On duty = checked in today and not yet checked out (rejected punches do not count). */
async function onDuty(employeeId: string, date = businessDate()) {
  const punches = await db.punch.findMany({
    where: { employeeId, businessDate: toDbDate(date), review: { not: 'REJECTED' } },
    select: { direction: true },
  });
  return punches.some((p) => p.direction === 'IN') && !punches.some((p) => p.direction === 'OUT');
}

export async function trackingStatus(user: CurrentUser) {
  if (!user.fieldStaff) return { fieldStaff: false as const };
  const [consent, duty, settings] = await Promise.all([
    db.consentRecord.findFirst({ where: { employeeId: user.id, kind: 'TRACKING', withdrawnAt: null } }),
    onDuty(user.id),
    getSetting('tracking'),
  ]);
  return { fieldStaff: true as const, consented: !!consent, onDuty: duty, intervalMin: settings.intervalMin };
}

export async function setTrackingConsent(user: CurrentUser, give: boolean) {
  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.consentRecord.updateMany({
      where: { employeeId: user.id, kind: 'TRACKING', withdrawnAt: null },
      data: { withdrawnAt: now },
    });
    if (give)
      await tx.consentRecord.create({
        data: { employeeId: user.id, kind: 'TRACKING', version: TRACKING_CONSENT_VERSION, givenAt: now },
      });
    await writeAudit(tx, user, give ? 'tracking.consent' : 'tracking.withdraw', 'Employee', user.id, {
      version: TRACKING_CONSENT_VERSION,
    });
  });
}

export interface PingInput {
  lat: number;
  lng: number;
  accuracyM: number;
  speedMps?: number | null;
  battery?: number | null;
  charging?: boolean | null;
}

/** Store one live-location ping. Only field staff, only with consent, only while punched in. */
export async function recordPing(user: CurrentUser, p: PingInput) {
  if (!user.fieldStaff) throw new ForbiddenError('Live location is only for field staff.');
  if (!(await rateLimit(`ping:${user.id}`, 6, 60_000))) throw new UserError('Too many location updates.');
  const [consent, duty] = await Promise.all([
    db.consentRecord.findFirst({ where: { employeeId: user.id, kind: 'TRACKING', withdrawnAt: null } }),
    onDuty(user.id),
  ]);
  if (!consent)
    throw Object.assign(new UserError('Live location needs your consent first.'), { code: 'NEEDS_CONSENT' });
  if (!duty)
    throw Object.assign(new UserError('You are not punched in, so location is not shared.'), {
      code: 'OFF_DUTY',
    });
  const recent = await db.locationPing.findMany({
    where: { employeeId: user.id },
    orderBy: { at: 'desc' },
    take: 5,
  });
  const at = new Date();
  const signals = spoofSignals(
    { ...p, at },
    recent.map((r) => ({ lat: r.lat, lng: r.lng, accuracyM: r.accuracyM, at: r.at })),
  );
  return db.locationPing.create({
    data: {
      employeeId: user.id,
      at,
      businessDate: toDbDate(businessDate(at)),
      lat: p.lat,
      lng: p.lng,
      accuracyM: Math.round(p.accuracyM),
      speedMps: p.speedMps ?? null,
      battery: p.battery ?? null,
      charging: p.charging ?? null,
      spoofSignals: signals,
    },
    select: { id: true, at: true },
  });
}

/** Whose locations the viewer may see: everyone (att.all) or their direct reports. */
function scope(user: CurrentUser) {
  requirePermission(user, 'tracking.view');
  return user.permissions.has('att.all') ? {} : { managerId: user.id };
}

/** Field staff with their latest ping today and whether they are on duty. */
export async function liveTeam(user: CurrentUser) {
  const where = { status: 'ACTIVE' as const, fieldStaff: true, ...scope(user) };
  const today = businessDate();
  const staff = await db.employee.findMany({
    where,
    orderBy: { name: 'asc' },
    select: { id: true, code: true, name: true, dept: true },
  });
  const ids = staff.map((s) => s.id);
  const [pings, punches, consents] = await Promise.all([
    db.locationPing.findMany({
      where: { employeeId: { in: ids }, businessDate: toDbDate(today) },
      orderBy: { at: 'desc' },
      distinct: ['employeeId'],
    }),
    db.punch.findMany({
      where: { employeeId: { in: ids }, businessDate: toDbDate(today), review: { not: 'REJECTED' } },
      select: { employeeId: true, direction: true, at: true },
    }),
    db.consentRecord.findMany({
      where: { employeeId: { in: ids }, kind: 'TRACKING', withdrawnAt: null },
      select: { employeeId: true },
    }),
  ]);
  const { intervalMin } = await getSetting('tracking');
  return staff.map((s) => {
    const mine = punches.filter((p) => p.employeeId === s.id);
    const last = pings.find((p) => p.employeeId === s.id) ?? null;
    const inAt = mine.find((p) => p.direction === 'IN')?.at ?? null;
    const outAt = mine.find((p) => p.direction === 'OUT')?.at ?? null;
    const duty = !!inAt && !outAt;
    const stale = !!last && Date.now() - last.at.getTime() > intervalMin * 60_000 * 2.5;
    return {
      ...s,
      consented: consents.some((c) => c.employeeId === s.id),
      onDuty: duty,
      inAt,
      outAt,
      last: last && {
        lat: last.lat,
        lng: last.lng,
        at: last.at,
        accuracyM: last.accuracyM,
        battery: last.battery,
        charging: last.charging,
        spoof: last.spoofSignals,
      },
      paused: duty && (!last || stale),
    };
  });
}

/** One person's route for a day: pings, punches, tracked segments, gaps, stops and distance. */
export async function routeFor(user: CurrentUser, employeeId: string, date: ISODate) {
  const where = scope(user);
  const e = await db.employee.findFirst({
    where: { id: employeeId, ...where },
    select: { id: true, code: true, name: true, dept: true, fieldStaff: true },
  });
  if (!e) throw new NotFoundError('Person');
  const [pings, punches, tracking, offices] = await Promise.all([
    db.locationPing.findMany({ where: { employeeId, businessDate: toDbDate(date) }, orderBy: { at: 'asc' } }),
    db.punch.findMany({
      where: { employeeId, businessDate: toDbDate(date) },
      orderBy: { at: 'asc' },
      select: { direction: true, at: true, lat: true, lng: true, method: true, review: true },
    }),
    getSetting('tracking'),
    db.office.findMany({
      where: { active: true },
      select: { id: true, name: true, lat: true, lng: true, radiusM: true },
    }),
  ]);
  const route = analyseRoute(
    pings.map((p) => ({ lat: p.lat, lng: p.lng, at: p.at, accuracyM: p.accuracyM })),
    { intervalMin: tracking.intervalMin, stopMin: tracking.stopMinutes },
  );
  const nearSite = (lat: number, lng: number) => {
    let best: { name: string; d: number } | null = null;
    for (const o of offices) {
      const d = haversineM(lat, lng, o.lat, o.lng);
      if (d <= Math.max(o.radiusM, 150) && (!best || d < best.d)) best = { name: o.name, d };
    }
    return best?.name ?? null;
  };
  await db.$transaction((tx) => writeAudit(tx, user, 'tracking.view', 'Employee', employeeId, { date }));
  return {
    employee: e,
    pings: pings.map((p) => ({
      lat: p.lat,
      lng: p.lng,
      at: p.at,
      accuracyM: p.accuracyM,
      battery: p.battery,
      spoof: p.spoofSignals,
    })),
    punches,
    stops: route.stops.map((s) => ({ ...s, site: nearSite(s.lat, s.lng) })),
    gaps: route.gaps,
    segments: route.segments.map((seg) => seg.map((p) => [p.lat, p.lng] as [number, number])),
    distanceM: route.distanceM,
    offices,
  };
}
