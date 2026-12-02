'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  CheckCircle2,
  Clock4,
  KeyRound,
  Loader2,
  MapPinOff,
  RotateCcw,
  ScanFace,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { FaceScanner, type FaceResultOut } from '@/components/face/face-scanner';
import { warmFaceModels } from '@/components/face/face-client';
import type { Challenge } from '@/lib/face';

type Reading = { lat: number; lng: number; accuracyM: number };
type Phase = 'idle' | 'consent' | 'face' | 'locating' | 'code' | 'sending' | 'done' | 'error';

/** Keep listening to GPS for a few seconds and return the best fix (good enough ends early). */
function getLocation(onUpdate: (acc: number) => void, goodM: number, maxMs = 12_000): Promise<Reading> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('This browser cannot share its location.'));
    let best: Reading | null = null;
    const finish = () => {
      navigator.geolocation.clearWatch(id);
      clearTimeout(timer);
      if (best) resolve(best);
      else
        reject(
          new Error(
            'Getting your location took too long. Turn on location (GPS) and try again, or use the office code.',
          ),
        );
    };
    const id = navigator.geolocation.watchPosition(
      (p) => {
        const r = {
          lat: +p.coords.latitude.toFixed(6),
          lng: +p.coords.longitude.toFixed(6),
          accuracyM: Math.round(p.coords.accuracy),
        };
        if (!best || r.accuracyM < best.accuracyM) best = r;
        onUpdate(best.accuracyM);
        if (best.accuracyM <= Math.min(goodM, 30)) finish();
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          navigator.geolocation.clearWatch(id);
          clearTimeout(timer);
          reject(
            new Error(
              'Location permission was refused. Allow location for this site in your browser settings, or use the office code.',
            ),
          );
        }
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: maxMs },
    );
    const timer = setTimeout(finish, maxMs);
  });
}

class PunchFail extends Error {
  constructor(
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

export function PunchPanel({
  verb,
  smartPunch,
  kiosk,
  faceEnrolled,
  locationConsented,
  fieldStaff,
  challenges,
  timeoutS,
  fallbackAccuracyM,
  kioskStepS,
  initialCode,
}: {
  verb: string;
  smartPunch: boolean;
  kiosk: boolean;
  faceEnrolled: boolean;
  locationConsented: boolean;
  fieldStaff: boolean;
  challenges: Challenge[];
  timeoutS: number;
  fallbackAccuracyM: number;
  kioskStepS: number;
  initialCode?: string;
}) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>(initialCode && kiosk ? 'code' : 'idle');
  // A ref, so a punch sent right after "Agree" carries the new value (state updates are async).
  const consentRef = useRef(locationConsented);
  const [message, setMessage] = useState('');
  const [errCode, setErrCode] = useState<string | undefined>();
  const [pending, setPending] = useState(false);
  const [acc, setAcc] = useState<number | null>(null);
  const [code, setCode] = useState(initialCode ?? '');
  const [faceFails, setFaceFails] = useState(0);
  const [afterConsent, setAfterConsent] = useState<'face' | 'approval'>('face');
  const locating = useRef<Promise<Reading> | null>(null);
  const canFace = smartPunch && faceEnrolled;

  useEffect(() => {
    if (canFace) warmFaceModels();
  }, [canFace]);

  async function send(body: Record<string, unknown>) {
    setPhase('sending');
    const res = await fetch('/api/punch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, locationConsent: consentRef.current }),
    });
    const j = (await res.json()) as {
      error?: string;
      code?: string;
      direction?: string;
      time?: string;
      officeId?: string | null;
      zoneName?: string | null;
      review?: string;
      reviewReason?: string | null;
    };
    if (!res.ok) throw new PunchFail(j.error ?? 'The punch did not go through.', j.code);
    const did = `${j.direction === 'IN' ? 'Checked in' : 'Checked out'} at ${j.time}`;
    const where = j.zoneName ? ` at ${j.zoneName}` : j.officeId ? ' at your site' : '';
    setPending(j.review === 'PENDING');
    setMessage(
      j.review === 'PENDING'
        ? `${did}. ${
            j.reviewReason === 'FACE_FAILED'
              ? 'You were not at a work site and Face ID was not used, so your manager will approve it.'
              : j.reviewReason === 'SPOOF_SIGNAL'
                ? 'Your location looked unusual, so your manager will check it.'
                : 'You were outside your work site, so your manager will approve it.'
          }`
        : `${did}${where}${body.method === 'GEO' ? ' (GPS only)' : ''}.`,
    );
    setPhase('done');
    try {
      navigator.vibrate?.(40);
    } catch {}
    setTimeout(() => router.refresh(), 1800);
  }

