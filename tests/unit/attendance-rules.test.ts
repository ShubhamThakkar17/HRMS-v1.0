import { describe, expect, it } from 'vitest';
import { displayStatus, rebuildDay, type AttendancePolicy, type PunchLike } from '@/lib/attendance-rules';
import { istInstant } from '@/lib/dates';

// Late after 09:40 (10 min grace), short day under 4.5 h.
const policy: AttendancePolicy = {
  start: '09:30',
  end: '18:30',
  graceMin: 10,
  earlyGraceMin: 15,
  fullDayHours: 8,
  halfDayHours: 4.5,
  weeklyOff: [0, 6],
};
const TUE = '2026-11-24';
const SAT = '2026-11-28';
const p = (time: string, direction: 'IN' | 'OUT', extra: Partial<PunchLike> = {}, date = TUE): PunchLike => ({
  at: istInstant(date, time),
  direction,
  method: 'FACE',
  officeId: 'ho',
  flag: null,
  ...extra,
});
const ctx = (over = {}) => ({ date: TUE, policy, isHoliday: false, onLeave: false, ...over });

describe('policy flags (late, early leaving, missing punch, shortfall)', () => {
  it('flags late with minutes after the grace period', () => {
    const r = rebuildDay([p('09:55', 'IN'), p('18:40', 'OUT')], ctx());
    expect(r).toMatchObject({ late: true, lateMin: 25, earlyLeave: false, shortfall: false });
    expect(rebuildDay([p('09:40', 'IN'), p('18:40', 'OUT')], ctx()).late).toBe(false);
  });
  it('flags early leaving before end minus grace', () => {
    expect(rebuildDay([p('09:30', 'IN'), p('18:10', 'OUT')], ctx())).toMatchObject({
      earlyLeave: true,
      earlyMin: 20,
    });
    expect(rebuildDay([p('09:30', 'IN'), p('18:15', 'OUT')], ctx()).earlyLeave).toBe(false);
  });
  it('flags a work-hour shortage under the full-day hours', () => {
    expect(rebuildDay([p('09:30', 'IN'), p('17:00', 'OUT')], ctx()).shortfall).toBe(true);
    expect(rebuildDay([p('09:30', 'IN'), p('17:30', 'OUT')], ctx()).shortfall).toBe(false);
  });
  it('flags a missing check-out only once the day is closed', () => {
    expect(rebuildDay([p('09:30', 'IN')], ctx()).missingPunch).toBe(false);
    expect(rebuildDay([p('09:30', 'IN')], ctx({ closed: true })).missingPunch).toBe(true);
  });
  it('never flags weekly offs, holidays or leave', () => {
    const r = rebuildDay([p('11:00', 'IN', {}, SAT), p('12:00', 'OUT', {}, SAT)], ctx({ date: SAT }));
    expect(r).toMatchObject({ late: false, earlyLeave: false, shortfall: false });
  });
  it('uses the policy weekly offs (a plant working Saturdays)', () => {
    const sixDay = { ...policy, weeklyOff: [0] };
    expect(
      rebuildDay([p('09:30', 'IN', {}, SAT), p('18:30', 'OUT', {}, SAT)], ctx({ date: SAT, policy: sixDay }))
        .status,
    ).toBe('PRESENT');
  });
  it('ignores punches a manager rejected', () => {
    const r = rebuildDay([p('09:30', 'IN', { review: 'REJECTED' }), p('18:30', 'OUT')], ctx());
    expect(r.status).toBe('ABSENT');
  });
});

describe('rebuildDay status rules', () => {
  it('is Present when in by the late threshold with a full day', () => {
    const r = rebuildDay([p('09:40', 'IN'), p('18:30', 'OUT')], ctx());
    expect(r.status).toBe('PRESENT');
    expect(r.hours).toBe(8.8);
  });
  it('is Late for a punch after the late threshold', () => {
    expect(rebuildDay([p('09:41', 'IN'), p('18:30', 'OUT')], ctx()).status).toBe('LATE');
  });
  it('is Late while still checked in after a late arrival', () => {
    const r = rebuildDay([p('10:05', 'IN')], ctx());
    expect(r.status).toBe('LATE');
    expect(r.hours).toBeNull();
  });
  it('is Short day under the short-day hours (and short wins over late)', () => {
    expect(rebuildDay([p('09:30', 'IN'), p('13:30', 'OUT')], ctx()).status).toBe('SHORT');
    expect(rebuildDay([p('11:00', 'IN'), p('15:00', 'OUT')], ctx()).status).toBe('SHORT');
    expect(rebuildDay([p('09:30', 'IN'), p('14:00', 'OUT')], ctx()).status).toBe('PRESENT'); // exactly 4.5 h
  });
  it('is Absent with no IN punch', () => {
    expect(rebuildDay([], ctx()).status).toBe('ABSENT');
    expect(rebuildDay([p('18:00', 'OUT')], ctx()).status).toBe('ABSENT');
  });
  it('applies weekend, holiday and approved leave before punches', () => {
    expect(rebuildDay([p('09:30', 'IN', {}, SAT)], ctx({ date: SAT })).status).toBe('WEEKEND');
    expect(rebuildDay([], ctx({ isHoliday: true })).status).toBe('HOLIDAY');
    expect(rebuildDay([], ctx({ onLeave: true })).status).toBe('LEAVE');
  });
  it('uses the first IN and the last OUT after it', () => {
    const r = rebuildDay([p('18:00', 'OUT'), p('09:10', 'IN'), p('13:00', 'OUT'), p('18:45', 'OUT')], ctx());
    expect(r.hours).toBe(9.6);
  });
  it('marks remote and flagged days', () => {
    expect(rebuildDay([p('09:30', 'IN', { method: 'GEO', officeId: null })], ctx()).remote).toBe(true);
    const flagged = rebuildDay(
      [p('09:30', 'IN', { method: 'GEO', officeId: null, flag: 'OUTSIDE_GEOFENCE' })],
      ctx(),
    );
    expect(flagged.flagged).toBe(true);
    expect(flagged.remote).toBe(false);
  });
});

describe('displayStatus', () => {
  const base = { today: TUE, joinedOn: '2020-01-01', stored: null, isHoliday: false, onLeave: false };
  it('shows not-checked-in today and absent for past blank days', () => {
    expect(displayStatus({ ...base, date: TUE })).toBe('PENDING');
    expect(displayStatus({ ...base, date: '2026-11-23' })).toBe('ABSENT');
    expect(displayStatus({ ...base, date: '2026-11-25' })).toBe('UPCOMING');
  });
  it('prefers stored status, and calendar facts over a stored absent', () => {
    expect(displayStatus({ ...base, date: '2026-11-23', stored: 'LATE' })).toBe('LATE');
    expect(displayStatus({ ...base, date: '2026-11-23', stored: 'ABSENT', onLeave: true })).toBe('LEAVE');
  });
  it('shows not joined before the join date', () => {
    expect(displayStatus({ ...base, date: '2026-11-23', joinedOn: '2026-11-24' })).toBe('NOT_JOINED');
  });
});
