import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import atlas from '../src/atlas.json';
import { armWeights, fitBody, legWeights, JOINTS, toScene, withTrueDepth, type Fit, type Point, type Side } from '../src/fit';
import { PoseSmoother } from '../src/smooth';

const W = 1000, H = 800;
const pt = (x: number, y: number, z = 0, visibility = 1): Point => ({ x: x / W, y: y / H, z: z / W, visibility });
/** Faces the camera, arms down: the subject's right is on the image's left. */
function person(change: Record<number, Point> = {}): Point[] {
  const p = Array.from({ length: 33 }, () => pt(500, 100));
  Object.assign(p, {
    11: pt(600, 200), 12: pt(400, 200), 13: pt(620, 350), 14: pt(380, 350), 15: pt(630, 480), 16: pt(370, 480),
    17: pt(620, 530), 19: pt(645, 530), 18: pt(380, 530), 20: pt(355, 530), 23: pt(560, 490), 24: pt(440, 490),
    0: pt(500, 105, -70), 7: pt(545, 95), 8: pt(455, 95),
    25: pt(560, 640), 26: pt(440, 640), 27: pt(560, 780), 28: pt(440, 780), 31: pt(565, 795, -60), 32: pt(435, 795, -60), ...change,
  });
  return p;
}
const apply = (fit: Fit, p: Vector3, s: Side) =>
  armWeights(p, s).reduce((sum, [b, w]) => sum.addScaledVector(p.clone().applyMatrix4(fit.bones[b]), w), new Vector3());
const near = (a: Vector3, b: Vector3, d = 0.01) => expect(a.distanceTo(b)).toBeLessThan(d);

describe('atlas', () => {
  it('has left at +x, up at +y, and matching sides', () => {
    expect(JOINTS.L.shoulder.x).toBeGreaterThan(JOINTS.R.shoulder.x + 0.2);
    for (const s of ['L', 'R'] as const) {
      expect(JOINTS[s].shoulder.y).toBeGreaterThan(JOINTS[s].elbow.y);
      expect(JOINTS[s].elbow.y).toBeGreaterThan(JOINTS[s].wrist.y);
      const ys = atlas[s].paths.median[0].map((p) => p[1]);
      expect(ys.length).toBeGreaterThanOrEqual(12);
      expect(ys.every((y, i) => i === 0 || y < ys[i - 1])).toBe(true);
    }
  });
});