  const fail = (e: unknown) => {
    setMessage(e instanceof Error ? e.message : String(e));
    setErrCode(e instanceof PunchFail ? e.code : undefined);
    if (e instanceof PunchFail && e.code === 'NEEDS_CONSENT') {
      consentRef.current = false;
      setPhase('consent');
      return;
    }
    setPhase('error');
  };

  function startLocating() {
    setAcc(null);
    locating.current = getLocation(setAcc, fallbackAccuracyM);
    locating.current.catch(() => {});
  }

  /** Smart Punch: face and GPS run side by side. */
  function startSmart(skipConsent = false) {
    setMessage('');
    setErrCode(undefined);
    if (!consentRef.current && !skipConsent) {
      setAfterConsent('face');
      return setPhase('consent');
    }
    startLocating();
    setPhase('face');
  }

  async function finishLocation(): Promise<Reading> {
    setPhase('locating');
    const location = await locating.current!;
    if (!fieldStaff && location.accuracyM > fallbackAccuracyM)
      throw new PunchFail(
        `GPS is only accurate to ±${location.accuracyM} m here (we need ±${fallbackAccuracyM} m). Use the office code on the reception screen, or step outside and try again.`,
        'POOR_ACCURACY',
      );
    return location;
  }

  async function afterFace(r: FaceResultOut) {
    if (!('descriptor' in r)) return;
    try {
      const location = await finishLocation();
      await send({
        method: 'FACE',
        descriptor: r.descriptor,
        location,
        liveness: { challenge: r.challenge, live: r.live, real: r.real, ms: r.ms },
      });
      setFaceFails(0);
    } catch (e) {
      if (e instanceof PunchFail && /face did not match/i.test(e.message)) setFaceFails((n) => n + 1);
      fail(e);
    }
  }

  /** Fallback: GPS only. Counts at once inside a work site; elsewhere the manager approves it. */
  async function withApproval(skipConsent = false) {
    setMessage('');
    if (!consentRef.current && !skipConsent) {
      setAfterConsent('approval');
      return setPhase('consent');
    }
    try {
      startLocating();
      const location = await finishLocation();
      await send({ method: 'GEO', faceFailed: true, location });
    } catch (e) {
      fail(e);
    }
  }

  const busy = phase === 'locating' || phase === 'sending';
  const showApproval =
    faceFails >= 2 ||
    (!canFace && smartPunch) ||
    (phase === 'error' && errCode !== 'POOR_ACCURACY' && faceFails >= 1);

