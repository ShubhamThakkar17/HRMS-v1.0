import { describe, expect, it } from 'vitest';
import {
  bestSimilarity,
  challengePassed,
  eyeOpenness,
  framingAdvice,
  headTurnLiveness,
  isDescriptor,
  isMatch,
  laplacianVariance,
  pickChallenge,
  samplesConsistent,
  similarity,
  smileRatio,
  yawFromMesh,
  type Point3,
} from '@/lib/face';

const vec = (v: number, n = 1024) => Array.from({ length: n }, () => v);

describe('descriptors and similarity (Human formula)', () => {
  it('validates 1024-number embeddings', () => {
    expect(isDescriptor(vec(0.01))).toBe(true);
    expect(isDescriptor(vec(0.01, 128))).toBe(false);
    expect(isDescriptor([...vec(0.01).slice(1), Number.NaN])).toBe(false);
  });
  it('is 1 for identical inputs and falls with distance', () => {
    expect(similarity(vec(0.01), vec(0.01))).toBe(1);
    // 0.2 apart: dist 1024, root 32 → 0.8;  0.3 apart → 0.53;  0.5 apart: root 80 → 0
    expect(similarity(vec(0), vec(0.2))).toBe(0.8);
    expect(similarity(vec(0), vec(0.3))).toBeLessThan(similarity(vec(0), vec(0.2)));
    expect(similarity(vec(0), vec(0.5))).toBe(0);
  });
  it('matches Human for a known pair', () => {
    // sum of squares = 1024 * 0.002^2 = 0.004096 → dist = round(100*25*0.004096)/100 = 0.1 → root 0.316
    // norm = (1 - 0.00316 - 0.2) / 0.6 = 1.3281 → clamped to 1
    expect(similarity(vec(0.01), vec(0.012))).toBe(1);
    // 0.02 apart: sum = 0.4096, dist = 10.24, root 3.2 → (1 - 0.032 - 0.2)/0.6 = 1.28 → 1
    // 0.1 apart: sum = 10.24, dist = 256, root 16 → (1 - 0.16 - 0.2)/0.6 = 1.0667 → 1
    // 0.3 apart: sum = 92.16, dist = 2304, root 48 → (1 - 0.48 - 0.2)/0.6 = 0.5333
    expect(similarity(vec(0), vec(0.3))).toBe(0.53);
  });
  it('ignores samples of another length (old 128-number templates need re-enrolment)', () => {
    expect(bestSimilarity([vec(0.1, 128)], vec(0.1))).toBeNull();
    expect(isMatch([vec(0), vec(0.3)], vec(0.3), 0.55)).toBe(true);
    expect(isMatch([vec(0)], vec(0.3), 0.55)).toBe(false);
  });
  it('requires enrolment samples to agree', () => {
    expect(samplesConsistent([vec(0), vec(0.1), vec(0.05)])).toBe(true);
    expect(samplesConsistent([vec(0), vec(0.4)])).toBe(false);
  });
});

/** A synthetic 468-point mesh with controllable eyes, mouth and nose. */
function mesh({
  eye = 10,
  mouth = 40,
  nose = 100,
}: {
  eye?: number;
  mouth?: number;
  nose?: number;
}): Point3[] {
  const m: Point3[] = Array.from({ length: 468 }, () => [0, 0, 0]);
  m[234] = [50, 100];
  m[454] = [150, 100];
  m[1] = [nose, 110];
  m[33] = [60, 80];
  m[133] = [90, 80];
  m[159] = [75, 80 - eye / 2];
  m[145] = [75, 80 + eye / 2];
  m[362] = [110, 80];
  m[263] = [140, 80];
  m[386] = [125, 80 - eye / 2];
  m[374] = [125, 80 + eye / 2];
  m[61] = [100 - mouth / 2, 140];
  m[291] = [100 + mouth / 2, 140];
  return m;
}

describe('mesh measurements', () => {
  it('measures eye openness, smile and head turn', () => {
    expect(eyeOpenness(mesh({ eye: 9 }))).toBeCloseTo(0.3);
    expect(smileRatio(mesh({ mouth: 40 }))).toBeCloseTo(0.4);
    expect(yawFromMesh(mesh({ nose: 100 }))).toBe(0);
    expect(yawFromMesh(mesh({ nose: 120 }))).toBeCloseTo(0.2);
    expect(eyeOpenness([])).toBeNull();
  });
});

