import type { Point } from './fit';

/** One Euro filter: steady when still, quick when moving. */
class OneEuro {
  private x?: number; private dx = 0;
  constructor(private minCutoff = 1.4, private beta = 6, private dCutoff = 1) {}
  next(v: number, dt: number) {
    if (this.x === undefined) return (this.x = v);
    const a = (c: number) => 1 / (1 + 1 / (2 * Math.PI * c * dt));
    this.dx += a(this.dCutoff) * ((v - this.x) / dt - this.dx);
    this.x += a(this.minCutoff + this.beta * Math.abs(this.dx)) * (v - this.x);
    return this.x;
  }
}

export class PoseSmoother {
  private filters: OneEuro[][] = [];
  private last = 0;
  reset() { this.filters = []; }
  next(points: Point[], nowMs: number): Point[] {
    const dt = Math.min(0.2, Math.max(0.001, (nowMs - this.last) / 1000));
    this.last = nowMs;
    return points.map((p, i) => {
      // Depth is far noisier than x and y, so it gets a slower filter.
      const f = (this.filters[i] ??= [new OneEuro(), new OneEuro(), new OneEuro(0.6, 1.5), new OneEuro(1, 0)]);
      return { x: f[0].next(p.x, dt), y: f[1].next(p.y, dt), z: f[2].next(p.z, dt), visibility: f[3].next(p.visibility ?? 0, dt) };
    });
  }
}
