import { NextResponse } from 'next/server';
import { apiError, assertCron } from '@/server/api';
import { finaliseDay } from '@/server/services/attendance';
import { pruneRateEvents } from '@/server/ratelimit';
import { addDays, businessDate, isISODate } from '@/lib/dates';
import { applyPenalties } from '@/server/services/policies';

/**
 * 23:30 IST (18:00 UTC): finalise today and mark absences. ?date=YYYY-MM-DD re-runs a past day.
 * On the last day of a month it also works out that month's attendance penalties.
 */
export async function GET(req: Request) {
  try {
    assertCron(req);
    const q = new URL(req.url).searchParams.get('date');
    const date = q && isISODate(q) ? q : businessDate();
    const counts = await finaliseDay(date);
    await pruneRateEvents();
    const monthEnd = addDays(date, 1).slice(0, 7) !== date.slice(0, 7);
    const penalties = monthEnd ? await applyPenalties(null, date.slice(0, 7)) : null;
    return NextResponse.json({ date, counts, penalties });
  } catch (e) {
    return apiError(e);
  }
}
