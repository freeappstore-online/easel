/** Paper and canvas surfaces. Each is a tiling height map, spread evenly from 0 to 255. */
import { type RGB, clamp, tileNoise } from './util';

export type PaperId = 'linen' | 'cold' | 'cartridge' | 'tan' | 'grey' | 'night';
type Weave = 'canvas' | 'cold' | 'fine' | 'laid';
export interface Paper { id: PaperId; name: string; color: RGB; weave: Weave; relief: number }

export const PAPERS: readonly Paper[] = [
  { id: 'linen', name: 'Linen canvas', color: [245, 240, 229], weave: 'canvas', relief: 0.8 },
  { id: 'cold', name: 'Watercolour paper', color: [251, 249, 243], weave: 'cold', relief: 0.62 },
  { id: 'cartridge', name: 'Drawing paper', color: [252, 251, 248], weave: 'fine', relief: 0.24 },
  { id: 'tan', name: 'Tan paper', color: [212, 190, 156], weave: 'laid', relief: 0.42 },
  { id: 'grey', name: 'Grey paper', color: [163, 165, 168], weave: 'laid', relief: 0.42 },
  { id: 'night', name: 'Black paper', color: [30, 29, 34], weave: 'laid', relief: 0.6 },
];
export const paperOf = (id: string): Paper => PAPERS.find((p) => p.id === id) ?? PAPERS[0]!;

export const GRAIN = 512, GMASK = GRAIN - 1;
const made = new Map<Weave, Uint8Array>();

function heightAt(weave: Weave, x: number, y: number): number {
  const n = (cells: number, seed: number) => tileNoise((x / GRAIN) * cells, (y / GRAIN) * cells, cells, seed);
  if (weave === 'canvas') {
    // Threads run over and under each other, and no two are quite the same width.
    const cells = 84, wob = (n(32, 5) - 0.5) * 0.55;
    const u = (x / GRAIN) * cells + wob, v = (y / GRAIN) * cells + (n(32, 6) - 0.5) * 0.55;
    const iu = Math.floor(u), iv = Math.floor(v), fu = u - iu - 0.5, fv = v - iv - 0.5;
    const over = ((iu + iv) & 1) === 0;
    const warp = Math.sqrt(Math.max(0, 1 - 3.4 * fu * fu)) * (over ? 1 - 1.1 * fv * fv : 0.42);
    const weft = Math.sqrt(Math.max(0, 1 - 3.4 * fv * fv)) * (over ? 0.42 : 1 - 1.1 * fu * fu);
    return Math.max(warp, weft) + (n(256, 7) - 0.5) * 0.28 + (n(24, 8) - 0.5) * 0.3;
  }
  if (weave === 'cold') {
    const a = n(74, 11), b = n(128, 12), c = n(256, 13), d = n(20, 14);
    return Math.abs(a - 0.5) * -0.9 + a * 0.8 + b * 0.55 + c * 0.28 + d * 0.3;
  }
  if (weave === 'laid') {
    const line = Math.sin((y / GRAIN) * Math.PI * 2 * 90) * 0.16;
    return n(150, 21) * 0.8 + n(256, 22) * 0.6 + n(48, 23) * 0.4 + line;
  }
  return n(256, 31) * 0.8 + n(170, 32) * 0.4 + n(60, 33) * 0.22 + (tileNoise(x, y, GRAIN, 34) - 0.5) * 0.75;
}

export function grainOf(weave: Weave): Uint8Array {
  const have = made.get(weave);
  if (have) return have;
  const raw = new Float32Array(GRAIN * GRAIN);
  let lo = Infinity, hi = -Infinity;
  for (let y = 0; y < GRAIN; y++) for (let x = 0; x < GRAIN; x++) {
    const h = heightAt(weave, x, y);
    raw[y * GRAIN + x] = h;
    if (h < lo) lo = h;
    if (h > hi) hi = h;
  }
  // Even out the histogram, so "press this hard" always means "touch this much of the paper".
  const bins = 4096, count = new Uint32Array(bins + 1), k = bins / (hi - lo);
  for (const h of raw) count[Math.floor((h - lo) * k)]!++;
  let sum = 0;
  const map = new Uint8Array(bins + 1);
  for (let i = 0; i <= bins; i++) { sum += count[i]!; map[i] = Math.round(clamp(sum / raw.length) * 255); }
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = map[Math.floor((raw[i]! - lo) * k)]!;
  made.set(weave, out);
  return out;
}

/** Bristle texture: fine across the brush, long along the stroke. */
export const HAIR = 256, HMASK = HAIR - 1;
let hair: Uint8Array | null = null;
export function hairs(): Uint8Array {
  if (hair) return hair;
  hair = new Uint8Array(HAIR * HAIR);
  const raw = new Float32Array(HAIR * HAIR);
  let lo = Infinity, hi = -Infinity;
  for (let s = 0; s < HAIR; s++) for (let c = 0; c < HAIR; c++) {
    const at = (nc: number, ns: number, seed: number) => {
      // Tiles separately in each direction.
      const x = (c / HAIR) * nc, y = (s / HAIR) * ns, xi = Math.floor(x), yi = Math.floor(y);
      const fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
      const h = (i: number, j: number) => tileNoise((i % nc) + 0, (j % ns) + 0, 4096, seed);
      return (h(xi, yi) * (1 - u) + h(xi + 1, yi) * u) * (1 - v) + (h(xi, yi + 1) * (1 - u) + h(xi + 1, yi + 1) * u) * v;
    };
    const h = at(96, 6, 41) * 0.55 + at(48, 9, 42) * 0.35 + at(20, 5, 43) * 0.45 + at(128, 48, 44) * 0.12;
    raw[s * HAIR + c] = h;
    if (h < lo) lo = h;
    if (h > hi) hi = h;
  }
  for (let i = 0; i < raw.length; i++) hair[i] = ((raw[i]! - lo) / (hi - lo)) * 255;
  return hair;
}
