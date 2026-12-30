/** Tools that work on what is already painted, and the ways one hand can draw in several places. */
import type { Doc } from './doc';
import { over } from './doc';
import type { Stroke, StrokeSettings } from './marks';
import type { Sample } from './stroke';
import { type RGB, clamp } from './util';

// Symmetry -------------------------------------------------------------------
export type Symmetry = 'off' | 'mirror' | 'quarters' | 'wheel' | 'kaleido';
export const SYMMETRIES: readonly { id: Symmetry; name: string; /** How many times it turns about the middle, and whether each turn is mirrored. */ turns: number; mirror: boolean }[] = [
  { id: 'off', name: 'Off', turns: 1, mirror: false }, { id: 'mirror', name: 'Mirror', turns: 1, mirror: true }, { id: 'quarters', name: 'Four', turns: 2, mirror: true },
  { id: 'wheel', name: 'Pinwheel', turns: 6, mirror: false }, { id: 'kaleido', name: 'Kaleido', turns: 6, mirror: true },
];
export interface Copy { at: (p: Sample) => Sample; flip: boolean }
/** The places a stroke is drawn at once. The first is always the hand itself. */
export function copies(id: Symmetry, w: number, h: number): Copy[] {
  const s = SYMMETRIES.find((x) => x.id === id) ?? SYMMETRIES[0]!, out: Copy[] = [], cx = w / 2, cy = h / 2;
  for (let i = 0; i < s.turns; i++) for (const flip of s.mirror ? [false, true] : [false]) {
    const a = (i / s.turns) * Math.PI * 2, c = Math.cos(a), n = Math.sin(a);
    if (!i && !flip) { out.push({ flip, at: (p) => p }); continue; }
    out.push({ flip, at: (p) => { const x = flip ? cx - p.x : p.x - cx, y = p.y - cy; return { ...p, x: cx + x * c - y * n, y: cy + x * n + y * c, lean: (flip ? Math.PI - p.lean : p.lean) + a }; } });
  }
  return out;
}

