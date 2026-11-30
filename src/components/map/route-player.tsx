'use client';
import { useEffect, useMemo, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { GeoMap, type MapLine, type MapMarker } from './geo-map';

export interface RoutePing {
  lat: number;
  lng: number;
  at: string;
  accuracyM: number;
  battery: number | null;
}

const fmt = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });

/** Route playback: drag the slider (or press play) to move along the day's pings. */
export function RoutePlayer({
  pings,
  segments,
  gaps,
  stops,
  punches,
  sites,
}: {
  pings: RoutePing[];
  segments: [number, number][][];
  gaps: { from: string; to: string; fromPt: [number, number]; toPt: [number, number] }[];
  stops: { lat: number; lng: number; from: string; to: string; minutes: number; site: string | null }[];
  punches: { direction: string; at: string; lat: number | null; lng: number | null }[];
  sites: { name: string; lat: number; lng: number; radiusM: number }[];
}) {
  const [i, setI] = useState(pings.length - 1);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!playing) return;
    const t = window.setInterval(() => {
      setI((k) => {
        if (k >= pings.length - 1) {
          setPlaying(false);
          return k;
        }
        return k + 1;
      });
    }, 350);
    return () => clearInterval(t);
  }, [playing, pings.length]);

  const play = () => {
    if (!playing && i >= pings.length - 1) setI(0);
    setPlaying((p) => !p);
  };

  const lines: MapLine[] = useMemo(
    () => [
      ...segments.map((points) => ({ points, color: '#0d5c48', weight: 4 })),
      ...gaps.map((g) => ({ points: [g.fromPt, g.toPt], color: '#c2410c', dashed: true, weight: 3 })),
    ],
    [segments, gaps],
  );
  const cur = pings[Math.max(0, i)];
  const markers: MapMarker[] = [
    ...stops.map((s, k) => ({
      lat: s.lat,
      lng: s.lng,
      text: String(k + 1),
      color: '#2563eb',
      size: 24,
      label: `Stop ${k + 1}: ${fmt(s.from)}–${fmt(s.to)} (${s.minutes} min)${s.site ? ` at ${s.site}` : ''}`,
    })),
    ...punches
      .filter((p) => p.lat != null && p.lng != null)
      .map((p) => ({
        lat: p.lat!,
        lng: p.lng!,
        text: p.direction === 'IN' ? 'IN' : 'OUT',
        color: p.direction === 'IN' ? '#15803d' : '#7c3aed',
        size: 30,
        label: `${p.direction === 'IN' ? 'Check-in' : 'Check-out'} ${fmt(p.at)}`,
      })),
    ...(cur ? [{ lat: cur.lat, lng: cur.lng, color: '#0b2e25', size: 18, label: fmt(cur.at) }] : []),
  ];

  return (
    <div className="grid gap-3">
      <GeoMap
        className="h-[55vh] min-h-80"
        lines={lines}
        markers={markers}
        circles={sites.map((s) => ({
          lat: s.lat,
          lng: s.lng,
          radiusM: s.radiusM,
          label: s.name,
          color: '#94a3b8',
        }))}
      />
      {pings.length ? (
        <div className="flex items-center gap-3">
          <button type="button" className="btn btn-sm" onClick={play} aria-label={playing ? 'Pause' : 'Play'}>
            {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
          </button>
          <input
            type="range"
            min={0}
            max={pings.length - 1}
            value={Math.max(0, i)}
            onChange={(e) => {
              setPlaying(false);
              setI(Number(e.target.value));
            }}
            className="flex-1 accent-[var(--brand)]"
            aria-label="Time"
          />
          <span className="w-28 text-right text-sm tabular-nums">
            {cur ? fmt(cur.at) : ''}
            {cur?.battery != null ? <span className="text-muted"> · {cur.battery}%</span> : null}
          </span>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-4 text-xs text-muted">
        <span className="flex items-center gap-1.5">
          <span className="h-1 w-5 rounded bg-[#0d5c48]" /> Tracked
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-0 w-5 border-t-2 border-dashed border-[#c2410c]" /> Tracking paused
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-3 rounded-full bg-[#2563eb]" /> Stop (15+ min)
        </span>
      </div>
    </div>
  );
}
