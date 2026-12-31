import { Matrix4, Quaternion, Vector3 } from 'three';
import atlas from './atlas.json';
import { across, FRONT, mapSegment, toScene, type Fit, type Point, type Side, type Weights } from './fit';

const mirror = (v: Vector3) => new Vector3(-v.x, v.y, v.z);
const RIGHT = atlas.hand.joints.map((p) => new Vector3(p[0], p[1], p[2]));
/** MediaPipe's 21 hand points on the atlas hand. The left is the right one mirrored. */
export const HAND_JOINTS: Record<Side, Vector3[]> = { R: RIGHT, L: RIGHT.map(mirror) };

/** Four segments per finger, thumb first, each finger starting at the wrist. */
export const SEGMENTS = Array.from({ length: 20 }, (_, i) => [i % 4 ? i : 0, i + 1] as const);
export const HAND_BONES = SEGMENTS.map((_, i) => `h${i}`);
/** The middle finger's palm bone: tells which way the palm faces. */
export const PALM_BONE = 'h8';

/** Turns the wrist-to-knuckles direction and the thumb side of the palm into a rotation. */
function palmTurn(p: Vector3[]) {
  const up = p[5].clone().add(p[9]).add(p[13]).add(p[17]).multiplyScalar(0.25).sub(p[0]).normalize();
  const side = across(p[5].clone().sub(p[17]), up);
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(up, side, up.clone().cross(side)));
}

export function fitHand(points: Point[], side: Side, w: number, h: number): Fit | null {
  if (points.length < 21) return null;
  const A = HAND_JOINTS[side], P = points.map((p) => toScene(p, w, h));
  const total = (q: Vector3[]) => SEGMENTS.reduce((s, [a, b]) => s + q[a].distanceTo(q[b]), 0);
  const scale = total(P) / total(A);
  if (!(scale > 1)) return null;
  const palm = palmTurn(P).multiply(palmTurn(A).invert()), bones: Record<string, Matrix4> = {};
  let turn = palm;
  SEGMENTS.forEach(([a, b], i) => {
    if (i % 4 === 0) turn = palm;
    // Each segment carries on from the one before it and swings to where the tracker sees it.
    const rest = A[b].clone().sub(A[a]).normalize(), now = P[b].clone().sub(P[a]).normalize();
    turn = new Quaternion().setFromUnitVectors(rest.clone().applyQuaternion(turn), now).multiply(turn);
    bones[HAND_BONES[i]] = mapSegment(A[a], A[b], P[a], P[b], across(FRONT, rest).applyQuaternion(turn), scale);
  });
  return { bones, side, confidence: { hand: 1 } };
}

/** Nearer segments pull harder, so tissue bends smoothly at each joint. */
export function handWeights(p: Vector3, side: Side): Weights {
  const A = HAND_JOINTS[side];
  const near = SEGMENTS.map(([a, b], i) => {
    const d = A[b].clone().sub(A[a]), t = Math.min(1, Math.max(0, p.clone().sub(A[a]).dot(d) / d.lengthSq()));
    return [HAND_BONES[i], (0.003 + p.distanceTo(A[a].clone().addScaledVector(d, t))) ** -6] as Weights[number];
  }).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = near.reduce((s, [, x]) => s + x, 0);
  return near.map(([b, x]) => [b, x / sum]);
}
