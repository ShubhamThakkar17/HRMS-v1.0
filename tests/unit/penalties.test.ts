import { describe, expect, it } from 'vitest';
import { allocatePenalties, penaltyDays, summariseMonth } from '@/lib/penalties';

const counts = { late: 7, earlyLeave: 2, missingPunch: 1, shortfall: 0, absent: 0 };

describe('penalties', () => {
  it('deducts per full block of occurrences', () => {
    expect(penaltyDays(2, { threshold: 3, deductDays: 0.5 })).toBe(0);
    expect(penaltyDays(3, { threshold: 3, deductDays: 0.5 })).toBe(0.5);
    expect(penaltyDays(7, { threshold: 3, deductDays: 0.5 })).toBe(1);
    expect(penaltyDays(5, { threshold: 0, deductDays: 1 })).toBe(0);
  });
  it('takes leave while it lasts, then loss of pay', () => {
    const [a] = allocatePenalties(
      counts,
      [{ id: 'r', trigger: 'LATE', threshold: 3, deductDays: 0.5, leaveTypeCode: 'CL' }],
      { CL: 0.5 },
    );
    expect(a).toMatchObject({ occurrences: 7, days: 1, fromLeaveDays: 0.5, lopDays: 0.5 });
  });
  it('goes straight to loss of pay without a leave type', () => {
    const [a] = allocatePenalties(
      counts,
      [{ id: 'r', trigger: 'MISSING_PUNCH', threshold: 1, deductDays: 0.5, leaveTypeCode: null }],
      {},
    );
    expect(a).toMatchObject({ days: 0.5, fromLeaveDays: 0, lopDays: 0.5 });
  });
  it('does not spend the same leave twice across rules', () => {
    const r = allocatePenalties(
      counts,
      [
        { id: 'a', trigger: 'LATE', threshold: 3, deductDays: 0.5, leaveTypeCode: 'CL' },
        { id: 'b', trigger: 'EARLY_LEAVE', threshold: 2, deductDays: 1, leaveTypeCode: 'CL' },
      ],
      { CL: 1.5 },
    );
    expect(r[0]).toMatchObject({ fromLeaveDays: 1, lopDays: 0 });
    expect(r[1]).toMatchObject({ fromLeaveDays: 0.5, lopDays: 0.5 });
  });
});

describe('summariseMonth', () => {
  it('counts statuses and flags', () => {
    const s = summariseMonth([
      { status: 'PRESENT', hours: 8.5 },
      { status: 'LATE', late: true, hours: 8 },
      { status: 'SHORT', late: true, shortfall: true, earlyLeave: true, hours: 4 },
      { status: 'ABSENT' },
      { status: 'LEAVE' },
      { status: 'WEEKEND' },
      { status: 'HOLIDAY' },
      { status: 'PRESENT', missingPunch: true },
    ]);
    expect(s).toMatchObject({
      present: 4,
      absent: 1,
      leave: 1,
      workingDays: 6,
      late: 2,
      earlyLeave: 1,
      shortfall: 1,
      missingPunch: 1,
      hours: 20.5,
    });
  });
});
