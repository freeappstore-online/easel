/** Turns raw pointer samples into a smooth, evenly spaced path. */
import { clamp, lerp } from './util';

export interface Sample {
  x: number; y: number;
  /** Pressure, 0 to 1. */
  p: number;
  /** How far the pen leans over: 0 upright, 1 flat on the paper. */
  tilt: number;
  /** Which way it leans, in radians. */
  lean: number;
}
export interface PathPoint extends Sample { /** Direction of travel, radians. */ dir: number; /** Distance travelled. */ s: number }

export class Path {
  private last: Sample | null = null;
  private mid: Sample | null = null;
  private carry = 0;
  private s = 0;
  private dx = 0;
  private dy = 0;
  private px = 0;
  private py = 0;
  private readonly step: number;
  /** Length over which the heading settles, so wide brushes turn like wide brushes. */
  private readonly settle: number;
  private readonly emit: (p: PathPoint) => void;
  constructor(step: number, settle: number, emit: (p: PathPoint) => void) { this.step = Math.max(0.7, step); this.settle = settle; this.emit = emit; }

  add(p: Sample) {
    if (!this.last) { this.last = p; this.mid = p; this.px = p.x; this.py = p.y; return; }
    if (Math.hypot(p.x - this.last.x, p.y - this.last.y) < 0.35) { this.last = { ...this.last, p: Math.max(this.last.p, p.p) }; return; }
    const m = half(this.last, p);
    this.curve(this.mid!, this.last, m);
    this.mid = m; this.last = p;
  }
  finish() {
    if (!this.last || !this.mid) return;
    const e = this.last;
    this.curve(this.mid, half(this.mid, e), e);
  }
  get travelled() { return this.s; }
  get end(): Sample | null { return this.last; }

  private curve(a: Sample, c: Sample, b: Sample) {
    const len = Math.hypot(c.x - a.x, c.y - a.y) + Math.hypot(b.x - c.x, b.y - c.y);
    if (len < 0.01) return;
    const n = Math.max(2, Math.ceil(len / Math.min(2, this.step * 0.5)));
    let ox = a.x, oy = a.y;
    for (let i = 1; i <= n; i++) {
      const t = i / n, u = 1 - t, x = u * u * a.x + 2 * u * t * c.x + t * t * b.x, y = u * u * a.y + 2 * u * t * c.y + t * t * b.y;
      this.carry += Math.hypot(x - ox, y - oy);
      ox = x; oy = y;
      if (this.carry < this.step) continue;
      this.s += this.carry;
      const vx = x - this.px, vy = y - this.py, d = Math.hypot(vx, vy) || 1, k = this.s <= this.carry ? 1 : clamp(this.carry / this.settle, 0, 1);
      this.dx = lerp(this.dx, vx / d, k); this.dy = lerp(this.dy, vy / d, k);
      if (Math.hypot(this.dx, this.dy) < 0.05) { this.dx = vx / d; this.dy = vy / d; }
      this.px = x; this.py = y; this.carry = 0;
      this.emit({ x, y, p: lerp(a.p, b.p, t), tilt: lerp(a.tilt, b.tilt, t), lean: b.lean, dir: Math.atan2(this.dy, this.dx), s: this.s });
    }
  }
}
const half = (a: Sample, b: Sample): Sample => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, p: (a.p + b.p) / 2, tilt: (a.tilt + b.tilt) / 2, lean: b.lean });
