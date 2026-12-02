import { redirect } from 'next/navigation';
import { Plus, Scale, ShieldCheck } from 'lucide-react';
import { requireUser } from '@/server/current-user';
import { expenseCategories } from '@/server/services/expenses';
import { getSetting } from '@/server/settings';
import { categoryAction, expenseSettingsAction } from '@/server/actions/expenses';
import { formatINR, paiseToRupeesString } from '@/lib/money';
import type { CategoryPolicy } from '@/lib/expense-policy';
import { ActionForm, Submit } from '@/components/forms';
import { Card, PageHead, Pill, Stack } from '@/components/ui';

export const metadata = { title: 'Expense policy' };

const r = (p: number | null | undefined) => (p == null ? '' : paiseToRupeesString(BigInt(p)));

function CategoryForm({ c }: { c?: CategoryPolicy & { active: boolean; sortOrder: number } }) {
  const mode =
    c?.receiptAbovePaise === 0 ? 'always' : c?.receiptAbovePaise == null ? (c ? 'never' : 'always') : 'above';
  return (
    <ActionForm
      action={categoryAction}
      reset={!c}
      className="grid grid-cols-2 items-end gap-3 md:grid-cols-4"
    >
      <label className="field">
        Code
        <input name="code" defaultValue={c?.code} readOnly={!!c} required maxLength={10} placeholder="TOLL" />
      </label>
      <label className="field md:col-span-2">
        Name
        <input name="name" defaultValue={c?.name} required maxLength={60} placeholder="Toll and parking" />
      </label>
      <label className="field">
        Type
        <select name="kind" defaultValue={c?.kind ?? 'AMOUNT'}>
          <option value="AMOUNT">Amount</option>
          <option value="DISTANCE">Distance (per km)</option>
        </select>
      </label>
      <label className="field">
        Rate per km (₹)
        <input name="rate" inputMode="decimal" defaultValue={r(c?.ratePerKmPaise)} placeholder="9" />
      </label>
      <label className="field">
        Per-claim limit (₹)
        <input
          name="maxClaim"
          inputMode="decimal"
          defaultValue={r(c?.maxPerClaimPaise)}
          placeholder="No limit"
        />
      </label>
      <label className="field">
        Monthly limit (₹)
        <input
          name="maxMonth"
          inputMode="decimal"
          defaultValue={r(c?.maxPerMonthPaise)}
          placeholder="No limit"
        />
      </label>
      <label className="field">
        Receipt
        <select name="receiptMode" defaultValue={mode}>
          <option value="always">Always needed</option>
          <option value="above">Needed above an amount</option>
          <option value="never">Not needed</option>
        </select>
      </label>
      <label className="field">
        Receipt above (₹)
        <input
          name="receiptAbove"
          inputMode="decimal"
          defaultValue={c && mode === 'above' ? r(c.receiptAbovePaise) : ''}
        />
      </label>
      <label className="field">
        Order
        <input name="sortOrder" type="number" min={0} max={999} defaultValue={c?.sortOrder ?? 50} />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="hardLimit" defaultChecked={c?.hardLimit ?? false} /> Hard limit (refuse,
        not flag)
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="active" defaultChecked={c?.active ?? true} /> Active
      </label>
      <div>
        <Submit>{c ? 'Save' : 'Add category'}</Submit>
      </div>
    </ActionForm>
  );
}

export default async function ExpensePolicyPage() {
  const user = await requireUser();
  if (!user.permissions.has('expense.policy')) redirect('/');
  const [cats, settings] = await Promise.all([expenseCategories(true), getSetting('expenses')]);
  return (
    <Stack>
      <PageHead
        title="Expense policy"
        lead="Categories, rates and limits people see when they claim. Soft limits let the claim through and flag it for the approver; hard limits refuse it."
      />
      <Card
        title="Approval chain"
        icon={<ShieldCheck />}
        sub="Every claim and trip goes to the person's manager first."
      >
        <ActionForm action={expenseSettingsAction} reset={false} className="flex flex-wrap items-end gap-3">
          <label className="field max-w-xs">
            Second approval above (₹)
            <input
              name="secondAbove"
              inputMode="decimal"
              defaultValue={r(settings.secondApprovalAbovePaise)}
              placeholder="Leave empty for manager only"
            />
          </label>
          <Submit>Save rule</Submit>
          <p className="w-full text-[13px] text-muted">
            Above this amount a second approver (Finance or Director, “Second approval for large claims and
            trips”) must also approve, then Finance reimburses.
          </p>
        </ActionForm>
      </Card>
      {cats.map((c) => (
        <Card
          key={c.code}
          title={c.name}
          icon={<Scale />}
          sub={[
            c.kind === 'DISTANCE' && c.ratePerKmPaise ? `${formatINR(c.ratePerKmPaise)}/km` : null,
            c.maxPerClaimPaise != null ? `max ${formatINR(c.maxPerClaimPaise)} a claim` : null,
            c.maxPerMonthPaise != null ? `${formatINR(c.maxPerMonthPaise)} a month` : null,
          ]
            .filter(Boolean)
            .join(' · ')}
          extra={
            !c.active ? (
              <Pill tone="grey">Inactive</Pill>
            ) : c.hardLimit ? (
              <Pill tone="warn">Hard limit</Pill>
            ) : null
          }
        >
          <details>
            <summary className="cursor-pointer text-[13px] text-muted">Edit</summary>
            <div className="mt-3">
              <CategoryForm c={c} />
            </div>
          </details>
        </Card>
      ))}
      <Card title="Add a category" icon={<Plus />}>
        <CategoryForm />
      </Card>
    </Stack>
  );
}
