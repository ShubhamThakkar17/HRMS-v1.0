// Signals that a GPS reading may be faked. Browsers cannot prove a location is genuine,
// so these only flag a punch or ping for review; they never block on their own.
import { haversineM } from './geo';

export type SpoofSignal = 'ZERO_ACCURACY' | 'IMPOSSIBLE_JUMP' | 'IDENTICAL_COORDS';

export const SPOOF_LABEL: Record<SpoofSignal, string> = {
  ZERO_ACCURACY: 'Accuracy reported as exactly 0 m',
  IMPOSSIBLE_JUMP: 'Moved faster than is physically possible since the last reading',
  IDENTICAL_COORDS: 'Exactly the same coordinates as several earlier readings',
};

export interface Fix {
  lat: number;
  lng: number;
  accuracyM: number;
  at: Date;
}

/** Faster than this between two readings is treated as impossible (a fast train is ~200 km/h). */
export const MAX_SPEED_KMH = 250;
/** Jumps shorter than this are ignored (GPS noise across a city). */
export const MIN_JUMP_M = 2_000;

export function spoofSignals(current: Fix, previous: Fix[]): SpoofSignal[] {
  const out: SpoofSignal[] = [];
  if (current.accuracyM === 0) out.push('ZERO_ACCURACY');
  const last = [...previous].sort((a, b) => b.at.getTime() - a.at.getTime())[0];
  if (last) {
    const d = haversineM(last.lat, last.lng, current.lat, current.lng);
    const hours = Math.max(1 / 3600, (current.at.getTime() - last.at.getTime()) / 3_600_000);
    if (d >= MIN_JUMP_M && d / 1000 / hours > MAX_SPEED_KMH) out.push('IMPOSSIBLE_JUMP');
  }
  // Real GPS jitters in the 6th decimal; three earlier exact repeats is suspicious.
  const key = (f: Fix) => `${f.lat.toFixed(6)},${f.lng.toFixed(6)}`;
  if (previous.filter((p) => key(p) === key(current)).length >= 3) out.push('IDENTICAL_COORDS');
  return out;
}
