/**
 * One loaded brush pulled across the canvas. Each hair keeps its own paint: it runs out, picks up
 * what it crosses, and leaves a ridge. Everything thick (oil, Van Gogh, knife, gouache) is made of these.
 */
import { type Doc, dither } from './doc';
import { GMASK, GRAIN, HAIR, HMASK, hairs } from './paper';
import { type RGB, clamp, lerp, mixPaint, smooth } from './util';

export interface RibbonStyle {
  /** Paint thickness, 0 to 255. */
  body: number;
  /** How deep the bristle grooves are, 0 to 1. */
  groove: number;
  /** Paint pushed up along the sides and the end, 0 to 1. */
  ridge: number;
  /** How fast hairs take on the colour they cross, 0 to 1. */
  pickup: number;
  /** Distance the paint lasts, in brush widths. */
  reach: number;
  /** Paint on the brush to begin with. Low is a dry brush. */
  load: number;
  /** Colour difference between hairs, 0 to 1. */
  streak: number;
  /** Rounded ends (0 is square, 1 is round). */
  round: number;
  /** Only moves paint that is already there. */
  blend?: boolean;
  opacity?: number;
}

export class Ribbon {
  private n: number;
  private r: Float32Array; private g: Float32Array; private b: Float32Array; private amt: Float32Array;
  private off: number;
  private s = 0;
  private x = 0; private y = 0; private nx = 0; private ny = 0; private hw = 0; private pr = 1;
  private started = false;
  private readonly hair = hairs();
  private readonly colStep: number;
  private readonly doc: Doc;
  private readonly st: RibbonStyle;
  private readonly width: number;
  private readonly tailLen: number;
  private readonly first: Float32Array;

  constructor(doc: Doc, width: number, color: RGB, st: RibbonStyle, seed: number) {
    this.doc = doc; this.st = st; this.width = width; this.tailLen = 0.3 + 0.32 * st.round;
    const n = (this.n = Math.max(3, Math.min(96, Math.ceil(width * 0.7))));
    this.r = new Float32Array(n).fill(color[0]); this.g = new Float32Array(n).fill(color[1]); this.b = new Float32Array(n).fill(color[2]);
    this.amt = new Float32Array(n).fill(st.blend ? 0 : 1);
    this.off = (seed * 7919) & HMASK;
    // About one groove for every couple of pixels, whatever the size.
    this.colStep = Math.max(24, Math.min(HAIR, width * 1.35)) / 2;
    if (st.streak > 0) for (let i = 0; i < n; i++) {
      const v = (this.hair[((this.off * 3) & HMASK) * HAIR + ((this.off + ((i / n) * 60) | 0) & HMASK)]! / 255 - 0.5) * st.streak;
      const t = v > 0 ? 255 : 0, k = Math.abs(v);
      this.r[i] = mixPaint(this.r[i]!, t, k * 0.55); this.g[i] = mixPaint(this.g[i]!, t, k * 0.55); this.b[i] = mixPaint(this.b[i]!, t, k * 0.55);
    }
    this.first = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { this.first[i * 3] = this.r[i]!; this.first[i * 3 + 1] = this.g[i]!; this.first[i * 3 + 2] = this.b[i]!; }
  }

  private own0(i: number, c: 0 | 1 | 2) { return this.first[i * 3 + c]!; }

  /** Moves the brush. `dir` is where the hand is going; `hw` is half the width. */
  to(x: number, y: number, dir: number, hw: number, pressure: number) {
    const nx = -Math.sin(dir), ny = Math.cos(dir);
    if (!this.started) {
      this.started = true;
      // Begin a little behind the first touch, so a dab has a body.
      const back = this.width * 0.12;
      this.set(x - Math.cos(dir) * back, y - Math.sin(dir) * back, nx, ny, hw, pressure);
    }
    this.sweep(x, y, nx, ny, hw, pressure, 0);
  }
  /** Lifts the brush, leaving a ragged tail and a small lip of paint. */
  lift() {
    if (!this.started) return;
    const L = this.width * this.tailLen, dx = this.ny, dy = -this.nx, steps = 6;
    for (let i = 1; i <= steps; i++) this.sweep(this.x + (dx * L) / steps, this.y + (dy * L) / steps, this.nx, this.ny, this.hw * (1 - 0.22 * this.st.round * (i / steps)), this.pr, i / steps);
    this.started = false;
  }
  private set(x: number, y: number, nx: number, ny: number, hw: number, pr: number) { this.x = x; this.y = y; this.nx = nx; this.ny = ny; this.hw = hw; this.pr = pr; }

