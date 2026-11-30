// Attendance penalties (Keka-style): every N occurrences in a month deducts days,
// from a chosen leave type while balance lasts, otherwise as loss of pay.

export type PenaltyTriggerCode = 'LATE' | 'EARLY_LEAVE' | 'MISSING_PUNCH' | 'SHORTFALL' | 'ABSENT';

export const TRIGGER_LABEL: Record<PenaltyTriggerCode, string> = {
  LATE: 'Late arrival',
  EARLY_LEAVE: 'Early leaving',
  MISSING_PUNCH: 'Missing punch',
  SHORTFALL: 'Work-hour shortage',
  ABSENT: 'No attendance (absent)',
};

export interface MonthCounts {
  late: number;
  earlyLeave: number;
  missingPunch: number;
  shortfall: number;
  absent: number;
}

export interface RuleLike {
  id: string;
  trigger: PenaltyTriggerCode;
  threshold: number;
  deductDays: number;
  leaveTypeCode: string | null;
}

export function occurrences(counts: MonthCounts, trigger: PenaltyTriggerCode): number {
  return {
    LATE: counts.late,
    EARLY_LEAVE: counts.earlyLeave,
    MISSING_PUNCH: counts.missingPunch,
    SHORTFALL: counts.shortfall,
    ABSENT: counts.absent,
  }[trigger];
}

/** Days to deduct for one rule: one deduction per full block of `threshold` occurrences. */
export function penaltyDays(count: number, rule: Pick<RuleLike, 'threshold' | 'deductDays'>): number {
  if (rule.threshold <= 0 || rule.deductDays <= 0) return 0;
  return Math.floor(count / rule.threshold) * rule.deductDays;
}

export interface Allocation {
  ruleId: string;
  occurrences: number;
  days: number;
  fromLeaveDays: number;
  lopDays: number;
  leaveTypeCode: string | null;
}

/**
 * Apply rules in order. Leave is drawn from the running available balance per type,
 * so two rules sharing a leave type cannot both spend the same days.
 */
export function allocatePenalties(
  counts: MonthCounts,
  rules: RuleLike[],
  available: Record<string, number>,
): Allocation[] {
  const left = { ...available };
  return rules.map((r) => {
    const occ = occurrences(counts, r.trigger);
    const days = penaltyDays(occ, r);
    let fromLeave = 0;
    if (r.leaveTypeCode && days > 0) {
      fromLeave = Math.max(0, Math.min(days, left[r.leaveTypeCode] ?? 0));
      left[r.leaveTypeCode] = (left[r.leaveTypeCode] ?? 0) - fromLeave;
    }
    return {
      ruleId: r.id,
      occurrences: occ,
      days,
      fromLeaveDays: fromLeave,
      lopDays: days - fromLeave,
      leaveTypeCode: r.leaveTypeCode,
    };
  });
}

export interface SummaryDay {
  status: string;
  late?: boolean;
  earlyLeave?: boolean;
  missingPunch?: boolean;
  shortfall?: boolean;
  hours?: number | null;
}

export interface MonthSummary extends MonthCounts {
  present: number;
  leave: number;
  workingDays: number;
  hours: number;
}

/** Count a month of days (display statuses plus stored flags) into the figures payroll and penalties use. */
export function summariseMonth(days: SummaryDay[]): MonthSummary {
  const s: MonthSummary = {
    present: 0,
    leave: 0,
    workingDays: 0,
    hours: 0,
    late: 0,
    earlyLeave: 0,
    missingPunch: 0,
    shortfall: 0,
    absent: 0,
  };
  for (const d of days) {
    if (['PRESENT', 'LATE', 'SHORT'].includes(d.status)) s.present++;
    if (d.status === 'LEAVE') s.leave++;
    if (d.status === 'ABSENT') s.absent++;
    if (['PRESENT', 'LATE', 'SHORT', 'LEAVE', 'ABSENT', 'PENDING'].includes(d.status)) s.workingDays++;
    if (d.late) s.late++;
    if (d.earlyLeave) s.earlyLeave++;
    if (d.missingPunch) s.missingPunch++;
    if (d.shortfall) s.shortfall++;
    s.hours += d.hours ?? 0;
  }
  s.hours = Math.round(s.hours * 10) / 10;
  return s;
}
