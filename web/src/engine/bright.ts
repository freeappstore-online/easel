/** Spray paint, neon light and pop art. */
import type { Doc } from './doc';
import { capsule } from './dry';
import { Follow, type Spot, type Stroke, type StrokeSettings, colorOf, lay, once, tint } from './marks';
import type { PathPoint } from './stroke';
import { type RGB, Rand, clamp, hash2, hslToRgb, lerp, rgbToHsl, smooth, tileNoise } from './util';

const WHITE: RGB = [255, 255, 255];
const mix = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const turn = (c: RGB, hue: number, light = 0): RGB => { const [h, s, l] = rgbToHsl(c); return hslToRgb(h + hue, s, clamp(l + light, 0, 0.97)); };

// Spray paint ----------------------------------------------------------------
/** Wet paint running down the wall, let go when the can stops. */
class Runs {
  private at: { x: number; y: number; c: RGB; len: number; r: number }[] = []; private next: number;
  private readonly doc: Doc; private readonly rnd: Rand; private readonly every: number;
  constructor(doc: Doc, rnd: Rand, every: number) { this.doc = doc; this.rnd = rnd; this.every = every; this.next = every * rnd.range(0.2, 0.9); }
  pass(p: PathPoint, w: number, c: RGB, wet: number) {
    if (p.s < this.next && p.s > 0) return;
    this.next = p.s + this.every * this.rnd.range(0.35, 1.7);
    if (wet > 0) this.at.push({ x: p.x + this.rnd.bell() * w * 0.32, y: p.y + w * 0.18, c, len: w * (0.35 + 2.1 * Math.pow(this.rnd.next(), 1.8)) * wet, r: Math.max(1.6, w * this.rnd.range(0.022, 0.045)) });
  }
  fall() {
    for (const d of this.at) {
      let was = { x: d.x, y: d.y, r: d.r * 1.5, p: 1 };
      const n = Math.max(4, Math.ceil(d.len / 6));
      for (let i = 1; i <= n; i++) {
        const t = i / n, now = { x: d.x + (tileNoise(t * d.len * 0.03, d.x, 4096, 17) - 0.5) * d.r * 1.4, y: d.y + d.len * t, r: d.r * (1.5 - 0.7 * smooth(0, 0.3, t) + 0.85 * smooth(0.8, 1, t)), p: 1 };
        capsule(this.doc, was, now, d.c, 'ink', 1);
        was = now;
      }
    }
  }
}
function spray(doc: Doc, set: StrokeSettings): Stroke {
  const id = set.brush, W = set.size, R = W / 2, rnd = new Rand(set.seed), runs = new Runs(doc, rnd, W * (id === 'sp-mop' ? 1.1 : 1.5));
  let n = 0, prev: { x: number; y: number; r: number; p: number } | null = null;
  const fleck = (x: number, y: number, r: number, c: RGB) => lay(doc, x - r - 1, y - r - 1, x + r + 1, y + r + 1, (X, Y, o) => { tint(o, c); return clamp(r + 0.5 - Math.hypot(X - x, Y - y)); });
  if (id === 'sp-splash') return new Follow(W * 0.8, 10, (p) => {
    // A thrown blob: a lumpy body, with arms that thin out and end in a bead, all melted together.
    const c = colorOf(set, p.x, p.y), r0 = R * (0.3 + 0.16 * p.p), reach = R * 1.5, s = (rnd.next() * 1000) | 0, n = 6 + Math.round(8 * set.flow), a0 = rnd.next() * 6.283;
    const arms = Array.from({ length: n }, (_, i) => { const a = a0 + ((i + rnd.bell() * 0.7) / n) * 6.283, l = r0 * (1.15 + 1.7 * Math.pow(rnd.next(), 1.7)); return { x: Math.cos(a), y: Math.sin(a), l, w: r0 * rnd.range(0.05, 0.13), e: r0 * rnd.range(0.07, 0.17) }; }), k = r0 * 0.17;
    lay(doc, p.x - reach, p.y - reach, p.x + reach, p.y + reach, (X, Y, o) => {
      const x = X - p.x, y = Y - p.y, d = Math.hypot(x, y);
      if (d > r0 * 3.1) return 0;
      let far = d - r0 * (0.82 + 0.32 * tileNoise((x / d) * 1.7 + 9, (y / d) * 1.7 + 9, 4096, s));
      for (const m of arms) {
        const t = clamp((x * m.x + y * m.y) / m.l), q = Math.hypot(x - m.x * m.l * t, y - m.y * m.l * t) - (m.w * (1.5 - t) + (m.e - m.w * 0.5) * smooth(0.72, 1, t)), h = Math.max(k - Math.abs(far - q), 0) / k;
        far = Math.min(far, q) - h * h * k * 0.25;
      }
      tint(o, c); o.h = 26 * smooth(0, r0 * 0.16, -far);
      return clamp(0.5 - far);
    });
    for (let i = 0; i < 8 + 26 * set.flow; i++) { const m = arms[(rnd.next() * n) | 0]!, d = m.l + r0 * (0.25 + 2 * Math.pow(rnd.next(), 1.6)), off = rnd.bell() * r0 * 0.35; fleck(p.x + m.x * d - m.y * off, p.y + m.y * d + m.x * off, r0 * (0.02 + 0.11 * Math.pow(rnd.next(), 2.6)) + 0.7, c); }
  });
  return new Follow(id === 'sp-mop' ? 1.8 : Math.max(1.6, W * 0.055), W * 0.4, (p) => {
    const c = colorOf(set, p.x, p.y);
    n++;
    if (id === 'sp-mop') {
      const now = { x: p.x, y: p.y, r: R * (0.86 + 0.16 * p.p), p: 1 };
      capsule(doc, prev ?? now, now, c, 'ink', 1);
      prev = now;
      runs.pass(p, W, c, set.flow * 1.4);
      return;
    }
    const soft = id === 'sp-soft', thin = id === 'sp-thin', far = R * (soft ? 1.7 : thin ? 3.4 : 1.7), much = set.flow * (0.45 + 0.7 * p.p) * (soft ? 0.62 : 0.62), times = p.s === 0 ? 7 : 1;
    for (let i = 0; i < times; i++, n++) lay(doc, p.x - far, p.y - far, p.x + far, p.y + far, (x, y, o) => {
      const d = Math.hypot(x - p.x, y - p.y) / R;
      const k = soft ? Math.exp(-d * d * 2.1) : smooth(1.1, 0.62, d) + (thin ? 0.03 : 0.045) * Math.exp(-d * (thin ? 0.8 : 1.6));
      // Every droplet lands or misses, which is what gives spray its grain.
      if (hash2(x | 0, y | 0, n + set.seed) > k * much) return 0;
      const v = (hash2(x | 0, y | 0, 7) - 0.5) * 12;
      o.r = clamp(c[0] + v, 0, 255); o.g = clamp(c[1] + v, 0, 255); o.b = clamp(c[2] + v, 0, 255);
      return soft ? 0.21 : 0.72;
    });
    if (rnd.next() < (soft ? 0.5 : 0.4)) { const a = rnd.next() * 6.283, d = R * rnd.range(0.7, thin ? 3.2 : 1.8); fleck(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, rnd.range(0.7, 1.1 + W * 0.009), c); }
    if (id === 'sp-fat') runs.pass(p, W, c, set.flow > 0.45 ? (set.flow - 0.3) * 1.5 : 0);
  }, () => runs.fall());
}

