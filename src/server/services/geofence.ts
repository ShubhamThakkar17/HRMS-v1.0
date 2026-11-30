import 'server-only';
import type { GeoRule } from '@prisma/client';
import { db } from '../db';
import { writeAudit } from './audit';
import { requirePermission, type CurrentUser } from '../rbac';
import { NotFoundError, UserError } from '../errors';

export interface PunchRules {
  rule: GeoRule;
  strict: boolean;
  fieldStaff: boolean;
  siteIds: string[];
  shiftPolicyId: string | null;
}

/** Change where and how one employee may punch (emp.edit): rule, block/flag, field mode, sites, policy group. */
export async function setGeoPolicy(user: CurrentUser, employeeId: string, v: PunchRules) {
  requirePermission(user, 'emp.edit');
  return db.$transaction(async (tx) => {
    const e = await tx.employee.findUnique({
      where: { id: employeeId },
      include: { _count: { select: { zones: true } }, sites: { select: { officeId: true } } },
    });
    if (!e) throw new NotFoundError('Employee');
    if (v.rule === 'ZONES_ONLY' && e._count.zones === 0)
      throw new UserError('Add at least one zone before choosing "zones only".');
    const siteIds = [...new Set(v.siteIds)];
    if (siteIds.length) {
      const found = await tx.office.count({ where: { id: { in: siteIds } } });
      if (found !== siteIds.length) throw new UserError('One of the chosen sites no longer exists.');
    }
    if (v.rule === 'ASSIGNED_SITES' && !siteIds.length && !e.officeId)
      throw new UserError('Assign at least one work site first.');
    if (v.shiftPolicyId && !(await tx.shiftPolicy.findUnique({ where: { id: v.shiftPolicyId } })))
      throw new UserError('That attendance policy no longer exists.');
    await tx.employee.update({
      where: { id: employeeId },
      data: {
        geoRule: v.rule,
        geoStrict: v.strict,
        fieldStaff: v.fieldStaff,
        shiftPolicyId: v.shiftPolicyId,
      },
    });
    await tx.employeeSite.deleteMany({ where: { employeeId, officeId: { notIn: siteIds } } });
    await tx.employeeSite.createMany({
      data: siteIds.map((officeId) => ({ employeeId, officeId })),
      skipDuplicates: true,
    });
    await writeAudit(tx, user, 'geofence.policy', 'Employee', employeeId, {
      code: e.code,
      before: {
        rule: e.geoRule,
        strict: e.geoStrict,
        fieldStaff: e.fieldStaff,
        sites: e.sites.map((s) => s.officeId),
        shiftPolicyId: e.shiftPolicyId,
      },
      after: { ...v, siteIds },
    });
  });
}

export async function addGeoZone(
  user: CurrentUser,
  employeeId: string,
  zone: { name: string; lat: number; lng: number; radiusM: number },
) {
  requirePermission(user, 'emp.edit');
  return db.$transaction(async (tx) => {
    const e = await tx.employee.findUnique({
      where: { id: employeeId },
      include: { _count: { select: { zones: true } } },
    });
    if (!e) throw new NotFoundError('Employee');
    if (e._count.zones >= 20) throw new UserError('A person can have at most 20 zones.');
    const z = await tx.geoZone.create({ data: { employeeId, ...zone } });
    await writeAudit(tx, user, 'geofence.zone.add', 'Employee', employeeId, { code: e.code, zone });
    return z;
  });
}

export async function removeGeoZone(user: CurrentUser, zoneId: string) {
  requirePermission(user, 'emp.edit');
  return db.$transaction(async (tx) => {
    const z = await tx.geoZone.findUnique({
      where: { id: zoneId },
      include: { employee: { include: { _count: { select: { zones: true } } } } },
    });
    if (!z) throw new NotFoundError('Zone');
    if (z.employee.geoRule === 'ZONES_ONLY' && z.employee._count.zones <= 1) {
      throw new UserError('This is their only zone and they punch in zones only. Change the rule first.');
    }
    await tx.geoZone.delete({ where: { id: zoneId } });
    await writeAudit(tx, user, 'geofence.zone.remove', 'Employee', z.employeeId, {
      code: z.employee.code,
      zone: z.name,
    });
  });
}
