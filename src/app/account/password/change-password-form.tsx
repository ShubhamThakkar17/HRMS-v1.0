'use client';
import { useActionState } from 'react';
import { changePasswordAction } from '@/server/actions/auth';
import { Status, Submit, keepValuesOnSubmit } from '@/components/forms';

export function ChangePasswordForm({ min }: { min: number }) {
  const [state, action] = useActionState(changePasswordAction, null);
  return (
    <form action={action} onSubmit={keepValuesOnSubmit(action)} className="grid gap-3">
      <label className="field">
        Current (or temporary) password
        <input name="current" type="password" autoComplete="current-password" required />
      </label>
      <label className="field">
        New password
        <input name="next" type="password" autoComplete="new-password" minLength={min} required />
        <span className="text-xs font-normal text-muted">
          At least {min} characters, with letters and a number.
        </span>
      </label>
      <label className="field">
        New password again
        <input name="again" type="password" autoComplete="new-password" minLength={min} required />
      </label>
      <Submit className="btn w-full" pendingText="Saving…">
        Save password
      </Submit>
      <Status state={state} />
    </form>
  );
}
