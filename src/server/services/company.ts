import 'server-only';
import { db } from '../db';
import { writeAudit } from './audit';
import { rebuildAttendanceDay } from './attendance';
import {
  getSetting,
  setSetting,
  type LeaveSettings,
  type PunchSettings,
  type SitesSettings,
  type TrackingSettings,
} from '../settings';
import { requirePermission, type CurrentUser } from '../rbac';
import { NotFoundError, UserError } from '../errors';
import { businessDate, fromDbDate, toDbDate, type ISODate } from '@/lib/dates';

async function rebuildEveryoneOn(date: ISODate) {
  if (date > businessDate()) return;
  const emps = await db.employee.findMany({ where: { status: 'ACTIVE' }, select: { id: true } });
  for (const e of emps)
    await db.$transaction((tx) => rebuildAttendanceDay(tx, e.id, date, { finalise: date < businessDate() }));
}

export async function addHoliday(
  user: CurrentUser,
  input: { date: ISODate; name: string; officeId: string | null },
) {
  requirePermission(user, 'holidays.manage');
  const h = await db.$transaction(async (tx) => {
    const dup = await tx.holiday.findFirst({
      where: { date: toDbDate(input.date), officeId: input.officeId },
    });
    if (dup) throw new UserError('There is already a holiday on that date.');
    const h = await tx.holiday.create({
      data: { date: toDbDate(input.date), name: input.name.trim(), officeId: input.officeId },
    });
    await writeAudit(tx, user, 'holiday.add', 'Holiday', h.id, input);
    return h;
  });
  await rebuildEveryoneOn(input.date);
  return h;
}

export async function removeHoliday(user: CurrentUser, id: string) {
  requirePermission(user, 'holidays.manage');
  const h = await db.$transaction(async (tx) => {
    const h = await tx.holiday.findUnique({ where: { id } });
    if (!h) throw new NotFoundError('Holiday');
    await tx.holiday.delete({ where: { id } });
    await writeAudit(tx, user, 'holiday.remove', 'Holiday', id, { date: fromDbDate(h.date), name: h.name });
    return h;
  });
  await rebuildEveryoneOn(fromDbDate(h.date));
}

export async function postAnnouncement(
  user: CurrentUser,
  input: { title: string; body: string; pinned: boolean },
) {
  requirePermission(user, 'announce.post');
  return db.$transaction(async (tx) => {
    const a = await tx.announcement.create({ data: { ...input, authorId: user.id } });
    await writeAudit(tx, user, 'announcement.post', 'Announcement', a.id, { title: input.title });
    return a;
  });
}

export async function updateAnnouncement(
  user: CurrentUser,
  id: string,
  patch: { pinned?: boolean; remove?: boolean },
) {
  requirePermission(user, 'announce.post');
  return db.$transaction(async (tx) => {
    const a = await tx.announcement.findUnique({ where: { id } });
    if (!a) throw new NotFoundError('Announcement');
    if (patch.remove) {
      await tx.announcement.delete({ where: { id } });
      await writeAudit(tx, user, 'announcement.remove', 'Announcement', id, { title: a.title });
      return;
    }
    await tx.announcement.update({ where: { id }, data: { pinned: !!patch.pinned } });
    await writeAudit(tx, user, 'announcement.pin', 'Announcement', id, { pinned: !!patch.pinned });
  });
}

export async function updatePunchSettings(
  user: CurrentUser,
  v: {
    punch: PunchSettings;
    tracking: TrackingSettings;
    sites: SitesSettings;
    coordsDays: number;
    leave: LeaveSettings;
  },
) {
  requirePermission(user, 'settings.manage');
  const before = {
    punch: await getSetting('punch'),
    tracking: await getSetting('tracking'),
    sites: await getSetting('sites'),
    retention: await getSetting('retention'),
    leave: await getSetting('leave'),
  };
  await db.$transaction(async (tx) => {
    await setSetting('punch', v.punch, tx);
    await setSetting('tracking', v.tracking, tx);
    await setSetting('sites', v.sites, tx);
    await setSetting('retention', { coordsDays: v.coordsDays }, tx);
    await setSetting('leave', v.leave, tx);
    await writeAudit(tx, user, 'settings.punch', 'Setting', 'punch', {
      before,
      after: {
        punch: v.punch,
        tracking: v.tracking,
        sites: v.sites,
        retention: { coordsDays: v.coordsDays },
      },
    });
  });
}

export async function setSheetId(user: CurrentUser, sheetId: string) {
  requirePermission(user, 'sheets.sync');
  const cur = await getSetting('sheets');
  await db.$transaction(async (tx) => {
    await setSetting('sheets', { ...cur, sheetId }, tx);
    await writeAudit(tx, user, 'sheets.link', 'Setting', 'sheets', { before: cur.sheetId, after: sheetId });
  });
}