  if (phase === 'face')
    return (
      <div className="card">
        <FaceScanner
          mode="punch"
          challenges={challenges}
          timeoutS={timeoutS}
          onDone={afterFace}
          onError={() => setFaceFails((n) => n + 1)}
          onCancel={() => setPhase('idle')}
        />
        {faceFails >= 2 ? (
          <div className="mt-3 grid justify-items-center">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => withApproval()}>
              <UserCheck className="size-4" /> Use GPS only instead
            </button>
          </div>
        ) : null}
      </div>
    );

  return (
    <div className="card relative grid justify-items-center gap-5 overflow-hidden !py-8">
      <div className="pointer-events-none absolute -top-32 left-1/2 size-80 -translate-x-1/2 rounded-full bg-brand-glow/15 blur-3xl" />

      {phase === 'done' ? (
        <div className="anim-pop grid justify-items-center gap-3 text-center">
          <span
            className={`grid size-40 place-items-center rounded-full ${pending ? 'bg-warn-bg text-warn' : 'bg-good-bg text-good'}`}
          >
            {pending ? (
              <Clock4 className="size-20" strokeWidth={1.6} />
            ) : (
              <CheckCircle2 className="size-20" strokeWidth={1.6} />
            )}
          </span>
          <p role="status" className="max-w-sm text-lg font-semibold">
            {message}
          </p>
        </div>
      ) : phase === 'code' ? (
        <form
          className="anim-rise grid w-full max-w-xs justify-items-center gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            send({ method: 'KIOSK', code }).catch(fail);
          }}
        >
          <KeyRound className="size-10 text-brand" />
          <p className="text-center text-sm text-muted">
            Type the 6-digit code on the office screen, or scan its QR code with your phone camera. It changes
            every {kioskStepS} seconds.
          </p>
          <input
            aria-label="Office code"
            inputMode="numeric"
            autoFocus
            pattern="\d{6}"
            maxLength={6}
            placeholder="000000"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            className="!py-4 text-center font-mono !text-3xl tracking-[0.35em]"
            required
          />
          <div className="flex gap-2">
            <button className="btn btn-lg" disabled={code.length !== 6} type="submit">
              {verb}
            </button>
            <button className="btn btn-ghost btn-lg" type="button" onClick={() => setPhase('idle')}>
              Back
            </button>
          </div>
        </form>
      ) : phase === 'consent' ? (
        <div className="anim-rise grid max-w-md gap-4 text-sm">
          <div className="flex items-center gap-2 font-semibold">
            <ShieldCheck className="size-5 text-brand" /> Location notice
          </div>
          <p className="text-muted">
            Smart Punch records your latitude, longitude, GPS accuracy and the distance to your work site,
            only at the moment you punch.
            {fieldStaff
              ? ' As field staff, your phone also shares its location every few minutes while you are punched in (you will be asked separately).'
              : ' Your location is never tracked at other times.'}{' '}
            Precise coordinates are deleted after the retention period.{' '}
            <Link href="/privacy">Privacy notice</Link>
          </p>
          <div className="flex gap-2">
            <button
              className="btn"
              onClick={() => {
                consentRef.current = true;
                if (afterConsent === 'approval') void withApproval(true);
                else startSmart(true);
              }}
            >
              Agree and continue
            </button>
            <button className="btn btn-ghost" onClick={() => setPhase('idle')}>
              Not now
            </button>
          </div>
        </div>
      ) : (
        <>
          {canFace ? (
            <button
              type="button"
              onClick={() => startSmart()}
              disabled={busy}
              className="pulse-ring relative grid size-48 cursor-pointer place-items-center rounded-full bg-gradient-to-br from-brand to-brand-deep text-brand-glow shadow-[0_20px_50px_-12px_rgb(13_92_72/0.6)] transition-transform duration-200 select-none active:scale-95 disabled:cursor-wait md:size-52"
              aria-label={`${verb} with Smart Punch`}
            >
              <span className="grid justify-items-center gap-1.5 text-white">
                {busy ? (
                  <Loader2 className="spin size-12" />
                ) : (
                  <ScanFace className="size-12" strokeWidth={1.6} />
                )}
                <span className="text-lg font-semibold">
                  {busy ? (phase === 'sending' ? 'Saving…' : 'Locating…') : verb}
                </span>
                <span className="text-xs text-white/70">Smart Punch · face + location</span>
              </span>
            </button>
          ) : smartPunch ? (
            <div className="grid max-w-sm justify-items-center gap-3 text-center">
              <span className="grid size-24 place-items-center rounded-full bg-brand-soft text-brand">
                <ScanFace className="size-11" strokeWidth={1.6} />
              </span>
              <p className="text-sm text-muted">Set up Face ID once to use Smart Punch.</p>
              <Link href="/profile" className="btn">
                Set up Face ID
              </Link>
            </div>
          ) : null}
          {phase === 'locating' ? (
            <p className="text-sm text-muted" aria-live="polite">
              {acc === null
                ? 'Getting your location…'
                : `GPS accuracy ±${acc} m${acc > fallbackAccuracyM ? ', improving…' : ''}`}
            </p>
          ) : null}
          {phase === 'error' ? (
            <div
              role="alert"
              className="anim-rise grid max-w-md justify-items-center gap-3 rounded-2xl bg-bad-bg px-4 py-3 text-center text-sm text-bad"
            >
              <span className="flex items-center gap-2 font-semibold">
                {errCode === 'POOR_ACCURACY' ? (
                  <MapPinOff className="size-4" />
                ) : (
                  <XCircle className="size-4" />
                )}
                {errCode === 'POOR_ACCURACY' ? 'GPS is weak here' : 'That did not work'}
              </span>
              <span>{message}</span>
              <div className="flex flex-wrap justify-center gap-2">
                {errCode === 'POOR_ACCURACY' && kiosk ? (
                  <button className="btn btn-sm" onClick={() => setPhase('code')}>
                    <KeyRound className="size-3.5" /> Use office code
                  </button>
                ) : null}
                {canFace ? (
                  <button className="btn btn-sm !border-bad !bg-bad" onClick={() => startSmart()}>
                    <RotateCcw className="size-3.5" /> Try again
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
          <div className="flex flex-wrap justify-center gap-2">
            {kiosk ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={busy}
                onClick={() => setPhase('code')}
              >
                <KeyRound className="size-4" /> Office code
              </button>
            ) : null}
            {showApproval ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={busy}
                onClick={() => withApproval()}
              >
                <UserCheck className="size-4" /> GPS only (no Face ID)
              </button>
            ) : null}
          </div>
          {fieldStaff ? (
            <p className="text-center text-xs text-muted">Field mode: you can punch from anywhere.</p>
          ) : null}
        </>
      )}
    </div>
  );
}
