/** Mosaic, woodblock print, gold leaf, engraving and embroidery. */
import type { Doc } from './doc';
import { capsule } from './dry';
import { Cells, Follow, type Ink, type Spot, type Stroke, type StrokeSettings, colorOf, cord, lay, once, tint, tone, vary } from './marks';
import type { PathPoint } from './stroke';
import { type RGB, Rand, clamp, hash2, hslToRgb, lerp, rgbToHsl, smooth, tileNoise } from './util';

const mix = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const noise = (x: number, y: number, seed: number) => tileNoise(x + 900, y + 900, 4096, seed);

// Mosaic ---------------------------------------------------------------------
const GROUT: RGB = [196, 188, 174], LEAD: RGB = [38, 38, 44];
/** One tile: a turned square with worn corners and a bevelled edge, bedded in grout. */
function tile(doc: Doc, x: number, y: number, a: number, s: number, c: RGB, rnd: Rand) {
  const co = Math.cos(a), si = Math.sin(a), hw = s * rnd.range(0.4, 0.45), hh = s * rnd.range(0.4, 0.45), m = s * 0.8, bed = s * 0.55, tip = rnd.bell() * 0.5, tilt = rnd.bell() * 0.5, seed = (rnd.next() * 1000) | 0;
  lay(doc, x - m, y - m, x + m, y + m, (X, Y, o) => {
    const u = (X - x) * co + (Y - y) * si, v = -(X - x) * si + (Y - y) * co, wob = (noise(X / 5, Y / 5, seed) - 0.5) * s * 0.07;
    const du = hw - Math.abs(u) + wob, dv = hh - Math.abs(v) + wob, e = Math.min(du, dv, (du + dv) * 0.7 - s * 0.02);
    if (e < -0.5) { tint(o, GROUT, 0.9 + 0.2 * hash2(X | 0, Y | 0, 5)); o.h = 14 + 14 * hash2(X | 0, Y | 0, 6); return clamp(bed + 0.5 - Math.max(Math.abs(u), Math.abs(v))); }
    tint(o, c, 0.95 + 0.1 * noise(X / 6, Y / 6, seed + 1));
    o.h = clamp(96 * smooth(0, s * 0.14, e) + 60 + (u * tip + v * tilt) * (46 / s) * 2, 0, 255);
    return clamp(e + 0.5);
  });
}
/** Broken pieces: every point on the page belongs to the nearest of a scatter of sites. */
function shards(doc: Doc, set: StrokeSettings, kind: 'mo-broken' | 'mo-pebble' | 'mo-glass'): Stroke {
  const W = set.size, g = kind === 'mo-broken' ? clamp(W * 0.24, 14, 64) : kind === 'mo-pebble' ? clamp(W * 0.15, 11, 36) : clamp(W * 0.36, 26, 120), rnd = new Rand(set.seed), cells = new Cells(g);
  const jig = kind === 'mo-pebble' ? 0.92 : 0.8, gap = kind === 'mo-glass' ? Math.max(1.8, g * 0.045) : kind === 'mo-pebble' ? g * 0.05 : Math.max(1, g * 0.045);
  const site = (i: number, j: number): [number, number] => [(i + 0.5 + (hash2(i, j, 11) - 0.5) * jig) * g, (j + 0.5 + (hash2(i, j, 12) - 0.5) * jig) * g];
  const cell = (i: number, j: number) => {
    const [sx, sy] = site(i, j), base = colorOf(set, sx, sy), sides: [number, number, number][] = [];
    for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) if (a || b) { const [qx, qy] = site(i + a, j + b), dx = qx - sx, dy = qy - sy, l = Math.hypot(dx, dy) || 1; sides.push([dx / l, dy / l, l / 2]); }
    const [h, s, l] = rgbToHsl(base), c = mix(base, kind === 'mo-broken' ? tone(base, rnd) : kind === 'mo-glass' ? hslToRgb(h + rnd.bell() * 16, clamp(s * 1.05), clamp(l + rnd.bell() * 0.13, 0.06, 0.92)) : vary(base, rnd, 12, 0.13), set.flow * 1.66), m = g * 1.35, seed = (rnd.next() * 1000) | 0, tx = rnd.bell() * 26, ty = rnd.bell() * 26, k = 5 / g;
    const pale = mix(c, [255, 252, 238], 0.5), deep: RGB = [c[0] * 0.72, c[1] * 0.72, c[2] * 0.76];
    lay(doc, sx - m, sy - m, sx + m, sy + m, (X, Y, o) => {
      const x = X - sx, y = Y - sy;
      let e = Infinity, sum = 0;
      for (const [nx, ny, half] of sides) { const d = half - x * nx - y * ny; if (d < e) e = d; if (kind === 'mo-pebble') sum += Math.exp(-d * k * 1.6); }
      if (e < -0.5) return 0;
      const own = clamp(e + 0.5);
      if (kind === 'mo-glass') {
        const q = e - gap;
        if (q < 0) { tint(o, LEAD, 0.9 + 0.25 * noise(X / 7, Y / 7, 21)); o.h = 60 + 110 * (e / gap); return own; }
        // Light comes through the middle of the pane, with streaks where the glass was drawn.
        const r = Math.hypot(x, y) / g, glow = clamp(0.75 - r * 1.1) + (noise((X + Y * 0.4) / 30, Y / 5, seed) - 0.5) * 0.7, col = glow > 0 ? mix(c, pale, clamp(glow * 0.8)) : mix(c, deep, clamp(-glow * 1.5));
        const k2 = clamp(q + 0.3);
        tint(o, mix(LEAD, col, k2)); o.h = 40 * (1 - k2) + 8 * noise(X / 9, Y / 9, seed + 2);
        return own;
      }
      const q = kind === 'mo-pebble' ? -Math.log(sum) / (k * 1.6) - gap - g * 0.03 : e - gap - (noise(X / 4, Y / 4, seed) - 0.5) * 1.6;
      if (q < 0) { tint(o, GROUT, (0.9 + 0.2 * hash2(X | 0, Y | 0, 5)) * (kind === 'mo-pebble' ? 0.72 : 1)); o.h = 10 + 14 * hash2(X | 0, Y | 0, 6); return own; }
      const veins = noise(X / (g * 0.35), Y / (g * 0.12), seed + 3), k2 = clamp(q + 0.2);
      tint(o, mix(GROUT, c, k2), kind === 'mo-pebble' ? 0.86 + 0.3 * veins : 0.96 + 0.08 * veins);
      o.h = kind === 'mo-pebble' ? 24 + 190 * Math.sqrt(clamp(q / (g * 0.42))) : clamp(150 * smooth(0, 3.2, q) + (x * tx + y * ty) / g, 0, 255);
      return own;
    });
  };
  return new Follow(Math.max(3, g * 0.3), 10, (p) => cells.under(p.x, p.y, Math.max(W / 2, g * 0.72), cell));
}
function mosaic(doc: Doc, set: StrokeSettings): Stroke {
  const id = set.brush, W = set.size, rnd = new Rand(set.seed);
  if (id === 'mo-lead') {
    let prev: Spot | null = null;
    const c = mix(set.color, LEAD, 0.8);
    return new Follow(Math.max(1.5, W * 0.12), 6, (p) => { const now = { x: p.x, y: p.y, r: (W / 2) * (0.85 + 0.2 * p.p) * (0.55 + 0.75 * set.flow) }; cord(doc, prev ?? now, now, (d, nx, ny, o) => { tint(o, c, 1 + 0.9 * clamp(-(nx * 0.62 + ny * 0.78) * d)); o.h = 190 * Math.sqrt(1 - d * d * 0.98); }); prev = now; });
  }
  if (id !== 'mo-tile') return shards(doc, set, id as 'mo-broken');
  const n = Math.max(1, Math.round(W / clamp(W * 0.2, 11, 38))), s = W / n;
  return new Follow(s, W * 0.5, (p) => {
    const nx = -Math.sin(p.dir), ny = Math.cos(p.dir);
    for (let i = 0; i < n; i++) { const o = (i + 0.5) * s - W / 2, x = p.x + nx * o, y = p.y + ny * o; tile(doc, x, y, p.dir + rnd.bell() * 0.09, s, mix(colorOf(set, x, y), tone(colorOf(set, x, y), rnd), set.flow * 1.66), rnd); }
  });
}

