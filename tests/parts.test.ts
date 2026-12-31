import { expect, it } from 'vitest';
import { NodeIO } from '@gltf-transform/core';
import { Vector3 } from 'three';
import atlas from '../src/atlas.json';
import { HAND_BONES } from '../src/hand';
import { BONES, type Side } from '../src/fit';
import { fullName, LAYERS, PARTS } from '../src/parts';

const doc = await new NodeIO().read('public/anatomy/parts.glb');
const meshes = new Map(doc.getRoot().listNodes().map((n) => [n.getName(), n.getMesh()!]));
const points = (id: string) => {
  const a = meshes.get(id)!.listPrimitives()[0].getAttribute('POSITION')!, v: number[] = [];
  return Array.from({ length: a.getCount() }, (_, i) => new Vector3(...(a.getElement(i, v) as [number, number, number])));
};
const centre = (id: string) => points(id).reduce((s, p) => s.add(p), new Vector3()).divideScalar(points(id).length);

it('has 30 body and 20 hand parts, unique ids, and something in every layer', () => {
  expect(PARTS.filter((p) => p.view === 'body')).toHaveLength(30);
  expect(PARTS.filter((p) => p.view === 'hand')).toHaveLength(20);
  expect(new Set(PARTS.map((p) => p.id)).size).toBe(50);
  for (const v of ['body', 'hand'] as const) for (const l of LAYERS[v]) expect(PARTS.some((p) => p.view === v && p.layer === l.id)).toBe(true);
});

it('has a mesh or a route for every part and side, with weights that add up to one', () => {
  const used = new Set<string>();
  for (const part of PARTS) for (const side of (part.paired && part.view === 'body' ? ['R', 'L'] : ['R']) as Side[]) {
    let ps: Vector3[];
    if (part.tube) {
      const routes = ((part.view === 'hand' ? atlas.hand : atlas[side]).paths as Record<string, number[][][]>)[part.id];
      expect(routes?.length, part.id).toBeGreaterThan(0);
      ps = routes.flat().map((p) => new Vector3(p[0], p[1], p[2]));
    } else {
      const id = part.paired && part.view === 'body' ? `${part.id}_${side.toLowerCase()}` : part.id;
      used.add(id);
      expect(meshes.has(id), id).toBe(true);
      ps = points(id);
      if (part.paired && part.view === 'body') expect(centre(id).x * (side === 'L' ? 1 : -1), id).toBeGreaterThan(0);
    }
    for (const p of ps) {
      const w = part.weights(p, side);
      expect(w.length).toBeLessThanOrEqual(4);
      expect(w.every(([b]) => (part.view === 'hand' ? HAND_BONES : BONES as readonly string[]).includes(b))).toBe(true);
      expect(w.reduce((s, [, x]) => s + x, 0)).toBeCloseTo(1, 2);
    }
  }
  expect([...meshes.keys()].filter((k) => !used.has(k))).toEqual([]);
});

it('places organs as in a typical body', () => {
  expect(centre('liver').x).toBeLessThan(0);
  expect(centre('stomach').x).toBeGreaterThan(0);
  expect(centre('heart').x).toBeGreaterThan(0);
  expect(centre('heart').y).toBeGreaterThan(centre('liver').y);
  expect(centre('kidney_r').y).toBeLessThan(centre('kidney_l').y);
  expect(centre('kidney_l').z).toBeLessThan(centre('stomach').z);
  expect(centre('bladder').y).toBeLessThan(centre('small_intestine').y);
  for (const s of ['r', 'l']) {
    const ys = points(`lung_${s}`).map((p) => p.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0.2);
  }
});

it('routes nerves on the correct side of each bone', () => {
  for (const [s, out] of [['R', -1], ['L', 1]] as const) {
    const at = (id: 'median' | 'ulnar' | 'radial', y: number) => atlas[s].paths[id][0].reduce((m, p) => (Math.abs(p[1] - y) < Math.abs(m[1] - y) ? p : m));
    const wrist = atlas[s].joints.wrist[1] + 0.06;
    // Palms forward, the thumb side is outward: radial outermost, then median, then ulnar.
    expect(at('radial', wrist)[0] * out).toBeGreaterThan(at('median', wrist)[0] * out);
    expect(at('median', wrist)[0] * out).toBeGreaterThan(at('ulnar', wrist)[0] * out);
    expect(atlas[s].paths.sciatic[0][5][2]).toBeLessThan(atlas[s].joints.knee[2]);
    expect(atlas[s].paths.femoral[0][3][2]).toBeGreaterThan(atlas[s].joints.hip[2]);
  }
});

it('names one side of a pair in the singular', () => {
  const name = (id: string) => fullName(PARTS.find((p) => p.id === id)!, 'L');
  expect(name('kidney')).toBe('Left kidney');
  expect(name('biceps')).toBe('Left biceps');
  expect(name('heart')).toBe('Heart');
});
