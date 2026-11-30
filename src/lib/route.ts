// Route analysis for live-tracking playback: tracked segments, "tracking paused" gaps,
// stop points (stationary for 15+ minutes) and distance travelled.
import { haversineM } from './geo';

export interface Ping {
  lat: number;
  lng: number;
  at: Date;
  accuracyM?: number;
}

export interface Stop {
  lat: number;
  lng: number;
  from: Date;
  to: Date;
  minutes: number;
}

export interface Gap {
  from: Date;
  to: Date;
  minutes: number;
}

export interface Route {
  segments: Ping[][];
  gaps: Gap[];
  stops: Stop[];
  distanceM: number;
}

export function analyseRoute(
  input: Ping[],
  opts: { intervalMin: number; stopMin?: number; stopRadiusM?: number; gapFactor?: number },
): Route {
  const pings = [...input].sort((a, b) => a.at.getTime() - b.at.getTime());
  const gapMs = opts.intervalMin * 60_000 * (opts.gapFactor ?? 2.5);
  const stopMs = (opts.stopMin ?? 15) * 60_000;
  const stopR = opts.stopRadiusM ?? 150;

  // Split into tracked segments wherever pings stopped arriving for too long.
  const segments: Ping[][] = [];
  const gaps: Gap[] = [];
  for (const p of pings) {
    const seg = segments[segments.length - 1];
    const prev = seg?.[seg.length - 1];
    if (!seg || !prev || p.at.getTime() - prev.at.getTime() > gapMs) {
      if (prev)
        gaps.push({
          from: prev.at,
          to: p.at,
          minutes: Math.round((p.at.getTime() - prev.at.getTime()) / 60_000),
        });
      segments.push([p]);
    } else seg.push(p);
  }

  // Distance only along tracked segments: we do not invent a path through a gap.
  let distanceM = 0;
  for (const seg of segments)
    for (let i = 1; i < seg.length; i++)
      distanceM += haversineM(seg[i - 1]!.lat, seg[i - 1]!.lng, seg[i]!.lat, seg[i]!.lng);

  // Stops: consecutive pings within stopR of the cluster's first point for at least stopMin.
  const stops: Stop[] = [];
  for (const seg of segments) {
    let i = 0;
    while (i < seg.length) {
      let j = i;
      while (
        j + 1 < seg.length &&
        haversineM(seg[i]!.lat, seg[i]!.lng, seg[j + 1]!.lat, seg[j + 1]!.lng) <= stopR
      )
        j++;
      const span = seg[j]!.at.getTime() - seg[i]!.at.getTime();
      if (j > i && span >= stopMs) {
        const pts = seg.slice(i, j + 1);
        stops.push({
          lat: pts.reduce((s, p) => s + p.lat, 0) / pts.length,
          lng: pts.reduce((s, p) => s + p.lng, 0) / pts.length,
          from: seg[i]!.at,
          to: seg[j]!.at,
          minutes: Math.round(span / 60_000),
        });
        i = j + 1;
      } else i++;
    }
  }
  return { segments, gaps, stops, distanceM: Math.round(distanceM) };
}