// Woodblock ------------------------------------------------------------------
/** The grain of the block: long level fibres with rings that wander. 0 is a groove, 1 is high wood. */
function wood(x: number, y: number): number {
  const v = y / 8.5 + noise(x / 260, y / 70, 31) * 7 + noise(x / 90, y / 30, 32) * 1.1, f = v - Math.floor(v);
  return 0.62 * smooth(0, 0.3, f) * smooth(1, 0.72, f) + 0.38 * noise(x / 46, y / 1.7, 33);
}
function block(doc: Doc, set: StrokeSettings): Stroke {
  const id = set.brush, W = set.size, R = W / 2, rnd = new Rand(set.seed);
  if (id === 'wb-foam') {
    // Piled scallops with a printed edge, the way waves break and clouds gather in the old prints.
    const cream: RGB = [250, 246, 234];
    return new Follow(Math.max(4, W * 0.13), W * 0.3, (p) => {
      const off = rnd.bell() * R * 0.75, r = W * rnd.range(0.1, 0.25) * (0.7 + 0.4 * p.p), x = p.x - Math.sin(p.dir) * off, y = p.y + Math.cos(p.dir) * off, rim = clamp(W * 0.017 * (0.5 + set.flow), 1.3, 5), c = colorOf(set, x, y), n = 5 + ((rnd.next() * 4) | 0), a0 = rnd.next() * 6;
      lay(doc, x - r * 1.2, y - r * 1.2, x + r * 1.2, y + r * 1.2, (X, Y, o) => {
        const dx = X - x, dy = Y - y, d = Math.hypot(dx, dy), lobe = r * (0.94 + 0.1 * Math.abs(Math.sin((Math.atan2(dy, dx) + a0) * n * 0.5))), e = lobe - d;
        if (e < -0.5) return 0;
        // A second, thinner line inside, open on one side, gives each curl its turn.
        const curl = Math.abs(d - lobe * 0.56) < rim * 0.42 && Math.sin(Math.atan2(dy, dx) * 1 + a0) > -0.1;
        tint(o, e < rim || curl ? c : cream); o.h = 0;
        return clamp(e + 0.5);
      });
      if (rnd.next() < 0.3) { const q = W * rnd.range(0.012, 0.035), far = R * rnd.range(1, 1.45) * (rnd.next() < 0.5 ? -1 : 1), X0 = p.x - Math.sin(p.dir) * far, Y0 = p.y + Math.cos(p.dir) * far; lay(doc, X0 - q - 2, Y0 - q - 2, X0 + q + 2, Y0 + q + 2, (X, Y, o) => { const d = Math.hypot(X - X0, Y - Y0); tint(o, d > q - 0.8 ? c : cream); return clamp(q + 1 - d); }); }
    });
  }
  if (id === 'wb-waves') {
    const g = clamp(W * 0.2, 15, 54);
    return new Follow(Math.max(3, W * 0.08), 8, (p) => {
      const c = colorOf(set, p.x, p.y);
      once(doc, p.x - R, p.y - R, p.x + R, p.y + R, (x, y, o) => {
        const far = Math.hypot(x - p.x, y - p.y) / R;
        if (far >= 1) return 0;
        // Each row of round scales covers the one behind it; find the front one here.
        for (let j = Math.floor(y / (g / 2)) + 2; ; j--) {
          const cy = j * (g / 2), shift = (j & 1) * g, cx = Math.round((x - shift) / (2 * g)) * 2 * g + shift, d = Math.hypot(x - cx, y - cy);
          if (cy < y - g) return 0;
          if (d > g) continue;
          const ring = (d / g) * 3.6, near = Math.abs(ring - Math.round(ring + 0.4) + 0.4) * (g / 3.6), lw = g * (0.035 + 0.075 * set.flow) * (0.6 + 0.6 * p.p) * smooth(1, 0.72, far);
          tint(o, c);
          return clamp(lw - near + 0.5) * (0.72 + 0.28 * smooth(0.1, 0.35, wood(x, y)));
        }
      });
    });
  }
  let prev: Spot | null = null;
  if (id === 'wb-line') return new Follow(1.4, 6, (p) => {
    const c = colorOf(set, p.x, p.y), now = { x: p.x, y: p.y, r: R * (0.16 + 0.95 * p.p * p.p) * (1 + (noise(p.s / 9, 1, 41) - 0.5) * 0.3) }, a = prev ?? now, vx = now.x - a.x, vy = now.y - a.y, L = vx * vx + vy * vy || 1e-6, m = Math.max(a.r, now.r) + 2;
    once(doc, Math.min(a.x, now.x) - m, Math.min(a.y, now.y) - m, Math.max(a.x, now.x) + m, Math.max(a.y, now.y) + m, (x, y, o) => {
      const t = clamp(((x - a.x) * vx + (y - a.y) * vy) / L), q = Math.hypot(x - a.x - vx * t, y - a.y - vy * t);
      tint(o, c);
      return clamp(a.r + (now.r - a.r) * t + 0.5 - q + (noise(x / 2.4, y / 2.4, 42) - 0.5) * 1.3) * (wood(x, y) < 0.13 + 0.3 * (1 - set.flow) ? 0.25 : 1);
    });
    prev = now;
  });
  const fade = id === 'wb-fade';
  return new Follow(Math.max(1.5, W * (fade ? 0.012 : 0.06)), W * 0.5, (p) => {
    const c = colorOf(set, p.x, p.y), nx = -Math.sin(p.dir), ny = Math.cos(p.dir), thin = p.s === 0 ? W * 0.5 : Math.max(2.5, W * 0.03), r = R * 1.1, rx = fade ? R * Math.abs(nx) + thin * Math.abs(ny) + 1 : r, ry = fade ? R * Math.abs(ny) + thin * Math.abs(nx) + 1 : r;
    once(doc, p.x - rx, p.y - ry, p.x + rx, p.y + ry, (x, y, o) => {
      const dx = x - p.x, dy = y - p.y, w = wood(x, y);
      let k: number;
      if (fade) {
        // Colour wiped across the block: full at one side of the hand, gone at the other.
        const u = dx * nx + dy * ny, v = Math.abs(dx * ny - dy * nx);
        if (v > thin || u > R || u < -R - 0.5) return 0;
        const t = (u + R) / W;
        k = clamp(R + u + 0.5) * Math.pow(1 - smooth(0.02, 1, t), 1.15) * (0.4 + 0.62 * set.flow);
      } else k = clamp(R + 0.5 - Math.hypot(dx, dy) + (noise(x / 7, y / 7, 43) - 0.5) * 2.4) * (0.42 + 0.57 * set.flow);
      if (k <= 0) return 0;
      const v = 0.94 + 0.12 * w;
      tint(o, c, v); o.h = 0;
      return k * lerp(fade ? 0.55 : 0.4 + 0.3 * set.flow, 1, smooth(0.08, 0.34, w)) * (0.94 + 0.06 * hash2(x | 0, y | 0, 44));
    });
  });
}

