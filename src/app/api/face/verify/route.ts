import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireUserOrThrow } from '@/server/current-user';
import { apiError, assertSameOrigin } from '@/server/api';
import { matchFace } from '@/server/services/face';
import { DESCRIPTOR_LENGTH } from '@/lib/face';

const Body = z.object({ descriptor: z.array(z.number()).length(DESCRIPTOR_LENGTH) });

/** Check Face ID without punching (same matching and failure limits as a real punch). */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const user = await requireUserOrThrow();
    const { descriptor } = Body.parse(await req.json());
    const { similarity, threshold } = await matchFace(user, descriptor);
    return NextResponse.json({ ok: true, similarity, threshold });
  } catch (e) {
    return apiError(e);
  }
}