describe('fitBody', () => {
  it('puts atlas joints on the tracked joints', () => {
    const p = person(), fit = fitBody(p, W, H)!;
    near(JOINTS.L.shoulder.clone().add(JOINTS.R.shoulder).multiplyScalar(0.5).applyMatrix4(fit.bones.torso), new Vector3(500, 600, 0));
    for (const [s, sh, el, wr] of [['L', 11, 13, 15], ['R', 12, 14, 16]] as const) {
      near(JOINTS[s].shoulder.clone().applyMatrix4(fit.bones[`upper${s}`]), toScene(p[sh], W, H));
      near(JOINTS[s].elbow.clone().applyMatrix4(fit.bones[`upper${s}`]), toScene(p[el], W, H));
      near(JOINTS[s].wrist.clone().applyMatrix4(fit.bones[`foreEnd${s}`]), toScene(p[wr], W, H));
    }
  });

  it('keeps a point on the left of the body on the subject\'s left, from the front and the back', () => {
    const mid = JOINTS.L.shoulder.clone().add(JOINTS.R.shoulder).multiplyScalar(0.5);
    const left = mid.clone().add(new Vector3(0.05, -0.1, 0)), chest = mid.clone().add(new Vector3(0, 0, 0.1));
    const f = fitBody(person(), W, H)!;
    expect(left.clone().applyMatrix4(f.bones.torso).x).toBeGreaterThan(500);
    expect(chest.clone().applyMatrix4(f.bones.torso).z).toBeGreaterThan(0);
    const b = fitBody(person({ 11: pt(400, 200), 12: pt(600, 200), 23: pt(440, 490), 24: pt(560, 490) }), W, H)!;
    expect(left.clone().applyMatrix4(b.bones.torso).x).toBeLessThan(500);
    expect(chest.clone().applyMatrix4(b.bones.torso).z).toBeLessThan(0);
  });

  it('ignores badly guessed hips when they are out of view', () => {
    const a = fitBody(person({ 23: pt(560, 490, 0, 0), 24: pt(440, 490, 0, 0) }), W, H)!;
    const b = fitBody(person({ 23: pt(900, 790, 300, 0), 24: pt(700, 790, 300, 0) }), W, H)!;
    const p = new Vector3(0, 1.2, 0);
    near(p.clone().applyMatrix4(a.bones.torso), p.clone().applyMatrix4(b.bones.torso));
  });

  it('turns the front of the upper arm toward the bend of the elbow', () => {
    // Right forearm raised across the body: the biceps side must face the forearm.
    const fit = fitBody(person({ 16: pt(500, 340) }), W, H)!;
    const m = JOINTS.R.shoulder.clone().lerp(JOINTS.R.elbow, 0.5);
    const out = m.clone().add(new Vector3(0, 0, 0.03)).applyMatrix4(fit.bones.upperR).sub(m.clone().applyMatrix4(fit.bones.upperR));
    expect(out.x).toBeGreaterThan(0);
  });

  it('faces the palm forward when the thumbs point outward, on both sides', () => {
    const fit = fitBody(person(), W, H)!;
    for (const s of ['L', 'R'] as const) {
      const out = JOINTS[s].wrist.clone().add(new Vector3(0, 0, 0.02)).applyMatrix4(fit.bones[`foreEnd${s}`]);
      expect(out.z).toBeGreaterThan(0);
    }
    const turned = fitBody(person({ 18: pt(355, 530), 20: pt(380, 530) }), W, H)!;
    expect(JOINTS.R.wrist.clone().add(new Vector3(0, 0, 0.02)).applyMatrix4(turned.bones.foreEndR).z).toBeLessThan(0);
  });

  it('keeps the nerve unbroken through a sharply bent elbow', () => {
    const fit = fitBody(person({ 16: pt(420, 230), 18: pt(425, 180), 20: pt(445, 185) }), W, H)!;
    const pts = atlas.R.paths.median[0].map((p) => apply(fit, new Vector3(...(p as [number, number, number])), 'R'));
    const gaps = pts.slice(1).map((p, i) => p.distanceTo(pts[i]));
    expect(Math.max(...gaps)).toBeLessThan(60);
    expect(pts.every((p) => Number.isFinite(p.x + p.y + p.z))).toBe(true);
  });

  it('fades parts that are not visible and rejects empty poses', () => {
    const fit = fitBody(person({ 14: pt(380, 350, 0, 0.1) }), W, H)!;
    expect(fit.confidence.armR).toBe(0);
    expect(fit.confidence.armL).toBe(1);
    expect(fitBody([], W, H)).toBeNull();
  });

  it('puts knees, ankles and head where they are tracked', () => {
    const p = person(), fit = fitBody(p, W, H)!;
    for (const [s, hip, knee, ankle, toe] of [['L', 23, 25, 27, 31], ['R', 24, 26, 28, 32]] as const) {
      near(JOINTS[s].hip.clone().applyMatrix4(fit.bones[`thigh${s}`]), toScene(p[hip], W, H));
      near(JOINTS[s].knee.clone().applyMatrix4(fit.bones[`shin${s}`]), toScene(p[knee], W, H));
      near(JOINTS[s].ankle.clone().applyMatrix4(fit.bones[`foot${s}`]), toScene(p[ankle], W, H));
      near(JOINTS[s].toe.clone().applyMatrix4(fit.bones[`foot${s}`]), toScene(p[toe], W, H));
    }
    const brow = new Vector3(0, 1.56, 0.15).applyMatrix4(fit.bones.head), ears = toScene(pt(500, 95), W, H);
    expect(brow.y).toBeGreaterThan(ears.y);
    expect(brow.z).toBeGreaterThan(0);
    expect(Math.abs(brow.x - 500)).toBeLessThan(5);
  });

  it('keeps the kneecap side away from the bend of the knee', () => {
    // Right heel lifted behind and out to the subject's right: the front of the thigh faces the other way.
    const fit = fitBody(person({ 28: pt(330, 600) }), W, H)!;
    const m = JOINTS.R.hip.clone().lerp(JOINTS.R.knee, 0.7);
    const out = m.clone().add(new Vector3(0, 0, 0.03)).applyMatrix4(fit.bones.thighR).sub(m.clone().applyMatrix4(fit.bones.thighR));
    expect(out.x).toBeGreaterThan(0);
  });

  it('gives weights that add up to one', () => {
    for (let t = -0.2; t < 1.3; t += 0.05) {
      const p = JOINTS.L.shoulder.clone().lerp(JOINTS.L.wrist, t);
      expect(armWeights(p, 'L').reduce((s, [, w]) => s + w, 0)).toBeCloseTo(1);
      const q = JOINTS.L.hip.clone().lerp(JOINTS.L.ankle, t);
      expect(legWeights(q, 'L').reduce((s, [, w]) => s + w, 0)).toBeCloseTo(1);
    }
  });
});

it('replaces exaggerated depth with depth measured in metres', () => {
  const p = person({ 11: pt(600, 200, -300), 12: pt(400, 200, 300) });
  // The same pose at 500 px per metre, with the shoulders really 10 cm apart in depth.
  const world = p.map((q) => ({ x: (q.x * W - 500) / 500, y: (q.y * H - 490) / 500, z: 0 }));
  world[11].z = -0.05; world[12].z = 0.05;
  const fixed = withTrueDepth(p, world, W, H);
  expect((fixed[12].z - fixed[11].z) * W).toBeCloseTo(50, 3);
  expect(fixed[11].x).toBe(p[11].x);
});

describe('PoseSmoother', () => {
  it('cuts jitter at rest and still follows a fast move', () => {
    const s = new PoseSmoother(), out: number[] = [];
    let t = 1000;
    for (let i = 0; i < 90; i++) out.push(s.next([{ x: 0.5 + (i % 2 ? 0.004 : -0.004), y: 0, z: 0, visibility: 1 }], (t += 33))[0].x);
    const rest = out.slice(30);
    expect(Math.max(...rest) - Math.min(...rest)).toBeLessThan(0.004);
    let x = 0;
    for (let i = 0; i < 6; i++) x = s.next([{ x: 0.8, y: 0, z: 0, visibility: 1 }], (t += 33))[0].x;
    expect(x).toBeGreaterThan(0.75);
  });
});
