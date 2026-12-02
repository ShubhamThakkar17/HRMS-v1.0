import { BadgeCheck, ShieldX } from 'lucide-react';
import { verifyCard } from '@/server/services/id-cards';
import { Logo } from '@/components/logo';

export const metadata = { title: 'ID card check', robots: { index: false } };
export const dynamic = 'force-dynamic';

/** Public page opened by scanning an ID card's QR code. Shows only what a guard needs. */
export default async function VerifyCard({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const e = await verifyCard(decodeURIComponent(token));
  const valid = e && e.status === 'ACTIVE';
  return (
    <div className="grid min-h-screen place-items-center bg-surface-2 p-4">
      <div className="card grid w-full max-w-sm justify-items-center gap-3 text-center">
        <Logo tone="colour" className="h-8 w-auto" />
        {e?.entity?.shortName && e.entity.shortName !== 'Silver Touch' ? (
          <div className="text-[13px] font-semibold tracking-[0.12em] text-brand uppercase">
            {e.entity.shortName}
          </div>
        ) : null}
        {e?.photoKey && valid ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`/api/photos/${e.id}?card=${encodeURIComponent(decodeURIComponent(token))}`}
            alt=""
            className="size-28 rounded-2xl object-cover"
          />
        ) : null}
        {valid ? (
          <>
            <BadgeCheck className="size-10 text-good" />
            <h1 className="!text-xl">{e.name}</h1>
            <p className="text-muted">
              {e.title} · {e.dept}
            </p>
            <p className="chip bg-good-bg text-good">Current employee</p>
          </>
        ) : (
          <>
            <ShieldX className="size-10 text-bad" />
            <h1 className="!text-xl">{e ? 'No longer valid' : 'Not a valid card'}</h1>
            <p className="text-muted">
              {e ? 'This person no longer works here.' : 'This QR code was not issued by the company.'}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
