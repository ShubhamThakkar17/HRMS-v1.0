import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/server/current-user';
import { cardToken, cardsFor } from '@/server/services/id-cards';
import { db } from '@/server/db';
import { fromDbDate } from '@/lib/dates';
import { QrSvg } from '@/components/qr';
import { PrintButton } from '@/components/print-button';
import { Logo } from '@/components/logo';

export const metadata = { title: 'ID cards' };
export const dynamic = 'force-dynamic';

const initials = (n: string) =>
  n
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

/** Printable ID cards (CR80, 54 × 85.6 mm, portrait): front and back side by side for each person. */
export default async function PrintCards({
  searchParams,
}: {
  searchParams: Promise<{ ids?: string; entity?: string; dept?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  if (!user.permissions.has('assets.manage')) redirect('/');
  const sp = await searchParams;
  let ids = (sp.ids ?? '').split(',').filter(Boolean);
  if (!ids.length) {
    const people = await db.employee.findMany({
      where: {
        status: 'ACTIVE',
        ...(sp.entity ? { entityId: sp.entity } : {}),
        ...(sp.dept ? { dept: sp.dept } : {}),
      },
      select: { id: true },
    });
    ids = people.map((p) => p.id);
  }
  const cards = await cardsFor(user, ids.slice(0, 200));
  const h = await headers();
  const origin = `${h.get('x-forwarded-proto') ?? 'https'}://${h.get('x-forwarded-host') ?? h.get('host')}`;
  return (
    <div className="min-h-screen bg-white p-6 print:p-0">
      <style>{`
        @page { size: A4; margin: 10mm; }
        .idc { width: 54mm; height: 85.6mm; border-radius: 3mm; overflow: hidden; break-inside: avoid; box-shadow: 0 0 0 0.2mm #cbd5e1; }
      `}</style>
      <div className="no-print mb-5 flex flex-wrap items-center gap-3">
        <h1 className="!text-xl">ID cards ({cards.length})</h1>
        <PrintButton />
        <p className="text-sm text-muted">
          Print at 100% scale on card stock, or save as PDF for a card printer. Each row is the front and
          back.
        </p>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(112mm,1fr))] gap-[6mm]">
        {cards.map((c) => {
          const brand = c.entity?.shortName ?? 'Silver Touch';
          const url = `${origin}/verify/${encodeURIComponent(cardToken(c.code))}`;
          return (
            <div key={c.id} className="flex gap-[3mm]">
              {/* Front */}
              <div className="idc relative flex flex-col bg-white text-[#0b2e25]">
                <div className="grid justify-items-center gap-[0.8mm] bg-[#0d5c48] px-[3mm] py-[2.5mm] text-center text-white">
                  <Logo tone="white" className="h-[5.5mm] w-auto" />
                  <div className="text-[1.9mm] opacity-85">
                    {brand !== 'Silver Touch' ? `${brand} · ` : ''}Employee identity card
                  </div>
                </div>
                <div className="grid flex-1 justify-items-center gap-[1.2mm] px-[3mm] pt-[3mm] text-center">
                  {c.photoKey ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`/api/photos/${c.id}`}
                      alt=""
                      className="h-[26mm] w-[21mm] rounded-[1.5mm] object-cover"
                    />
                  ) : (
                    <div className="grid h-[26mm] w-[21mm] place-items-center rounded-[1.5mm] bg-[#e6f2ee] text-[6mm] font-bold text-[#0d5c48]">
                      {initials(c.name)}
                    </div>
                  )}
                  <div className="text-[3.4mm] leading-tight font-bold">{c.name}</div>
                  <div className="text-[2.3mm] leading-tight">{c.title}</div>
                  <div className="text-[2.1mm] text-[#4b6b62]">{c.dept}</div>
                  <div className="mt-auto mb-[2.5mm] flex w-full items-end justify-between">
                    <div className="text-left">
                      <div className="text-[1.8mm] text-[#4b6b62]">Employee ID</div>
                      <div className="font-mono text-[2.8mm] font-bold">{c.code}</div>
                    </div>
                    <QrSvg text={url} className="size-[14mm]" label={`Check card for ${c.name}`} />
                  </div>
                </div>
                <div className="h-[1.5mm] bg-gradient-to-r from-[#298D22] via-[#FFC400] to-[#FF7700]" />
              </div>
              {/* Back */}
              <div className="idc flex flex-col bg-[#f4faf7] p-[3mm] text-[2.2mm] leading-snug text-[#0b2e25]">
                <div className="mb-[2mm] grid justify-items-center gap-[0.8mm] text-center">
                  <Logo tone="colour" className="h-[4.5mm] w-auto" />
                  <div className="text-[2.1mm] font-semibold">{c.entity?.name ?? brand}</div>
                </div>
                <dl className="grid gap-[1.2mm]">
                  <div>
                    <dt className="text-[1.8mm] text-[#4b6b62]">Blood group</dt>
                    <dd className="font-semibold">{c.bloodGroup ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-[1.8mm] text-[#4b6b62]">Emergency contact</dt>
                    <dd className="font-semibold">{c.emergencyPhone ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-[1.8mm] text-[#4b6b62]">Joined</dt>
                    <dd className="font-semibold">{fromDbDate(c.joinedOn)}</dd>
                  </div>
                  <div>
                    <dt className="text-[1.8mm] text-[#4b6b62]">Office</dt>
                    <dd>{c.office?.address ?? c.office?.name ?? '—'}</dd>
                  </div>
                </dl>
                <p className="mt-auto text-center text-[1.9mm] text-[#4b6b62]">
                  This card is company property. If found, please return it to the HR department. Scan the QR
                  code on the front to check it.
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
