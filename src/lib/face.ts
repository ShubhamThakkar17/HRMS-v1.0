// Face matching, liveness challenges and quality gates. Pure helpers shared by client and server.
// The engine is @vladmandic/human on the device: faceres embeddings (1024 numbers) and the 468-point mesh.
// No image ever leaves the device; only embeddings and scores are sent.

export const DESCRIPTOR_LENGTH = 1024;
/** Human similarity (0..1) at or above which a face matches. Configurable in Settings. */
export const DEFAULT_MIN_SIMILARITY = 0.55;
export const MIN_SAMPLES = 3;
export const MAX_SAMPLES = 5;

export function isDescriptor(v: unknown): v is number[] {
  return (
    Array.isArray(v) &&
    v.length === DESCRIPTOR_LENGTH &&
    v.every((x) => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) < 100)
  );
}

/**
 * Human's `match.similarity` (order 2, multiplier 25, normalised to 0.2..0.8), reproduced here so the
 * server can match without the browser engine. 1 = identical, 0 = unrelated.
 */
export function similarity(a: number[], b: number[]): number {
  if (a.length !== b.length || !a.length) return 0;
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i]! - b[i]!;
    sum += d * d;
  }
  const dist = Math.round(100 * 25 * sum) / 100;
  if (dist === 0) return 1;
  const norm = (1 - Math.sqrt(dist) / 100 - 0.2) / (0.8 - 0.2);
  return Math.round(100 * Math.max(Math.min(norm, 1), 0)) / 100;
}

/** Best similarity of a probe against enrolled samples (null when nothing is comparable). */
export function bestSimilarity(samples: number[][], descriptor: number[]): number | null {
  const comparable = samples.filter((s) => s.length === descriptor.length);
  if (!comparable.length) return null;
  return Math.max(...comparable.map((s) => similarity(s, descriptor)));
}

export function isMatch(
  samples: number[][],
  descriptor: number[],
  minSimilarity = DEFAULT_MIN_SIMILARITY,
): boolean {
  const s = bestSimilarity(samples, descriptor);
  return s !== null && s >= minSimilarity;
}

/** Enrolment samples must all be the same person. */
export function samplesConsistent(samples: number[][], minSimilarity = 0.5): boolean {
  for (let i = 0; i < samples.length; i++) {
    for (let j = i + 1; j < samples.length; j++)
      if (similarity(samples[i]!, samples[j]!) < minSimilarity) return false;
  }
  return true;
}

// ---------- Face mesh measurements (MediaPipe 468-point topology used by Human) ----------

export type Point3 = [number, number, number?];

const d2 = (a: Point3, b: Point3) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Eye openness: lid gap over eye width, averaged over both eyes (~0.25–0.35 open, < 0.12 closed). */
export function eyeOpenness(mesh: Point3[]): number | null {
  if (mesh.length < 468) return null;
  const right = d2(mesh[159]!, mesh[145]!) / Math.max(1, d2(mesh[33]!, mesh[133]!));
  const left = d2(mesh[386]!, mesh[374]!) / Math.max(1, d2(mesh[362]!, mesh[263]!));
  return (left + right) / 2;
}

/** Mouth width relative to face width; rises when smiling. */
export function smileRatio(mesh: Point3[]): number | null {
  if (mesh.length < 468) return null;
  return d2(mesh[61]!, mesh[291]!) / Math.max(1, d2(mesh[234]!, mesh[454]!));
}

/** Head turn: nose tip offset from the face's horizontal centre, as a share of face width (about ±0.5 at most). */
export function yawFromMesh(mesh: Point3[]): number | null {
  if (mesh.length < 468) return null;
  const l = mesh[234]!;
  const r = mesh[454]!;
  const w = r[0] - l[0];
  if (Math.abs(w) < 1) return null;
  return (mesh[1]![0] - (l[0] + r[0]) / 2) / w;
}

export interface Frame {
  eye: number | null;
  smile: number | null;
  yaw: number | null;
}

export type Challenge = 'BLINK' | 'TURN' | 'SMILE';

export const CHALLENGE_PROMPT: Record<Challenge, string> = {
  BLINK: 'Blink both eyes',
  TURN: 'Turn your head to one side, then back',
  SMILE: 'Give a big smile',
};

export function pickChallenge(allowed: Challenge[], rnd: () => number = Math.random): Challenge {
  const list = allowed.length ? allowed : (['BLINK', 'TURN', 'SMILE'] as Challenge[]);
  return list[Math.floor(rnd() * list.length) % list.length]!;
}

