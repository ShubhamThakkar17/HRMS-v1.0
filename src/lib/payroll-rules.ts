// Payroll preview maths (Phase 10). Preview only: statutory deductions (PF, ESI, PT, TDS) are not computed.
// All amounts are integer paise. Each person's monthly amounts are rounded to whole rupees, as payslips are,
// so per-person figures and every total add up exactly on every screen (QA-04).

export interface PayslipInput {
  ctcPaise: number;
  workingDays: number; // working days in the month (excludes weekends and holidays)
  lopDays: number; // loss-of-pay days: absent working days + working days before joining
}

export interface Payslip {
  grossPaise: number;
  basicPaise: number;
  hraPaise: number;
  specialPaise: number;
  workingDays: number;
  lopDays: number;
  paidDays: number;
  lopPaise: number;
  netPaise: number;
}

/** Round an amount in paise to the nearest whole rupee (still in paise). */
export function roundToRupee(paise: number): number {
  return Math.round(paise / 100) * 100;
}

export function monthlyGross(ctcPaise: number): number {
  return roundToRupee(ctcPaise / 12);
}

export function computePayslip(input: PayslipInput): Payslip {
  const gross = monthlyGross(input.ctcPaise);
  const working = Math.max(0, input.workingDays);
  const lop = Math.min(Math.max(0, input.lopDays), working);
  const lopPaise = working ? roundToRupee((gross * lop) / working) : 0;
  const basic = roundToRupee(gross * 0.5);
  const hra = roundToRupee(gross * 0.2);
  return {
    grossPaise: gross,
    basicPaise: basic,
    hraPaise: hra,
    specialPaise: gross - basic - hra,
    workingDays: working,
    lopDays: lop,
    paidDays: working - lop,
    lopPaise,
    netPaise: gross - lopPaise,
  };
}
