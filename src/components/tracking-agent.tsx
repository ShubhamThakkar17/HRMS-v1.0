'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Navigation, PauseCircle } from 'lucide-react';
import { trackingConsentAction } from '@/server/actions/profile';
import { ActionForm, Submit } from './forms';

type Battery = { level: number; charging: boolean };
type WakeLock = { release(): Promise<void>; released?: boolean };

/**
 * Field staff only, and only while punched in: shares the phone's location every few minutes while the app
 * is open (foreground). Keeps the screen awake with a Wake Lock and shows an "On duty" banner. If the app is
 * closed or the phone sleeps, sharing pauses and the manager sees a "tracking paused" gap.
 */
export function TrackingAgent({
  consented,
  onDuty,
  intervalMin,
}: {
  consented: boolean;
  onDuty: boolean;
  intervalMin: number;
}) {
  const router = useRouter();
  const [last, setLast] = useState<Date | null>(null);
  const [problem, setProblem] = useState('');
  const [hidden, setHidden] = useState(false);
  const wake = useRef<WakeLock | null>(null);

  useEffect(() => {
    try {
      setHidden(sessionStorage.getItem('tracking-ask-later') === '1');
    } catch {}
  }, []);

  useEffect(() => {
    if (!onDuty || !consented) return;
    let alive = true;

    const lock = async () => {
      try {
        const nav = navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<WakeLock> } };
        if (
          nav.wakeLock &&
          document.visibilityState === 'visible' &&
          (!wake.current || wake.current.released)
        )
          wake.current = await nav.wakeLock.request('screen');
      } catch {
        /* not supported or refused: pings still work while the screen is on */
      }
    };

    const ping = () =>
      navigator.geolocation?.getCurrentPosition(
        async (p) => {
          let battery: Battery | null = null;
          try {
            const nav = navigator as Navigator & { getBattery?: () => Promise<Battery> };
            battery = nav.getBattery ? await nav.getBattery() : null;
          } catch {}
          try {
            const res = await fetch('/api/track', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                lat: +p.coords.latitude.toFixed(6),
                lng: +p.coords.longitude.toFixed(6),
                accuracyM: Math.round(p.coords.accuracy),
                speedMps: p.coords.speed ?? null,
                battery: battery ? Math.round(battery.level * 100) : null,
                charging: battery ? battery.charging : null,
              }),
            });
            const j = (await res.json()) as { error?: string; code?: string };
            if (!alive) return;
            if (res.ok) {
              setLast(new Date());
              setProblem('');
            } else if (j.code === 'OFF_DUTY' || j.code === 'NEEDS_CONSENT') router.refresh();
            else setProblem(j.error ?? 'Could not share location.');
          } catch {
            if (alive) setProblem('Offline: will try again at the next update.');
          }
        },
        (err) => {
          if (alive)
            setProblem(
              err.code === err.PERMISSION_DENIED
                ? 'Location permission is off. Turn it on to share your location.'
                : 'Could not read GPS.',
            );
        },
        { enableHighAccuracy: true, maximumAge: 30_000, timeout: 20_000 },
      );

    void lock();
    ping();
    const timer = setInterval(ping, intervalMin * 60_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        void lock();
        ping();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
      void wake.current?.release().catch(() => {});
      wake.current = null;
    };
  }, [onDuty, consented, intervalMin, router]);

  if (!onDuty) return null;

  if (!consented) {
    if (hidden) return null;
    return (
      <div className="sticky top-0 z-30 border-b border-line bg-warn-bg px-4 py-3 text-sm">
        <div className="mx-auto grid max-w-[1240px] gap-2 md:grid-cols-[1fr_auto] md:items-center">
          <p>
            <b>Share your location while on duty?</b> As field staff, your phone sends its location every{' '}
            {intervalMin} minutes, only while you are punched in and this app is open. It stops when you check
            out. Kept for a limited time, see the <Link href="/privacy">privacy notice</Link>.
          </p>
          <div className="flex gap-2">
            <ActionForm
              action={trackingConsentAction}
              reset={false}
              className="flex"
              onDone={() => router.refresh()}
            >
              <input type="hidden" name="give" value="yes" />
              <Submit>I agree</Submit>
            </ActionForm>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setHidden(true);
                try {
                  sessionStorage.setItem('tracking-ask-later', '1');
                } catch {}
              }}
            >
              Not now
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="sticky top-0 z-30 flex items-center justify-center gap-2 bg-brand px-4 py-1.5 text-[13px] text-white"
      role="status"
    >
      {problem ? <PauseCircle className="size-4" /> : <Navigation className="size-4 animate-pulse" />}
      <span>
        <b>On duty: location sharing</b>
        {problem
          ? ` · ${problem}`
          : last
            ? ` · last sent ${last.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}`
            : ''}{' '}
        · keep this app open
      </span>
    </div>
  );
}
