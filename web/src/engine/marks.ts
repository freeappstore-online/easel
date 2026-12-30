/** What the brush files share: laying colour pixel by pixel, following the hand, and painted dashes. */
import { type Doc, dither, over } from './doc';
import { Ribbon, type RibbonStyle } from './ribbon';
import { Path, type PathPoint, type Sample } from './stroke';
import { type RGB, Rand, clamp, hslToRgb, rgbToHsl, smooth } from './util';

export interface StrokeSettings {
  brush: string; size: number; flow: number; color: RGB; seed: number;
  /** Colour to use at a point instead, for painting from a photo. */
  pick?: ((x: number, y: number) => RGB) | null;
}
export interface Stroke { add(p: Sample): void; end(): void }
export const colorOf = (set: StrokeSettings, x: number, y: number): RGB => (set.pick ? set.pick(x, y) : set.color);

/** What a painter fills in for one pixel: colour, height (below 0 leaves it), and how solid (below 0 works it out). */
export interface Ink { r: number; g: number; b: number; h: number; a: number }
export type Painter = (x: number, y: number, o: Ink) => number;
export const tint = (o: Ink, c: RGB, k = 1) => { o.r = Math.min(255, c[0] * k); o.g = Math.min(255, c[1] * k); o.b = Math.min(255, c[2] * k); };
const ink: Ink = { r: 0, g: 0, b: 0, h: -1, a: -1 };

/** Paints each pixel the strongest it has been in this stroke, so going back over a spot does not pile up. */
export function once(doc: Doc, x0: number, y0: number, x1: number, y1: number, f: Painter) {
  const box = doc.touch(x0, y0, x1, y1);
  if (!box) return;
  const { w, mask } = doc, { px, ht } = doc.layer;
  for (let y = box.y0; y < box.y1; y++) for (let x = box.x0, i = y * w + x; x < box.x1; x++, i++) {
    ink.h = -1; ink.a = -1;
    const c = f(x + 0.5, y + 0.5, ink), was = mask[i]!;
    if (c <= was + 0.002) continue;
    mask[i] = c;
    const k = ink.a >= 0 ? ink.a : (c - was) / (1 - was);
    over(px, i * 4, ink.r, ink.g, ink.b, k);
    if (ink.h >= 0) ht[i] = dither(ht[i]! + (ink.h - ht[i]!) * k);
  }
}
/** Lays each pixel over whatever is there. */
export function lay(doc: Doc, x0: number, y0: number, x1: number, y1: number, f: Painter) {
  const box = doc.touch(x0, y0, x1, y1);
  if (!box) return;
  const { w } = doc, { px, ht } = doc.layer;
  for (let y = box.y0; y < box.y1; y++) for (let x = box.x0, i = y * w + x; x < box.x1; x++, i++) {
    ink.h = -1;
    const k = f(x + 0.5, y + 0.5, ink);
    if (k <= 0) continue;
    over(px, i * 4, ink.r, ink.g, ink.b, k);
    if (ink.h >= 0) ht[i] = dither(ht[i]! + (ink.h - ht[i]!) * k);
  }
}

export interface Spot { x: number; y: number; r: number }
/** A rounded length between two points. `f` gets how far out a pixel is, 0 in the middle to 1 at the edge, and which way. */
export function cord(doc: Doc, a: Spot, b: Spot, f: (d: number, nx: number, ny: number, o: Ink) => void) {
  const m = Math.max(a.r, b.r) + 1.5, vx = b.x - a.x, vy = b.y - a.y, L = vx * vx + vy * vy || 1e-6;
  once(doc, Math.min(a.x, b.x) - m, Math.min(a.y, b.y) - m, Math.max(a.x, b.x) + m, Math.max(a.y, b.y) + m, (x, y, o) => {
    const t = clamp(((x - a.x) * vx + (y - a.y) * vy) / L), dx = x - a.x - vx * t, dy = y - a.y - vy * t, r = a.r + (b.r - a.r) * t, q = Math.sqrt(dx * dx + dy * dy);
    if (q >= r + 0.5) return 0;
    const d = Math.min(1, q / r);
    f(d, q > 0 ? dx / q : 0, q > 0 ? dy / q : 0, o);
    // Nearer the middle always wins, so a bend never shows its joints.
    o.a = clamp(r + 0.5 - q);
    return 0.05 + 0.94 * (1 - d * 0.98) * o.a;
  });
}

