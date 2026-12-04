import { redirect } from 'next/navigation';
import { CalendarHeart, Fingerprint, LineChart, ShieldCheck } from 'lucide-react';
import { getCurrentUser } from '@/server/current-user';
import { demoLoginEnabled } from '@/server/auth';
import { db } from '@/server/db';
import { LoginForms } from './login-forms';
import { Logo } from '@/components/logo';

export const metadata = { title: 'Sign in' };

const DEMO = [
  ['Super Admin', 'aditya'],
  ['Director', 'meera'],
  ['HR Admin', 'priya'],
  ['HR Executive', 'pooja'],
  ['Finance', 'neha'],
  ['Manager', 'rohan'],
  ['Employee', 'ananya'],
  ['Field employee', 'harsh'],
] as const;

const FEATURES = [
  { Icon: Fingerprint, text: 'Punch in with Face ID, GPS or the office code' },
  { Icon: CalendarHeart, text: 'Leave, corrections and claims in one inbox' },
  { Icon: LineChart, text: 'Live dashboards for leaders' },
  { Icon: ShieldCheck, text: 'Private by design: no photos stored' },
];

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await getCurrentUser()) redirect('/');
  const { error } = await searchParams;
  const demo = demoLoginEnabled();
  const people = demo
    ? await db.employee.findMany({
        where: { email: { in: DEMO.map((d) => `${d[1]}@demo.example`) }, status: 'ACTIVE' },
        select: { name: true, email: true },
      })
    : [];
  const chips = DEMO.flatMap(([role, key]) => {
    const p = people.find((x) => x.email === `${key}@demo.example`);
    return p ? [{ role, name: p.name, email: p.email }] : [];
  });
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <section className="relative hidden overflow-hidden bg-gradient-to-br from-brand via-brand to-brand-deep p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -top-24 -left-24 size-96 animate-[sweep_14s_ease-in-out_infinite] rounded-full bg-brand-glow/25 blur-3xl" />
        <div className="pointer-events-none absolute -right-20 bottom-10 size-80 animate-[sweep_18s_ease-in-out_infinite_reverse] rounded-full bg-white/10 blur-3xl" />
        <div className="relative grid gap-1.5">
          <Logo tone="white" className="h-10 w-auto" />
          <div className="text-xs tracking-[0.14em] text-white/65 uppercase">People & attendance</div>
        </div>
        <div className="rise relative grid max-w-md gap-6">
          {/* One h1 per page (QA-16): the sign-in form's "Welcome back" is the page heading. */}
          <p className="text-[40px] leading-[1.1] font-semibold tracking-[-0.02em]">
            Work days, made simple.
          </p>
          <ul className="grid gap-3.5">
            {FEATURES.map(({ Icon, text }) => (
              <li key={text} className="flex items-center gap-3 text-white/90">
                <span className="grid size-9 place-items-center rounded-xl bg-white/12 backdrop-blur">
                  <Icon className="size-[18px]" />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-sm text-white/55">© Silver Touch group</p>
      </section>
      <section className="grid place-items-center p-5 sm:p-8">
        <div className="anim-rise w-full max-w-[440px]">
          <div className="mb-6 grid gap-1.5 lg:hidden">
            <Logo tone="colour" className="h-9 w-auto" />
            <div className="text-xs tracking-[0.14em] text-muted uppercase">People & attendance</div>
          </div>
          <LoginForms
            google={!!process.env.AUTH_GOOGLE_ID}
            demo={demo}
            chips={chips}
            error={
              error === 'AccessDenied'
                ? 'That account is not linked to an active employee. Ask HR to add your work email.'
                : error
                  ? 'Sign-in failed. Please try again.'
                  : undefined
            }
          />
        </div>
      </section>
    </div>
  );
}
