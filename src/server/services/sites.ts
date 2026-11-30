import 'server-only';
import type { SiteKind } from '@prisma/client';
import { db } from '../db';
import { writeAudit } from './audit';
import { requirePermission, type CurrentUser } from '../rbac';
import { NotFoundError, UserError } from '../errors';

export interface SiteInput {
  id?: string;
  code: string;
  name: string;
  kind: SiteKind;
  address: string | null;
  lat: number;
  lng: number;
  radiusM: number;
  faceEnabled: boolean;
  active: boolean;
}

/** Work sites: head office, branches, plants and client sites. HR Admin (sites.manage). */
export async function listSites() {
  return db.office.findMany({
    orderBy: [{ active: 'desc' }, { code: 'asc' }],
    include: { _count: { select: { assigned: true, employees: true } } },
  });
}

export async function upsertSite(user: CurrentUser, input: SiteInput) {
  requirePermission(user, 'sites.manage');
  return db.$transaction(async (tx) => {
    const { id, ...data } = input;
    const clash = await tx.office.findUnique({ where: { code: data.code } });
    if (clash && clash.id !== id) throw new UserError('Another site uses that code.');
    const before = id ? await tx.office.findUnique({ where: { id } }) : null;
    if (id && !before) throw new NotFoundError('Site');
    if (before && !data.active) {
      const home = await tx.employee.count({ where: { officeId: id, status: 'ACTIVE' } });
      if (home) throw new UserError(`${home} active people have this as their home site. Move them first.`);
    }
    const o = id ? await tx.office.update({ where: { id }, data }) : await tx.office.create({ data });
    await writeAudit(tx, user, id ? 'site.update' : 'site.create', 'Office', o.id, { before, after: o });
    return o;
  });
}

/** Replace the list of people assigned to a site (besides those whose home site it is). */
export async function setSiteStaff(user: CurrentUser, officeId: string, employeeIds: string[]) {
  requirePermission(user, 'sites.manage');
  const ids = [...new Set(employeeIds)];
  return db.$transaction(async (tx) => {
    const o = await tx.office.findUnique({ where: { id: officeId }, include: { assigned: true } });
    if (!o) throw new NotFoundError('Site');
    const before = o.assigned.map((s) => s.employeeId);
    await tx.employeeSite.deleteMany({ where: { officeId, employeeId: { notIn: ids } } });
    await tx.employeeSite.createMany({
      data: ids.map((employeeId) => ({ employeeId, officeId })),
      skipDuplicates: true,
    });
    await writeAudit(tx, user, 'site.staff', 'Office', officeId, {
      code: o.code,
      added: ids.filter((i) => !before.includes(i)),
      removed: before.filter((i) => !ids.includes(i)),
    });
  });
}
