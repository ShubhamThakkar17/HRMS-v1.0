import { BadgeCheck, ShieldX } from 'lucide-react';
import { verifyCard } from '@/server/services/id-cards';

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
        <div className="text-[13px] font-bold tracking-[0.18em] text-brand">
          {e?.entity?.shortName?.toUpperCase() ?? 'SILVER TOUCH'}
        </div>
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