// Fill -----------------------------------------------------------------------
/** Spreads every marked pixel (1) sideways and up and down by r. */
function widen(m: Uint8Array, w: number, h: number, r: number) {
  for (let pass = 0; pass < 2; pass++) {
    const along = pass ? h : w, lines = pass ? w : h, step = pass ? w : 1, line = new Uint8Array(along);
    for (let l = 0; l < lines; l++) {
      const from = pass ? l : l * w;
      let last = -1e9;
      line.fill(0);
      for (let i = 0; i < along; i++) { if (m[from + i * step]) last = i; if (i - last <= r) line[i] = 1; }
      last = 1e9;
      for (let i = along - 1; i >= 0; i--) { if (m[from + i * step]) last = i; if (last - i <= r) line[i] = 1; }
      for (let i = 0; i < along; i++) m[from + i * step] = line[i]!;
    }
  }
}
/** Everything that can be reached from a point without crossing a wall. */
function pour(shut: Uint8Array, w: number, h: number, start: number): Uint8Array {
  const area = new Uint8Array(w * h), stack = [start];
  while (stack.length) {
    let i = stack.pop()!;
    if (area[i] || shut[i]) continue;
    const row = Math.floor(i / w) * w;
    while (i > row && !shut[i - 1] && !area[i - 1]) i--;
    let up = false, down = false;
    for (; i < row + w && !shut[i] && !area[i]; i++) {
      area[i] = 1;
      const u = i >= w && !shut[i - w] && !area[i - w], d = i + w < area.length && !shut[i + w] && !area[i + w];
      if (u && !up) stack.push(i - w);
      if (d && !down) stack.push(i + w);
      up = u; down = d;
    }
  }
  return area;
}
/** The layer's own paint seen with half-closed eyes: how much there is around each pixel, and its mean colour. */
function soften(px: ArrayLike<number>, w: number, h: number, r: number): Float32Array {
  const a = new Float32Array(w * h * 4), b = new Float32Array(w * h * 4), wide = 2 * r + 1;
  for (let q = 0; q < a.length; q += 4) { const k = px[q + 3]! / 255; a[q] = px[q]! * k; a[q + 1] = px[q + 1]! * k; a[q + 2] = px[q + 2]! * k; a[q + 3] = k; }
  for (let pass = 0; pass < 2; pass++) {
    const from = pass ? b : a, to = pass ? a : b, along = pass ? h : w, lines = pass ? w : h, step = (pass ? w : 1) * 4;
    for (let l = 0; l < lines; l++) for (let c = 0; c < 4; c++) {
      const o = (pass ? l : l * w) * 4 + c;
      let sum = 0;
      for (let i = 0; i < Math.min(r, along); i++) sum += from[o + i * step]!;
      for (let i = 0; i < along; i++) {
        if (i + r < along) sum += from[o + (i + r) * step]!;
        if (i > r) sum -= from[o + (i - r - 1) * step]!;
        to[o + i * step] = sum / wide;
      }
    }
  }
  return a;
}
/** How far one colour is from another. Light and dark count for less than hue, as marks in one colour vary most in that. */
const apart = (r: number, g: number, b: number) => { const l = (r + g + b) / 3; return Math.abs(l) * 1.4 + Math.abs(r - l) + Math.abs(g - l) + Math.abs(b - l); };
/** Whether an area is one clean piece, and not the scraps that pouring finds between threads or bristle marks. */
function clean(area: Uint8Array, w: number): boolean {
  let all = 0, deep = 0;
  for (let i = 0; i < area.length; i++) if (area[i]) { all++; if (area[i - 2] && area[i + 2] && area[i - 2 * w] && area[i + 2 * w]) deep++; }
  return deep > all * 0.75;
}
const EYE = 12;
/** A tap on threads, tiles, washes or brush marks dyes the whole shape they make, and keeps its light and dark. */
function dye(doc: Doc, X: number, Y: number, color: RGB, far: number): boolean {
  const { w, h } = doc, own = doc.layer.px, start = Y * w + X, S = start * 4, shut = new Uint8Array(w * h);
  let all = 0, amount = 0;
  for (let y = Math.max(0, Y - 8); y <= Math.min(h - 1, Y + 8); y++) for (let x = Math.max(0, X - 8); x <= Math.min(w - 1, X + 8); x++) { all++; amount += own[(y * w + x) * 4 + 3]! / 255; }
  if (amount < all * 0.2) return false;
  let mean: RGB = [own[S]!, own[S + 1]!, own[S + 2]!];
  for (let i = 0, q = 0; i < shut.length; i++, q += 4) shut[i] = own[q + 3]! <= own[S + 3]! * 0.3 || apart(own[q]! - mean[0], own[q + 1]! - mean[1], own[q + 2]! - mean[2]) > far * 1.4 ? 1 : 0;
  let core = pour(shut, w, h, start), rim = 4;
  if (!clean(core, w)) {
    const soft = soften(own, w, h, EYE), here = soft[S + 3]!;
    mean = [soft[S]! / here, soft[S + 1]! / here, soft[S + 2]! / here];
    for (let i = 0, q = 0; i < shut.length; i++, q += 4) { const k = soft[q + 3]!; shut[i] = k < here * 0.5 || apart(soft[q]! / k - mean[0], soft[q + 1]! / k - mean[1], soft[q + 2]! / k - mean[2]) > far * 1.8 ? 1 : 0; }
    core = pour(shut, w, h, start); rim = EYE;
  }
  // The rim goes by hue: a thread in shadow is still the same thread, and a dark line beside it is not.
  const area = core.slice(), whole = Math.max(1, mean[0] + mean[1] + mean[2]);
  widen(area, w, h, rim);
  for (let i = 0, q = 0; i < area.length; i++, q += 4) if (area[i] && !core[i]) {
    const sum = Math.max(1, own[q]! + own[q + 1]! + own[q + 2]!);
    if (sum < whole * 0.35 || Math.abs(own[q]! / sum - mean[0] / whole) + Math.abs(own[q + 1]! / sum - mean[1] / whole) + Math.abs(own[q + 2]! / sum - mean[2] / whole) > 0.3) area[i] = 0;
  }
  let x0 = w, y0 = h, x1 = -1, y1 = 0;
  for (let j = 0, i = 0; j < h; j++) for (let k = 0; k < w; k++, i++) if (area[i]) { if (k < x0) x0 = k; if (k > x1) x1 = k; if (j < y0) y0 = j; y1 = j; }
  if (!doc.touch(x0, y0, x1 + 1, y1 + 1)) return false;
  const px = doc.layer.px, lum = (r: number, g: number, b: number) => 0.3 * r + 0.59 * g + 0.11 * b, mid = lum(...mean);
  for (let j = y0; j <= y1; j++) for (let k = x0; k <= x1; k++) {
    const i = j * w + k, q = i * 4;
    if (!area[i] || !px[q + 3]) continue;
    const lift = lum(px[q]!, px[q + 1]!, px[q + 2]!) - mid;
    for (let c = 0; c < 3; c++) px[q + c] = clamp(color[c]! + lift + 0.3 * (px[q + c]! - mean[c]! - lift), 0, 255);
  }
  return true;
}
/** Pours colour into the area around a point, as far as the colour you see stays the same. */
export function fill(doc: Doc, x: number, y: number, color: RGB, reach: number, gap: number): boolean {
  const { w, h } = doc, X = Math.floor(x), Y = Math.floor(y);
  if (X < 0 || Y < 0 || X >= w || Y >= h) return false;
  const seen = new Uint8ClampedArray(w * h * 4), light = doc.relief, start = Y * w + X;
  doc.relief = 0;
  doc.render({ x0: 0, y0: 0, x1: w, y1: h }, seen);
  doc.relief = light;
  const [r, g, b] = [seen[start * 4]!, seen[start * 4 + 1]!, seen[start * 4 + 2]!], far = 12 + 330 * reach * reach, wall = new Uint8Array(w * h);
  for (let i = 0, q = 0; i < wall.length; i++, q += 4) wall[i] = Math.abs(seen[q]! - r) + Math.abs(seen[q + 1]! - g) + Math.abs(seen[q + 2]! - b) > far ? 1 : 0;
  // Thicker walls close small gaps in a line. What they covered is given back afterwards.
  let thick = Math.round(gap), shut = wall;
  if (thick > 0) { shut = wall.slice(); widen(shut, w, h, thick); if (shut[start]) { thick = 0; shut = wall; } }
  const area = pour(shut, w, h, start);
  if (thick) { widen(area, w, h, thick); for (let i = 0; i < area.length; i++) if (wall[i]) area[i] = 0; }
  const paint = doc.layer.px[start * 4 + 3]!;
  if (!((paint === 0 || paint > 230) && clean(area, w)) && dye(doc, X, Y, color, far)) return true;
  // One pixel further, underneath what is there, so no pale line is left along an edge.
  const wide = area.slice();
  widen(wide, w, h, 1);
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let j = 0, i = 0; j < h; j++) for (let k = 0; k < w; k++, i++) if (wide[i]) { if (k < x0) x0 = k; if (k > x1) x1 = k; if (j < y0) y0 = j; y1 = j; }
  if (!doc.touch(x0, y0, x1 + 1, y1 + 1)) return false;
  const px = doc.layer.px;
  for (let j = y0; j <= y1; j++) for (let k = x0; k <= x1; k++) {
    const i = j * w + k, q = i * 4;
    if (area[i]) over(px, q, color[0], color[1], color[2], 1);
    else if (wide[i] && px[q + 3]! < 255) {
      const a = px[q + 3]! / 255;
      for (let c = 0; c < 3; c++) px[q + c] = px[q + c]! * a + color[c]! * (1 - a) + 0.5;
      px[q + 3] = 255;
    }
  }
  return true;
}
export class Fill implements Stroke {
  private done = false;
  constructor(private readonly doc: Doc, private readonly set: StrokeSettings) {}
  add(p: Sample) { if (this.done) return; this.done = true; fill(this.doc, p.x, p.y, this.set.pick ? this.set.pick(p.x, p.y) : this.set.color, this.set.flow, this.set.size - 1); }
  end() {}
}

