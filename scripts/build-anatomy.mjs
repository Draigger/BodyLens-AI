// Builds public/anatomy/parts.glb and src/atlas.json.
// Usage: node scripts/build-anatomy.mjs <folder holding FJ*.obj> <3d-vh-m-lung.glb>
//   FJ*.obj: BodyParts3D 4.0, isa_BP3D_4.0_obj_99.zip, https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html
//   lungs:   https://cdn.humanatlas.io/digital-objects/ref-organ/lung-male/v1.4/assets/3d-vh-m-lung.glb
// Source axes: millimetres, Z up. Output: metres, +x = subject's left, +y = up, +z = front.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { weld, simplify } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';

const [dir, lungFile] = process.argv.slice(2);
if (!dir || !lungFile) throw new Error('Pass the BodyParts3D OBJ folder and the lung GLB file.');

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => `FJ${a + i}`);
/** Mesh files and triangle budget. In PAIRED, files are the right side; the left adds "M". */
const SINGLE = {
  brain: [[...range(1732, 1733), ...range(1739, 1740), ...range(1744, 1749), 'FJ1758', 'FJ1769', 'FJ1770', 'FJ1775', 'FJ1781', ...range(1783, 1792),
    'FJ1797', 'FJ1798', 'FJ1800', 'FJ1801', 'FJ1806', 'FJ1817', 'FJ1822', 'FJ1830', 'FJ1831', 'FJ1833', 'FJ1834', 'FJ1835', 'FJ1836', 'FJ1841', 'FJ1842'], 22000],
  heart: [[...range(2417, 2439), 'FJ3413', 'FJ3411', 'FJ2966', 'FJ3645'], 13000],
  liver: [['FJ1858', 'FJ2409', 'FJ2816', ...range(2818, 2824)], 8000],
  stomach: [['FJ2564'], 3000],
  small_intestine: [range(2573, 2598).concat(range(2600, 2628)), 16000],
  large_intestine: [['FJ2566', 'FJ2567', 'FJ2571', 'FJ2572', 'FJ2599'], 8000],
  bladder: [['FJ3149'], 1000],
};
const PAIRED = {
  kidney: [['FJ3147'], 2500, ['FJ3145']],
  deltoid: [['FJ1467', 'FJ1468', 'FJ1513'], 2500],
  pectoralis: [['FJ1446', 'FJ1447', 'FJ1464'], 3500],
  biceps: [['FJ1512', 'FJ1478'], 1300],
  triceps: [['FJ1477', 'FJ1479', 'FJ1480'], 2500],
  brachioradialis: [['FJ1487'], 1500],
  trapezius: [['FJ1520', 'FJ1521', 'FJ1554'], 4000],
  oblique: [['FJ1452'], 5000],
  gluteus: [['FJ1418'], 2000],
  quadriceps: [['FJ1433', 'FJ1441', 'FJ1442', 'FJ1443'], 4500],
  hamstrings: [['FJ1435', 'FJ1436', 'FJ1444', 'FJ1395'], 4000],
  calf: [['FJ1394', 'FJ1397', 'FJ1437'], 3500],
  tibialis: [['FJ1439'], 2000],
  achilles: [['FJ1405'], 1200],
};
/** The close-up hand, right side only: the app mirrors it for a left hand. Thumb first in every row. */
const HAND_BONES = {
  metacarpals: ['FJ3350', 'FJ3352', 'FJ3354', 'FJ3356', 'FJ3358'],
  proximal: ['FJ3327', 'FJ3322', 'FJ3325', 'FJ3326', 'FJ3323'],
  middle: ['FJ3303', 'FJ3306', 'FJ3292', 'FJ3304'],
  distal: ['FJ3198', 'FJ3193', 'FJ3196', 'FJ3197', 'FJ3194'],
};
const HAND = {
  hand_carpals: [['FJ3361', 'FJ3367', 'FJ3374', 'FJ3382', 'FJ3383', 'FJ3388', 'FJ3389', 'FJ3390'], 4000],
  hand_metacarpals: [HAND_BONES.metacarpals, 3500],
  hand_proximal: [HAND_BONES.proximal, 2500],
  hand_middle: [HAND_BONES.middle, 1800],
  hand_distal: [HAND_BONES.distal, 1800],
  hand_thenar: [['FJ1483', 'FJ1469', 'FJ1514', 'FJ1501'], 3000],
  hand_adductor: [['FJ1481', 'FJ1515'], 1500],
  hand_hypothenar: [['FJ1466', 'FJ1470', 'FJ1482'], 2000],
  hand_lumbricals: [['FJ1510'], 3000],
  hand_dorsal_interossei: [['FJ1509'], 4000],
  hand_palmar_interossei: [['FJ1511'], 2000],
  hand_superficial_flexor: [['FJ1475', 'FJ1499'], 4000],
  hand_deep_flexor: [['FJ1497'], 4000],
  hand_thumb_flexor: [['FJ1498'], 1200],
  hand_extensors: [['FJ1492', 'FJ1491', 'FJ1493'], 5000],
  hand_thumb_extensors: [['FJ1494', 'FJ1495', 'FJ1484'], 2500],
  hand_retinaculum: [['FJ1471'], 1500],
};
/** Forearm muscles are cut this far above the wrist, in metres of height. */
const HAND_CUT = 0.835;