// Gold leaf ------------------------------------------------------------------
/** Sharp folds with soft sides, in lines that wander. */
const fold = (x: number, y: number, seed: number) => Math.pow(1 - Math.min(1, Math.abs(noise(x, y, seed) * 2 - 1) * 2.2), 2.5);
/** The same metal in shadow, in plain light and catching the light. */
function metal(o: Ink, c: RGB, v: number) {
  const t = clamp(v);
  if (t < 0.5) tint(o, c, 0.4 + 1.2 * t);
  else { const k = smooth(0.5, 1, t) * 0.82; o.r = lerp(c[0], 255, k); o.g = lerp(c[1], 250, k); o.b = lerp(c[2], 222, k); }
}
const round = (c: RGB, shine = 0.6) => (d: number, nx: number, ny: number, o: Ink) => { metal(o, c, 0.5 - (nx * 0.62 + ny * 0.78) * d * (0.25 + 0.5 * shine) + 0.12 * (1 - d)); o.h = 210 * Math.sqrt(1 - d * d * 0.98); };
function gold(doc: Doc, set: StrokeSettings): Stroke {
  const id = set.brush, W = set.size, R = W / 2, rnd = new Rand(set.seed);
  if (id === 'go-leaf') {
    const g = clamp(W * 0.62, 46, 150), co = Math.cos(0.12), si = Math.sin(0.12), bole: RGB = [138, 62, 38];
    return new Follow(Math.max(3, W * 0.09), 10, (p) => {
      const c = colorOf(set, p.x, p.y);
      once(doc, p.x - R * 1.15, p.y - R * 1.15, p.x + R * 1.15, p.y + R * 1.15, (x, y, o) => {
        const d = Math.hypot(x - p.x, y - p.y) / R;
        if (d > 1.15) return 0;
        const torn = d + (noise(x / 17, y / 17, 51) - 0.5) * 0.34 + (noise(x / 4, y / 4, 52) - 0.5) * 0.12;
        if (torn > 0.95) return 0;
        // Sheets laid side by side, each lying a little differently, creased all over.
        const u = (x * co + y * si) / g, v = (-x * si + y * co) / g, iu = Math.floor(u), iv = Math.floor(v), sheet = hash2(iu, iv, 53), seam = Math.min(u - iu, v - iv) * g;
        const bend = noise(x / 30, y / 30, 60) * 26, f1 = fold((x * 0.8 + y * 0.6 + bend) / 34 + sheet * 9, (y * 0.8 - x * 0.6) / 110, 54), f2 = fold((x * 0.5 - y * 0.87 + bend) / 21, (y * 0.5 + x * 0.87) / 80 + sheet * 7, 55), fine = noise(x / 2.2, y / 2.2, 64), crease = Math.max(f1, f2 * 0.75);
        const lost = noise(x / 13, y / 13, 56) * 0.6 + noise(x / 3, y / 3, 57) * 0.4;
        if (lost > 0.70 + 0.22 * set.flow || (seam < 1.1 && noise(x / 8, y / 8, 58) > 0.62)) { tint(o, bole, 0.9 + 0.2 * f2); o.h = 6; return 0.86; }
        metal(o, c, 0.34 + 0.2 * sheet + 0.42 * (noise(x / 60, y / 60, 59) - 0.5) + 0.34 * crease + 0.09 * (fine - 0.5) + (seam < 3.2 ? 0.14 : 0));
        o.h = 26 + 44 * crease + 7 * fine + (seam < 3.2 ? 16 : 0);
        return 0.97;
      });
    });
  }
  if (id === 'go-dust') return new Follow(Math.max(3, W * 0.08), 10, (p) => {
    const n = (p.s === 0 ? 5 : 1) * (4 + 34 * set.flow * (0.5 + 0.7 * p.p));
    for (let i = 0; i < n; i++) {
      const a = rnd.next() * 6.283, d = Math.pow(rnd.next(), 0.72) * R, x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d, r = rnd.range(0.7, 1.4) + W * 0.011 * Math.pow(rnd.next(), 4), v = rnd.next(), c = colorOf(set, x, y), t = rnd.next() * 1.05, ct = Math.cos(t), st = Math.sin(t);
      lay(doc, x - r * 1.5, y - r * 1.5, x + r * 1.5, y + r * 1.5, (X, Y, o) => { const u = Math.abs((X - x) * ct + (Y - y) * st), w = Math.abs(-(X - x) * st + (Y - y) * ct); metal(o, c, v * v * 1.15 + 0.08); o.h = 26; return clamp(r + 0.5 - Math.max(u * 0.866 + w * 0.5, w)); });
    }
  });
  if (id === 'go-ornament') {
    const g = clamp(W * 0.24, 20, 72), cells = new Cells(g);
    return new Follow(Math.max(4, g * 0.3), 10, (p) => cells.under(p.x, p.y, Math.max(R, g * 0.72), (i, j) => ornament(doc, (i + 0.5) * g, (j + 0.5) * g, g, colorOf(set, (i + 0.5) * g, (j + 0.5) * g), rnd, set.flow)));
  }
  let prev: Spot | null = null;
  if (id === 'go-line') return new Follow(Math.max(1.4, W * 0.1), 6, (p) => { const now = { x: p.x, y: p.y, r: R * (0.4 + 0.65 * p.p) }; cord(doc, prev ?? now, now, round(colorOf(set, p.x, p.y), set.flow)); prev = now; });
  // Curling tendrils that grow off a stem, first to one side and then the other.
  const thick = Math.max(1.8, W * 0.042) * (0.6 + 0.6 * set.flow);
  let side = rnd.next() < 0.5 ? 1 : -1, next = W * 0.5;
  const curl = (x: number, y: number, dir: number, s: number, size: number) => {
    const n = 64, turns = rnd.range(1.7, 2.5), a0 = dir - (s * Math.PI) / 2, cx = x - Math.cos(a0) * size, cy = y - Math.sin(a0) * size, look = round(colorOf(set, cx, cy));
    let was: Spot = { x, y, r: thick };
    for (let i = 1; i <= n; i++) { const t = i / n, a = a0 + s * t * turns * 6.283, q = size * (1 - Math.pow(t, 0.8) * 0.9), now = { x: cx + Math.cos(a) * q, y: cy + Math.sin(a) * q, r: thick * (1 - 0.4 * t) }; cord(doc, was, now, look); was = now; }
    const eye = { x: was.x, y: was.y, r: thick * 1.35 };
    cord(doc, eye, eye, look);
  };
  return new Follow(Math.max(1.5, thick * 0.5), W * 0.35, (p) => {
    if (p.s === 0) { curl(p.x + W * 0.25, p.y, -Math.PI / 2, -1, R * 0.7); return; }
    const now = { x: p.x, y: p.y, r: thick * (0.9 + 0.5 * p.p) };
    cord(doc, prev ?? now, now, round(colorOf(set, p.x, p.y)));
    prev = now;
    if (p.s < next) return;
    curl(p.x, p.y, p.dir, side, R * rnd.range(0.34, 0.5));
    side = -side; next = p.s + W * rnd.range(0.42, 0.62);
  });
}
/** One square of a golden robe: eyes, rounds, checks, bars and triangles. */
function ornament(doc: Doc, x: number, y: number, g: number, c: RGB, rnd: Rand, variety: number) {
  const kind = rnd.next() > 0.25 + 1.1 * variety ? 6 : (rnd.next() * 7) | 0, turn = rnd.next() < 0.5, dark: RGB = [34, 28, 30], pale: RGB = [246, 240, 222], [h, s, l] = rgbToHsl(c), silver: RGB = [196, 200, 204];
  const accent = [dark, pale, silver, hslToRgb(h - 32, clamp(s + 0.1), 0.38), hslToRgb(h + 165, 0.42, 0.36), hslToRgb(h, s, clamp(l * 0.55))][(rnd.next() * 6) | 0]!, light = rnd.range(0.32, 0.66), r = g / 2;
  lay(doc, x - r, y - r, x + r, y + r, (X, Y, o) => {
    let u = (X - x) / r, v = (Y - y) / r;
    const edge = 1 - Math.max(Math.abs(u), Math.abs(v));
    if (turn) [u, v] = [v, u];
    const d = Math.hypot(u, v), sheen = light + 0.3 * (noise(X / 8, Y / 8, 61) - 0.5) - (u + v) * 0.1;
    let mark: RGB | null = null, lift = 40;
    if (edge < 0.05) { tint(o, dark); o.h = 8; return 1; }
    if (kind === 0) { const eye = Math.abs(v) - 0.62 * (1 - u * u * 1.15); if (eye < 0) mark = Math.hypot(u, v) < 0.24 ? dark : Math.hypot(u, v) < 0.42 ? pale : accent; }
    else if (kind === 1) { if (d < 0.8) mark = d < 0.26 ? pale : d < 0.4 ? dark : d < 0.62 ? null : accent; lift = 90; }
    else if (kind === 2) { if (((Math.floor((u + 1) * 2) + Math.floor((v + 1) * 2)) & 1) === 0) mark = accent; }
    else if (kind === 3) { if (Math.abs(u) < 0.34) mark = Math.abs(u) < 0.12 && Math.abs(v) < 0.7 ? pale : dark; }
    else if (kind === 4) { if (v > -0.8 && Math.abs(u) < (v + 0.8) * 0.5) mark = accent; }
    else if (kind === 5) { const a = Math.atan2(v, u) / 6.2832, q = d * 3 - a; if (d < 0.86 && q - Math.floor(q) < 0.42) mark = dark; lift = 80; }
    if (mark) { tint(o, mark, 0.95 + 0.1 * noise(X / 5, Y / 5, 62)); o.h = mark === dark ? 20 : 60; } else { metal(o, c, sheen); o.h = lift + 40 * noise(X / 6, Y / 6, 63); }
    return 1;
  });
}