/** Does something at every step along the path, and once for a tap. */
export class Follow implements Stroke {
  private path: Path; private any = false; private readonly at: (p: PathPoint) => void; private readonly close?: () => void;
  constructor(step: number, settle: number, at: (p: PathPoint) => void, close?: () => void) {
    this.at = at; this.close = close;
    this.path = new Path(step, settle, (p) => { this.any = true; at(p); });
  }
  add(p: Sample) { this.path.add(p); }
  end() { this.path.finish(); const e = this.path.end; if (!this.any && e) this.at({ ...e, dir: 0, s: 0 }); this.close?.(); }
}

/** Shifts a colour a little, the way no two loads of a brush are the same. */
export function vary(c: RGB, rnd: Rand, hue: number, light: number, sat = 0.08): RGB {
  const [h, s, l] = rgbToHsl(c);
  return hslToRgb(h + rnd.bell() * hue, clamp(s + rnd.bell() * sat + (s > 0.08 ? 0.03 : 0)), clamp(l + rnd.bell() * light, 0.03, 0.97));
}
/** Van Gogh's loads: mostly the colour, some lighter, some deeper, and now and then a bold neighbour. */
export function tone(c: RGB, rnd: Rand): RGB {
  const k = rnd.next(), [h, s, l] = rgbToHsl(c);
  if (k < 0.16) return hslToRgb(h + rnd.bell() * 8, s, clamp(l + 0.13 + rnd.next() * 0.09, 0, 0.94));
  if (k < 0.30) return hslToRgb(h + rnd.bell() * 10, clamp(s + 0.06), clamp(l * 0.66));
  if (k < 0.38 && s > 0.12) {
    // Yellow turned towards green goes neon, so yellows lean to orange or to a quiet olive.
    const yellow = h > 36 && h < 80, up = rnd.next() >= 0.5;
    return yellow && up ? hslToRgb(h + 9, clamp(s * 0.6), clamp(l * 0.82)) : hslToRgb(h + (up ? 20 : -20), clamp(s + 0.05), l);
  }
  return vary(c, rnd, 9, 0.055);
}
export const IMPASTO: RibbonStyle = { body: 140, groove: 0.62, ridge: 0.7, pickup: 0.17, reach: 20, load: 1.1, streak: 0.42, round: 0.8 };
export function dash(doc: Doc, x: number, y: number, a: number, w: number, len: number, c: RGB, st: RibbonStyle, rnd: Rand, bend = 0) {
  const r = new Ribbon(doc, w, c, st, (rnd.next() * 1e6) | 0), n = Math.max(3, Math.ceil(len / Math.max(1.5, w * 0.2))), core = Math.max(len - w * 0.5, w * 0.4);
  let X = x - (Math.cos(a) * core) / 2, Y = y - (Math.sin(a) * core) / 2, dir = a - bend / 2;
  for (let i = 0; i <= n; i++) { r.to(X, Y, dir, (w / 2) * (0.8 + 0.2 * smooth(0, 0.3, i / n)), 0.8); X += (Math.cos(dir) * core) / n; Y += (Math.sin(dir) * core) / n; dir += bend / n; }
  r.lift();
}
/** The cells of an even grid whose middles the brush reaches, each given once per stroke. */
export class Cells {
  private seen = new Set<number>(); private readonly gx: number; private readonly gy: number;
  constructor(gx: number, gy = gx) { this.gx = gx; this.gy = gy; }
  under(x: number, y: number, R: number, each: (i: number, j: number) => void) {
    const { gx, gy, seen } = this;
    for (let j = Math.floor((y - R) / gy); j <= (y + R) / gy; j++) for (let i = Math.floor((x - R) / gx); i <= (x + R) / gx; i++) {
      const key = (j + 4000) * 10000 + i + 4000;
      if (seen.has(key) || Math.hypot((i + 0.5) * gx - x, (j + 0.5) * gy - y) > R) continue;
      seen.add(key);
      each(i, j);
    }
  }
}