function readObj(id) {
  const pos = [], idx = [];
  for (const line of readFileSync(join(dir, `${id}.obj`), 'utf8').split('\n')) {
    if (line.startsWith('v ')) {
      const [x, y, z] = line.trim().split(/\s+/).slice(1).map(Number);
      pos.push(x / 1000, z / 1000, -y / 1000);
    } else if (line.startsWith('f ')) {
      const f = line.trim().split(/\s+/).slice(1).map((s) => parseInt(s, 10) - 1);
      for (let i = 1; i + 1 < f.length; i++) idx.push(f[0], f[i], f[i + 1]);
    }
  }
  return { pos, idx };
}

const points = (id) => {
  const { pos } = readObj(id);
  return Array.from({ length: pos.length / 3 }, (_, i) => pos.slice(i * 3, i * 3 + 3));
};
const mean = (ps) => [0, 1, 2].map((k) => ps.reduce((s, p) => s + p[k], 0) / ps.length);
const mid = (ps) => [0, 1, 2].map((k) => {
  const v = ps.map((p) => p[k]);
  return (v.reduce((a, b) => Math.min(a, b), Infinity) + v.reduce((a, b) => Math.max(a, b), -Infinity)) / 2;
});
const top = (ps, d) => { const y = ps.reduce((m, p) => Math.max(m, p[1]), -Infinity); return ps.filter((p) => p[1] > y - d); };
const bottom = (ps, d) => { const y = ps.reduce((m, p) => Math.min(m, p[1]), Infinity); return ps.filter((p) => p[1] < y + d); };
/** Centre of the mesh's cross-section at height y, from every edge that crosses it. */
function at({ pos, idx }, y) {
  const cut = [];
  for (let t = 0; t < idx.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = idx[t + e] * 3, b = idx[t + ((e + 1) % 3)] * 3, ya = pos[a + 1], yb = pos[b + 1];
    if ((ya < y) !== (yb < y)) { const k = (y - ya) / (yb - ya); cut.push([0, 1, 2].map((i) => pos[a + i] + (pos[b + i] - pos[a + i]) * k)); }
  }
  if (!cut.length) throw new Error(`Mesh does not reach height ${y}`);
  return mid(cut);
}

const add = (p, x, y, z) => [p[0] + x, p[1] + y, p[2] + z];
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const front = (ps) => ps.reduce((m, p) => (p[2] > m[2] ? p : m));