  private sweep(x: number, y: number, nx: number, ny: number, hw: number, pr: number, tail: number) {
    const { doc, st, n, hair, width } = this, x0 = this.x, y0 = this.y, nx0 = this.nx, ny0 = this.ny, hw0 = this.hw, pr0 = this.pr;
    const len = Math.hypot(x - x0, y - y0);
    if (len < 0.05) return;
    this.pick(x, y, nx, ny, hw, len);
    const m = Math.max(hw, hw0) + 1;
    const box = doc.touch(Math.min(x, x0) - m, Math.min(y, y0) - m, Math.max(x, x0) + m, Math.max(y, y0) + m);
    const s0 = this.s;
    this.s += len; this.set(x, y, nx, ny, hw, pr);
    if (!box) return;
    // The two cross sections face along the stroke; a pixel belongs to exactly one step between them.
    const ax = ny0, ay = -nx0, bx = ny, by = -nx, w = doc.w, px = doc.layer.px, ht = doc.layer.ht, grain = doc.grain;
    const op = st.opacity ?? 1, capLen = width * (0.16 + 0.34 * st.round), out = st.reach * width;
    for (let j = box.y0; j < box.y1; j++) for (let i = box.x0; i < box.x1; i++) {
      const d0 = (i + 0.5 - x0) * ax + (j + 0.5 - y0) * ay, d1 = (i + 0.5 - x) * bx + (j + 0.5 - y) * by;
      if (d0 < 0 || d1 >= 0) continue;
      const u = d0 / (d0 - d1), cx = lerp(x0, x, u), cy = lerp(y0, y, u), hx = lerp(nx0, nx, u), hy = lerp(ny0, ny, u), H = lerp(hw0, hw, u);
      const c = ((i + 0.5 - cx) * hx + (j + 0.5 - cy) * hy) / (H * (hx * hx + hy * hy));
      const ac = c < 0 ? -c : c;
      if (ac >= 1) continue;
      const s = s0 + u * len, press = lerp(pr0, pr, u);
      const hc = (((c + 1) * this.colStep) | 0) + this.off, hs = ((s * 0.42) | 0) + this.off * 5;
      const hv = hair[(hs & HMASK) * HAIR + (hc & HMASK)]! / 255;
      // Edges: hairs end unevenly at the sides, the start and the lift.
      let cover = smooth(0, Math.max(1.2 / H, 0.10), 1 - ac - hv * 0.10);
      const startAt = st.round * capLen * (1 - Math.sqrt(1 - ac * ac)) + hv * width * 0.07;
      if (s < startAt + 1.5) cover *= clamp(s - startAt + 0.5);
      let lipT = 0;
      if (tail > 0) { const t = (s - (this.s - tail * width * this.tailLen)) / (width * this.tailLen), endAt = 0.92 - st.round * 0.9 * (1 - Math.sqrt(1 - ac * ac)) - hv * (0.42 - 0.24 * st.round); if (t > endAt) cover *= clamp(1 - (t - endAt) * 6); lipT = clamp(t / Math.max(0.2, endAt)); lipT *= lipT; }
      if (cover <= 0) continue;
      // Paint runs out: high threads of the canvas and thick hairs hold on longest.
      const left = st.blend ? 1 : st.load * (st.load >= 1 ? 1 : 0.62 + 0.38 * press) * (1 - smooth(0.45, 1, s / out) * 0.86);
      if (left < 0.98) {
        const g = grain[(j & GMASK) * GRAIN + (i & GMASK)]! / 255;
        cover *= smooth(0.36, 0.64, left * 1.02 + (g - 0.5) * 0.52 + (hv - 0.5) * 0.62);
        if (cover <= 0.01) continue;
      }
      const ci = (c + 1) * 0.5 * (n - 1), c0 = ci | 0, cf = ci - c0, c1 = c0 < n - 1 ? c0 + 1 : c0;
      const amt = lerp(this.amt[c0]!, this.amt[c1]!, cf);
      const a = cover * op * (st.blend ? amt : 1);
      if (a <= 0.004) continue;
      const p = j * w + i, q = p * 4, da = px[q + 3]! / 255, na = a + da * (1 - a), k = a / na;
      // Thin paint in the groove lets a little of the layer below through.
      const shade = 1 + (hv - 0.5) * 0.10 * st.groove;
      px[q] = dither(px[q]! + (lerp(this.r[c0]!, this.r[c1]!, cf) * shade - px[q]!) * k);
      px[q + 1] = dither(px[q + 1]! + (lerp(this.g[c0]!, this.g[c1]!, cf) * shade - px[q + 1]!) * k);
      px[q + 2] = dither(px[q + 2]! + (lerp(this.b[c0]!, this.b[c1]!, cf) * shade - px[q + 2]!) * k);
      px[q + 3] = dither(na * 255);
      const side = smooth(0.62, 0.9, ac) * st.ridge, lip = lipT * st.ridge * 0.4;
      const h = st.body * left * ((1 - st.groove) + st.groove * hv * 1.5 + side * 0.55 + lip) * (1 - 0.35 * press * (1 - side));
      ht[p] = dither(lerp(ht[p]!, h > 250 ? 250 : h, a));
    }
  }

