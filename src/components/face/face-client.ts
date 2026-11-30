'use client';
// Smart Punch face engine: @vladmandic/human running entirely on this device (WebGL).
// blazeface detector, 468-point facemesh (liveness challenges), faceres embedding (1024 numbers),
// antispoof + liveness scores. Only the embedding and scores leave the device; no image is sent or stored.
import type { Human, Config, FaceResult } from '@vladmandic/human';
import { eyeOpenness, laplacianVariance, smileRatio, yawFromMesh, type Frame, type Point3 } from '@/lib/face';

const BASE = '/models/human/';
const MODELS = ['blazeface', 'facemesh', 'faceres', 'antispoof', 'liveness'];
export const MODEL_URLS = MODELS.flatMap((m) => [`${BASE}${m}.json`, `${BASE}${m}.bin`]);

const CONFIG: Partial<Config> = {
  modelBasePath: BASE,
  backend: 'webgl',
  // Human's warm-up fetches a built-in data: image, which the CSP (connect-src 'self') blocks. The first real
  // frame warms the engine instead.
  warmup: 'none',
  debug: false,
  cacheSensitivity: 0,
  filter: { enabled: true, equalization: false, flip: false },
  face: {
    enabled: true,
    detector: {
      enabled: true,
      rotation: false,
      maxDetected: 2,
      minConfidence: 0.5,
      return: false,
      modelPath: 'blazeface.json',
    },
    mesh: { enabled: true, modelPath: 'facemesh.json' },
    iris: { enabled: false },
    attention: { enabled: false },
    emotion: { enabled: false },
    description: { enabled: true, modelPath: 'faceres.json', minConfidence: 0.1 },
    antispoof: { enabled: true, modelPath: 'antispoof.json' },
    liveness: { enabled: true, modelPath: 'liveness.json' },
    gear: { enabled: false },
    ssrnet: { enabled: false },
    mobilefacenet: { enabled: false },
    insightface: { enabled: false },
  },
  body: { enabled: false },
  hand: { enabled: false },
  object: { enabled: false },
  gesture: { enabled: false },
  segmentation: { enabled: false },
} as Partial<Config>;

let human: Human | null = null;
let loading: Promise<Human> | null = null;

/** Fetch the model files at low priority so the first punch starts fast (the service worker keeps them). */
export function warmFaceModels() {
  if (typeof window === 'undefined') return;
  const go = () => {
    const sw = navigator.serviceWorker?.controller;
    if (sw) sw.postMessage({ type: 'warm', urls: MODEL_URLS });
    else MODEL_URLS.forEach((u) => fetch(u, { priority: 'low' } as RequestInit).catch(() => {}));
  };
  if ('requestIdleCallback' in window)
    (window as Window & { requestIdleCallback: (cb: () => void) => void }).requestIdleCallback(go);
  else setTimeout(go, 1500);
}

export function loadFaceEngine(onProgress?: (pct: number, label: string) => void): Promise<Human> {
  if (human) return Promise.resolve(human);
  loading ??= (async () => {
    onProgress?.(5, 'Starting face engine');
    // next.config.ts aliases this to the browser build (the Node build would be picked on the server).
    const { Human: H } = await import('@vladmandic/human');
    const h = new H(CONFIG);
    onProgress?.(25, 'Loading face models');
    await h.load();
    onProgress?.(100, '');
    human = h;
    return h;
  })().catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}

let grab: HTMLCanvasElement | null = null;
/** Brightness of the whole frame and sharpness of the face crop, from small greyscale copies. */
export function frameQuality(
  video: HTMLVideoElement,
  box?: { x: number; y: number; width: number; height: number },
) {
  grab ??= document.createElement('canvas');
  const ctx = grab.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { brightness: 128, sharpness: 100 };
  const vw = video.videoWidth || 640;
  const vh = video.videoHeight || 480;
  grab.width = 32;
  grab.height = 24;
  ctx.drawImage(video, 0, 0, 32, 24);
  let d = ctx.getImageData(0, 0, 32, 24).data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!;
  const brightness = sum / (d.length / 4);
  if (!box) return { brightness, sharpness: undefined };
  const S = 64;
  grab.width = S;
  grab.height = S;
  ctx.drawImage(video, box.x * vw, box.y * vh, box.width * vw, box.height * vh, 0, 0, S, S);
  d = ctx.getImageData(0, 0, S, S).data;
  const grey = new Float32Array(S * S);
  for (let i = 0; i < grey.length; i++)
    grey[i] = 0.299 * d[i * 4]! + 0.587 * d[i * 4 + 1]! + 0.114 * d[i * 4 + 2]!;
  return { brightness, sharpness: laplacianVariance(grey, S, S) };
}

export interface Scan extends Frame {
  faces: number;
  box?: { x: number; y: number; width: number; height: number };
  score?: number;
  brightness: number;
  sharpness?: number;
  embedding?: number[];
  real?: number;
  live?: number;
}

/** One pass of the engine over the current video frame. */
export async function scan(video: HTMLVideoElement): Promise<Scan> {
  const h = await loadFaceEngine();
  const r = await h.detect(video);
  const faces = (r.face ?? []) as FaceResult[];
  if (faces.length !== 1) {
    const { brightness } = frameQuality(video);
    return { faces: faces.length, brightness, eye: null, smile: null, yaw: null };
  }
  const f = faces[0]!;
  const [x, y, width, height] = f.boxRaw;
  const box = { x, y, width, height };
  const q = frameQuality(video, box);
  const mesh = f.mesh as unknown as Point3[];
  return {
    faces: 1,
    box,
    score: f.score,
    brightness: q.brightness,
    sharpness: q.sharpness,
    eye: eyeOpenness(mesh),
    smile: smileRatio(mesh),
    yaw: yawFromMesh(mesh),
    embedding: f.embedding?.length ? Array.from(f.embedding, (v) => +v.toFixed(5)) : undefined,
    real: f.real,
    live: f.live,
  };
}

export async function openCamera(video: HTMLVideoElement): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia)
    throw new Error('This browser cannot open the camera. Use HTTPS and a recent browser.');
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
    audio: false,
  });
  video.setAttribute('playsinline', 'true');
  video.muted = true;
  video.srcObject = stream;
  await video.play();
  // iOS sometimes reports 0x0 until the first frame arrives.
  for (let i = 0; i < 40 && !video.videoWidth; i++) await new Promise((r) => setTimeout(r, 50));
  return stream;
}

export function stopCamera(stream: MediaStream | null) {
  stream?.getTracks().forEach((t) => t.stop());
}

export function cameraError(e: unknown): string {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return 'Camera permission was refused. Allow the camera for this site (browser address bar → site settings), then try again.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError')
    return 'No front camera was found on this device.';
  if (name === 'NotReadableError' || name === 'AbortError')
    return 'The camera is busy in another app. Close it and try again.';
  return e instanceof Error ? e.message : 'The camera could not be opened.';
}
