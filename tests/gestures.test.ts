import { expect, it } from 'vitest';
import { fromCrop, Hold, isPointing, readGesture, SideVote, wantsView, wristCrop } from '../src/gestures';

const run = (h: Hold, key: string | null, from: number, to: number, need = 1000) => {
  let fired = 0;
  for (let t = from; t <= to; t += 33) if (h.update(key, t, need).fired) fired++;
  return fired;
};

it('fires once after a full hold, and again only after letting go', () => {
  const h = new Hold();
  expect(run(h, 'heart', 0, 900)).toBe(0);
  expect(run(h, 'heart', 924, 5000)).toBe(1);
  run(h, null, 5033, 5500);
  expect(run(h, 'heart', 5533, 7000)).toBe(1);
});

it('forgives a short dropout but not a long one', () => {
  const h = new Hold();
  run(h, 'heart', 0, 600);
  run(h, null, 633, 800);
  expect(run(h, 'heart', 833, 1100)).toBe(1);
  const g = new Hold();
  run(g, 'heart', 0, 600);
  run(g, null, 633, 1200);
  expect(run(g, 'heart', 1233, 1700)).toBe(0);
});

it('starts over when the target changes', () => {
  const h = new Hold();
  run(h, 'heart', 0, 900);
  expect(run(h, 'liver', 933, 1800)).toBe(0);
});

it('does not fire while nothing is held', () => {
  expect(run(new Hold(), null, 0, 5000)).toBe(0);
});

/** A flat hand, fingers up; folded fingers have their tips back near the wrist. */
const hand = (out: number[], down = false) => Array.from({ length: 21 }, (_, i) => {
  const f = Math.floor((i - 1) / 4), k = (i - 1) % 4, y = i === 0 ? 0 : [0.08, 0.12, 0.14, 0.16][k];
  return { x: i === 0 ? 0 : (f - 2) * 0.02, y: (down ? 1 : -1) * (i > 0 && !out.includes(f) && k > 1 ? 0.07 : y), z: 0 };
});
it('sees pointing in any direction, and only with one finger out', () => {
  for (const turn of [0, 1, 2, 3]) {
    const c = Math.cos(turn), s = Math.sin(turn), spin = (p: { x: number; y: number; z: number }) => ({ x: c * p.x - s * p.y, y: s * p.x + c * p.y, z: 0 });
    expect(isPointing(hand([1]).map(spin))).toBe(true);
  }
  for (const out of [[], [1, 2], [0, 1, 2, 3, 4], [4]]) expect(isPointing(hand(out))).toBe(false);
});

it('ignores hands hanging down and unsure answers', () => {
  const up = hand([0, 1, 2, 3, 4]), down = hand([0, 1, 2, 3, 4], true), fist = hand([]);
  expect(readGesture('Open_Palm', 0.9, up, up)).toBe('palm');
  expect(readGesture('Open_Palm', 0.9, down, down)).toBeNull();
  expect(readGesture('Open_Palm', 0.4, up, up)).toBeNull();
  expect(readGesture('Closed_Fist', 0.9, fist, fist)).toBe('fist');
  expect(readGesture('Thumb_Up', 0.9, fist, fist)).toBe('thumb');
  expect(readGesture('None', 0.9, up, up)).toBeNull();
});

it('goes close-up for a hand near the camera, or a hand with no body', () => {
  expect(wantsView('body', 0.1, true)).toBe('body');
  expect(wantsView('body', 0.3, true)).toBe('hand');
  expect(wantsView('hand', 0.18, true)).toBe('hand');
  expect(wantsView('hand', 0.1, true)).toBe('body');
  expect(wantsView('body', 0.1, false)).toBe('hand');
  expect(wantsView('hand', 0, false)).toBe('hand');
  expect(wantsView('hand', 0, true)).toBe('body');
});

it('does not swap sides over a brief wrong answer', () => {
  const v = new SideVote();
  for (let i = 0; i < 10; i++) v.next('L', 0.9);
  expect(v.next('R', 0.9)).toBe('L');
  for (let i = 0; i < 10; i++) v.next('R', 0.9);
  expect(v.next('R', 0.9)).toBe('R');
});

it('zooms in on a wrist and maps points back', () => {
  const body = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 1 }));
  const put = (i: number, x: number, y: number) => Object.assign(body[i], { x, y });
  put(11, 0.55, 0.3); put(12, 0.45, 0.3); put(23, 0.53, 0.6); put(24, 0.47, 0.6); put(16, 0.3, 0.32); put(18, 0.3, 0.3); put(20, 0.3, 0.3);
  const c = wristCrop(body, 'R', 1280, 720, null)!;
  expect(c.x + c.size / 2).toBeCloseTo(384);
  expect(c.y + c.size / 2).toBeCloseTo(216);
  put(18, 0.31, 0.3); put(20, 0.31, 0.3);
  expect(wristCrop(body, 'R', 1280, 720, c)).toBe(c);
  put(18, 0.4, 0.3); put(20, 0.4, 0.3);
  expect(wristCrop(body, 'R', 1280, 720, c)).not.toBe(c);
  body[16].visibility = 0.1;
  expect(wristCrop(body, 'R', 1280, 720, c)).toBeNull();
  // The middle of each half is the middle of its crop.
  const d = { x: 800, y: 100, size: 200 };
  expect(fromCrop({ x: 0.25, y: 0.5, z: 0 }, [c, d], 1280, 720)).toMatchObject({ x: 384 / 1280, y: 216 / 720 });
  expect(fromCrop({ x: 0.75, y: 0.5, z: 0 }, [c, d], 1280, 720)).toMatchObject({ x: 900 / 1280, y: 200 / 720 });
});
