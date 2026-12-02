import 'server-only';
import { db } from '../db';
import { getSetting } from '../settings';
import { recordPunch, type PunchInput } from './attendance';
import { matchFace } from './face';
import { resolveKioskCode } from './kiosk';
import { rateLimit } from '../ratelimit';
import type { CurrentUser } from '../rbac';
import { UserError } from '../errors';
import { evaluateGeoPunch, fmtDistance, MAX_ACCURACY_M, type Reading } from '@/lib/geo';
import { spoofSignals } from '@/lib/spoof';

export const LOCATION_CONSENT_VERSION = 'location-v2-2026-11';

/**
 * Punch methods (v3):
 *  - FACE  "Smart Punch": on-device face match + liveness, with GPS in the same flow (default)
 *  - KIOSK office code / QR: fallback when GPS is poor indoors
 *  - GEO   "GPS only" when Face ID cannot be used: counts straight away inside an assigned site;
 *          outside a site (or with a spoofing signal) it goes to the manager
 * Web check-in was retired: a button with no location or IP check proves nothing.
 */
export interface PunchRequest {
  method: 'GEO' | 'FACE' | 'KIOSK' | 'WEB';
  location?: Reading | null;
  descriptor?: number[] | null;
  code?: string | null;
  locationConsent?: boolean;
  /** GEO only: Face ID could not be used on this device. */
  faceFailed?: boolean;
  liveness?: { challenge: string; live: number | null; real: number | null; ms: number } | null;
  deviceInfo?: string | null;
}

/** A user-facing error with a machine code the punch screen can act on. */
export class PunchError extends UserError {
  constructor(
    message: string,
    public code: 'POOR_ACCURACY' | 'OUTSIDE_ALLOWED' | 'NEEDS_CONSENT' | 'FACE_NOT_ENROLLED' | 'RETIRED',
  ) {
    super(message);
  }
}

async function ensureLocationConsent(user: CurrentUser, given: boolean | undefined) {
  const has = await db.consentRecord.findFirst({
    where: { employeeId: user.id, kind: 'LOCATION', withdrawnAt: null },
  });
  if (has) return;
  if (!given)
    throw new PunchError('Please read the location notice and agree before punching.', 'NEEDS_CONSENT');
  await db.consentRecord.create({
    data: { employeeId: user.id, kind: 'LOCATION', version: LOCATION_CONSENT_VERSION },
  });
}