/** `out` is the direction away from the body's midline: -1 on the right, +1 on the left. */
function side(b, out) {
  const humerus = points(b.humerus), femurPts = points(b.femur), tibiaPts = points(b.tibia), patella = points(b.patella);
  const radius = readObj(b.radius), ulna = readObj(b.ulna), artery = readObj(b.artery), femur = readObj(b.femur), hum = readObj(b.humerus);
  const knuckles = b.metacarpals.map((id) => mean(bottom(points(id), 0.012)));
  const joints = {
    shoulder: mean(top(humerus, 0.03)), elbow: mid(bottom(humerus, 0.02)),
    wrist: mean(points(b.lunate)), knuckle: mean(bottom(points(b.metacarpals[1]), 0.015)),
    hip: mean(top(femurPts, 0.03)), knee: mid(bottom(femurPts, 0.03)),
    ankle: mean(top(points(b.talus), 0.012)), toe: mid(points(b.toe)),
  };
  // The sources have no limb nerves and no separate patellar, biceps or finger tendons. These
  // routes follow standard anatomy descriptions, placed from the bones and arteries of this body.
  const { shoulder: s, elbow: e, wrist: w, knuckle: k, hip, knee } = joints;
  const foreY = (t) => e[1] + (w[1] - e[1]) * t, armY = (t) => s[1] + (e[1] - s[1]) * t;

  // Median: with the brachial artery, front of the elbow, between the forearm bones, carpal tunnel.
  const median = [];
  for (let i = 0; i <= 7; i++) median.push(at(artery, s[1] - 0.05 + (e[1] + 0.02 - (s[1] - 0.05)) * (i / 7)));
  for (const t of [0.12, 0.3, 0.5, 0.7, 0.88]) {
    const r = at(radius, foreY(t)), u = at(ulna, foreY(t));
    median.push([(r[0] + u[0]) / 2, foreY(t), Math.max(r[2], u[2]) + 0.012]);
  }
  median.push(add(w, 0, 0, 0.014), add(mix(w, k, 0.45), 0, 0, 0.014));

  // Ulnar: inner arm, behind the inner bump of the elbow, along the ulna, little-finger side of the palm.
  const bump = bottom(humerus, 0.035).reduce((m, p) => (p[0] * out < m[0] * out ? p : m));
  const ulnar = [0.18, 0.35, 0.5].map((t) => add(at(artery, armY(t)), -out * 0.006, 0, -0.004 - 0.02 * t));
  ulnar.push(add(at(hum, armY(0.78)), -out * 0.02, 0, -0.012), add(bump, 0, 0.004, -0.012));
  for (const t of [0.14, 0.35, 0.6, 0.85]) ulnar.push(add(at(ulna, foreY(t)), -out * 0.004, 0, 0.014));
  const pisiform = mean(points(b.pisiform));
  ulnar.push(add(pisiform, out * 0.008, 0, 0.006), add(mix(pisiform, knuckles[3], 0.55), 0, 0, 0.012), add(knuckles[3], 0, 0, 0.012));

  // Radial: winds behind the humerus to the outer elbow, then along the radius to the back of the hand.
  const radial = [add(at(artery, armY(0.18)), 0, 0, -0.01)];
  for (const [t, x, z] of [[0.33, -0.012, -0.012], [0.46, 0, -0.018], [0.6, 0.016, -0.01], [0.75, 0.02, 0.004], [0.92, 0.02, 0.016]])
    radial.push(add(at(hum, armY(t)), out * x, 0, z));
  for (const t of [0.12, 0.35, 0.6]) radial.push(add(at(radius, foreY(t)), out * 0.01, 0, 0.012));
  radial.push(add(at(radius, foreY(0.82)), out * 0.014, 0, 0), add(mix(w, knuckles[0], 0.2), out * 0.014, 0, -0.012), add(mix(w, knuckles[0], 0.6), 0, 0, -0.014));

  // Sciatic: out under the piriformis, between sit bone and hip, down the back of the thigh.
  const pir = mean(points(b.piriformis)), seat = mean(bottom(points(b.pelvis), 0.03));
  const sciatic = [add(pir, -out * 0.015, 0.01, 0), add(pir, out * 0.01, -0.02, -0.012), [(seat[0] + hip[0] + out * 0.02) / 2, hip[1] - 0.05, Math.min(seat[2], hip[2]) - 0.012]];
  for (const t of [0.3, 0.45, 0.6, 0.75, 0.88]) { const f = at(femur, hip[1] + (knee[1] - hip[1]) * t); sciatic.push(add(f, -out * (0.026 - 0.022 * t), 0, -0.03)); }
  sciatic.push(add(knee, 0, 0.01, -0.042));

  // Femoral: along the groove by the psoas, under the groin just outside the femoral artery.
  const groin = readObj(b.femoralArtery), psoas = readObj(b.psoas), fy = hip[1];
  const femoral = [add(at(psoas, fy + 0.11), out * 0.018, 0, 0.004), add(at(psoas, fy + 0.06), out * 0.016, 0, 0.01), add(at(groin, fy - 0.005), out * 0.013, 0, 0),
    add(at(groin, fy - 0.05), out * 0.012, 0, 0), add(at(groin, fy - 0.1), out * 0.01, 0, 0), add(at(groin, fy - 0.16), out * 0.008, 0, 0)];

  const knob = front(tibiaPts.filter((p) => p[1] > knee[1] - 0.075 && p[1] < knee[1] - 0.045));
  const cap = bottom(patella, 0.01), patellar = [add(front(cap), 0, 0.004, 0), add(mix(front(cap), knob, 0.5), 0, 0, 0.003), knob];
  const belly = readObj(b.biceps), low = mean(bottom(points(b.biceps), 0.004));
  const bicepsTendon = [0.045, 0.03, 0.015].map((d) => at(belly, low[1] + d)).concat([low]);
  const fingers = knuckles.map((n, i) => {
    const across = -out * (i - 1.5), r = at(radius, foreY(0.68)), u = at(ulna, foreY(0.68)), c = [(r[0] + u[0]) / 2, foreY(0.68), Math.max(r[2], u[2]) + 0.01];
    return [add(c, across * 0.006, 0, 0), add(w, across * 0.0045, 0.02, 0.012), add(w, across * 0.0045, -0.01, 0.012), add(mix(w, n, 0.6), 0, 0, 0.012), add(n, 0, 0, 0.012)];
  });
  return { joints, paths: { median: [median], ulnar: [ulnar], radial: [radial], sciatic: [sciatic], femoral: [femoral], patellar: [patellar], biceps_tendon: [bicepsTendon], finger_tendons: fingers } };
}

