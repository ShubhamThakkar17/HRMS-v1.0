import { redirect } from 'next/navigation';
import { KeyRound } from 'lucide-react';
import { getCurrentUser } from '@/server/current-user';
import { ChangePasswordForm } from './change-password-form';
import { MIN_PASSWORD_LENGTH } from '@/lib/password-rules';

export const metadata = { title: 'Change password' };

export default async function ChangPasswordPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  return (
    <div className="grid min-h-screen place-items-center bg-surface-2 p-4">
      <div className="card grid w-full max-w-md gap-4">
        <div className="flex items-center gap-2.5">
          <span className="grid size-9 place-items-center rounded-xl bg-brand-soft text-brand">
            <KeyRound className="size-4" />
          </span>
          <div>
            <h1 className="!text-xl">
              {user.mustChangePassword ? 'Choose your own password' : 'Change password'}
            </h1>
            <p className="text-[13px] text-muted">{user.name}</p>
          </div>
        </div>
        {user.mustChangePassword ? (
          <p className="text-sm text-muted">
            You signed in with a temporary password from HR. Choose your own to continue.
          </p>
        ) : null}
        <ChangePasswordForm min={MIN_PASSWORD_LENGTH} />
      </div>
    </div>
  );
}
