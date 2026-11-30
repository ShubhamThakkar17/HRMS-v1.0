import 'server-only';
import { db } from '../db';
import { decrypt, encrypt } from '../crypto';
import { writeAudit } from './audit';
import { getSetting } from '../settings';
import { isLimited, recordEvent } from '../ratelimit';
import { requirePermission, type CurrentUser } from '../rbac';
import { UserError } from '../errors';
import { MAX_SAMPLES, MIN_SAMPLES, bestSimilarity, isDescriptor, samplesConsistent } from '@/lib/face';

export const FACE_CONSENT_VERSION = 'face-v2-2026-11';
const FAIL_LIMIT = 5;
const FAIL_WINDOW_MS = 10 * 60_000;

export async function enrolFace(user: CurrentUser, samples: unknown[], consentVersion: string) {
  if (consentVersion !== FACE_CONSENT_VERSION)
    throw new UserError('Please read and accept the current consent notice.');
  if (samples.length < MIN_SAMPLES || samples.length > MAX_SAMPLES)
    throw new UserError(`Capture between ${MIN_SAMPLES} and ${MAX_SAMPLES} angles.`);
  if (!samples.every(isDescriptor)) throw new UserError('The face samples were not valid. Please try again.');
  if (!samplesConsistent(samples))
    throw new UserError('The captures do not look like the same face. Start again with only you in view.');
  const blob = new Uint8Array(encrypt(Buffer.from(JSON.stringify(samples)), 'FACE_TEMPLATE_KEY'));
  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.faceTemplate.upsert({
      where: { employeeId: user.id },
      create: {
        employeeId: user.id,
        samples: blob,
        sampleCount: samples.length,
        consentAt: now,
        consentVersion,
      },
      update: { samples: blob, sampleCount: samples.length, consentAt: now, consentVersion },
    });
    await tx.consentRecord.updateMany({
      where: { employeeId: user.id, kind: 'FACE', withdrawnAt: null },
      data: { withdrawnAt: now },
    });
    await tx.consentRecord.create({
      data: { employeeId: user.id, kind: 'FACE', version: consentVersion, givenAt: now },
    });
    await writeAudit(tx, user, 'face.enrol', 'FaceTemplate', user.id, {
      samples: samples.length,
      consentVersion,
    });
  });
}

/** Withdrawing consent deletes the template and blocks face punch. */
export async function withdrawFace(user: CurrentUser) {
  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.faceTemplate.deleteMany({ where: { employeeId: user.id } });
    await tx.consentRecord.updateMany({
      where: { employeeId: user.id, kind: 'FACE', withdrawnAt: null },
      data: { withdrawnAt: now },
    });
    await writeAudit(tx, user, 'face.withdraw', 'FaceTemplate', user.id, {});
  });
}

export async function faceStatus(employeeId: string) {
  const t = await db.faceTemplate.findUnique({
    where: { employeeId },
    select: { sampleCount: true, consentAt: true, consentVersion: true, updatedAt: true },
  });
  return t;
}

/** Match on the server against the stored template. Rate limited to 5 failed matches per 10 minutes. */
export async function matchFace(
  user: CurrentUser,
  descriptor: unknown,
): Promise<{ similarity: number; threshold: number }> {
  if (!isDescriptor(descriptor)) throw new UserError('No usable face found. Please try again.');
  const failKey = `face-fail:${user.id}`;
  if (await isLimited(failKey, FAIL_LIMIT, FAIL_WINDOW_MS)) {
    throw new UserError(
      'Too many failed face matches. Try again in 10 minutes, or punch with manager approval.',
    );
  }
  const t = await db.faceTemplate.findUnique({ where: { employeeId: user.id } });
  if (!t) throw new UserError('Set up Face ID under My profile first.');
  const samples = JSON.parse(
    decrypt(Buffer.from(t.samples), 'FACE_TEMPLATE_KEY').toString('utf8'),
  ) as number[][];
  const { faceMinSimilarity } = await getSetting('punch');
  const s = bestSimilarity(samples, descriptor);
  if (s === null)
    throw new UserError('Your Face ID needs setting up again after the upgrade. Open My profile.');
  if (s < faceMinSimilarity) {
    await recordEvent(failKey);
    await writeAudit(db, user, 'face.mismatch', 'FaceTemplate', user.id, {
      similarity: s,
      threshold: faceMinSimilarity,
    });
    throw new UserError(
      `Your face did not match (score ${Math.round(s * 100)}%). Try again facing the light.`,
    );
  }
  return { similarity: s, threshold: faceMinSimilarity };
}

/** HR resets someone's Face ID so they enrol again (e.g. after a bad enrolment). */
export async function resetFace(actor: CurrentUser, employeeId: string) {
  requirePermission(actor, 'emp.edit');
  const now = new Date();
  await db.$transaction(async (tx) => {
    const { count } = await tx.faceTemplate.deleteMany({ where: { employeeId } });
    await tx.consentRecord.updateMany({
      where: { employeeId, kind: 'FACE', withdrawnAt: null },
      data: { withdrawnAt: now },
    });
    await writeAudit(tx, actor, 'face.reset', 'FaceTemplate', employeeId, { hadTemplate: count > 0 });
  });
}
