import { Matrix4, Quaternion, Vector3 } from 'three';
import atlas from './atlas.json';

/** One MediaPipe point: x and y are 0..1 of the image, z uses the same scale as x (see withTrueDepth), negative = nearer. */
export interface Point { x: number; y: number; z: number; visibility: number }
export type Side = 'L' | 'R';

/** Indexes into MediaPipe's 33 pose points. Left and right are the subject's own. */
const IDS = {
  L: { shoulder: 11, elbow: 13, wrist: 15, pinky: 17, index: 19, hip: 23, knee: 25, ankle: 27, toe: 31, ear: 7 },
  R: { shoulder: 12, elbow: 14, wrist: 16, pinky: 18, index: 20, hip: 24, knee: 26, ankle: 28, toe: 32, ear: 8 },
} as const;

const NOSE = 0;
/** Judged by eye from front and three-quarter photos: brings the brain up to the hairline. */
const HEAD_FIT = 1.2;

export const BONES = [
  'torso', 'head',
  'upperR', 'foreTopR', 'foreEndR', 'handR', 'thighR', 'shinR', 'footR',
  'upperL', 'foreTopL', 'foreEndL', 'handL', 'thighL', 'shinL', 'footL',
] as const;
export type BoneName = (typeof BONES)[number];

export type Region = 'hand' | 'torso' | 'head' | `${'arm' | 'thigh' | 'shin'}${Side}`;
export type Weights = [string, number][];

export interface Fit {
  bones: Record<string, Matrix4>;
  /** For the close-up hand, which one it is. */
  side?: Side;
  /** 0..1: how far each region can be trusted. Parts fade with it. */
  confidence: Partial<Record<Region, number>>;
}

const vec = (a: number[]) => new Vector3(a[0], a[1], a[2]);
const midpoint = (a: Vector3, b: Vector3) => a.clone().add(b).multiplyScalar(0.5);
export const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** The part of v at right angles to the unit vector `axis`, as a unit vector. */
export const across = (v: Vector3, axis: Vector3) => v.clone().addScaledVector(axis, -v.dot(axis)).normalize();

export const JOINTS = {
  L: Object.fromEntries(Object.entries(atlas.L.joints).map(([k, v]) => [k, vec(v)])),
  R: Object.fromEntries(Object.entries(atlas.R.joints).map(([k, v]) => [k, vec(v)])),
} as Record<Side, Record<'shoulder' | 'elbow' | 'wrist' | 'knuckle' | 'hip' | 'knee' | 'ankle' | 'toe', Vector3>>;

export const FRONT = new Vector3(0, 0, 1);
const A_SHOULDERS = midpoint(JOINTS.L.shoulder, JOINTS.R.shoulder);
const A_HIPS = midpoint(JOINTS.L.hip, JOINTS.R.hip);
const A_ACROSS = JOINTS.L.shoulder.clone().sub(JOINTS.R.shoulder);
const A_UP = A_SHOULDERS.clone().sub(A_HIPS);
const A_EARS = midpoint(vec(atlas.head.earL), vec(atlas.head.earR));
const A_EAR_LINE = vec(atlas.head.earL).sub(vec(atlas.head.earR));
const A_NOSE = vec(atlas.head.nose).sub(A_EARS);
const TORSO_RATIO = A_UP.length() / A_ACROSS.length();

/** Image point to scene point: pixels, y up, +z toward the camera. */
export const toScene = (p: Point, w: number, h: number) => new Vector3(p.x * w, (1 - p.y) * h, -p.z * w);

/**
 * Replaces the tracker's image depth, which it exaggerates several times over, with depth from
 * its estimate in metres, converted to image scale by matching the two sets of x and y.
 * `steady` picks the points to match by: for a body, all but the face and feet.
 */
