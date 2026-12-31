import { Matrix4, Vector3 } from 'three';
import atlas from './atlas.json';
import { BONES, JOINTS, type Fit, type Point, type Region, type Side } from './fit';
import type { View } from './gestures';
import { HAND_BONES } from './hand';
import type { Layer } from './parts';

/** What the model on its own shows: a band of the body, in atlas metres, and which way it is turned. */
export interface Pose { low: number; high: number; yaw: number }

const HAND = atlas.hand.joints.map(([x, y, z]) => new Vector3(x, y, z));
const middle = (k: 'x' | 'z') => (Math.min(...HAND.map((p) => p[k])) + Math.max(...HAND.map((p) => p[k]))) / 2;
const HAND_MIDDLE = new Vector3(middle('x'), 0, middle('z')), BODY_MIDDLE = new Vector3(0, 0, 0.08);
/** Half the widest reach from the middle, in metres. */
const REACH = { body: 0.34, hand: 0.075 };

export function poseFor(view: View, layer: Layer, back: boolean): Pose {
  const yaw = back ? Math.PI : 0;
  if (view === 'hand') return { low: 0.645, high: 0.845, yaw };
  // The organs all sit in the head and trunk, so they get a closer look.
  return layer === 'organs' ? { low: 0.7, high: 1.66, yaw } : { low: -0.1, high: 1.68, yaw };
}

/** Stands the model up on its own, in its natural pose, to fill a picture of this size. */
export function stand(view: View, { low, high, yaw }: Pose, w: number, h: number): { fit: Fit; points: Point[] } {
  const scale = Math.min((h * 0.94) / (high - low), (w * 0.42) / REACH[view]), mid = view === 'hand' ? HAND_MIDDLE : BODY_MIDDLE;
  const m = new Matrix4().makeTranslation(w / 2, h / 2, 0)
    .multiply(new Matrix4().makeScale(scale, scale, scale))
    .multiply(new Matrix4().makeRotationY(yaw));
  // The model's hands hang down; on its own a hand reads better with the fingers up.
  if (view === 'hand') m.multiply(new Matrix4().makeRotationZ(Math.PI));
  m.multiply(new Matrix4().makeTranslation(-mid.x, -(low + high) / 2, -mid.z));

  const place = (v: Vector3): Point => { const p = v.clone().applyMatrix4(m); return { x: p.x / w, y: 1 - p.y / h, z: 0, visibility: 1 }; };
  const bones = Object.fromEntries((view === 'hand' ? HAND_BONES : BONES).map((b) => [b, m]));
  if (view === 'hand') return { fit: { bones, side: 'R', confidence: { hand: 1 } }, points: HAND.map(place) };

  const points: Point[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0 }));
  const put = (i: number, p: number[] | Vector3) => { points[i] = place(p instanceof Vector3 ? p : new Vector3(p[0], p[1], p[2])); };
  put(0, atlas.head.nose); put(7, atlas.head.earL); put(8, atlas.head.earR);
  (['L', 'R'] as Side[]).forEach((s, i) => {
    const J = JOINTS[s];
    put(11 + i, J.shoulder); put(13 + i, J.elbow); put(15 + i, J.wrist); put(17 + i, J.knuckle); put(19 + i, J.knuckle);
    put(23 + i, J.hip); put(25 + i, J.knee); put(27 + i, J.ankle); put(31 + i, J.toe);
  });
  const all: Region[] = ['torso', 'head', 'armL', 'armR', 'thighL', 'thighR', 'shinL', 'shinR'];
  return { fit: { bones, confidence: Object.fromEntries(all.map((r) => [r, 1])) }, points };
}
