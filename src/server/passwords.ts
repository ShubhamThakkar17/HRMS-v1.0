import 'server-only';
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { db } from './db';
import { writeAudit } from './services/audit';
import { requirePermission, type CurrentUser } from './rbac';
import { ForbiddenError, NotFoundError, UserError } from './errors';
import { passwordProblem, tempPasswordFrom } from '@/lib/password-rules';

const scrypt = promisify(scryptCb) as (
  pw: string,
  salt: Buffer,
  len: number,
  opts: object,
) => Promise<Buffer>;
const COST = 16384;

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, 64, { N: COST, r: 8, p: 1 });
  return ['scrypt', COST, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function verifyPassword(pw: string, stored: string | null | undefined): Promise<boolean> {
  if (!stored) {
    // Same work either way, so timing does not reveal who has a password.
    await scrypt(pw, randomBytes(16), 64, { N: COST, r: 8, p: 1 });
    return false;
  }
  const [alg, n, salt, hash] = stored.split('$');
  if (alg !== 'scrypt' || !n || !salt || !hash) return false;
  const want = Buffer.from(hash, 'base64');
  const got = await scrypt(pw, Buffer.from(salt, 'base64'), want.length, { N: Number(n), r: 8, p: 1 });
  return got.length === want.length && timingSafeEqual(got, want);
}

/**
 * HR (emp.edit) issues a temporary password, shown once, which must be changed at first sign-in.
 * Only a Super Admin can do this for someone who holds Super Admin (otherwise HR could take over that account).
 */
export async function issueTempPassword(actor: CurrentUser, employeeId: string): Promise<string> {
  requirePermission(actor, 'emp.edit');
  const e = await db.employee.findUnique({
    where: { id: employeeId },
    include: { roles: { include: { role: true } } },
  });
  if (!e) throw new NotFoundError('Employee');
  if (e.status !== 'ACTIVE') throw new UserError('This person is not active.');
  const targetIsAdmin = e.roles.some((r) => r.role.name === 'Super Admin');
  if (targetIsAdmin && actor.activeRole !== 'Super Admin')
    throw new ForbiddenError('Only a Super Admin can set a password for a Super Admin.');
  const pw = tempPasswordFrom(randomBytes(4));
  const passwordHash = await hashPassword(pw);
  await db.$transaction(async (tx) => {
    await tx.employee.update({
      where: { id: employeeId },
      data: { passwordHash, mustChangePassword: true, passwordSetAt: new Date() },
    });
    await writeAudit(tx, actor, 'password.temp', 'Employee', employeeId, { code: e.code });
  });
  return pw;
}

export async function changeOwnPassword(user: CurrentUser, current: string, next: string) {
  const e = await db.employee.findUniqueOrThrow({ where: { id: user.id } });
  if (!(await verifyPassword(current, e.passwordHash)))
    throw new UserError('Your current password is not right.');
  const problem = passwordProblem(next, e.email);
  if (problem) throw new UserError(problem);
  if (current === next) throw new UserError('Choose a new password, not the same one.');
  const passwordHash = await hashPassword(next);
  await db.$transaction(async (tx) => {
    await tx.employee.update({
      where: { id: user.id },
      data: { passwordHash, mustChangePassword: false, passwordSetAt: new Date() },
    });
    await writeAudit(tx, user, 'password.change', 'Employee', user.id, {});
  });
}