  private pick(x: number, y: number, nx: number, ny: number, hw: number, len: number) {
    const { doc, st, n } = this;
    if (st.pickup <= 0) return;
    const { px, ht } = doc.layer, ahead = 1.5, fx = ny * ahead, fy = -nx * ahead;
    const rate = 1 - Math.exp((-len / this.width) * st.pickup * 3.2);
    for (let i = 0; i < n; i++) {
      const c = (i / (n - 1)) * 2 - 1, X = (x + fx + nx * c * hw) | 0, Y = (y + fy + ny * c * hw) | 0;
      if (X < 0 || Y < 0 || X >= doc.w || Y >= doc.h) continue;
      const p = Y * doc.w + X, q = p * 4, a = px[q + 3]! / 255;
      if (st.blend) {
        const t = rate, na = lerp(this.amt[i]!, a, t);
        if (a > 0) { const k = na > 0 ? clamp((t * a) / Math.max(na, 0.001)) : 1; this.r[i] = mixPaint(this.r[i]!, px[q]!, k); this.g[i] = mixPaint(this.g[i]!, px[q + 1]!, k); this.b[i] = mixPaint(this.b[i]!, px[q + 2]!, k); }
        this.amt[i] = na;
      } else {
        const t = rate * a * (0.5 + 0.5 * clamp(ht[p]! / 60));
        // Fresh paint keeps coming down the hairs until the brush is spent.
        const own = (1 - Math.exp((-len / this.width) * 1.1)) * clamp(1 - this.s / (st.reach * this.width * 1.2));
        this.r[i] = lerp(this.r[i]!, this.own0(i, 0), own); this.g[i] = lerp(this.g[i]!, this.own0(i, 1), own); this.b[i] = lerp(this.b[i]!, this.own0(i, 2), own);
        if (t > 0) { this.r[i] = mixPaint(this.r[i]!, px[q]!, t); this.g[i] = mixPaint(this.g[i]!, px[q + 1]!, t); this.b[i] = mixPaint(this.b[i]!, px[q + 2]!, t); }
      }
    }
  }
}