describe('liveness challenges', () => {
  const f = (o: { eye?: number; mouth?: number; nose?: number }) => {
    const m = mesh(o);
    return { eye: eyeOpenness(m), smile: smileRatio(m), yaw: yawFromMesh(m) };
  };
  it('blink: eyes close then reopen', () => {
    const open = [f({}), f({}), f({}), f({})];
    expect(challengePassed('BLINK', [...open, f({ eye: 2 }), f({})]).passed).toBe(true);
    expect(challengePassed('BLINK', [...open, f({ eye: 2 }), f({ eye: 2 })])).toMatchObject({
      passed: false,
      progress: 0.6,
    });
    expect(challengePassed('BLINK', [...open, f({ eye: 8 })]).passed).toBe(false);
  });
  it('smile: mouth widens against the starting face', () => {
    const neutral = [f({}), f({}), f({})];
    expect(challengePassed('SMILE', [...neutral, f({ mouth: 47 })]).passed).toBe(true);
    expect(challengePassed('SMILE', [...neutral, f({ mouth: 42 })]).passed).toBe(false);
  });
  it('turn: either side and back', () => {
    const still = [f({}), f({}), f({})];
    expect(challengePassed('TURN', [...still, f({ nose: 115 }), f({ nose: 101 })]).passed).toBe(true);
    expect(challengePassed('TURN', [...still, f({ nose: 85 }), f({ nose: 99 })]).passed).toBe(true);
    expect(challengePassed('TURN', [...still, f({ nose: 105 }), f({ nose: 100 })]).passed).toBe(false);
  });
  it('a printed photo or still screen passes none of them', () => {
    const photo = Array.from({ length: 30 }, () => f({}));
    for (const c of ['BLINK', 'TURN', 'SMILE'] as const) expect(challengePassed(c, photo).passed).toBe(false);
  });
  it('picks a random allowed challenge', () => {
    expect(pickChallenge(['SMILE'])).toBe('SMILE');
    expect(pickChallenge(['BLINK', 'TURN', 'SMILE'], () => 0.99)).toBe('SMILE');
    expect(pickChallenge([], () => 0)).toBe('BLINK');
  });
  it('keeps the plain head-turn check', () => {
    expect(headTurnLiveness([0, 0, 0, -0.15, -0.05]).passed).toBe(true);
    expect(headTurnLiveness([0.2, 0.21, 0.19, 0.25, 0.22]).turned).toBe(false);
  });
});

describe('quality gates', () => {
  const box = { x: 0.32, y: 0.25, width: 0.36, height: 0.45 };
  it('accepts a sharp, well-lit, well-framed face', () => {
    expect(framingAdvice({ faces: 1, box, brightness: 120, sharpness: 120, score: 0.9 })).toBeNull();
  });
  it('guides distance, centring, light, blur and extra faces', () => {
    expect(framingAdvice({ faces: 0 })).toMatch(/oval/);
    expect(framingAdvice({ faces: 2, box })).toMatch(/one face/);
    expect(framingAdvice({ faces: 1, box: { ...box, width: 0.15 } })).toMatch(/closer/);
    expect(framingAdvice({ faces: 1, box, brightness: 30 })).toMatch(/dark/);
    expect(framingAdvice({ faces: 1, box, brightness: 250 })).toMatch(/bright/);
    expect(framingAdvice({ faces: 1, box, brightness: 120, sharpness: 5 })).toMatch(/blurry/);
  });
  it('scores a checkerboard as sharp and a flat or smooth image as blurry', () => {
    const w = 32;
    const sharp = Array.from({ length: w * w }, (_, i) => (((i % w) + Math.floor(i / w)) % 2 ? 255 : 0));
    const flat = Array.from({ length: w * w }, () => 128);
    const smooth = Array.from({ length: w * w }, (_, i) => (i % w) * 4);
    expect(laplacianVariance(sharp, w, w)).toBeGreaterThan(1000);
    expect(laplacianVariance(flat, w, w)).toBe(0);
    expect(laplacianVariance(smooth, w, w)).toBeLessThan(1);
  });
});