/** Drops unused points and adds smooth, area-weighted normals. */
function compact(pos, idx) {
  const map = new Map(), P = [];
  const I = Uint32Array.from(idx, (i) => {
    if (!map.has(i)) { map.set(i, map.size); P.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); }
    return map.get(i);
  });
  const N = new Float32Array(P.length);
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3];
    const u = [0, 1, 2].map((k) => P[b + k] - P[a + k]), v = [0, 1, 2].map((k) => P[c + k] - P[a + k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const i of [a, b, c]) for (let k = 0; k < 3; k++) N[i + k] += n[k];
  }
  for (let i = 0; i < N.length; i += 3) {
    const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1;
    for (let k = 0; k < 3; k++) N[i + k] /= l;
  }
  return { P: new Float32Array(P), I, N };
}

const ears = points('FJ2811'), skin = points('FJ2810');
const earAt = (d) => mean(ears.filter((p) => p[0] * d > 0.06));
const nose = front(skin.filter((p) => p[1] > 1.47 && p[1] < 1.54));
const R = { humerus: 'FJ3368', radius: 'FJ3349', ulna: 'FJ3391', lunate: 'FJ3374', pisiform: 'FJ3382', metacarpals: ['FJ3352', 'FJ3354', 'FJ3356', 'FJ3358'],
  femur: 'FJ3365', tibia: 'FJ3387', patella: 'FJ3381', talus: 'FJ3385', toe: 'FJ3310', artery: 'FJ2271', femoralArtery: 'FJ2143', psoas: 'FJ1431', piriformis: 'FJ1428', pelvis: 'FJ3152', biceps: 'FJ1478' };