// Neon -----------------------------------------------------------------------
function star(doc: Doc, x: number, y: number, r: number, c: RGB, a: number) {
  const pale = mix(c, WHITE, 0.8);
  lay(doc, x - r, y - r, x + r, y + r, (X, Y, o) => {
    const u = Math.abs(X - x) / r, v = Math.abs(Y - y) / r, d = Math.hypot(u, v);
    if (d >= 1) return 0;
    const ray = Math.exp(-(u * v) * 170 - Math.min(u, v) * 26) * (1 - d) * (1 - d), core = Math.exp(-d * d * 90), k = Math.min(1, ray * 1.25 + core * 1.2 + 0.2 * Math.exp(-d * 6));
    tint(o, mix(c, pale, clamp(k * 1.3)));
    return k * a;
  });
}
function neon(doc: Doc, set: StrokeSettings): Stroke {
  const id = set.brush, W = set.size, R = W / 2, rnd = new Rand(set.seed);
  let prev: Spot | null = null;
  if (id === 'ne-tube') return new Follow(Math.max(1.5, W * 0.14), 6, (p) => {
    const c = colorOf(set, p.x, p.y), hot = mix(c, WHITE, 0.88), now = { x: p.x, y: p.y, r: R * (0.9 + 0.12 * p.p) }, a = prev ?? now, reach = R * (3 + 5 * set.flow), vx = now.x - a.x, vy = now.y - a.y, L = vx * vx + vy * vy || 1e-6, m = reach + R;
    once(doc, Math.min(a.x, now.x) - m, Math.min(a.y, now.y) - m, Math.max(a.x, now.x) + m, Math.max(a.y, now.y) + m, (x, y, o) => {
      const t = clamp(((x - a.x) * vx + (y - a.y) * vy) / L), q = Math.hypot(x - a.x - vx * t, y - a.y - vy * t);
      if (q >= m) return 0;
      const d = q / now.r, edge = clamp(now.r + 0.5 - q);
      if (edge > 0) { tint(o, mix(c, hot, smooth(0.95, 0.4, d))); o.a = edge; o.h = 60 * (1 - d * d); return 0.8 + 0.19 * (1 - Math.min(1, d)); }
      tint(o, c);
      const out = (q - now.r) / reach;
      return 0.66 * Math.exp(-out * 4.2) * smooth(1, 0.7, out);
    });
    prev = now;
  });
  if (id === 'ne-glow') return new Follow(Math.max(2, W * 0.07), W * 0.3, (p) => {
    const c = colorOf(set, p.x, p.y), hot = turn(c, 0, 0.16), k = set.flow * (0.12 + 0.2 * p.p) * (p.s === 0 ? 4 : 1);
    lay(doc, p.x - R, p.y - R, p.x + R, p.y + R, (x, y, o) => { const d = Math.hypot(x - p.x, y - p.y) / R; if (d >= 1) return 0; const g = Math.exp(-d * d * 4) * (1 - d * d); tint(o, mix(c, hot, g * g)); return Math.min(1, k * g); });
  });
  if (id === 'ne-star') return new Follow(Math.max(5, W * 0.16), 10, (p) => {
    for (let i = 0; i < 2; i++) {
      if (rnd.next() > 0.25 + 0.75 * set.flow) continue;
      const a = rnd.next() * 6.283, d = Math.sqrt(rnd.next()) * R, x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d, big = Math.pow(rnd.next(), 3.5);
      star(doc, x, y, 3 + W * (0.03 + 0.24 * big), turn(colorOf(set, x, y), rnd.bell() * 26, 0.08), rnd.range(0.7, 1));
    }
  });
  if (id === 'ne-aurora') {
    // Curtains of light: a bright lower edge with rays that climb from it.
    const seed = set.seed % 4096;
    const hang = (p: PathPoint, k: number) => {
      const c = colorOf(set, p.x, p.y), top = turn(c, 95, 0.02), foot = mix(c, WHITE, 0.4);
      const H = W * (0.55 + 0.9 * tileNoise(p.s / 34, 2, 4096, seed) + 0.35 * tileNoise(p.s / 7, 3, 4096, seed)), ray = 0.3 + 0.75 * tileNoise(p.s / 5.5, 5, 4096, seed) * (0.6 + 0.6 * tileNoise(p.s / 40, 6, 4096, seed)), y0 = p.y + W * 0.05;
      once(doc, p.x - 4, y0 - H, p.x + 4, y0, (x, y, o) => {
        const t = (y0 - y) / H, up = smooth(0, 0.07, t) * Math.pow(Math.max(0, 1 - t), 1.7), side = 1 - Math.abs(x - p.x) / 5;
        tint(o, t < 0.12 ? mix(foot, c, t / 0.12) : mix(c, top, smooth(0.2, 0.95, t)));
        return clamp(up * ray * side * k * (0.35 + 1.05 * set.flow), 0, 0.97);
      });
    };
    // The newest rays wait a moment, so the curtain can fade out where the stroke ends.
    const hem = W * 0.13, held: PathPoint[] = [];
    return new Follow(2, W * 0.4, (p) => { held.push(p); while (held.length && held[0]!.s < p.s - hem) { const q = held.shift()!; hang(q, smooth(0, hem, q.s)); } }, () => { const end = held.at(-1); if (end) for (const q of held) hang(q, end.s === 0 ? 1 : smooth(0, hem, end.s - q.s) * smooth(0, hem, q.s)); });
  }
  // Light ribbon: many fine threads that twist around each other.
  const n = Math.round(clamp(W / 5, 9, 26)), was: ({ x: number; y: number } | null)[] = Array.from({ length: n }, () => null), phase = rnd.next() * 6;
  return new Follow(4, Math.max(20, W * 0.7), (p) => {
    const c = colorOf(set, p.x, p.y), nx = -Math.sin(p.dir), ny = Math.cos(p.dir), open = smooth(0, W * 1.2, p.s), a = (0.16 + 0.5 * set.flow) * (0.6 + 0.4 * p.p);
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1), o = R * open * (Math.sin(p.s / (W * 0.85) + phase + u * 2.5) * 0.66 + Math.sin(p.s / (W * 0.47) + u * 1.7) * 0.32), x = p.x + nx * o, y = p.y + ny * o, w = was[i];
      if (w) {
        const vx = x - w.x, vy = y - w.y, L = vx * vx + vy * vy || 1e-6, col = turn(c, (u - 0.5) * 70, 0.1);
        lay(doc, Math.min(x, w.x) - 2, Math.min(y, w.y) - 2, Math.max(x, w.x) + 2, Math.max(y, w.y) + 2, (X, Y, ink) => {
          const t = ((X - w.x) * vx + (Y - w.y) * vy) / L;
          if (t < 0 || t >= 1) return 0;
          tint(ink, col);
          return clamp(1.5 - Math.abs((X - w.x) * vy - (Y - w.y) * vx) / Math.sqrt(L)) * a;
        });
      }
      was[i] = { x, y };
    }
    if (p.s === 0) star(doc, p.x, p.y, R, c, 1);
  });
}

