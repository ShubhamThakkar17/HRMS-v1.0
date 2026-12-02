import 'server-only';
import { z } from 'zod';
import { DEFAULT_POLICY, type AttendancePolicy } from '@/lib/attendance-rules';
import { db, type Tx } from './db';
import { DEFAULT_MIN_SIMILARITY } from '@/lib/face';

export const CHALLENGES = ['BLINK', 'TURN', 'SMILE'] as const;
export const PunchSettings = z.object({
  /** Smart Punch (face + GPS) on. */
  face: z.boolean(),
  /** Office code / QR fallback on. */
  kiosk: z.boolean(),
  /** Human similarity needed for a face match (0..1). */
  faceMinSimilarity: z.number().min(0.3).max(0.95),
  /** GPS worse than this sends site staff to the office code instead. */
  fallbackAccuracyM: z.number().int().min(10).max(150),
  /** Office code rotation. */
  kioskStepS: z.number().int().min(30).max(300),
  /** Liveness challenges to pick from at random, and the time allowed. */
  challenges: z.array(z.enum(CHALLENGES)).min(1),
  challengeTimeoutS: z.number().int().min(3).max(20),
});
export type PunchSettings = z.infer<typeof PunchSettings>;

export const RetentionSettings = z.object({ coordsDays: z.number().int().min(7).max(3650) });
export const TrackingSettings = z.object({
  intervalMin: z.number().int().min(1).max(60),
  retentionDays: z.number().int().min(7).max(365),
  stopMinutes: z.number().int().min(5).max(120),
});
export type TrackingSettings = z.infer<typeof TrackingSettings>;
export const SitesSettings = z.object({ defaultRadiusM: z.number().int().min(25).max(5000) });
export type SitesSettings = z.infer<typeof SitesSettings>;
export const LeaveSettings = z.object({
  /** How many days back a leave request may start (sick leave, forgotten requests). 0 = no backdating. */
  backdateDays: z.number().int().min(0).max(90),
});
export type LeaveSettings = z.infer<typeof LeaveSettings>;
export const ExpenseSettings = z.object({
  /** Claims and trips above this (paise) need a second approver after the manager. null = never. */
  secondApprovalAbovePaise: z.number().int().min(0).nullable(),
});
export type ExpenseSettings = z.infer<typeof ExpenseSettings>;
export const CompanySettings = z.object({ name: z.string().min(1) });
export const SheetsSettings = z.object({
  sheetId: z.string().default(''),
  lastSyncAt: z.string().default(''),
  lastSyncBy: z.string().default(''),
  lastResults: z
    .array(z.object({ tab: z.string(), ok: z.boolean(), rows: z.number(), error: z.string().optional() }))
    .default([]),
});

const DEFAULTS = {
  punch: {
    face: true,
    kiosk: true,
    faceMinSimilarity: DEFAULT_MIN_SIMILARITY,
    fallbackAccuracyM: 50,
    kioskStepS: 60,
    challenges: [...CHALLENGES],
    challengeTimeoutS: 5,
  },
  tracking: { intervalMin: 10, retentionDays: 90, stopMinutes: 15 },
  sites: { defaultRadiusM: 100 },
  leave: { backdateDays: 30 },
  expenses: { secondApprovalAbovePaise: 1_000_000 as number | null },
  retention: { coordsDays: 90 },
  company: { name: 'Silver Touch' },
  sheets: { sheetId: process.env.GOOGLE_SHEET_ID ?? '', lastSyncAt: '', lastSyncBy: '', lastResults: [] },
};
const SCHEMAS = {
  punch: PunchSettings,
  tracking: TrackingSettings,
  sites: SitesSettings,
  leave: LeaveSettings,
  expenses: ExpenseSettings,
  retention: RetentionSettings,
  company: CompanySettings,
  sheets: SheetsSettings,
};
type Key = keyof typeof DEFAULTS;
type Value<K extends Key> = z.infer<(typeof SCHEMAS)[K]>;

export async function getSetting<K extends Key>(key: K, tx: Tx = db): Promise<Value<K>> {
  const row = await tx.setting.findUnique({ where: { key } });
  const parsed = SCHEMAS[key].safeParse({ ...DEFAULTS[key], ...((row?.value as object) ?? {}) });
  return (parsed.success ? parsed.data : DEFAULTS[key]) as Value<K>;
}

export async function setSetting<K extends Key>(key: K, value: Value<K>, tx: Tx = db): Promise<void> {
  const v = SCHEMAS[key].parse(value);
  await tx.setting.upsert({ where: { key }, create: { key, value: v }, update: { value: v } });
}

/** The attendance policy for an employee: their own group, else the default group, else built-in defaults. */
export async function policyFor(
  tx: Tx,
  shiftPolicyId: string | null,
): Promise<AttendancePolicy & { id: string | null; name: string }> {
  const p =
    (shiftPolicyId ? await tx.shiftPolicy.findUnique({ where: { id: shiftPolicyId } }) : null) ??
    (await tx.shiftPolicy.findFirst({ where: { isDefault: true } }));
  return p ?? { id: null, name: 'Default', ...DEFAULT_POLICY };
}
