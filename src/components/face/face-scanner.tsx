'use client';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Camera, Eye, Loader2, RotateCcw, Smile, X } from 'lucide-react';
import {
  CHALLENGE_PROMPT,
  challengePassed,
  framingAdvice,
  MAX_SAMPLES,
  pickChallenge,
  samplesConsistent,
  similarity,
  type Challenge,
  type Frame,
} from '@/lib/face';
import { cameraError, loadFaceEngine, openCamera, scan, stopCamera, type Scan } from './face-client';

export type FaceResultOut =
  | { descriptor: number[]; challenge: Challenge; live: number | null; real: number | null; ms: number }
  | { samples: number[][] };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const CHALLENGE_ICON = { BLINK: Eye, TURN: ArrowLeftRight, SMILE: Smile } as const;

/**
 * Camera with an oval guide, driven by the Human engine on the device.
 *  - punch: quality gates (one face, size, centring, light, blur) → a random liveness challenge
 *    (blink, turn or smile) within the time limit → frontal capture that must match the first frame.
 *  - enrol: five guided angles, checked to be the same face.
 */
export function FaceScanner({
  mode,
  onDone,
  onCancel,
  onError,
  challenges = ['BLINK', 'TURN', 'SMILE'],
  timeoutS = 5,
}: {
  mode: 'punch' | 'enrol';
  onDone: (r: FaceResultOut) => void;
  onCancel: () => void;
  onError?: (message: string) => void;
  challenges?: Challenge[];
  timeoutS?: number;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const alive = useRef(true);
  const [loadPct, setLoadPct] = useState(0);
  const [hint, setHint] = useState('Starting camera…');
  const [good, setGood] = useState(false);
  const [progress, setProgress] = useState(0);
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [run, setRun] = useState(0);

  useEffect(() => {
    alive.current = true;
    let cancelled = false;
    const stillHere = () => alive.current && !cancelled;
    const started = performance.now();

    /** Wait until the frame passes every quality gate for a few frames in a row; returns the last good scan. */
    async function waitForFraming(okFrames = 3, ms = 25_000): Promise<Scan | null> {
      let ok = 0;
      const until = Date.now() + ms;
      while (stillHere() && Date.now() < until) {
        const s = await scan(video.current!);
        const advice = framingAdvice(s);
        setGood(!advice);
        if (advice) {
          setHint(advice);
          ok = 0;
        } else if (++ok >= okFrames && s.embedding) return s;
        await sleep(40);
      }
      return null;
    }

    async function punchFlow(): Promise<FaceResultOut> {
      setHint('Fit your face inside the oval');
      const first = await waitForFraming();
      if (!first?.embedding)
        throw new Error('We could not see your face clearly. Try again in better light.');
      const c = pickChallenge(challenges);
      setChallenge(c);
      setHint(CHALLENGE_PROMPT[c]);
      const frames: Frame[] = [{ eye: first.eye, smile: first.smile, yaw: first.yaw }];
      const until = Date.now() + timeoutS * 1000;
      let res = challengePassed(c, frames);
      let lastLive: number | null = first.live ?? null;
      let lastReal: number | null = first.real ?? null;
      while (stillHere() && Date.now() < until && !res.passed) {
        setSecondsLeft(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
        const s = await scan(video.current!);
        if (s.faces > 1) throw new Error('Only one face, please.');
        if (s.faces === 1) {
          frames.push({ eye: s.eye, smile: s.smile, yaw: s.yaw });
          if (s.live !== undefined) lastLive = s.live;
          if (s.real !== undefined) lastReal = s.real;
        }
        res = challengePassed(c, frames);
        setProgress(0.2 + res.progress * 0.6);
      }
      setSecondsLeft(null);
      setChallenge(null);
      if (!res.passed) throw new Error(`Time ran out for "${CHALLENGE_PROMPT[c].toLowerCase()}". Try again.`);
      setHint('Good. Look at the camera…');
      for (let i = 0; i < 12 && stillHere(); i++) {
        const s = await scan(video.current!);
        if (s.faces === 1 && s.embedding && !framingAdvice(s) && Math.abs(s.yaw ?? 0) < 0.12) {
          // The face after the challenge must be the face before it (no swapping a photo for a person).
          if (similarity(first.embedding, s.embedding) < 0.5)
            throw new Error('The face changed during the check. Try again.');
          setProgress(1);
          return {
            descriptor: s.embedding,
            challenge: c,
            live: s.live ?? lastLive,
            real: s.real ?? lastReal,
            ms: Math.round(performance.now() - started),
          };
        }
        await sleep(40);
      }
      throw new Error('Look straight at the camera and try again.');
    }

    async function enrolFlow(): Promise<FaceResultOut> {
      const steps: { prompt: string; want?: (yaw: number, base: number) => boolean }[] = [
        { prompt: 'Look straight at the camera' },
        { prompt: 'Turn slightly to your left', want: (y: number, b: number) => Math.abs(y - b) >= 0.06 },
        { prompt: 'Now slightly to your right', want: (y: number, b: number) => Math.abs(y - b) >= 0.06 },
        { prompt: 'Tilt your chin up a little' },
        { prompt: 'Look straight again' },
      ].slice(0, MAX_SAMPLES);
      for (let attempt = 0; attempt < 2; attempt++) {
        const samples: number[][] = [];
        let base = 0;
        for (let i = 0; i < steps.length && stillHere(); i++) {
          const step = steps[i]!;
          setHint(step.prompt);
          if (i > 0) await sleep(700);
          let s: Scan | null = null;
          const until = Date.now() + 5000;
          while (stillHere() && Date.now() < until) {
            const cand = await scan(video.current!);
            const advice = framingAdvice(cand);
            setGood(!advice);
            if (!advice && cand.embedding) {
              s = cand;
              if (!step.want || cand.yaw === null || step.want(cand.yaw, base)) break;
            } else if (advice) setHint(`${step.prompt} · ${advice}`);
            await sleep(60);
          }
          if (!s?.embedding) {
            if (i >= 3 && samples.length >= 3) break; // three good angles are enough
            throw new Error('We could not see your face clearly. Try again in better light.');
          }
          if (i === 0) base = s.yaw ?? 0;
          samples.push(s.embedding);
          setProgress(samples.length / steps.length);
        }
        if (samples.length >= 3 && samplesConsistent(samples)) return { samples };
        setProgress(0);
        setHint('Those did not match each other. Hold still, one more time…');
        await sleep(1200);
      }
      throw new Error(
        'The captures did not match each other. Use good, even light and keep only your face in view.',
      );
    }

    (async () => {
      try {
        setFailed(null);
        setProgress(0);
        const [, s] = await Promise.all([
          loadFaceEngine((p, label) => {
            setLoadPct(p);
            if (label) setHint(label + '…');
          }),
          openCamera(video.current!),
        ]);
        stream.current = s;
        if (!stillHere()) return;
        const r = mode === 'punch' ? await punchFlow() : await enrolFlow();
        if (stillHere()) {
          stopCamera(stream.current);
          onDone(r);
        }
      } catch (e) {
        if (!stillHere()) return;
        const msg =
          e instanceof DOMException
            ? cameraError(e)
            : e instanceof Error
              ? e.message
              : 'Something went wrong.';
        setFailed(msg);
        onError?.(msg);
        stopCamera(stream.current);
      }
    })();
    return () => {
      cancelled = true;
      alive.current = false;
      stopCamera(stream.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, mode]);

  const loading = loadPct > 0 && loadPct < 100 && !failed;
  const ChallengeIcon = challenge ? CHALLENGE_ICON[challenge] : null;
  return (
    <div className="anim-rise grid gap-3">
      <div className="relative mx-auto aspect-[3/4] w-full max-w-[340px] overflow-hidden rounded-[28px] bg-[#0b1512] shadow-[var(--shadow-lg)]">
        <video
          ref={video}
          playsInline
          muted
          autoPlay
          className="absolute inset-0 size-full -scale-x-100 object-cover"
        />
        {/* Mask with an oval window */}
        <svg viewBox="0 0 300 400" className="absolute inset-0 size-full" aria-hidden>
          <defs>
            <mask id="oval">
              <rect width="300" height="400" fill="white" />
              <ellipse cx="150" cy="185" rx="104" ry="138" fill="black" />
            </mask>
          </defs>
          <rect width="300" height="400" fill="rgb(8 20 16 / 0.62)" mask="url(#oval)" />
          <ellipse
            cx="150"
            cy="185"
            rx="104"
            ry="138"
            fill="none"
            stroke={good ? 'var(--brand-glow)' : 'rgb(255 255 255 / 0.55)'}
            strokeWidth="3"
            className="transition-[stroke] duration-300"
          />
          <ellipse
            cx="150"
            cy="185"
            rx="112"
            ry="146"
            fill="none"
            stroke="var(--brand-glow)"
            strokeWidth="6"
            strokeLinecap="round"
            pathLength={100}
            strokeDasharray={`${progress * 100} 100`}
            transform="rotate(-90 150 185)"
            className="transition-[stroke-dasharray] duration-500"
          />
        </svg>
        {ChallengeIcon ? (
          <div className="absolute inset-x-0 top-6 grid place-items-center gap-1.5">
            <span className="grid size-14 place-items-center rounded-full bg-white/15 text-white backdrop-blur">
              <ChallengeIcon className="size-7 animate-pulse" />
            </span>
            {secondsLeft !== null ? (
              <span className="chip bg-black/55 text-xs text-white tabular-nums">{secondsLeft}s</span>
            ) : null}
          </div>
        ) : null}
        {loading ? (
          <div className="absolute inset-x-6 top-6 grid gap-1.5 text-center text-xs text-white/85">
            <div className="h-1.5 overflow-hidden rounded-full bg-white/20">
              <div
                className="h-full rounded-full bg-brand-glow transition-[width] duration-500"
                style={{ width: `${loadPct}%` }}
              />
            </div>
            First time only: getting the face engine ready
          </div>
        ) : null}
        <div className="absolute inset-x-4 bottom-4 flex justify-center">
          <span
            aria-live="polite"
            className={`chip max-w-full justify-center !px-3.5 !py-2 text-center text-[13px] backdrop-blur ${failed ? 'bg-bad/90 text-white' : good ? 'bg-brand/90 text-white' : 'bg-black/55 text-white'}`}
          >
            {failed ? null : loading || hint.endsWith('…') ? (
              <Loader2 className="spin size-3.5" />
            ) : (
              <Camera className="size-3.5" />
            )}
            {failed ?? hint}
          </span>
        </div>
      </div>
      <div className="flex justify-center gap-2">
        {failed ? (
          <button type="button" className="btn" onClick={() => setRun((r) => r + 1)}>
            <RotateCcw className="size-4" /> Try again
          </button>
        ) : null}
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          <X className="size-4" /> Cancel
        </button>
      </div>
    </div>
  );
}