// Engraving ------------------------------------------------------------------
function engrave(doc: Doc, set: StrokeSettings): Stroke {
  const id = set.brush, W = set.size, R = W / 2;
  if (id === 'en-dots') {
    const g = clamp(W * 0.04, 3.6, 7), cells = new Set<number>();
    return new Follow(Math.max(2, W * 0.08), 8, (p) => {
      const c = colorOf(set, p.x, p.y);
      for (let j = Math.floor((p.y - R) / g); j <= (p.y + R) / g; j++) for (let i = Math.floor((p.x - R) / g); i <= (p.x + R) / g; i++) {
        const key = (j + 4000) * 10000 + i;
        if (cells.has(key)) continue;
        const x = (i + 0.5 + (hash2(i, j, 71) - 0.5) * 0.9) * g, y = (j + 0.5 + (hash2(i, j, 72) - 0.5) * 0.9) * g, d = Math.hypot(x - p.x, y - p.y) / R, much = Math.min(1, set.flow * (0.5 + 1.1 * p.p) * smooth(1, 0.1, d));
        if (hash2(i, j, 73) > much) continue;
        cells.add(key);
        const r = g * (0.13 + 0.2 * much) + 0.35;
        lay(doc, x - r - 1, y - r - 1, x + r + 1, y + r + 1, (X, Y, o) => { tint(o, c); return clamp(r + 0.5 - Math.hypot(X - x, Y - y)); });
      }
    });
  }
  const P = clamp(W * 0.062, 5, 12);
  if (id === 'en-round') {
    // Lines across the hand that bow and swell, so a stroke turns into a rounded form.
    return new Follow(P, W * 0.6, (p) => {
      const c = colorOf(set, p.x, p.y), tx = Math.cos(p.dir), ty = Math.sin(p.dir), n = Math.max(8, Math.ceil(W / 7));
      let was: { x: number; y: number; r: number; p: number } | null = null;
      for (let i = 0; i <= n; i++) {
        const v = (i / n) * 2 - 1, bow = (1 - v * v) * W * 0.13, x = p.x - ty * v * R + tx * bow, y = p.y + tx * v * R + ty * bow, r = Math.max(0.35, P * (0.05 + 0.5 * set.flow * (0.4 + 0.6 * p.p) * smooth(-0.75, 0.9, v) * smooth(1.04, 0.9, v)));
        const now = { x, y, r, p: 1 };
        if (was) capsule(doc, was, now, c, 'ink', 1);
        was = now;
      }
    });
  }
  const cross = id === 'en-cross';
  return new Follow(Math.max(2, W * 0.08), 8, (p) => {
    const c = colorOf(set, p.x, p.y), press = set.flow * (0.3 + 0.8 * p.p);
    const ruled = (x: number, y: number, a: number, w: number, seed: number) => { const v = (-x * Math.sin(a) + y * Math.cos(a)) / P + (noise(x / 60, y / 60, seed) - 0.5) * 0.7, f = Math.abs(v - Math.floor(v) - 0.5) * P; return clamp(w - f + 0.5); };
    once(doc, p.x - R, p.y - R, p.x + R, p.y + R, (x, y, o) => {
      const d = Math.hypot(x - p.x, y - p.y) / R;
      if (d >= 1) return 0;
      const deep = press * smooth(1, 0.25, d + (noise(x / 11, y / 11, 74) - 0.5) * 0.25);
      tint(o, c);
      if (deep < 0.05) return 0;
      let k = ruled(x, y, -0.72, 0.35 + P * 0.27 * deep, 75);
      if (cross) { if (deep > 0.16) k = Math.max(k, ruled(x, y, 0.42, 0.2 + P * 0.27 * (deep - 0.1), 76)); if (deep > 0.62) k = Math.max(k, ruled(x, y, 1.5, P * 0.5 * (deep - 0.6), 77)); }
      return k;
    });
  });
}

