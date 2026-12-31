export interface Box { x: number; y: number; w: number; h: number }
export type Segment = [number, number, number, number];

const overlap = (a: Box, b: Box, gap: number) =>
  a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

/** Distance from the box to the segment, sampled along the segment. 0 = touching. */
function distance(b: Box, [x1, y1, x2, y2]: Segment) {
  let best = Infinity;
  for (let i = 0; i <= 12; i++) {
    const x = x1 + ((x2 - x1) * i) / 12, y = y1 + ((y2 - y1) * i) / 12;
    best = Math.min(best, Math.hypot(Math.max(b.x - x, 0, x - b.x - b.w), Math.max(b.y - y, 0, y - b.y - b.h)));
  }
  return best;
}

/** Whether two lines cross, ends included or not. */
function crosses([ax, ay, bx, by]: Segment, [cx, cy, dx, dy]: Segment) {
  const side = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => (qx - px) * (ry - py) - (qy - py) * (rx - px);
  return side(ax, ay, bx, by, cx, cy) * side(ax, ay, bx, by, dx, dy) < 0 && side(cx, cy, dx, dy, ax, ay) * side(cx, cy, dx, dy, bx, by) < 0;
}

/** The line from a label's nearest edge to the point it names. */
export const leader = (b: Box, x: number, y: number): Segment =>
  [x, y, Math.max(b.x, Math.min(b.x + b.w, x)), Math.max(b.y, Math.min(b.y + b.h, y))];

const RING = Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8);

/**
 * Picks a spot near the anchor that is clear of the body and of labels already placed.
 * `lines` are the leaders already drawn, which it tries not to cross.
 * `previous` is last frame's choice; it wins near-ties so labels do not hop about.
 */
export function placeLabel(ax: number, ay: number, w: number, h: number, taken: Box[], body: Segment[], limb: number, stage: { w: number; h: number }, previous?: number, lines: Segment[] = []): { box: Box; choice: number } {
  let best = { box: { x: 0, y: 0, w, h }, choice: 0 }, low = Infinity;
  [70, 115, 170, 240].forEach((r, ri) => RING.forEach((a, ai) => {
    const choice = ri * RING.length + ai;
    const box = { x: ax + Math.cos(a) * (r + w / 2) - w / 2, y: ay + Math.sin(a) * r - h / 2, w, h };
    const out = Math.max(0, 4 - box.x, box.x + w + 4 - stage.w) + Math.max(0, 4 - box.y, box.y + h + 4 - stage.h);
    let cost = r * 0.5 + out * 20 + (choice === previous ? -45 : 0);
    for (const t of taken) if (overlap(box, t, 6)) cost += 1000;
    for (const s of body) cost += Math.max(0, limb - distance(box, s)) * 4;
    if (lines.length) { const own = leader(box, ax, ay); for (const l of lines) if (crosses(own, l)) cost += 90; }
    if (cost < low) { low = cost; best = { box, choice }; }
  }));
  const { box } = best;
  box.x = Math.max(4, Math.min(stage.w - w - 4, box.x));
  box.y = Math.max(4, Math.min(stage.h - h - 4, box.y));
  return best;
}

/**
 * Sets labels in a column down each side, like a plate in an anatomy book, for a model that stands still.
 * Each side keeps the order of the points it names, so its lines do not cross.
 */
export function plate(anchors: { x: number; y: number; w: number; h: number }[], stage: { w: number; h: number }, gap = 6): Box[] {
  const mid = stage.w / 2, near = stage.w * 0.06, sides: number[][] = [[], []];
  const order = anchors.map((_, i) => i).sort((a, b) => anchors[a].y - anchors[b].y);
  // Points well off centre go to their own side; those near the middle fill the emptier one.
  for (const i of order) if (Math.abs(anchors[i].x - mid) > near) sides[anchors[i].x < mid ? 0 : 1].push(i);
  for (const i of order) if (Math.abs(anchors[i].x - mid) <= near) sides[sides[0].length < sides[1].length || (sides[0].length === sides[1].length && anchors[i].x < mid) ? 0 : 1].push(i);
  const boxes: Box[] = [];
  sides.forEach((ids, right) => {
    ids.sort((a, b) => anchors[a].y - anchors[b].y);
    let floor = 4;
    for (const i of ids) {
      const { y, w, h } = anchors[i];
      boxes[i] = { x: right ? stage.w - w - 8 : 8, y: Math.max(floor, y - h / 2), w, h };
      floor = boxes[i].y + h + gap;
    }
    // If the last ones ran off the bottom, push the column back up.
    let ceiling = stage.h - 4;
    for (const i of [...ids].reverse()) { boxes[i].y = Math.min(boxes[i].y, ceiling - boxes[i].h); ceiling = boxes[i].y - gap; }
  });
  return boxes;
}
