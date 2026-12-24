/** Small maths shared by every medium. Nothing here touches the DOM. */
export type RGB = readonly [number, number, number];

export const clamp = (v: number, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (lo: number, hi: number, v: number) => {
  const t = clamp((v - lo) / (hi - lo));
  return t * t * (3 - 2 * t);
};

/** A small, fast, repeatable random source. */
export class Rand {
  private s: number;
  constructor(seed: number) { this.s = (seed | 0) || 1; }
  next(): number {
    let x = this.s;
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    this.s = x;
    return (x >>> 0) / 4294967296;
  }
  range(a: number, b: number) { return a + (b - a) * this.next(); }
  /** Roughly bell shaped, from -1 to 1. */
  bell() { return (this.next() + this.next() + this.next()) / 1.5 - 1; }
}

export function hash2(x: number, y: number, seed: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Value noise that repeats every `period` cells, so textures tile. */
export function tileNoise(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const m = (n: number) => ((n % period) + period) % period;
  const x0 = m(xi), x1 = m(xi + 1), y0 = m(yi), y1 = m(yi + 1);
  return lerp(lerp(hash2(x0, y0, seed), hash2(x1, y0, seed), u), lerp(hash2(x0, y1, seed), hash2(x1, y1, seed), u), v);
}

export function rgbToHsl([r, g, b]: RGB): [number, number, number] {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B), l = (max + min) / 2, d = max - min;
  if (d === 0) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === R ? (G - B) / d + (G < B ? 6 : 0) : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return [h * 60, s, l];
}
export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const H = (((h % 360) + 360) % 360) / 30, a = clamp(s) * Math.min(clamp(l), 1 - clamp(l));
  const f = (n: number) => { const k = (n + H) % 12; return 255 * (clamp(l) - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
  return [f(0), f(8), f(4)];
}

/**
 * Mixes two paints. Paint takes light away, so this leans on the geometric mean:
 * blue and yellow make green, where averaging the numbers would make grey.
 */
export function mixPaint(a: number, b: number, t: number): number {
  const g = Math.exp(Math.log(a + 6) * (1 - t) + Math.log(b + 6) * t) - 6;
  return g * 0.85 + (a + (b - a) * t) * 0.15;
}