export function withTrueDepth(points: Point[], world: { x: number; y: number; z: number }[], w: number, h: number, steady = (i: number) => i >= 11 && i <= 28): Point[] {
  const px = points.map((p) => [p.x * w, p.y * h]), m = world.map((p) => [p.x, p.y]);
  const body = points.map((_, i) => i).filter(steady);
  let top = 0, bottom = 0;
  for (const k of [0, 1]) {
    const mean = (a: number[][]) => body.reduce((s, i) => s + a[i][k], 0) / body.length, mp = mean(px), mm = mean(m);
    for (const i of body) { top += (px[i][k] - mp) * (m[i][k] - mm); bottom += (m[i][k] - mm) ** 2; }
  }
  const perMetre = bottom > 0 ? Math.max(0, top / bottom) : 0;
  return points.map((p, i) => ({ ...p, z: (world[i].z * perMetre) / w }));
}

/** The affine map that takes origin o and basis (a,b,c) to origin o2 and basis (a2,b2,c2). */
function mapFrame(o: Vector3, basis: Vector3[], o2: Vector3, basis2: Vector3[]) {
  const from = new Matrix4().makeBasis(basis[0], basis[1], basis[2]).setPosition(o);
  const to = new Matrix4().makeBasis(basis2[0], basis2[1], basis2[2]).setPosition(o2);
  return to.multiply(from.invert());
}

/** Maps one atlas bone onto a tracked one. Length follows tracking; thickness follows body size. */
export function mapSegment(a: Vector3, b: Vector3, a2: Vector3, b2: Vector3, front2: Vector3, scale: number) {
  const axis = b.clone().sub(a), u = axis.clone().normalize(), f = across(FRONT, u);
  const axis2 = b2.clone().sub(a2), u2 = axis2.clone().normalize(), f2 = across(front2, u2);
  return mapFrame(a, [axis, f, u.clone().cross(f)], a2,
    [axis2, f2.clone().multiplyScalar(scale), u2.clone().cross(f2).multiplyScalar(scale)]);
}

const swing = (v: Vector3, from: Vector3, to: Vector3) => v.clone().applyQuaternion(new Quaternion().setFromUnitVectors(from, to));