const L = { humerus: 'FJ3262', radius: 'FJ3277', ulna: 'FJ3286', lunate: 'FJ3268', pisiform: 'FJ3276', metacarpals: ['FJ3243', 'FJ3246', 'FJ3249', 'FJ3252'],
  femur: 'FJ3259', tibia: 'FJ3282', patella: 'FJ3275', talus: 'FJ3280', toe: 'FJ3329', artery: 'FJ2219', femoralArtery: 'FJ2074', pelvis: 'FJ3288', psoas: 'FJ1431M', piriformis: 'FJ1428M', biceps: 'FJ1478M' };

/** The 21 points MediaPipe tracks on a hand, found on this body's bones, and the nerve routes between them. */
function hand() {
  const { metacarpals, proximal, middle, distal } = HAND_BONES;
  const end = (ps, dir, d = 0.004) => {
    const along = (p) => p[0] * dir[0] + p[1] * dir[1] + p[2] * dir[2], far = Math.max(...ps.map(along));
    return mean(ps.filter((p) => along(p) > far - d));
  };
  const sub = (a, b) => a.map((v, i) => v - b[i]), unit = (a) => a.map((v) => v / Math.hypot(...a));
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const move = (p, ...terms) => terms.reduce((q, [v, k]) => q.map((c, i) => c + v[i] * k), p);
  const wrist = mean(points(R.lunate)), joints = [wrist];
  for (let f = 0; f < 5; f++) {
    const chain = [metacarpals[f], proximal[f], ...(f ? [middle[f - 1]] : []), distal[f]].map(points);
    if (!f) joints.push(end(chain[0], unit(sub(mean(chain[0]), mean(chain[1])))));
    for (let i = 0; i + 1 < chain.length; i++) {
      const dir = unit(sub(mean(chain[i + 1]), mean(chain[i])));
      joints.push(mix(end(chain[i], dir), end(chain[i + 1], dir.map((v) => -v)), 0.5));
    }
    const last = chain.at(-1);
    joints.push(end(last, unit(sub(mean(last), joints.at(-1))), 0.003));
  }

  // The nerves are not in the source. These routes follow standard descriptions: the median through the
  // carpal tunnel to the thumb, index, middle and half the ring finger; the ulnar past the pisiform to
  // the other half and the little finger; the radial over the back of the thumb side.
  const j = (f, k) => joints[1 + f * 4 + k];
  /** Points down one side of a finger. `out`: toward the thumb; `palm`: toward the palm, both in metres. */
  const along = (f, out, palm, upTo = 4) => {
    const pad = f ? [0, 0, 1] : unit([0.75, 0, 0.66]), res = [];
    for (let k = f ? 0 : 1; k < 3; k++) {
      const a = j(f, k), b = j(f, k + 1), u = unit(sub(b, a)), thumbward = unit(cross(pad, u)).map((v) => -v), p = unit(cross(thumbward, u)).map((v) => -v);
      const face = p[0] * pad[0] + p[2] * pad[2] > 0 ? p : p.map((v) => -v);
      const outward = thumbward[0] * (f ? -1 : -pad[2]) + thumbward[2] * (f ? 0 : pad[0]) > 0 ? thumbward : thumbward.map((v) => -v);
      const slim = 1 - 0.13 * k;
      for (const t of [0.25, 0.75]) res.push(move(mix(a, b, t), [outward, out * slim], [face, palm * slim]));
    }
    return res.slice(0, upTo * 2);
  };
  const S = 0.0065, P = 0.0045, front = [0, 0, 1], up = [0, 1, 0], toThumb = [-1, 0, 0], armward = unit(sub(wrist, j(2, 0)));
  const tunnel = move(wrist, [front, 0.011], [toThumb, 0.002]), tunnelEnd = move(mix(wrist, j(2, 0), 0.38), [front, 0.011]);
  const trunk = [move(wrist, [armward, 0.03], [front, 0.008], [toThumb, 0.002]), tunnel, tunnelEnd];
  const web = (f) => move(mix(j(f, 0), j(f + 1, 0), 0.5), [front, 0.008], [up, 0.012]);
  const median = [trunk, [tunnelEnd, move(mix(j(0, 0), j(0, 1), 0.75), [front, 0.012]), ...along(0, S, P)], [tunnelEnd, move(mix(j(0, 0), j(0, 1), 0.8), [front, 0.01], [toThumb, -0.01]), ...along(0, -S, P)],
    [tunnelEnd, move(j(1, 0), [front, 0.009], [toThumb, 0.007], [up, 0.012]), ...along(1, S, P)],
    [tunnelEnd, web(1), ...along(1, -S, P)], [tunnelEnd, web(1), ...along(2, S, P)],
    [tunnelEnd, web(2), ...along(2, -S, P)], [tunnelEnd, web(2), ...along(3, S, P)]];
  const pisiform = mean(points(R.pisiform)), guyon = move(pisiform, [toThumb, 0.008], [front, 0.005]), split = move(mix(guyon, j(4, 0), 0.4), [front, 0.007]);
  const ulnar = [[move(guyon, [armward, 0.035], [front, -0.004]), guyon, split], [split, web(3), ...along(3, -S, P)], [split, web(3), ...along(4, S, P)],
    [split, move(j(4, 0), [front, 0.006], [toThumb, -0.007], [up, 0.012]), ...along(4, -S, P)]];
  const root = move(wrist, [armward, 0.028], [toThumb, 0.026], [front, -0.004]), snuff = move(mix(j(0, 0), j(1, 0), 0.12), [front, -0.016], [toThumb, 0.002]);
  const back = (f, g) => move(mix(j(f, 0), j(g, 0), 0.5), [front, -0.009], [up, 0.012]);
  const radial = [[root, snuff], [snuff, move(mix(j(0, 0), j(0, 1), 0.6), [front, -0.009], [toThumb, 0.006]), ...along(0, S * 0.8, -P, 1)],
    [snuff, move(mix(j(0, 0), j(0, 1), 0.7), [front, -0.012], [toThumb, -0.008]), ...along(0, -S * 0.8, -P, 1)],
    [snuff, move(mix(wrist, j(1, 0), 0.75), [front, -0.01], [toThumb, 0.006]), ...along(1, S, -P, 1)],
    [snuff, back(1, 2), ...along(1, -S, -P, 1)], [snuff, back(1, 2), ...along(2, S, -P, 1)]];
  return { joints, paths: { hand_median: median, hand_ulnar: ulnar, hand_radial: radial } };
}
const atlas = { hand: hand(), head: { earL: earAt(1), earR: earAt(-1), nose }, R: side(R, -1), L: side(L, 1) };
writeFileSync('src/atlas.json', JSON.stringify(atlas, (_, v) => (typeof v === 'number' ? +v.toFixed(5) : v), 1));

