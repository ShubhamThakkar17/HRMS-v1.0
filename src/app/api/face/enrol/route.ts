import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireUserOrThrow } from '@/server/current-user';
import { apiError, assertSameOrigin } from '@/server/api';
import { enrolFace } from '@/server/services/face';
import { rateLimit } from '@/server/ratelimit';
import { UserError } from '@/server/errors';
import { DESCRIPTOR_LENGTH, MAX_SAMPLES, MIN_SAMPLES } from '@/lib/face';

const Body = z.object({
  samples: z.array(z.array(z.number()).length(DESCRIPTOR_LENGTH)).min(MIN_SAMPLES).max(MAX_SAMPLES),
  consentVersion: z.string().max(40),
});

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const user = await requireUserOrThrow();
    if (!(await rateLimit(`face-enrol:${user.id}`, 10, 60 * 60_000)))
      throw new UserError('Too many enrolment attempts. Try again later.');
    const body = Body.parse(await req.json());
    await enrolFace(user, body.samples, body.consentVersion);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
