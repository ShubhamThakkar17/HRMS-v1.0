import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireUserOrThrow } from '@/server/current-user';
import { apiError, assertSameOrigin } from '@/server/api';
import { recordPing } from '@/server/services/tracking';

const Body = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracyM: z.number().min(0).max(100_000),
  speedMps: z.number().min(0).max(200).nullish(),
  battery: z.number().int().min(0).max(100).nullish(),
  charging: z.boolean().nullish(),
});

/** Live-location ping from a field employee's open app (only while punched in, after consent). */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const user = await requireUserOrThrow();
    const r = await recordPing(user, Body.parse(await req.json()));
    return NextResponse.json({ ok: true, at: r.at });
  } catch (e) {
    return apiError(e);
  }
}