function median(xs: number[]): number {
  const a = [...xs].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m]! : (a[m - 1]! + a[m]!) / 2;
}

/**
 * Has the challenge been completed? Each measure is compared with the person's own first frames,
 * so glasses, camera angle or face shape do not matter.
 */
export function challengePassed(
  challenge: Challenge,
  frames: Frame[],
): { passed: boolean; progress: number } {
  const pick = (k: keyof Frame) => frames.map((f) => f[k]).filter((x): x is number => x !== null);
  if (challenge === 'TURN') {
    const r = headTurnLiveness(pick('yaw'), { turn: 0.12, back: 0.07 });
    return { passed: r.passed, progress: r.passed ? 1 : r.turned ? 0.6 : 0 };
  }
  if (challenge === 'BLINK') {
    const eyes = pick('eye');
    if (eyes.length < 4) return { passed: false, progress: 0 };
    const base = median(eyes.slice(0, 3));
    const closed = eyes.findIndex((e, i) => i >= 3 && e < base * 0.55);
    if (closed === -1) return { passed: false, progress: 0 };
    const reopened = eyes.slice(closed + 1).some((e) => e > base * 0.8);
    return { passed: reopened, progress: reopened ? 1 : 0.6 };
  }
  const smiles = pick('smile');
  if (smiles.length < 4) return { passed: false, progress: 0 };
  const base = median(smiles.slice(0, 3));
  const best = Math.max(...smiles.slice(3));
  const p = Math.max(0, Math.min(1, (best / base - 1) / 0.12));
  return { passed: best >= base * 1.12, progress: p };
}

export const LIVENESS_TURN = 0.1;
export const LIVENESS_BACK = 0.06;

/**
 * The head must turn away from its starting position (either side) and come back,
 * measured against the person's own starting pose.
 */
export function headTurnLiveness(
  yaws: number[],
  opts: { turn?: number; back?: number } = {},
): { passed: boolean; turned: boolean; baseline: number | null } {
  const turn = opts.turn ?? LIVENESS_TURN;
  const back = opts.back ?? LIVENESS_BACK;
  if (yaws.length < 3) return { passed: false, turned: false, baseline: null };
  const baseline = median(yaws.slice(0, 3));
  const i = yaws.findIndex((y, k) => k >= 3 && Math.abs(y - baseline) >= turn);
  if (i === -1) return { passed: false, turned: false, baseline };
  const returned = yaws.slice(i + 1).some((y) => Math.abs(y - baseline) <= back);
  return { passed: returned, turned: true, baseline };
}

// ---------- Quality gates ----------

export interface Framing {
  faces: number;
  /** Face box relative to the frame, 0–1. */
  box?: { x: number; y: number; width: number; height: number };
  /** Average luminance of the frame, 0–255. */
  brightness?: number;
  /** Sharpness (variance of the Laplacian on a small grey crop of the face). */
  sharpness?: number;
  score?: number;
}

export const MIN_SHARPNESS = 40;

/** What to tell the person before a capture, or null when the frame is good. */
export function framingAdvice(f: Framing): string | null {
  if (f.brightness !== undefined && f.brightness < 55) return 'Too dark: face a window or turn on a light';
  if (f.brightness !== undefined && f.brightness > 235) return 'Too bright: move away from direct light';
  if (f.faces === 0 || !f.box) return 'Fit your face inside the oval';
  if (f.faces > 1) return 'Only one face, please';
  if (f.box.width < 0.24) return 'Move a little closer';
  if (f.box.width > 0.75) return 'Move back a little';
  const cx = f.box.x + f.box.width / 2;
  const cy = f.box.y + f.box.height / 2;
  if (Math.abs(cx - 0.5) > 0.17 || Math.abs(cy - 0.48) > 0.2) return 'Centre your face in the oval';
  if (f.sharpness !== undefined && f.sharpness < MIN_SHARPNESS) return 'Hold still: the picture is blurry';
  if (f.score !== undefined && f.score < 0.55) return 'Hold still';
  return null;
}

/** Variance of the 4-neighbour Laplacian over a greyscale image (higher = sharper). */
export function laplacianVariance(grey: ArrayLike<number>, width: number, height: number): number {
  if (width < 3 || height < 3) return 0;
  let n = 0;
  let sum = 0;
  let sum2 = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const v = 4 * grey[i]! - grey[i - 1]! - grey[i + 1]! - grey[i - width]! - grey[i + width]!;
      sum += v;
      sum2 += v * v;
      n++;
    }
  }
  const mean = sum / n;
  return sum2 / n - mean * mean;
}