/** The lungs come from another body, so each is stretched to the space this body's airways fill. */
const LUNG_FIT = {
  R: { from: [[-0.125, 0.386, -0.092], [-0.001, 0.613, 0.097]], to: [[-0.121, 1.112, 0.016], [-0.01, 1.352, 0.176]] },
  L: { from: [[0.004, 0.394, -0.091], [0.134, 0.615, 0.097]], to: [[0.012, 1.112, 0.016], [0.128, 1.356, 0.178]] },
};
const lungDoc = await new NodeIO().read(lungFile);
function readLung(s) {
  const pos = [], idx = [], { from, to } = LUNG_FIT[s];
  for (const node of lungDoc.getRoot().listNodes()) {
    if (!node.getMesh() || !new RegExp(`_${s === 'R' ? 'right' : 'left'}_.*bronchopulmonary_segment$`).test(node.getName())) continue;
    const m = node.getWorldMatrix();
    for (const prim of node.getMesh().listPrimitives()) {
      const base = pos.length / 3, P = prim.getAttribute('POSITION'), v = [];
      for (let i = 0; i < P.getCount(); i++) {
        P.getElement(i, v);
        for (let k = 0; k < 3; k++) {
          const x = m[k] * v[0] + m[4 + k] * v[1] + m[8 + k] * v[2] + m[12 + k];
          pos.push(to[0][k] + ((x - from[0][k]) / (from[1][k] - from[0][k])) * (to[1][k] - to[0][k]));
        }
      }
      for (const i of prim.getIndices().getArray()) idx.push(base + i);
    }
  }
  if (!idx.length) throw new Error('No lung segments found.');
  return { pos, idx };
}