// Moving paint ---------------------------------------------------------------
/**
 * Where each pixel's paint came from, kept for one whole stroke. The picture is always taken afresh
 * from how it was when the stroke began, so it stays sharp however long you push it about.
 */
export class Field {
  private readonly px: Uint8Array; private readonly ht: Uint8Array; private readonly from: Float32Array;
  constructor(private readonly doc: Doc) { this.px = doc.layer.px.slice(); this.ht = doc.layer.ht.slice(); this.from = new Float32Array(doc.w * doc.h * 2); }
  /** Moves paint within r of a point. `back` says where a pixel's paint comes from, given its offset and the pull there. */
  bend(cx: number, cy: number, r: number, back: (dx: number, dy: number, k: number, out: [number, number]) => void) {
    const { doc, from, px, ht } = this, { w, h } = doc, t = doc.touch(cx - r, cy - r, cx + r, cy + r);
    if (!t) return;
    // A margin, because paint is looked up a little outside the circle.
    const m = Math.ceil(r * 0.35) + 2, ax = Math.max(0, t.x0 - m), ay = Math.max(0, t.y0 - m), bx = Math.min(w, t.x1 + m), by = Math.min(h, t.y1 + m), aw = bx - ax, ah = by - ay, was = new Float32Array(aw * ah * 2);
    for (let y = 0; y < ah; y++) { const q = ((ay + y) * w + ax) * 2; was.set(from.subarray(q, q + aw * 2), y * aw * 2); }
    const P = doc.layer.px, H = doc.layer.ht, off: [number, number] = [0, 0], rr = r * r;
    for (let y = t.y0; y < t.y1; y++) for (let x = t.x0; x < t.x1; x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy, d = dx * dx + dy * dy;
      if (d >= rr) continue;
      const f = 1 - d / rr;
      back(dx, dy, f * f, off);
      // What was already moved is carried along.
      const lx = Math.min(aw - 1.001, Math.max(0, x + off[0] - ax)), ly = Math.min(ah - 1.001, Math.max(0, y + off[1] - ay)), i0 = lx | 0, j0 = ly | 0, u = lx - i0, v = ly - j0, n = (j0 * aw + i0) * 2, e = n + 2, s = n + aw * 2, c = s + 2;
      const A = (1 - u) * (1 - v), B = u * (1 - v), C = (1 - u) * v, D = u * v;
      const fx = off[0] + was[n]! * A + was[e]! * B + was[s]! * C + was[c]! * D, fy = off[1] + was[n + 1]! * A + was[e + 1]! * B + was[s + 1]! * C + was[c + 1]! * D, i = y * w + x;
      from[i * 2] = fx; from[i * 2 + 1] = fy;
      const sx = Math.min(w - 1, Math.max(0, x + fx)), sy = Math.min(h - 1, Math.max(0, y + fy)), xi = sx | 0, yi = sy | 0, p = sx - xi, q = sy - yi, i00 = yi * w + xi, i10 = xi < w - 1 ? i00 + 1 : i00, down = yi < h - 1 ? w : 0;
      const k0 = (1 - p) * (1 - q), k1 = p * (1 - q), k2 = (1 - p) * q, k3 = p * q, a0 = px[i00 * 4 + 3]! * k0, a1 = px[i10 * 4 + 3]! * k1, a2 = px[(i00 + down) * 4 + 3]! * k2, a3 = px[(i10 + down) * 4 + 3]! * k3, a = a0 + a1 + a2 + a3, o = i * 4;
      if (a > 0.4) for (let z = 0; z < 3; z++) P[o + z] = (px[i00 * 4 + z]! * a0 + px[i10 * 4 + z]! * a1 + px[(i00 + down) * 4 + z]! * a2 + px[(i10 + down) * 4 + z]! * a3) / a + 0.5;
      P[o + 3] = a + 0.5;
      H[i] = ht[i00]! * k0 + ht[i10]! * k1 + ht[i00 + down]! * k2 + ht[i10 + down]! * k3 + 0.5;
    }
  }
}
/** Push drags paint along. Twirl, swell and pinch keep working for as long as they are held. */
export class Warp implements Stroke {
  private last: Sample | null = null;
  private readonly r: number;
  constructor(private readonly field: Field, private readonly set: StrokeSettings, private readonly flip: boolean) { this.r = set.size / 2; }
  add(p: Sample) {
    const was = this.last ?? p, first = !this.last, id = this.set.brush, { r, field } = this, go = Math.hypot(p.x - was.x, p.y - was.y), press = this.set.flow * (0.5 + 0.7 * p.p);
    this.last = p;
    if (id === 'tl-push') {
      if (go < 0.01) return;
      const n = Math.max(1, Math.ceil(go / (r * 0.2))), vx = ((p.x - was.x) / n) * clamp(0.25 + press), vy = ((p.y - was.y) / n) * clamp(0.25 + press);
      for (let i = 1; i <= n; i++) field.bend(was.x + ((p.x - was.x) * i) / n, was.y + ((p.y - was.y) * i) / n, r, (_x, _y, k, o) => { o[0] = -vx * k; o[1] = -vy * k; });
      return;
    }
    // One turn for each piece of the way, so a fast hand leaves no holes.
    const n = Math.max(1, Math.ceil(go / (r * 0.3))), much = (first ? 2.5 : 1) / Math.sqrt(n);
    for (let i = 1; i <= n; i++) {
      const x = was.x + ((p.x - was.x) * i) / n, y = was.y + ((p.y - was.y) * i) / n;
      if (id === 'tl-twirl') { const turn = (this.flip ? 1 : -1) * 0.13 * press * much; field.bend(x, y, r, (dx, dy, k, o) => { const a = turn * k, c = Math.cos(a), s = Math.sin(a); o[0] = dx * c - dy * s - dx; o[1] = dx * s + dy * c - dy; }); }
      else { const by = (id === 'tl-swell' ? -0.07 : 0.07) * press * much; field.bend(x, y, r, (dx, dy, k, o) => { o[0] = dx * by * k; o[1] = dy * by * k; }); }
    }
  }
  end() {}
}
