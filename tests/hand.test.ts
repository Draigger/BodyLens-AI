import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import type { Point, Side } from '../src/fit';
import { fitHand, HAND_BONES, HAND_JOINTS, handWeights, SEGMENTS } from '../src/hand';

const W = 1280, H = 720, S = 3000;
/** The atlas hand as the camera would see it: fingers up, palm toward the lens. */
const view = (side: Side, turn = (v: Vector3) => v): Point[] => HAND_JOINTS[side].map((j) => {
  const v = turn(j.clone().sub(HAND_JOINTS[side][0]).applyAxisAngle(new Vector3(0, 0, 1), Math.PI));
  return { x: (640 + v.x * S) / W, y: 1 - (200 + v.y * S) / H, z: (-v.z * S) / W, visibility: 1 };
});
const place = (p: Point) => new Vector3(p.x * W, (1 - p.y) * H, -p.z * W);

for (const side of ['R', 'L'] as const) {
  it(`puts every joint of the ${side} hand where the tracker sees it`, () => {
    for (const turn of [(v: Vector3) => v, (v: Vector3) => v.applyAxisAngle(new Vector3(0, 1, 0), 2.5)]) {
      const pts = view(side, turn), fit = fitHand(pts, side, W, H)!;
      SEGMENTS.forEach(([a, b], i) => {
        for (const j of [a, b]) expect(HAND_JOINTS[side][j].clone().applyMatrix4(fit.bones[HAND_BONES[i]]).distanceTo(place(pts[j]))).toBeLessThan(0.01);
      });
      // Tissue 1 cm in front of a bone stays 1 cm away, on the palm side.
      const p = HAND_JOINTS[side][5].clone().lerp(HAND_JOINTS[side][6], 0.5), out = p.clone().add(new Vector3(0, 0, 0.01));
      expect(out.applyMatrix4(fit.bones.h5).distanceTo(p.applyMatrix4(fit.bones.h5)) / S).toBeCloseTo(0.01, 2);
    }
  });

  it(`keeps the palm side of the ${side} fingers on the inside when they curl`, () => {
    const pts = view(side), base = place(pts[5]);
    // Fold the index finger 100 degrees toward the camera, about the knuckle line.
    const hinge = place(pts[17]).sub(base).normalize();
    const folded = (angle: number) => pts.map((p, i) => {
      if (i < 6 || i > 8) return p;
      const v = place(p).sub(base).applyAxisAngle(hinge, angle).add(base);
      return { ...p, x: v.x / W, y: 1 - v.y / H, z: -v.z / W };
    });
    const angle = [1.7, -1.7].find((a) => place(folded(a)[8]).z > base.z + 60)!;
    const fit = fitHand(folded(angle), side, W, H)!, mid = HAND_JOINTS[side][6].clone().lerp(HAND_JOINTS[side][7], 0.5);
    const inward = mid.clone().add(new Vector3(0, 0, 0.005)).applyMatrix4(fit.bones.h6).sub(mid.applyMatrix4(fit.bones.h6));
    // Fingers point up and curl forward, so their pads end up facing down.
    expect(inward.normalize().y).toBeLessThan(-0.6);
  });
}

it('shares each point between nearby bones only', () => {
  for (const side of ['R', 'L'] as const) {
    const J = HAND_JOINTS[side], w = handWeights(J[6].clone().lerp(J[7], 0.5), side);
    expect(w[0][0]).toBe('h6');
    expect(w[0][1]).toBeGreaterThan(0.9);
    expect(w.reduce((s, [, x]) => s + x, 0)).toBeCloseTo(1);
    const joint = handWeights(J[10], side);
    expect(joint.slice(0, 2).map(([b]) => b).sort()).toEqual(['h10', 'h9'].sort());
  }
});

it('gives up on a hand it cannot measure', () => {
  expect(fitHand([], 'R', W, H)).toBeNull();
  expect(fitHand(Array(21).fill({ x: 0.5, y: 0.5, z: 0, visibility: 1 }), 'R', W, H)).toBeNull();
});