// Pop art --------------------------------------------------------------------
const BLACK: RGB = [20, 18, 24];
function pop(doc: Doc, set: StrokeSettings): Stroke {
  const id = set.brush, W = set.size, R = W / 2, rnd = new Rand(set.seed), P = clamp(Math.round(W / 9), 8, 26);
  if (id === 'po-dots' || id === 'po-lines') return new Follow(Math.max(2, W * 0.09), 8, (p) => {
    const c = colorOf(set, p.x, p.y), S = Math.SQRT1_2, big = P * (0.2 + 0.42 * set.flow) * (0.72 + 0.4 * p.p);
    once(doc, p.x - R, p.y - R, p.x + R, p.y + R, (x, y, o) => {
      const u = ((x + y) * S) / P, v = ((x - y) * S) / P;
      tint(o, c);
      if (id === 'po-lines') { const d = Math.hypot(x - p.x, y - p.y) / R; return d >= 1 ? 0 : clamp(big * 0.72 * smooth(1, 0.6, d) - Math.abs(v - Math.floor(v) - 0.5) * P + 0.5); }
      // The dots sit on one screen for the whole page, so strokes always line up.
      const iu = Math.floor(u) + 0.5, iv = Math.floor(v) + 0.5, gx = ((iu + iv) * S) * P, gy = ((iu - iv) * S) * P, far = Math.hypot(gx - p.x, gy - p.y) / R;
      return far >= 1 ? 0 : clamp(big * (0.35 + 0.65 * smooth(1, 0.45, far)) - Math.hypot(u - iu, v - iv) * P + 0.5);
    });
  });
  if (id === 'po-burst') {
    // Speed lines from a centre, for the moment something happens.
    const n = Math.round(clamp(26 + set.flow * 50, 20, 80)), lines = Array.from({ length: n }, (_, i) => ({ a: ((i + rnd.range(0.1, 0.9)) / n) * 6.2832, from: rnd.range(0.95, 1.5), w: rnd.range(0.25, 0.9) * (3.1 / n) }));
    let c0: { x: number; y: number } | null = null, out = 0;
    const slot = (a: number) => Math.floor((((a / 6.2832) % 1) + 1) % 1 * n) % n;
    const grow = (to: number) => {
      if (!c0 || to <= out) return;
      const { x: cx, y: cy } = c0, from = Math.max(0, out - 2), c = set.color;
      out = to;
      once(doc, cx - to, cy - to, cx + to, cy + to, (x, y, o) => {
        const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy);
        if (d > to || d < from) return 0;
        const a = Math.atan2(dy, dx), l = lines[slot(a)]!, w = l.w * smooth(W * 0.8 * l.from, W * 0.8 * l.from + W * 1.5, d);
        let da = Math.abs(((a - l.a) % 6.2832 + 9.4248) % 6.2832 - 3.1416);
        tint(o, set.pick ? set.pick(x, y) : c);
        da *= d;
        return w * d < 0.3 ? 0 : clamp(w * d - da + 0.5) * clamp(to - d);
      });
    };
    return { add: (p) => { if (!c0) c0 = p; else grow(Math.hypot(p.x - c0.x, p.y - c0.y)); }, end: () => grow(Math.max(out, W * 3)) };
  }
  // A coloured line that brings its own black outline and shine.
  const rim = Math.max(2.4, W * 0.11), pts: Spot[] = [];
  let prev: Spot | null = null;
  return new Follow(Math.max(1.5, W * 0.07), 8, (p) => {
    const c = colorOf(set, p.x, p.y), now = { x: p.x, y: p.y, r: R * (0.55 + 0.5 * p.p * set.flow + 0.1 * (1 - set.flow)) }, a = prev ?? now, vx = now.x - a.x, vy = now.y - a.y, L = vx * vx + vy * vy || 1e-6, m = Math.max(a.r, now.r) + rim + 1.5;
    const box = doc.touch(Math.min(a.x, now.x) - m, Math.min(a.y, now.y) - m, Math.max(a.x, now.x) + m, Math.max(a.y, now.y) + m);
    prev = now; pts.push(now);
    if (!box) return;
    const { mask, w } = doc, px = doc.layer.px, put = (q: number, col: RGB, k: number) => { const A = px[q + 3]! / 255, na = k + A * (1 - k), f = na > 0 ? k / na : 0; for (let i = 0; i < 3; i++) px[q + i] = px[q + i]! + (col[i]! - px[q + i]!) * f + 0.5; px[q + 3] = na * 255 + 0.5; };
    for (let y = box.y0; y < box.y1; y++) for (let x = box.x0; x < box.x1; x++) {
      const X = x + 0.5, Y = y + 0.5, t = clamp(((X - a.x) * vx + (Y - a.y) * vy) / L), q = Math.hypot(X - a.x - vx * t, Y - a.y - vy * t), r = a.r + (now.r - a.r) * t, i = y * w + x, was = mask[i]!, o1 = clamp(r + rim + 0.5 - q), o2 = clamp(r + 0.5 - q);
      // The mask counts the outline up to 1 and the colour inside it from 1 to 2.
      const have = o1 + o2;
      if (have <= was + 0.002) continue;
      mask[i] = have;
      const w1 = Math.min(1, was), w2 = Math.max(0, was - 1);
      if (o1 > w1) put(i * 4, BLACK, w1 >= 1 ? 0 : (o1 - w1) / (1 - w1));
      if (o2 > w2) put(i * 4, c, w2 >= 1 ? 0 : (o2 - w2) / (1 - w2));
    }
  }, () => {
    const at = pts.length - 1;
    if (at < 6 || W < 12) return;
    const from = Math.floor(at * 0.12), to = Math.floor(at * 0.6), gap = Math.floor(at * 0.66), last = Math.floor(at * 0.74);
    doc.clearMask();
    const shine = (a: number, z: number, k: number) => { let was: { x: number; y: number; r: number; p: number } | null = null; for (let i = a; i <= z; i++) { const s = pts[i]!, now = { x: s.x - s.r * 0.36, y: s.y - s.r * 0.42, r: Math.max(0.9, s.r * k * smooth(0, 0.3, Math.min(i - a, z - i) / Math.max(1, z - a) + 0.06)), p: 1 }; capsule(doc, was ?? now, now, WHITE, 'ink', 1); was = now; } };
    shine(from, to, 0.17);
    shine(gap, last, 0.16);
  });
}

export function bright(doc: Doc, set: StrokeSettings): Stroke {
  const k = set.brush.slice(0, 2);
  return k === 'sp' ? spray(doc, set) : k === 'ne' ? neon(doc, set) : pop(doc, set);
}
