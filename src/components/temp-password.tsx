'use client';
import { useActionState } from 'react';
import { KeyRound } from 'lucide-react';
import { tempPasswordAction } from '@/server/actions/auth';
import { Submit } from './forms';

/** HR issues a temporary password; it is shown here once and never stored in readable form. */
export function TempPassword({
  employeeId,
  name,
  hasPassword,
}: {
  employeeId: string;
  name: string;
  hasPassword: boolean;
}) {
  const [state, action] = useActionState(tempPasswordAction, null);
  const pw = state?.ok ? (state.data as { pw: string }).pw : null;
  return (
    <form
      action={action}
      className="grid gap-2"
      onSubmit={(e) => {
        if (hasPassword && !confirm(`Replace ${name}'s password with a new temporary one?`))
          e.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={employeeId} />
      <div className="flex flex-wrap items-center gap-3">
        <Submit className="btn btn-sm btn-ghost">
          <KeyRound className="size-4" /> {hasPassword ? 'Reset password' : 'Create temporary password'}
        </Submit>
        <span className="text-[13px] text-muted">
          {hasPassword ? 'Has a personal password.' : 'No password yet.'} They choose their own at first
          sign-in.
        </span>
      </div>
      {pw ? (
        <div role="status" className="anim-rise rounded-xl border border-brand/30 bg-brand-soft p-3 text-sm">
          Temporary password for {name}: <b className="font-mono text-base select-all">{pw}</b>
          <div className="text-xs text-muted">Shown only once. Share it privately (not in a group chat).</div>
        </div>
      ) : state && !state.ok ? (
        <p role="alert" className="text-sm text-bad">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