export function fitBody(points: Point[], w: number, h: number): Fit | null {
  if (points.length < 33) return null;
  const at = (s: Side, j: keyof typeof IDS.L) => toScene(points[IDS[s][j]], w, h);
  const vis = (s: Side, j: keyof typeof IDS.L) => points[IDS[s][j]].visibility;

  const sl = at('L', 'shoulder'), sr = at('R', 'shoulder');
  const acrossBody = sl.clone().sub(sr), width = acrossBody.length();
  if (width < 1) return null;
  const shoulders = midpoint(sl, sr);

  // At a desk the hips are out of frame, so their tracked position is a guess.
  // Then use average proportions, straight down from the shoulder line.
  const trackedUp = shoulders.clone().sub(midpoint(at('L', 'hip'), at('R', 'hip')));
  const level = new Vector3(acrossBody.x, acrossBody.y, 0);
  const usualUp = level.lengthSq() > (width * 0.3) ** 2 ? new Vector3(-level.y, level.x, 0) : new Vector3(0, 1, 0);
  if (usualUp.dot(trackedUp) < 0) usualUp.negate();
  usualUp.normalize().multiplyScalar(width * TORSO_RATIO);
  const up = usualUp.lerp(trackedUp, smoothstep(0.4, 0.75, Math.min(vis('L', 'hip'), vis('R', 'hip'))));

  const front = acrossBody.clone().cross(up).normalize();
  const scale = (width / A_ACROSS.length() + up.length() / A_UP.length()) / 2;
  const torso = mapFrame(A_SHOULDERS, [A_ACROSS, A_UP, A_ACROSS.clone().cross(A_UP).normalize()],
    shoulders, [acrossBody, up, front.clone().multiplyScalar(scale)]);

  const bones = { torso } as Record<BoneName, Matrix4>;
  const arm = (s: Side) => {
    const J = JOINTS[s], S = at(s, 'shoulder'), E = at(s, 'elbow'), W = at(s, 'wrist');
    const index = at(s, 'index'), pinky = at(s, 'pinky'), K = midpoint(index, pinky);
    const upper = E.clone().sub(S).normalize(), fore = W.clone().sub(E).normalize(), hand = K.clone().sub(W).normalize();

    // Where the front of the upper arm faces: carried from the torso, then corrected by the
    // elbow, which only bends toward the biceps.
    const rest = J.elbow.clone().sub(J.shoulder).transformDirection(torso);
    const carried = across(swing(front, rest, upper), upper);
    const bend = smoothstep(0.25, 0.6, upper.clone().cross(fore).length());
    const upperFront = bend > 0 ? across(carried.lerp(across(fore, upper), bend), upper) : carried;
    const foreFront = across(swing(upperFront, upper, fore), fore);

    // The wrist end turns with the palm, so the forearm can twist.
    const palm = index.clone().sub(pinky).cross(hand);
    if (s === 'L') palm.negate();
    const flat = smoothstep(0.02, 0.06, palm.length() / width) * smoothstep(0.4, 0.7, Math.min(vis(s, 'index'), vis(s, 'pinky')));
    const endFront = across(foreFront.clone().lerp(palm.normalize(), flat), fore);

    bones[`upper${s}`] = mapSegment(J.shoulder, J.elbow, S, E, upperFront, scale);
    bones[`foreTop${s}`] = mapSegment(J.elbow, J.wrist, E, W, foreFront, scale);
    bones[`foreEnd${s}`] = mapSegment(J.elbow, J.wrist, E, W, endFront, scale);
    bones[`hand${s}`] = mapSegment(J.wrist, J.knuckle, W, K, endFront, scale);
    return smoothstep(0.35, 0.65, Math.min(vis(s, 'shoulder'), vis(s, 'elbow')));
  };
  const leg = (s: Side) => {
    const J = JOINTS[s], H = at(s, 'hip'), K = at(s, 'knee'), A = at(s, 'ankle'), T = at(s, 'toe');
    const thigh = K.clone().sub(H).normalize(), shin = A.clone().sub(K).normalize();
    const rest = J.knee.clone().sub(J.hip).transformDirection(torso);
    const carried = across(swing(front, rest, thigh), thigh);
    // The knee only bends backward, so the front of the thigh faces away from the shin.
    const bend = smoothstep(0.3, 0.7, thigh.clone().cross(shin).length());
    const thighFront = bend > 0 ? across(carried.lerp(across(shin, thigh).negate(), bend), thigh) : carried;
    const shinFront = across(swing(thighFront, thigh, shin), shin);
    bones[`thigh${s}`] = mapSegment(J.hip, J.knee, H, K, thighFront, scale);
    bones[`shin${s}`] = mapSegment(J.knee, J.ankle, K, A, shinFront, scale);
    // The top of the foot faces back up the shin.
    bones[`foot${s}`] = mapSegment(J.ankle, J.toe, A, T, shin.clone().negate(), scale);
    const knee = vis(s, 'knee');
    return [smoothstep(0.35, 0.65, Math.min(vis(s, 'hip'), knee)), smoothstep(0.35, 0.65, Math.min(knee, vis(s, 'ankle')))];
  };

  const ears = midpoint(at('L', 'ear'), at('R', 'ear')), earLine = at('L', 'ear').sub(at('R', 'ear'));
  const toNose = toScene(points[NOSE], w, h).sub(ears);
  // Ears and nose together give a steady size even when the head turns and one of them foreshortens.
  // The tracker sets the ears closer together than they are, hence HEAD_FIT.
  const headSize = HEAD_FIT * Math.hypot(earLine.length(), toNose.length()) / Math.hypot(A_EAR_LINE.length(), A_NOSE.length());
  const headFrame = (line: Vector3, nose: Vector3, size: number) => {
    const x = line.clone().normalize(), z = across(nose, x);
    return [x, z, x.clone().cross(z)].map((v) => v.multiplyScalar(size));
  };
  bones.head = mapFrame(A_EARS, headFrame(A_EAR_LINE, A_NOSE, 1), ears, headFrame(earLine, toNose, headSize));

  const [thighR, shinR] = leg('R'), [thighL, shinL] = leg('L');
  return {
    bones,
    confidence: {
      torso: smoothstep(0.35, 0.65, Math.min(vis('L', 'shoulder'), vis('R', 'shoulder'))),
      head: smoothstep(0.35, 0.65, Math.max(vis('L', 'ear'), vis('R', 'ear'))),
      armR: arm('R'), armL: arm('L'), thighR, thighL, shinR, shinL,
    },
  };
}

