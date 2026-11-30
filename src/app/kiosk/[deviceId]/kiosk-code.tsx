'use client';
import { useEffect, useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';

/** QR as one SVG path (no innerHTML). */
function Qr({ text }: { text: string }) {
  const { d, n } = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
    return { d, n };
  }, [text]);
  return (
    <svg
      viewBox={`-2 -2 ${n + 4} ${n + 4}`}
      className="size-[min(240px,52vw)] rounded-2xl bg-white"
      role="img"
      aria-label="QR code to punch"
    >
      <path d={d} fill="#0b2e25" />
    </svg>
  );
}

export function KioskCode({
  deviceId,
  token,
  initial,
}: {
  deviceId: string;
  token: string;
  initial: { code: string; secondsLeft: number; stepS: number };
}) {
  const step = initial.stepS;
  const [origin, setOrigin] = useState('');
  useEffect(() => setOrigin(window.location.origin), []);
  const [state, setState] = useState(initial);
  const [left, setLeft] = useState(initial.secondsLeft);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      try {
        const r = await fetch(`/api/kiosk/${deviceId}/code?k=${encodeURIComponent(token)}`, {
          cache: 'no-store',
        });
        const j = (await r.json()) as { code?: string; secondsLeft?: number; stepS?: number; error?: string };
        if (!alive) return;
        if (!r.ok || !j.code) return setError(j.error ?? 'Lost connection');
        setError('');
        setState({ code: j.code, secondsLeft: j.secondsLeft!, stepS: j.stepS ?? step });
        setLeft(j.secondsLeft!);
      } catch {
        if (alive) setError('Offline. Reconnecting…');
      }
    };
    const tick = setInterval(() => {
      setLeft((s) => {
        if (s <= 1) {
          void refresh();
          return step;
        }
        return s - 1;
      });
    }, 1000);
    const resync = setInterval(refresh, 15_000);
    return () => {
      alive = false;
      clearInterval(tick);
      clearInterval(resync);
    };
  }, [deviceId, token, step]);

  return (
    <>
      {origin ? <Qr text={`${origin}/punch?code=${state.code}`} /> : null}
      <div className="mt-3 text-sm tracking-[0.12em] uppercase opacity-70">Office code</div>
      <div
        className="font-mono text-[clamp(48px,11vw,112px)] font-medium tracking-[0.12em] tabular-nums"
        aria-live="polite"
      >
        {state.code.slice(0, 3)} {state.code.slice(3)}
      </div>
      <div className="h-1.5 w-[min(380px,80vw)] overflow-hidden rounded bg-white/15">
        <span
          className="block h-full bg-accent transition-[width] duration-1000 ease-linear"
          style={{ width: `${(left / step) * 100}%` }}
        />
      </div>
      <div className="text-sm opacity-70">Changes in {left} s</div>
      {error ? <div className="text-sm text-[#f2c14e]">{error}</div> : null}
    </>
  );
}
