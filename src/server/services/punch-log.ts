import 'server-only';
import { db } from '../db';
import { requirePermission, type CurrentUser } from '../rbac';
import { toDbDate, type ISODate } from '@/lib/dates';

/** Every punch on a day for the people the viewer may see: everyone (att.all) or their direct reports. */
export async function punchLog(user: CurrentUser, date: ISODate, employeeId?: string) {
  requirePermission(user, 'team.view');
  const all = user.permissions.has('att.all');
  const people = await db.employee.findMany({
    where: { status: 'ACTIVE', ...(all ? {} : { managerId: user.id }), id: { not: user.id } },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, code: true, dept: true },
  });
  const ids = employeeId
    ? people.filter((p) => p.id === employeeId).map((p) => p.id)
    : people.map((p) => p.id);
  const [punches, offices] = await Promise.all([
    db.punch.findMany({
      where: { employeeId: { in: ids }, businessDate: toDbDate(date) },
      orderBy: { at: 'asc' },
      include: {
        employee: { select: { id: true, name: true, code: true } },
        office: { select: { name: true } },
      },
    }),
    db.office.findMany({
      where: { active: true },
      select: { name: true, lat: true, lng: true, radiusM: true },
    }),
  ]);
  return { people, punches, offices };
}