const jobs = [['lung_r', [readLung('R')], 7000], ['lung_l', [readLung('L')], 7000]];
for (const [name, [files, count]] of Object.entries(SINGLE)) jobs.push([name, files.map(readObj), count]);
for (const [name, [files, count, left]] of Object.entries(PAIRED)) {
  jobs.push([`${name}_r`, files.map(readObj), count], [`${name}_l`, (left ?? files.map((f) => `${f}M`)).map(readObj), count]);
}

/** Cuts away everything above height y. */
function cutAbove({ pos, idx }, y) {
  const P = [...pos], out = [], made = new Map();
  const cross = (a, b) => {
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    if (!made.has(key)) {
      const t = (y - P[a * 3 + 1]) / (P[b * 3 + 1] - P[a * 3 + 1]);
      made.set(key, P.length / 3);
      P.push(...[0, 1, 2].map((k) => P[a * 3 + k] + (P[b * 3 + k] - P[a * 3 + k]) * t));
    }
    return made.get(key);
  };
  for (let t = 0; t < idx.length; t += 3) {
    const poly = [];
    for (let e = 0; e < 3; e++) {
      const a = idx[t + e], b = idx[t + ((e + 1) % 3)], keepA = P[a * 3 + 1] <= y, keepB = P[b * 3 + 1] <= y;
      if (keepA) poly.push(a);
      if (keepA !== keepB) poly.push(cross(a, b));
    }
    for (let i = 1; i + 1 < poly.length; i++) out.push(poly[0], poly[i], poly[i + 1]);
  }
  return { pos: P, idx: out };
}
for (const [name, [files, count]] of Object.entries(HAND)) jobs.push([name, files.map((id) => cutAbove(readObj(id), HAND_CUT)), count]);

await MeshoptSimplifier.ready;
const doc = new Document(), buffer = doc.createBuffer(), scene = doc.createScene();
for (const [name, meshes, count] of jobs) {
  const pos = [], idx = [];
  for (const o of meshes) {
    const base = pos.length / 3;
    for (const v of o.pos) pos.push(v);
    for (const i of o.idx) idx.push(base + i);
  }
  const one = new Document(), b = one.createBuffer();
  const prim = one.createPrimitive()
    .setAttribute('POSITION', one.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(b))
    .setIndices(one.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx)).setBuffer(b));
  one.createScene().addChild(one.createNode(name).setMesh(one.createMesh(name).addPrimitive(prim)));
  await one.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, count / (idx.length / 3)), error: 0.01 }));
  const src = one.getRoot().listMeshes()[0].listPrimitives()[0];
  const { P, I, N } = compact(src.getAttribute('POSITION').getArray(), src.getIndices().getArray());
  const out = doc.createPrimitive();
  for (const [sem, array] of [['POSITION', P], ['NORMAL', N]])
    out.setAttribute(sem, doc.createAccessor().setType('VEC3').setArray(array).setBuffer(buffer));
  out.setIndices(doc.createAccessor().setType('SCALAR').setArray(P.length / 3 < 65536 ? Uint16Array.from(I) : I).setBuffer(buffer));
  scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(out)));
  console.log(name.padEnd(18), String(idx.length / 3).padStart(7), '->', I.length / 3);
}
await new NodeIO().write('public/anatomy/parts.glb', doc);