/** Validate a punch against company, site and personal rules, then record it. Distances are always computed here. */
export async function handlePunch(user: CurrentUser, req: PunchRequest) {
  if (req.method === 'WEB')
    throw new PunchError('Web check-in has been retired. Use Smart Punch or the office code.', 'RETIRED');
  if (!(await rateLimit(`punch:${user.id}`, 10, 60_000)))
    throw new UserError('Too many punch attempts. Wait a minute and try again.');
  const [settings, offices, me] = await Promise.all([
    getSetting('punch'),
    db.office.findMany({ where: { active: true } }),
    db.employee.findUniqueOrThrow({
      where: { id: user.id },
      select: {
        geoRule: true,
        geoStrict: true,
        fieldStaff: true,
        zones: true,
        sites: { select: { officeId: true } },
      },
    }),
  ]);
  const home = offices.find((o) => o.id === user.officeId) ?? null;
  const assignedSiteIds = [
    ...new Set([...me.sites.map((s) => s.officeId), ...(user.officeId ? [user.officeId] : [])]),
  ];

  const geo = async () => {
    if (!req.location) throw new UserError('Your location is needed for this punch.');
    await ensureLocationConsent(user, req.locationConsent);
    // Site staff need a good fix (else: office code); field staff are accepted up to the hard limit.
    const maxAcc = me.fieldStaff ? MAX_ACCURACY_M : settings.fallbackAccuracyM;
    const d = evaluateGeoPunch(
      {
        workMode: user.workMode,
        rule: me.geoRule,
        strict: me.geoStrict,
        fieldStaff: me.fieldStaff,
        assignedSiteIds,
      },
      offices,
      me.zones,
      req.location,
      maxAcc,
    );
    if (!d.ok) {
      if (d.reason === 'INACCURATE') {
        throw new PunchError(
          `GPS is only accurate to ±${Math.round(req.location.accuracyM)} m here (we need ±${maxAcc} m). Use the office code on the reception screen, or step outside and try again.`,
          'POOR_ACCURACY',
        );
      }
      if (d.reason === 'OUTSIDE_ALLOWED') {
        throw new PunchError(
          `You are ${fmtDistance(d.distanceM)} from ${d.nearestName}. Punches are only allowed at your work sites. Move closer, or ask HR for a correction.`,
          'OUTSIDE_ALLOWED',
        );
      }
      if (d.reason === 'NO_AREAS')
        throw new UserError('No work site is set up for you yet. Ask HR to assign one.');
      throw new UserError('Your location could not be read. Please try again.');
    }
    // Spoofing signals against this person's recent punches with coordinates.
    const recent = await db.punch.findMany({
      where: { employeeId: user.id, lat: { not: null }, lng: { not: null }, method: { not: 'KIOSK' } },
      orderBy: { at: 'desc' },
      take: 5,
      select: { lat: true, lng: true, accuracyM: true, at: true },
    });
    const signals = spoofSignals(
      { ...req.location, at: new Date() },
      recent.map((p) => ({ lat: p.lat!, lng: p.lng!, accuracyM: p.accuracyM ?? 0, at: p.at })),
    );
    return {
      fields: {
        lat: req.location.lat,
        lng: req.location.lng,
        accuracyM: Math.round(req.location.accuracyM),
        distanceM: d.distanceM,
        officeId: d.officeId,
        zoneName: d.zoneName,
        inside: d.insideGeofence,
        flag: d.flag,
        spoofSignals: signals,
      } satisfies Partial<PunchInput>,
      reviewReason: (d.flag
        ? 'OUTSIDE_GEOFENCE'
        : signals.length
          ? 'SPOOF_SIGNAL'
          : null) as PunchInput['reviewReason'],
    };
  };

  switch (req.method) {
    case 'FACE': {
      if (!settings.face || home?.faceEnabled === false)
        throw new UserError('Smart Punch is turned off for your site. Use the office code.');
      const where = await geo();
      if (!req.liveness) throw new UserError('The liveness check did not finish. Please try again.');
      const { similarity } = await matchFace(user, req.descriptor);
      return recordPunch(user, {
        method: 'FACE',
        ...where.fields,
        faceScore: similarity,
        reviewReason: where.reviewReason,
        deviceInfo: req.deviceInfo,
        liveness: req.liveness,
      });
    }
    case 'GEO': {
      if (!req.faceFailed) throw new UserError('Use Smart Punch, or GPS only if Face ID does not work.');
      const where = await geo();
      // Inside an assigned site with a clean fix: counts at once. Otherwise the manager decides.
      const reviewReason =
        where.reviewReason ?? (where.fields.inside ? null : ('FACE_FAILED' as PunchInput['reviewReason']));
      return recordPunch(user, {
        method: 'GEO',
        ...where.fields,
        reviewReason,
        deviceInfo: req.deviceInfo,
      });
    }
    case 'KIOSK': {
      if (!settings.kiosk) throw new UserError('Office codes are turned off.');
      const code = (req.code ?? '').replace(/\s/g, '');
      if (!/^\d{6}$/.test(code)) throw new UserError('Enter the 6-digit code shown on the office screen.');
      const device = await resolveKioskCode(code, settings.kioskStepS);
      if (!device)
        throw new UserError('That code has expired or is not valid. Enter the code on the screen now.');
      return recordPunch(user, {
        method: 'KIOSK',
        lat: device.office.lat,
        lng: device.office.lng,
        accuracyM: 0,
        distanceM: 0,
        officeId: device.office.id,
        inside: true,
        deviceInfo: `kiosk:${device.id}`,
      });
    }
  }
}
