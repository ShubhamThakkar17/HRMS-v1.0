'use client';
import { useState, type ReactNode } from 'react';
import { ChevronDown, Crosshair } from 'lucide-react';
import { siteAction } from '@/server/actions/sites';
import { fmtDistance, parseLatLng } from '@/lib/geo';
import { SITE_KIND_LABEL } from '@/lib/sites';
import { ActionForm, Submit } from './forms';
import { GeoMap } from './map/geo-map';

export interface SiteRow {
  id: string;
  code: string;
  name: string;
  kind: keyof typeof SITE_KIND_LABEL;
  address: string | null;
  lat: number;
  lng: number;
  radiusM: number;
  faceEnabled: boolean;
  active: boolean;
}

/** Add or edit a work site: click the map (or paste a link) to place it, then set the radius. */
export function SiteEditor({
  site,
  defaultRadiusM,
  others = [],
}: {
  site?: SiteRow;
  defaultRadiusM: number;
  others?: SiteRow[];
}) {
  const [lat, setLat] = useState(site?.lat ?? 23.0225);
  const [lng, setLng] = useState(site?.lng ?? 72.5714);
  const [radius, setRadius] = useState(site?.radiusM ?? defaultRadiusM);
  const [paste, setPaste] = useState('');
  const [msg, setMsg] = useState('');
  const place = (a: number, b: number) => {
    setLat(Number(a.toFixed(6)));
    setLng(Number(b.toFixed(6)));
  };
  const useMine = () => {
    setMsg('Getting your location…');
    navigator.geolocation?.getCurrentPosition(
      (p) => {
        place(p.coords.latitude, p.coords.longitude);
        setMsg(`Placed at your location (±${Math.round(p.coords.accuracy)} m).`);
      },
      () => setMsg('Location was refused or unavailable.'),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <ActionForm action={siteAction} reset={!site} className="grid content-start gap-3">
        {site ? <input type="hidden" name="id" value={site.id} /> : null}
        <div className="grid grid-cols-[110px_1fr] gap-3">
          <label className="field">
            Code
            <input name="code" defaultValue={site?.code} required maxLength={10} placeholder="PLT-SND" />
          </label>
          <label className="field">
            Name
            <input name="name" defaultValue={site?.name} required placeholder="Sanand plant" />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="field">
            Type
            <select name="kind" defaultValue={site?.kind ?? 'PLANT'}>
              {Object.entries(SITE_KIND_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Radius: {fmtDistance(radius)}
            <input
              type="range"
              name="radiusM"
              min={25}
              max={2000}
              step={25}
              value={radius}
              onChange={(e) => setRadius(Number(e.target.value))}
              className="accent-[var(--brand)]"
            />
          </label>
        </div>
        <label className="field">
          Address
          <input name="address" defaultValue={site?.address ?? ''} placeholder="Optional" />
        </label>
        <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
          <label className="field">
            Latitude
            <input
              name="lat"
              type="number"
              step="0.000001"
              value={lat}
              onChange={(e) => setLat(Number(e.target.value))}
              required
            />
          </label>
          <label className="field">
            Longitude
            <input
              name="lng"
              type="number"
              step="0.000001"
              value={lng}
              onChange={(e) => setLng(Number(e.target.value))}
              required
            />
          </label>
          <button
            type="button"
            className="btn btn-ghost !px-3"
            onClick={useMine}
            title="Use my current location"
          >
            <Crosshair className="size-4" />
          </button>
        </div>
        <label className="field">
          Or paste a Google Maps link
          <input
            value={paste}
            onChange={(e) => {
              setPaste(e.target.value);
              const p = parseLatLng(e.target.value);
              if (p) place(p.lat, p.lng);
            }}
            placeholder="https://maps.google.com/?q=22.99,72.38"
          />
        </label>
        {msg ? <p className="text-xs text-muted">{msg}</p> : null}
        <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" name="faceEnabled" defaultChecked={site?.faceEnabled ?? true} /> Smart
            Punch (face)
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="active" defaultChecked={site?.active ?? true} /> Active
          </label>
        </div>
        <div>
          <Submit>{site ? 'Save site' : 'Add site'}</Submit>
        </div>
      </ActionForm>
      <div className="grid content-start gap-1.5">
        <GeoMap
          className="h-72"
          center={[lat, lng]}
          circles={[
            ...others.map((o) => ({
              lat: o.lat,
              lng: o.lng,
              radiusM: o.radiusM,
              label: o.name,
              color: '#94a3b8',
            })),
            { lat, lng, radiusM: radius, label: site?.name ?? 'New site' },
          ]}
          markers={[{ lat, lng, size: 14 }]}
          onPick={place}
          fitKey={`${site?.id ?? 'new'}`}
        />
        <p className="text-xs text-muted">
          Click the map to move the site. Grey circles are your other sites.
        </p>
      </div>
    </div>
  );
}

/** A site's edit form, mounted only when opened (keeps the page light: one Leaflet map at a time). */
export function SiteToggle({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="grid gap-3">
      <button
        type="button"
        className="btn btn-sm btn-ghost justify-self-start"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        <ChevronDown className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`} />{' '}
        {open ? 'Close' : label}
      </button>
      {open ? children : null}
    </div>
  );
}
