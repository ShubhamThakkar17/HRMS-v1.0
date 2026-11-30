import { describe, expect, it } from 'vitest';
import { spoofSignals } from '@/lib/spoof';
import { analyseRoute } from '@/lib/route';

const t = (min: number) => new Date(Date.UTC(2026, 10, 30, 3, 0) + min * 60_000);

describe('spoof signals', () => {
  const here = { lat: 23.0225, lng: 72.5714, accuracyM: 12, at: t(60) };
  it('flags an accuracy of exactly zero', () => {
    expect(spoofSignals({ ...here, accuracyM: 0 }, [])).toEqual(['ZERO_ACCURACY']);
  });
  it('flags impossible jumps but not normal travel', () => {
    const mumbai = { lat: 19.076, lng: 72.8777, accuracyM: 10, at: t(0) }; // ~440 km away an hour earlier
    expect(spoofSignals(here, [mumbai])).toContain('IMPOSSIBLE_JUMP');
    const nearby = { lat: 23.07, lng: 72.6, accuracyM: 10, at: t(30) }; // ~6 km in 30 min
    expect(spoofSignals(here, [nearby])).toEqual([]);
  });
  it('flags several exact repeats of the same coordinates', () => {
    const prev = [0, 10, 20].map((m) => ({ ...here, at: t(m) }));
    expect(spoofSignals(here, prev)).toContain('IDENTICAL_COORDS');
    expect(spoofSignals(here, prev.slice(0, 2))).not.toContain('IDENTICAL_COORDS');
  });
});

describe('route analysis', () => {
  // 10-minute pings: drive 0–30 min, stop 30–60 min, gap 60–120 min, drive again.
  const pings = [
    { lat: 23.0, lng: 72.5, at: t(0) },
    { lat: 23.01, lng: 72.5, at: t(10) },
    { lat: 23.02, lng: 72.5, at: t(20) },
    { lat: 23.03, lng: 72.5, at: t(30) },
    { lat: 23.0301, lng: 72.5001, at: t(40) },
    { lat: 23.0302, lng: 72.5, at: t(50) },
    { lat: 23.0301, lng: 72.5, at: t(60) },
    { lat: 23.1, lng: 72.6, at: t(120) },
    { lat: 23.11, lng: 72.6, at: t(130) },
  ];
  const r = analyseRoute(pings, { intervalMin: 10 });
  it('splits segments at gaps and reports them as paused', () => {
    expect(r.segments).toHaveLength(2);
    expect(r.gaps).toEqual([{ from: t(60), to: t(120), minutes: 60 }]);
  });
  it('finds stops of 15 minutes or more', () => {
    expect(r.stops).toHaveLength(1);
    expect(r.stops[0]).toMatchObject({ minutes: 30, from: t(30), to: t(60) });
  });
  it('measures distance only along tracked segments', () => {
    // ~3.3 km driven + ~1.1 km after the gap; the 11 km jump across the gap is not counted.
    expect(r.distanceM).toBeGreaterThan(4_200);
    expect(r.distanceM).toBeLessThan(4_700);
  });
});
