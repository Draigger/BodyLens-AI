import { describe, expect, it } from 'vitest';
import { leader, placeLabel, plate, type Box, type Segment } from '../src/labels';

const stage = { w: 1200, h: 800 };
it('keeps labels off outstretched arms, off each other and on the stage', () => {
  const body: Segment[] = [[250, 300, 550, 300], [650, 300, 950, 300], [550, 300, 650, 300], [600, 300, 600, 550]];
  const taken: Box[] = [];
  for (const [x, y] of [[450, 300], [350, 300], [750, 300], [850, 300]]) taken.push(placeLabel(x, y, 130, 30, taken, body, 25, stage).box);
  for (const [i, b] of taken.entries()) {
    expect(b.y + b.h < 280 || b.y > 320).toBe(true);
    for (const o of taken.slice(i + 1)) expect(b.x + b.w <= o.x || o.x + o.w <= b.x || b.y + b.h <= o.y || o.y + o.h <= b.y).toBe(true);
  }
  const edge = placeLabel(5, 5, 130, 30, [], [], 25, stage).box;
  expect(edge.x).toBeGreaterThanOrEqual(4);
  expect(edge.y).toBeGreaterThanOrEqual(4);
});
it('stays put when the body moves a little', () => {
  const body: Segment[] = [[300, 300, 700, 300]];
  const first = placeLabel(500, 300, 130, 30, [], body, 25, stage);
  expect(placeLabel(503, 298, 130, 30, [], body, 25, stage, first.choice).choice).toBe(first.choice);
});

describe('plate', () => {
  const at = (x: number, y: number) => ({ x, y, w: 80, h: 24 });
  it('keeps every label on the stage, clear of the others, and in order down each side', () => {
    const anchors = [at(200, 50), at(190, 52), at(205, 55), at(100, 290), at(110, 292), at(120, 296), at(300, 100), at(310, 105)];
    const boxes = plate(anchors, { w: 400, h: 300 });
    boxes.forEach((a, i) => {
      expect(a.x >= 0 && a.x + a.w <= 400 && a.y >= 0 && a.y + a.h <= 300).toBe(true);
      boxes.forEach((b, j) => {
        if (i === j || a.x !== b.x) return;
        expect(Math.abs(a.y - b.y)).toBeGreaterThanOrEqual(24);
        if (anchors[i].y < anchors[j].y) expect(a.y).toBeLessThan(b.y);
      });
    });
  });
});

describe('leaders', () => {
  it('takes a clear spot over one whose line would cross another', () => {
    const free = placeLabel(500, 300, 60, 24, [], [], 0, { w: 1000, h: 600 });
    const [x1, y1, x2, y2] = leader(free.box, 500, 300), mx = (x1 + x2) / 2, my = (y1 + y2) / 2, dx = x2 - x1, dy = y2 - y1;
    // A line straight across the one it would have drawn.
    const wall: Segment = [mx - dy, my + dx, mx + dy, my - dx];
    expect(placeLabel(500, 300, 60, 24, [], [], 0, { w: 1000, h: 600 }, undefined, [wall]).choice).not.toBe(free.choice);
  });
});
