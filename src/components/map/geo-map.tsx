'use client';
import { useEffect, useRef } from 'react';
import type * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';

export interface MapCircle {
  lat: number;
  lng: number;
  radiusM: number;
  label?: string;
  color?: string;
}
export interface MapMarker {
  lat: number;
  lng: number;
  label?: string;
  /** HTML shown on click. Escaped by the caller. */
  popup?: string;
  color?: string;
  /** Short text inside the pin (initials, a number). */
  text?: string;
  size?: number;
}
export interface MapLine {
  points: [number, number][];
  color?: string;
  dashed?: boolean;
  weight?: number;
}

const BRAND = '#0d5c48';

/**
 * A light Leaflet + OpenStreetMap map. Leaflet is loaded on demand so pages without a map stay small.
 * Uses CSS pins (no image assets) so it works with the strict CSP.
 */
export function GeoMap({
  circles = [],
  markers = [],
  lines = [],
  center,
  zoom = 15,
  onPick,
  className = 'h-72',
  fitKey,
}: {
  circles?: MapCircle[];
  markers?: MapMarker[];
  lines?: MapLine[];
  center?: [number, number];
  zoom?: number;
  onPick?: (lat: number, lng: number) => void;
  className?: string;
  /** Change this to re-fit the view to the content. */
  fitKey?: string | number;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const lib = useRef<typeof L | null>(null);
  const pick = useRef(onPick);
  pick.current = onPick;
  const fitted = useRef<string | number | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    void import('leaflet').then((mod) => {
      const Lf = (mod.default ?? mod) as typeof L;
      if (!alive || !el.current || map.current) return;
      lib.current = Lf;
      const m = Lf.map(el.current, { zoomControl: true, attributionControl: true }).setView(
        center ?? [23.0225, 72.5714],
        zoom,
      );
      Lf.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors',
      }).addTo(m);
      m.on('click', (e: L.LeafletMouseEvent) => pick.current?.(e.latlng.lat, e.latlng.lng));
      layer.current = Lf.layerGroup().addTo(m);
      map.current = m;
      draw();
    });
    return () => {
      alive = false;
      map.current?.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const draw = () => {
    const Lf = lib.current;
    const m = map.current;
    const g = layer.current;
    if (!Lf || !m || !g) return;
    g.clearLayers();
    const bounds: L.LatLngExpression[] = [];
    for (const c of circles) {
      const color = c.color ?? BRAND;
      const circle = Lf.circle([c.lat, c.lng], {
        radius: c.radiusM,
        color,
        weight: 2,
        fillOpacity: 0.12,
      }).addTo(g);
      if (c.label) circle.bindTooltip(c.label, { direction: 'top' });
      const b = circle.getBounds();
      bounds.push(b.getNorthEast(), b.getSouthWest());
    }
    for (const l of lines) {
      if (l.points.length < 2) continue;
      Lf.polyline(l.points, {
        color: l.color ?? BRAND,
        weight: l.weight ?? 4,
        opacity: 0.85,
        dashArray: l.dashed ? '6 8' : undefined,
      }).addTo(g);
      bounds.push(...l.points);
    }
    for (const p of markers) {
      const size = p.size ?? 26;
      const icon = Lf.divIcon({
        className: '',
        html: `<div style="width:${size}px;height:${size}px;border-radius:999px;background:${p.color ?? BRAND};color:#fff;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35);display:grid;place-items:center;font:600 11px/1 system-ui">${p.text ?? ''}</div>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
      });
      const mk = Lf.marker([p.lat, p.lng], { icon }).addTo(g);
      if (p.label) mk.bindTooltip(p.label, { direction: 'top', offset: [0, -size / 2] });
      if (p.popup) mk.bindPopup(p.popup);
      bounds.push([p.lat, p.lng]);
    }
    if (fitted.current !== (fitKey ?? 'once') && bounds.length) {
      fitted.current = fitKey ?? 'once';
      m.fitBounds(Lf.latLngBounds(bounds), { padding: [24, 24], maxZoom: 17 });
    }
  };

  useEffect(draw);

  return (
    <div ref={el} className={`z-0 w-full overflow-hidden rounded-2xl border border-line ${className}`} />
  );
}