// Embroidery -----------------------------------------------------------------
/** One stitch: twisted thread that dips into the cloth at both ends and shines where it bends over. */
function stitch(doc: Doc, x0: number, y0: number, x1: number, y1: number, hw: number, c: RGB, lift = 170) {
  const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len, m = hw + 2.5;
  lay(doc, Math.min(x0, x1) - m, Math.min(y0, y1) - m, Math.max(x0, x1) + m, Math.max(y0, y1) + m, (X, Y, o) => {
    const s = (X - x0) * ux + (Y - y0) * uy, q = -(X - x0) * uy + (Y - y0) * ux, over = Math.max(0, -s, s - len), d = Math.hypot(q, over) / hw;
    if (d * hw > hw + 1.6) return 0;
    if (d > 1 + 0.5 / hw) { o.r = 20; o.g = 16; o.b = 20; return 0.2 * (1 - (d * hw - hw) / 1.7); }
    const t = clamp(s / len), arch = Math.sin(Math.PI * t), twist = Math.sin((s / hw) * 1.5 + (q / hw) * 1.9), dip = smooth(0, hw * 2.2, Math.min(s, len - s) + hw * 0.5);
    tint(o, c, (0.62 + 0.38 * dip) * (0.93 + 0.16 * arch) + 0.085 * twist * (hw > 1.6 ? 1 : 0.5) + 0.1 * (1 - d * d));
    o.h = lift * Math.sqrt(Math.max(0, 1 - d * d * 0.96)) * (0.45 + 0.55 * arch) + 10 + 9 * twist;
    return clamp(hw + 0.5 - d * hw);
  });
}
function sew(doc: Doc, set: StrokeSettings): Stroke {
  const id = set.brush, W = set.size, R = W / 2, rnd = new Rand(set.seed);
  if (id === 'em-cross') {
    const g = clamp(W * 0.17, 12, 30), cells = new Cells(g), hw = g * (0.1 + 0.09 * set.flow);
    return new Follow(Math.max(3, g * 0.4), 8, (p) => cells.under(p.x, p.y, Math.max(R, g * 0.72), (i, j) => {
      const x = (i + 0.5) * g, y = (j + 0.5) * g, r = g * 0.4, c = vary(colorOf(set, x, y), rnd, 3, 0.035, 0.03);
      stitch(doc, x - r, y + r, x + r, y - r, hw, c, 120); stitch(doc, x - r, y - r, x + r, y + r, hw, c, 190);
    }));
  }
  if (id === 'em-satin') {
    const hw = clamp(W * 0.03, 1.5, 3.2);
    return new Follow(hw * (2 - 0.7 * set.flow), W * 0.55, (p) => {
      const wide = R * (0.4 + 0.65 * p.p), a = p.dir + Math.PI / 2 + 0.22, x = Math.cos(a) * wide, y = Math.sin(a) * wide, j = rnd.bell() * hw * 0.6;
      stitch(doc, p.x - x + j, p.y - y, p.x + x + j, p.y + y, hw, vary(colorOf(set, p.x, p.y), rnd, 3, 0.03, 0.03), 150);
    });
  }
  if (id === 'em-fill') {
    // Long and short stitches side by side, following the hand.
    const hw = clamp(W * 0.02, 1.4, 2.6), n = Math.max(2, Math.round(W / (hw * (2.5 - 0.9 * set.flow)))), rows = Array.from({ length: n }, (_, i) => ({ o: ((i + 0.5) / n - 0.5) * W, from: null as { x: number; y: number; s: number } | null, len: 0 }));
    const span = () => hw * rnd.range(8, 19);
    const go = (p: PathPoint, all: boolean) => {
      const nx = -Math.sin(p.dir), ny = Math.cos(p.dir);
      for (const r of rows) {
        const x = p.x + nx * (r.o + rnd.bell() * hw * 0.4), y = p.y + ny * (r.o + rnd.bell() * hw * 0.4);
        if (!r.from) { r.from = { x, y, s: p.s }; r.len = span() * rnd.next(); continue; }
        if (p.s - r.from.s < r.len && !all) continue;
        if (Math.hypot(x - r.from.x, y - r.from.y) > hw * 2) stitch(doc, r.from.x, r.from.y, x, y, hw, vary(colorOf(set, x, y), rnd, 5, 0.05, 0.05), 130);
        r.from = { x, y, s: p.s }; r.len = span();
      }
    };
    let last: PathPoint | null = null;
    return new Follow(Math.max(3, hw * 2.4), W * 0.5, (p) => { if (p.s === 0) { for (const r of rows) { const l = hw * rnd.range(5, 9); if (Math.abs(r.o) < R * 0.6) stitch(doc, p.x - l, p.y + r.o, p.x + l, p.y + r.o, hw, vary(colorOf(set, p.x, p.y), rnd, 5, 0.05, 0.05), 130); } return; } go(p, false); last = p; }, () => { if (last) go({ ...last, s: last.s + 1e-3 }, true); });
  }
  if (id === 'em-chain') {
    const size = W * 0.95, hw = Math.max(1.5, W * 0.1) * (0.75 + 0.35 * set.flow);
    return new Follow(size * 0.66, size * 0.5, (p) => {
      const c = vary(colorOf(set, p.x, p.y), rnd, 3, 0.03, 0.03), co = Math.cos(p.dir), si = Math.sin(p.dir), at = (u: number, v: number): [number, number] => [p.x + co * u - si * v, p.y + si * u + co * v], w = W * 0.27;
      for (const s of [-1, 1]) { const a = at(-size * 0.52, 0), b = at(-size * 0.12, s * w), d = at(size * 0.26, s * w * 0.8), e = at(size * 0.42, 0); stitch(doc, ...a, ...b, hw, c, 150); stitch(doc, ...d, ...e, hw, c, 150); stitch(doc, ...b, ...d, hw, c, 170); }
    });
  }
  // Running stitch: a dash, a gap, a dash.
  const hw = Math.max(1.5, W * 0.15) * (0.8 + 0.4 * set.flow), len = W * 1.15, gap = W * 0.5;
  let from: { x: number; y: number; s: number } | null = null;
  return new Follow(2, W * 0.4, (p) => {
    if (p.s === 0) { stitch(doc, p.x - len / 2, p.y, p.x + len / 2, p.y, hw, set.color); return; }
    if (!from) { from = { x: p.x, y: p.y, s: p.s }; return; }
    if (p.s < from.s) return;
    if (p.s - from.s < len) { if (p.s - from.s < 3) from = { x: p.x, y: p.y, s: from.s }; return; }
    stitch(doc, from.x, from.y, p.x, p.y, hw, colorOf(set, p.x, p.y));
    from = { x: p.x, y: p.y, s: p.s + gap };
  });
}

export function craft(doc: Doc, set: StrokeSettings): Stroke {
  switch (set.brush.slice(0, 2)) {
    case 'mo': return mosaic(doc, set);
    case 'wb': return block(doc, set);
    case 'go': return gold(doc, set);
    case 'en': return engrave(doc, set);
    default: return sew(doc, set);
  }
}
