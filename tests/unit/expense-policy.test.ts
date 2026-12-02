import { describe, expect, it } from 'vitest';
import { approvalSteps, checkPolicy, claimAmount, type CategoryPolicy } from '@/lib/expense-policy';

const cat = (over: Partial<CategoryPolicy> = {}): CategoryPolicy => ({
  code: 'FOOD',
  name: 'Food',
  kind: 'AMOUNT',
  ratePerKmPaise: null,
  maxPerClaimPaise: 50_000,
  maxPerMonthPaise: null,
  receiptAbovePaise: 30_000,
  hardLimit: false,
  ...over,
});
const fourWheeler = cat({
  code: 'FW',
  name: '4-wheeler',
  kind: 'DISTANCE',
  ratePerKmPaise: 900,
  maxPerClaimPaise: 500_000,
  receiptAbovePaise: null,
});

describe('claim amount', () => {
  it('distance claims are km x rate, rounded to the rupee', () => {
    expect(claimAmount(fourWheeler, { km: 42 })).toBe(37_800);
    expect(claimAmount(fourWheeler, { km: 12.3 })).toBe(11_100); // 110.7 → 111 rupees
    expect(claimAmount(cat(), { amountPaise: 45_000, km: 99 })).toBe(45_000);
  });
});

describe('policy checks', () => {
  it('passes a claim inside the limits', () => {
    expect(checkPolicy(cat(), 25_000, false, 0)).toEqual({ flags: [], block: null });
  });
  it('flags (soft) or refuses (hard) a claim over the per-claim limit', () => {
    expect(checkPolicy(cat(), 60_000, true, 0)).toEqual({ flags: ['OVER_LIMIT'], block: null });
    expect(checkPolicy(cat({ hardLimit: true }), 60_000, true, 0).block).toMatch(/limited to ₹500 each/);
  });
  it('checks the monthly limit against what was already claimed', () => {
    const phone = cat({
      code: 'PHONE',
      name: 'Phone',
      maxPerClaimPaise: 100_000,
      maxPerMonthPaise: 100_000,
      hardLimit: true,
      receiptAbovePaise: 0,
    });
    expect(checkPolicy(phone, 40_000, true, 50_000).block).toBeNull();
    const r = checkPolicy(phone, 60_000, true, 50_000);
    expect(r.flags).toEqual(['OVER_MONTHLY']);
    expect(r.block).toMatch(/₹500 left/);
  });
  it('needs a receipt above the threshold (0 = always)', () => {
    expect(checkPolicy(cat(), 35_000, false, 0)).toMatchObject({ flags: ['NO_RECEIPT'] });
    expect(checkPolicy(cat({ receiptAbovePaise: 0 }), 100, false, 0)).toEqual({
      flags: ['NO_RECEIPT'],
      block: null,
    });
    expect(checkPolicy(cat({ receiptAbovePaise: 0, hardLimit: true }), 100, false, 0).block).toMatch(
      /Attach a receipt/,
    );
    expect(checkPolicy(fourWheeler, 37_800, false, 0).flags).toEqual([]);
  });
});

describe('approval chain', () => {
  it('adds a second approver above the threshold', () => {
    expect(approvalSteps(900_000, 1_000_000)).toBe(1);
    expect(approvalSteps(1_000_000, 1_000_000)).toBe(1);
    expect(approvalSteps(1_000_001, 1_000_000)).toBe(2);
    expect(approvalSteps(5_000_000, null)).toBe(1);
  });
});
