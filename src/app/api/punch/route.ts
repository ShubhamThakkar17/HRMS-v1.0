import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireUserOrThrow } from '@/server/current-user';
import { apiError, assertSameOrigin } from '@/server/api';
import { handlePunch } from '@/server/services/punch';
import { istTime } from '@/lib/dates';
import { DESCRIPTOR_LENGTH } from '@/lib/face';

const Body = z.object({
  method: z.enum(['WEB', 'GEO', 'FACE', 'KIOSK']),
  location: z
    .object({
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
      accuracyM: z.number().min(0).max(100_000),
    })
    .nullish(),
  descriptor: z.array(z.number()).length(DESCRIPTOR_LENGTH).nullish(),
  code: z.string().max(12).nullish(),
  locationConsent: z.boolean().optional(),
  faceFailed: z.boolean().optional(),
  liveness: z
    .object({
      challenge: z.enum(['BLINK', 'TURN', 'SMILE']),
      live: z.number().min(0).max(1).nullable(),
      real: z.number().min(0).max(1).nullable(),
      ms: z.number().int().min(0).max(600_000),
    })
    .nullish(),
});

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const user = await requireUserOrThrow();
    const body = Body.parse(await req.json());
    const r = await handlePunch(user, { ...body, deviceInfo: req.headers.get('user-agent') });
    return NextResponse.json({
      direction: r.direction,
      time: istTime(r.punch.at),
      status: r.day?.status ?? null,
      officeId: r.punch.officeId,
      zoneName: r.punch.zoneName,
      distanceM: r.punch.distanceM,
      flag: r.punch.flag,
      faceScore: r.punch.faceScore,
      review: r.punch.review,
      reviewReason: r.punch.reviewReason,
    });
  } catch (e) {
    return apiError(e);
  }
}
