import { NextResponse } from 'next/server';
import { requireUserOrThrow } from '@/server/current-user';
import { apiError } from '@/server/api';
import { db } from '@/server/db';
import { signedUrl } from '@/server/services/storage';
import { NotFoundError } from '@/server/errors';
import { parseCardToken } from '@/server/services/id-cards';

/**
 * An employee's ID-card photo. Signed-in staff may see colleagues' photos (as on the directory);
 * the public card check passes ?card=<token> from the scanned QR instead.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const card = new URL(req.url).searchParams.get('card');
    const e = await db.employee.findUnique({ where: { id }, select: { code: true, photoKey: true } });
    if (!e?.photoKey) throw new NotFoundError('Photo');
    if (!(card && parseCardToken(card) === e.code)) await requireUserOrThrow();
    const url = await signedUrl(e.photoKey, 300);
    return NextResponse.redirect(new URL(url, req.url), 302);
  } catch (e) {
    return apiError(e);
  }
}
