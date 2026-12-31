import type { Point, Side } from './fit';

export type Gesture = 'point' | 'palm' | 'fist' | 'thumb';
interface P3 { x: number; y: number; z: number }
const dist = (a: P3, b: P3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Index finger out, the other three folded, in any direction. The built-in gesture only knows pointing up. */
export function isPointing(world: P3[]) {
  const reach = (tip: number) => dist(world[tip], world[0]) / dist(world[tip - 2], world[0]);
  return reach(8) > 1.15 && [12, 16, 20].filter((t) => reach(t) < 1.05).length === 3;
}

/**
 * What one hand is saying. `image` is its points in the picture (y down). Palm and fist only count with the
 * fingers above the wrist, so arms hanging at rest do nothing.
 */
export function readGesture(name: string | undefined, score: number, image: P3[], world: P3[]): Gesture | null {
  if (score > 0.6 && name === 'Thumb_Up') return 'thumb';
  if (isPointing(world)) return 'point';
  if (score < 0.6 || image[9].y > image[0].y) return null;
  return name === 'Open_Palm' ? 'palm' : name === 'Closed_Fist' ? 'fist' : null;
}

/** Fires once when the same thing has been held long enough. Short dropouts are forgiven. */
export class Hold {
  private key: string | null = null; private from = 0; private seen = 0; private done = false;
  constructor(private forgive = 250) {}
  update(key: string | null, now: number, needed: number): { progress: number; fired: boolean } {
    if (key !== null && key === this.key) this.seen = now;
    else if (this.key === null || now - this.seen > this.forgive) { this.key = key; this.from = this.seen = now; this.done = false; }
    if (this.key === null) return { progress: 0, fired: false };
    const progress = this.done ? 0 : Math.min(1, (this.seen - this.from) / needed), fired = progress === 1;
    if (fired) this.done = true;
    return { progress, fired };
  }
}

export type View = 'body' | 'hand';
/** Whether the picture calls for the hand close-up. `size`: wrist to middle knuckle over picture height, 0 = no hand. */
export const wantsView = (now: View, size: number, bodySeen: boolean): View =>
  size > (bodySeen ? (now === 'hand' ? 0.16 : 0.22) : 0.07) ? 'hand' : size === 0 && !bodySeen ? now : 'body';

/** Steadies the left/right answer, which can flicker for a frame or two. */
export class SideVote {
  private score = 0;
  reset() { this.score = 0; }
  next(side: Side, sure: number): Side {
    this.score = Math.max(-5, Math.min(5, this.score + (side === 'R' ? sure : -sure)));
    return this.score >= 0 ? 'R' : 'L';
  }
}

/** A square of the picture, in pixels. */
export interface Crop { x: number; y: number; size: number }

/** The square around one hand of a tracked body. It stays put until the hand nears its edge, so tracking is not disturbed. */
export function wristCrop(body: Point[], side: Side, w: number, h: number, old: Crop | null): Crop | null {
  const [wrist, pinky, index] = side === 'L' ? [15, 17, 19] : [16, 18, 20];
  if (body[wrist].visibility < 0.5) return null;
  const x = ((body[pinky].x + body[index].x) / 2) * w, y = ((body[pinky].y + body[index].y) / 2) * h;
  if (x < 0 || x > w || y < 0 || y > h) return null;
  // Shoulders look narrow from the side, so the trunk's height sets the size too.
  const span = (a: number, b: number) => Math.hypot((body[a].x - body[b].x) * w, (body[a].y - body[b].y) * h);
  const size = Math.max(span(11, 12), span(side === 'L' ? 11 : 12, side === 'L' ? 23 : 24) * 0.6) * 0.95;
  const off = old && Math.max(Math.abs(x - old.x - old.size / 2), Math.abs(y - old.y - old.size / 2));
  return old && off! < old.size * 0.2 && Math.abs(size / old.size - 1) < 0.25 ? old : { x: x - size / 2, y: y - size / 2, size };
}

/** Takes a point found in the two side-by-side crops back to the whole picture, both as 0..1. */
export function fromCrop<T extends P3>(p: T, cells: (Crop | null)[], w: number, h: number): T {
  const i = p.x < 0.5 ? 0 : 1, c = cells[i] ?? cells[1 - i]!;
  return { ...p, x: (c.x + (p.x * 2 - i) * c.size) / w, y: (c.y + p.y * c.size) / h, z: (p.z * 2 * c.size) / w };
}
