// Expense policy rules (pure, shared by client and server). Money in paise.

export interface CategoryPolicy {
  code: string;
  name: string;
  kind: 'AMOUNT' | 'DISTANCE' | string;
  ratePerKmPaise: number | null;
  maxPerClaimPaise: number | null;
  maxPerMonthPaise: number | null;
  /** A receipt is needed above this amount; 0 = always; null = never. */
  receiptAbovePaise: number | null;
  /** true: refuse claims over a limit; false: allow them and flag them for the approver. */
  hardLimit: boolean;
}

export type PolicyFlag = 'OVER_LIMIT' | 'OVER_MONTHLY' | 'NO_RECEIPT';

export const FLAG_LABEL: Record<PolicyFlag, string> = {
  OVER_LIMIT: 'Over the per-claim limit',
  OVER_MONTHLY: 'Over the monthly limit',
  NO_RECEIPT: 'Receipt missing',
};

/** The amount to claim: distance claims are km x rate (rounded to the rupee), others as entered. */
export function claimAmount(
  cat: CategoryPolicy,
  input: { amountPaise?: number | null; km?: number | null },
): number {
  if (cat.kind === 'DISTANCE') {
    const km = input.km ?? 0;
    return Math.round((km * (cat.ratePerKmPaise ?? 0)) / 100) * 100;
  }
  return input.amountPaise ?? 0;
}

export interface PolicyResult {
  flags: PolicyFlag[];
  /** Why the claim is refused (hard limits and missing receipts), or null. */
  block: string | null;
}

export function checkPolicy(
  cat: CategoryPolicy,
  amountPaise: number,
  hasReceipt: boolean,
  monthSoFarPaise: number,
  fmt: (paise: number) => string = (p) => `₹${(p / 100).toLocaleString('en-IN')}`,
): PolicyResult {
  const flags: PolicyFlag[] = [];
  let block: string | null = null;
  if (cat.maxPerClaimPaise != null && amountPaise > cat.maxPerClaimPaise) {
    flags.push('OVER_LIMIT');
    if (cat.hardLimit) block = `${cat.name} claims are limited to ${fmt(cat.maxPerClaimPaise)} each.`;
  }
  if (cat.maxPerMonthPaise != null && monthSoFarPaise + amountPaise > cat.maxPerMonthPaise) {
    flags.push('OVER_MONTHLY');
    if (cat.hardLimit)
      block ??= `${cat.name} is limited to ${fmt(cat.maxPerMonthPaise)} a month (${fmt(Math.max(0, cat.maxPerMonthPaise - monthSoFarPaise))} left).`;
  }
  if (cat.receiptAbovePaise != null && amountPaise > cat.receiptAbovePaise && !hasReceipt) {
    flags.push('NO_RECEIPT');
    if (cat.hardLimit)
      block ??= `Attach a receipt for ${cat.name} claims${cat.receiptAbovePaise ? ` over ${fmt(cat.receiptAbovePaise)}` : ''}.`;
  }
  return { flags, block };
}

/** How many approval steps a claim or trip needs: the manager, plus a second approver above the threshold. */
export function approvalSteps(totalPaise: number, secondAbovePaise: number | null): 1 | 2 {
  return secondAbovePaise != null && totalPaise > secondAbovePaise ? 2 : 1;
}

/** Where a pending claim or trip is in the approval chain. */
export function stageLabel(x: { status: string; stage: number; needsSecond: boolean }) {
  if (x.status === 'DRAFT') return 'Draft, not sent';
  if (x.status !== 'PENDING') return null;
  return x.stage === 2
    ? 'Manager approved · waiting for second approval'
    : x.needsSecond
      ? 'With manager, then second approval'
      : 'With manager';
}
