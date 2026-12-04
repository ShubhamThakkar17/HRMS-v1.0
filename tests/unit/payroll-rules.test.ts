import { describe, expect, it } from 'vitest';
import { computePayslip, monthlyGross } from '@/lib/payroll-rules';

describe('payroll preview maths', () => {
  it('derives monthly gross from annual CTC', () => {
    expect(monthlyGross(1_200_000_00)).toBe(100_000_00);
    expect(monthlyGross(1_000)).toBe(100); // ₹10 a year → ₹0.83 a month → ₹1
    expect(monthlyGross(5_00_000_00)).toBe(41_667_00); // ₹5 lakh → ₹41,666.67 → ₹41,667
  });
  it('rounds each person to whole rupees so totals carry no stray paise (QA-04)', () => {
    const ctcs = [5_00_000_00, 5_00_000_00, 5_00_000_00, 7_25_000_00, 3_33_333_00];
    for (const c of ctcs) {
      const s = computePayslip({ ctcPaise: c, workingDays: 22, lopDays: 3 });
      for (const v of [s.grossPaise, s.basicPaise, s.hraPaise, s.specialPaise, s.lopPaise, s.netPaise])
        expect(v % 100).toBe(0);
      expect(s.basicPaise + s.hraPaise + s.specialPaise).toBe(s.grossPaise);
      expect(s.netPaise).toBe(s.grossPaise - s.lopPaise);
    }
    const total = ctcs.reduce((a, c) => a + monthlyGross(c), 0);
    expect(total % 100).toBe(0);
  });
  it('a missing CTC gives a zero slip (the preview flags it)', () => {
    expect(computePayslip({ ctcPaise: 0, workingDays: 22, lopDays: 2 })).toMatchObject({
      grossPaise: 0,
      lopPaise: 0,
      netPaise: 0,
    });
  });
  it('splits gross into basic 50%, HRA 20%, special as the remainder', () => {
    const s = computePayslip({ ctcPaise: 1_200_000_00, workingDays: 21, lopDays: 0 });
    expect(s.basicPaise).toBe(50_000_00);
    expect(s.hraPaise).toBe(20_000_00);
    expect(s.specialPaise).toBe(30_000_00);
    expect(s.basicPaise + s.hraPaise + s.specialPaise).toBe(s.grossPaise);
    expect(s.netPaise).toBe(s.grossPaise);
  });
  it('deducts loss of pay pro rata over working days', () => {
    const s = computePayslip({ ctcPaise: 1_200_000_00, workingDays: 20, lopDays: 2 });
    expect(s.lopPaise).toBe(10_000_00);
    expect(s.netPaise).toBe(90_000_00);
    expect(s.paidDays).toBe(18);
  });
  it('caps LOP at working days and handles zero working days', () => {
    expect(computePayslip({ ctcPaise: 600_000_00, workingDays: 10, lopDays: 15 }).netPaise).toBe(0);
    expect(computePayslip({ ctcPaise: 600_000_00, workingDays: 0, lopDays: 0 }).lopPaise).toBe(0);
  });
});