/** Which bones move an atlas point on an arm, and by how much. Blends across elbow and wrist. */
export function armWeights(p: Vector3, s: Side): Weights {
  const J = JOINTS[s];
  const along = (a: Vector3, b: Vector3) => { const d = b.clone().sub(a); return p.clone().sub(a).dot(d) / d.lengthSq(); };
  const f = along(J.elbow, J.wrist), len = J.wrist.distanceTo(J.elbow);
  const past = smoothstep(-0.03 / len, 0.03 / len, f);
  const inHand = smoothstep(1 - 0.02 / len, 1 + 0.02 / len, f);
  const twist = smoothstep(0.1, 0.95, f);
  return [
    [`upper${s}`, 1 - past],
    [`foreTop${s}`, past * (1 - inHand) * (1 - twist)],
    [`foreEnd${s}`, past * (1 - inHand) * twist],
    [`hand${s}`, past * inHand],
  ];
}

/** The same for a leg: thigh, shin and foot, blending across knee and ankle. */
export function legWeights(p: Vector3, s: Side): Weights {
  const J = JOINTS[s];
  const past = smoothstep(J.knee.y + 0.035, J.knee.y - 0.035, p.y), inFoot = smoothstep(J.ankle.y + 0.03, J.ankle.y - 0.03, p.y);
  return [[`thigh${s}`, 1 - past], [`shin${s}`, past * (1 - inFoot)], [`foot${s}`, past * inFoot]];
}

const mixTorso = (limb: Weights, torso: number): Weights =>
  [['torso', torso] as Weights[number], ...limb.map(([b, w]) => [b, w * (1 - torso)] as Weights[number])]
    .filter(([, w]) => w > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4);

/** Muscles rooted on the trunk (chest, shoulder, buttock): fixed at the trunk, moving near the bone. */
export function rootedWeights(p: Vector3, s: Side, limb: 'arm' | 'leg'): Weights {
  const [a, b] = limb === 'arm' ? [JOINTS[s].shoulder, JOINTS[s].elbow] : [JOINTS[s].hip, JOINTS[s].knee];
  const d = b.clone().sub(a), t = Math.min(1, Math.max(0, p.clone().sub(a).dot(d) / d.lengthSq()));
  const away = p.distanceTo(a.clone().addScaledVector(d, t));
  return mixTorso(limb === 'arm' ? armWeights(p, s) : legWeights(p, s), smoothstep(0.03, 0.1, away));
}

/** Nerves that start inside the pelvis: fixed above the hip joint, moving with the thigh below it. */
export const pelvisWeights = (p: Vector3, s: Side): Weights =>
  mixTorso(legWeights(p, s), smoothstep(JOINTS[s].hip.y - 0.04, JOINTS[s].hip.y + 0.04, p.y));

/** The trunk, handing over to the head up the neck. */
export function neckWeights(p: Vector3): Weights {
  const t = smoothstep(1.38, 1.49, p.y);
  return [['torso', 1 - t], ['head', t]];
}
