import 'server-only';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { db } from '../db';
import { writeAudit } from './audit';
import { putObject, sniffType } from './storage';
import { requirePermission, type CurrentUser } from '../rbac';
import { ForbiddenError, NotFoundError, UserError } from '../errors';

const PHOTO_TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
export const MAX_PHOTO_BYTES = 3 * 1024 * 1024;

/** ID-card photo (a normal photo for the card; Face ID never stores photos). Self, or HR (emp.edit / assets.manage). */
export async function setPhoto(actor: CurrentUser, employeeId: string, file: File | null) {
  const self = actor.id === employeeId;
  if (!self && !actor.permissions.has('emp.edit') && !actor.permissions.has('assets.manage'))
    throw new ForbiddenError();
  if (!file || file.size === 0) throw new UserError('Choose a photo.');
  if (file.size > MAX_PHOTO_BYTES) throw new UserError('Photos must be 3 MB or smaller.');
  const buf = Buffer.from(await file.arrayBuffer());
  const type = sniffType(buf);
  if (!type || !PHOTO_TYPES[type]) throw new UserError('Use a JPG, PNG or WebP photo.');
  const e = await db.employee.findUnique({ where: { id: employeeId } });
  if (!e) throw new NotFoundError('Employee');
  const key = `photos/${employeeId}/${randomUUID()}.${PHOTO_TYPES[type]}`;
  await putObject(key, buf, type);
  await db.$transaction(async (tx) => {
    await tx.employee.update({ where: { id: employeeId }, data: { photoKey: key } });
    await writeAudit(tx, actor, 'employee.photo', 'Employee', employeeId, { code: e.code, self });
  });
}

function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error('AUTH_SECRET is not set');
  return s;
}

/** The token printed in the ID card's QR code: employee code plus a signature, so cards cannot be forged. */
export function cardToken(code: string): string {
  const sig = createHmac('sha256', secret()).update(`idcard:${code}`).digest('base64url').slice(0, 16);
  return `${code}.${sig}`;
}

export function parseCardToken(token: string): string | null {
  const i = token.lastIndexOf('.');
  if (i < 1) return null;
  const code = token.slice(0, i);
  const want = Buffer.from(cardToken(code));
  const got = Buffer.from(token);
  return want.length === got.length && timingSafeEqual(want, got) ? code : null;
}

/** What a guard sees after scanning a card: only enough to confirm the person works here. */
export async function verifyCard(token: string) {
  const code = parseCardToken(token);
  if (!code) return null;
  const e = await db.employee.findUnique({
    where: { code },
    select: {
      id: true,
      name: true,
      title: true,
      dept: true,
      status: true,
      photoKey: true,
      entity: { select: { shortName: true } },
    },
  });
  return e;
}

export async function cardsFor(actor: CurrentUser, ids: string[]) {
  requirePermission(actor, 'assets.manage');
  return db.employee.findMany({
    where: { id: { in: ids }, status: 'ACTIVE' },
    orderBy: { name: 'asc' },
    select: {
      id: true,
      code: true,
      name: true,
      title: true,
      dept: true,
      phone: true,
      bloodGroup: true,
      emergencyPhone: true,
      photoKey: true,
      joinedOn: true,
      entity: { select: { name: true, shortName: true } },
      office: { select: { name: true, address: true } },
    },
  });
}
