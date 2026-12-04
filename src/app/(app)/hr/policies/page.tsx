import { redirect } from 'next/navigation';
import { ClipboardList, Gavel, Plus } from 'lucide-react';
import { requireUser } from '@/server/current-user';
import { db } from '@/server/db';
import { listPolicies } from '@/server/services/policies';
import { deletePolicyAction, deleteRuleAction, policyAction, ruleAction } from '@/server/actions/policies';
import { ActionButton, ActionForm, Submit } from '@/components/forms';
import { Card, PageHead, Pill, Stack } from '@/components/ui';
import { TRIGGER_LABEL, type PenaltyTriggerCode } from '@/lib/penalties';
import { plural } from '@/lib/text';

export const metadata = { title: 'Attendance policies' };

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

type P = Awaited<ReturnType<typeof listPolicies>>[number];

function PolicyForm({ p }: { p?: P }) {
  return (
    <ActionForm action={policyAction} reset={!p} className="grid gap-3">
      {p ? <input type="hidden" name="id" value={p.id} /> : null}
      <div className="grid gap-3 sm:grid-cols-[1.4fr_1fr_1fr]">
        <label className="field">
          Name
          <input name="name" defaultValue={p?.name} required placeholder="Plant shift A" />
        </label>
        <label className="field">
          Shift starts
          <input type="time" name="start" defaultValue={p?.start ?? '09:30'} required />
        </label>
        <label className="field">
          Shift ends
          <input type="time" name="end" defaultValue={p?.end ?? '18:30'} required />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <label className="field">
          Late after (grace, min)
          <input type="number" name="graceMin" min={0} max={120} defaultValue={p?.graceMin ?? 15} required />
        </label>
        <label className="field">
          Early leaving before end (grace, min)
          <input
            type="number"
            name="earlyGraceMin"
            min={0}
            max={120}
            defaultValue={p?.earlyGraceMin ?? 15}
            required
          />
        </label>
        <label className="field">
          Full day (hours)
          <input
            type="number"
            step="0.25"
            name="fullDayHours"
            min={1}
            max={16}
            defaultValue={p?.fullDayHours ?? 8}
            required
          />
        </label>
        <label className="field">
          Half day under (hours)
          <input
            type="number"
            step="0.25"
            name="halfDayHours"
            min={0.5}
            max={12}
            defaultValue={p?.halfDayHours ?? 4.5}
            required
          />
        </label>
      </div>
      <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <legend className="mb-1 font-semibold">Weekly off</legend>
        {DAYS.map((d, i) => (
          <label key={d} className="flex items-center gap-1.5">
            <input
              type="checkbox"
              name="weeklyOff"
              value={i}
              defaultChecked={(p?.weeklyOff ?? [0, 6]).includes(i)}
            />{' '}
            {d}
          </label>
        ))}
      </fieldset>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="isDefault" defaultChecked={p?.isDefault ?? false} /> Company default (for
        people without a policy)
      </label>
      <div>
        <Submit>{p ? 'Save policy' : 'Add policy'}</Submit>
      </div>
    </ActionForm>
  );
}

function RuleForm({
  policyId,
  leaveTypes,
  r,
}: {
  policyId: string;
  leaveTypes: { code: string; name: string }[];
  r?: P['rules'][number];
}) {
  return (
    <ActionForm
      action={ruleAction}
      reset={!r}
      className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[1.3fr_0.7fr_0.8fr_1.3fr_auto]"
    >
      {r ? <input type="hidden" name="id" value={r.id} /> : null}
      <input type="hidden" name="policyId" value={policyId} />
      <label className="field">
        Every
        <select name="trigger" defaultValue={r?.trigger ?? 'LATE'}>
          {(Object.keys(TRIGGER_LABEL) as PenaltyTriggerCode[]).map((t) => (
            <option key={t} value={t}>
              {TRIGGER_LABEL[t]}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        Count
        <input type="number" name="threshold" min={1} max={31} defaultValue={r?.threshold ?? 3} required />
      </label>
      <label className="field">
        Deduct days
        <input
          type="number"
          name="deductDays"
          step="0.25"
          min={0.25}
          max={5}
          defaultValue={r?.deductDays ?? 0.5}
          required
        />
      </label>
      <label className="field">
        From
        <select name="leaveTypeCode" defaultValue={r?.leaveTypeCode ?? ''}>
          <option value="">Loss of pay</option>
          {leaveTypes.map((t) => (
            <option key={t.code} value={t.code}>
              {t.name}, else loss of pay
            </option>
          ))}
        </select>
      </label>
      <Submit>{r ? 'Save' : 'Add rule'}</Submit>
    </ActionForm>
  );
}

export default async function PoliciesPage() {
  const user = await requireUser();
  if (!user.permissions.has('attendance.policy')) redirect('/');
  const [policies, leaveTypes] = await Promise.all([
    listPolicies(),
    db.leaveType.findMany({
      where: { active: true },
      orderBy: { code: 'asc' },
      select: { code: true, name: true },
    }),
  ]);
  return (
    <Stack>
      <PageHead
        title="Attendance policies"
        lead="Shift timings, grace periods and penalties. Assign a policy to each person under Employee records, Punch rules."
      />
      {policies.map((p) => (
        <Card
          key={p.id}
          title={p.name}
          icon={<ClipboardList />}
          sub={`${p.start}–${p.end} · late after ${p.graceMin} min · ${p.isDefault ? `default for everyone without another policy: ${plural(p.people, 'person', 'people')}` : `${plural(p.people, 'person', 'people')} assigned`}`}
          extra={p.isDefault ? <Pill tone="good">Default</Pill> : null}
        >
          <PolicyForm p={p} />
          <div className="mt-5 grid gap-3 border-t border-line pt-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Gavel className="size-4 text-brand" /> Penalties (applied once a month)
            </div>
            {p.rules.map((r) => (
              <div key={r.id} className="grid gap-2 rounded-xl border border-line p-3">
                <p className="text-sm">
                  Every <b>{r.threshold}</b> × {TRIGGER_LABEL[r.trigger].toLowerCase()} in a month → deduct{' '}
                  <b>{r.deductDays}</b> day
                  {r.deductDays === 1 ? '' : 's'}{' '}
                  {r.leaveTypeCode
                    ? `from ${r.leaveTypeCode} (loss of pay when it runs out)`
                    : 'as loss of pay'}
                </p>
                <details>
                  <summary className="cursor-pointer text-[13px] text-muted">Edit</summary>
                  <div className="mt-2 grid gap-2">
                    <RuleForm policyId={p.id} leaveTypes={leaveTypes} r={r} />
                    <div>
                      <ActionButton
                        action={deleteRuleAction}
                        fields={{ id: r.id }}
                        label="Delete rule"
                        className="btn btn-sm btn-ghost"
                        confirm="Delete this rule? Leave it took will be given back."
                      />
                    </div>
                  </div>
                </details>
              </div>
            ))}
            {!p.rules.length ? <p className="text-sm text-muted">No penalties.</p> : null}
            <div className="rounded-xl border border-dashed border-line p-3">
              <RuleForm policyId={p.id} leaveTypes={leaveTypes} />
            </div>
          </div>
          {!p.isDefault && !p._count.employees ? (
            <div className="mt-4">
              <ActionButton
                action={deletePolicyAction}
                fields={{ id: p.id }}
                label="Delete policy"
                className="btn btn-sm btn-ghost"
                confirm={`Delete ${p.name}?`}
              />
            </div>
          ) : null}
        </Card>
      ))}
      <Card title="Add a policy" icon={<Plus />}>
        <PolicyForm />
      </Card>
    </Stack>
  );
}
