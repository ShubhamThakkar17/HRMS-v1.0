'use client';
import { useMemo, useState } from 'react';
import { ActionForm, Submit, type Action } from './forms';
import { formatINR } from '@/lib/money';
import { checkPolicy, claimAmount, FLAG_LABEL, type CategoryPolicy } from '@/lib/expense-policy';

/**
 * One expense (a single claim, or an item of a trip). Distance categories ask for km and work out the amount;
 * the category's limits and receipt rule show as you type.
 */
export function ExpenseItemForm({
  action,
  categories,
  hidden = {},
  minDate,
  maxDate,
  defaultDate,
  submit,
}: {
  action: Action;
  categories: CategoryPolicy[];
  hidden?: Record<string, string>;
  minDate?: string;
  maxDate: string;
  defaultDate: string;
  submit: string;
}) {
  const [code, setCode] = useState(categories[0]?.code ?? '');
  const [amount, setAmount] = useState('');
  const [km, setKm] = useState('');
  const [hasReceipt, setHasReceipt] = useState(false);
  const cat = categories.find((c) => c.code === code);
  const paise = useMemo(() => {
    if (!cat) return 0;
    if (cat.kind === 'DISTANCE') return claimAmount(cat, { km: Number(km) || 0 });
    const n = Number(amount.replace(/,/g, ''));
    return Number.isFinite(n) ? Math.round(n * 100) : 0;
  }, [cat, amount, km]);
  const check = cat && paise > 0 ? checkPolicy(cat, paise, hasReceipt, 0, (p) => formatINR(p)) : null;
  const rules = cat
    ? [
        cat.kind === 'DISTANCE' && cat.ratePerKmPaise ? `${formatINR(cat.ratePerKmPaise)} per km` : null,
        cat.maxPerClaimPaise != null ? `up to ${formatINR(cat.maxPerClaimPaise)} a claim` : null,
        cat.maxPerMonthPaise != null ? `${formatINR(cat.maxPerMonthPaise)} a month` : null,
        cat.receiptAbovePaise === 0
          ? 'receipt needed'
          : cat.receiptAbovePaise != null
            ? `receipt needed over ${formatINR(cat.receiptAbovePaise)}`
            : null,
        cat.hardLimit ? 'hard limit' : null,
      ].filter(Boolean)
    : [];
  return (
    <ActionForm
      action={action}
      className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] items-end gap-3.5"
      onDone={(s) => {
        if (s?.ok) {
          setAmount('');
          setKm('');
          setHasReceipt(false);
        }
      }}
    >
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <label className="field">
        Date
        <input type="date" name="date" min={minDate} max={maxDate} defaultValue={defaultDate} required />
      </label>
      <label className="field">
        Category
        <select name="category" value={code} onChange={(e) => setCode(e.target.value)} required>
          {categories.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      {cat?.kind === 'DISTANCE' ? (
        <label className="field">
          Distance (km)
          <input
            name="km"
            inputMode="decimal"
            value={km}
            onChange={(e) => setKm(e.target.value)}
            placeholder="42"
            required
          />
        </label>
      ) : (
        <label className="field">
          Amount (₹)
          <input
            name="amount"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="1850.00"
            required
          />
        </label>
      )}
      <label className="field">
        Receipt (image or PDF, up to 10 MB)
        <input
          type="file"
          name="receipt"
          accept="image/jpeg,image/png,image/webp,image/heic,application/pdf"
          onChange={(e) => setHasReceipt(!!e.target.files?.length)}
        />
      </label>
      <label className="field col-span-full">
        Details
        <input name="note" required minLength={3} maxLength={500} placeholder="What was it for?" />
      </label>
      <div className="col-span-full grid gap-1 text-[13px]">
        {rules.length ? <span className="text-muted">Policy: {rules.join(' · ')}</span> : null}
        {cat?.kind === 'DISTANCE' && paise > 0 ? <span>Claim: {formatINR(paise)}</span> : null}
        {check?.block ? (
          <span className="text-bad">{check.block}</span>
        ) : check?.flags.length ? (
          <span className="text-warn">
            {check.flags.map((f) => FLAG_LABEL[f]).join(', ')}: allowed, but your approver will see it.
          </span>
        ) : null}
      </div>
      <div>
        <Submit pendingText="Saving…">{submit}</Submit>
      </div>
    </ActionForm>
  );
}
