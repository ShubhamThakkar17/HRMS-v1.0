// Pure attendance rules: rebuild a day's status from its punches under an attendance policy.
import { hoursBetween, istTime, minutesOf, weekdayIndex, type ISODate } from './dates';

export type DayStatusCode = 'PRESENT' | 'LATE' | 'SHORT' | 'ABSENT' | 'LEAVE' | 'HOLIDAY' | 'WEEKEND';

/** A shift policy group (see ShiftPolicy in the schema). */
export interface AttendancePolicy {
  start: string; // HH:mm IST
  end: string;
  graceMin: number; // late when in after start + grace
  earlyGraceMin: number; // early leaving when out before end - grace
  fullDayHours: number; // worked less = shortfall
  halfDayHours: number; // worked less = short day
  weeklyOff: number[]; // 0 = Sunday … 6 = Saturday
}

export const DEFAULT_POLICY: AttendancePolicy = {
  start: '09:30',
  end: '18:30',
  graceMin: 15,
  earlyGraceMin: 15,
  fullDayHours: 8,
  halfDayHours: 4.5,
  weeklyOff: [0, 6],
};

export interface PunchLike {
  at: Date;
  direction: 'IN' | 'OUT';
  method: string;
  officeId: string | null;
  zoneName?: string | null;
  flag: string | null;
  /** Punches a manager rejected do not count. */
  review?: string | null;
}

export interface DayContext {
  date: ISODate;
  policy: AttendancePolicy;
  isHoliday: boolean;
  onLeave: boolean;
  /** The day is over (finalised): a check-in without a check-out is a missing punch. */
  closed?: boolean;
}

export interface DayResult {
  status: DayStatusCode;
  firstIn: Date | null;
  lastOut: Date | null;
  hours: number | null;
  inMethod: string | null;
  outMethod: string | null;
  officeId: string | null;
  remote: boolean;
  flagged: boolean;
  late: boolean;
  lateMin: number | null;
  earlyLeave: boolean;
  earlyMin: number | null;
  missingPunch: boolean;
  shortfall: boolean;
}

export function isWeeklyOff(date: ISODate, policy: Pick<AttendancePolicy, 'weeklyOff'>): boolean {
  return policy.weeklyOff.includes(weekdayIndex(date));
}

export function rebuildDay(punches: PunchLike[], ctx: DayContext): DayResult {
  const p = ctx.policy;
  const sorted = punches
    .filter((x) => x.review !== 'REJECTED')
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  const firstInP = sorted.find((x) => x.direction === 'IN') ?? null;
  const outs = firstInP ? sorted.filter((x) => x.direction === 'OUT' && x.at > firstInP.at) : [];
  const lastOutP = outs.length ? outs[outs.length - 1]! : null;
  const firstIn = firstInP?.at ?? null;
  const lastOut = lastOutP?.at ?? null;
  const hours = firstIn && lastOut ? hoursBetween(firstIn, lastOut) : null;
  const inMin = firstIn ? minutesOf(istTime(firstIn)) : null;
  const outMin = lastOut ? minutesOf(istTime(lastOut)) : null;
  const startMin = minutesOf(p.start);
  const endMin = minutesOf(p.end);
  const workday = !isWeeklyOff(ctx.date, p) && !ctx.isHoliday && !ctx.onLeave;
  const late = workday && inMin !== null && inMin > startMin + p.graceMin;
  const earlyLeave = workday && outMin !== null && outMin < endMin - p.earlyGraceMin;
  const base: Omit<DayResult, 'status'> = {
    firstIn,
    lastOut,
    hours,
    inMethod: firstInP?.method ?? null,
    outMethod: lastOutP?.method ?? null,
    officeId: firstInP?.officeId ?? null,
    remote:
      !!firstInP &&
      !firstInP.officeId &&
      !firstInP.zoneName &&
      ['GEO', 'FACE'].includes(firstInP.method) &&
      !firstInP.flag,
    flagged: sorted.some((x) => x.flag === 'OUTSIDE_GEOFENCE'),
    late,
    lateMin: late ? inMin! - startMin : null,
    earlyLeave,
    earlyMin: earlyLeave ? endMin - outMin! : null,
    missingPunch: workday && !!firstIn && !lastOut && !!ctx.closed,
    shortfall: workday && hours !== null && hours < p.fullDayHours,
  };

  if (isWeeklyOff(ctx.date, p)) return { ...base, status: 'WEEKEND' };
  if (ctx.isHoliday) return { ...base, status: 'HOLIDAY' };
  if (ctx.onLeave) return { ...base, status: 'LEAVE' };
  if (!firstIn) return { ...base, status: 'ABSENT' };
  if (hours !== null && hours < p.halfDayHours) return { ...base, status: 'SHORT' };
  if (late) return { ...base, status: 'LATE' };
  return { ...base, status: 'PRESENT' };
}

/** Statuses that count as "in" for attendance rate. */
export function countsAsPresent(s: DayStatusCode): boolean {
  return s === 'PRESENT' || s === 'LATE' || s === 'SHORT';
}

export const STATUS_LABEL: Record<DayStatusCode | 'PENDING' | 'UPCOMING' | 'NOT_JOINED', string> = {
  PRESENT: 'Present',
  LATE: 'Late',
  SHORT: 'Short day',
  ABSENT: 'Absent',
  LEAVE: 'On leave',
  HOLIDAY: 'Holiday',
  WEEKEND: 'Weekend',
  PENDING: 'Not checked in',
  UPCOMING: 'Upcoming',
  NOT_JOINED: 'Not joined',
};

export const METHOD_LABEL: Record<string, string> = {
  WEB: 'Web (retired)',
  GEO: 'Location',
  FACE: 'Smart Punch',
  KIOSK: 'Office code',
  HR: 'HR correction',
  REGULARISED: 'Approved correction',
  DEVICE: 'Biometric device',
};

export type DisplayCode = DayStatusCode | 'PENDING' | 'UPCOMING' | 'NOT_JOINED';

/** What a calendar cell shows for a day, combining the stored AttendanceDay (if any) with the calendar. */
export function displayStatus(input: {
  date: ISODate;
  today: ISODate;
  joinedOn: ISODate;
  stored: DayStatusCode | null;
  isHoliday: boolean;
  onLeave: boolean;
  weeklyOff?: number[];
}): DisplayCode {
  const { date, today } = input;
  if (date < input.joinedOn) return 'NOT_JOINED';
  if (input.stored && input.stored !== 'ABSENT') return input.stored;
  if ((input.weeklyOff ?? DEFAULT_POLICY.weeklyOff).includes(weekdayIndex(date))) return 'WEEKEND';
  if (input.isHoliday) return 'HOLIDAY';
  if (input.onLeave) return 'LEAVE';
  if (date > today) return 'UPCOMING';
  if (input.stored === 'ABSENT') return 'ABSENT';
  if (date === today) return 'PENDING';
  return 'ABSENT';
}
