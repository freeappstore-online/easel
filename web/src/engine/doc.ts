/** The painting: layers of colour and paint height, tiles for undo, and the lit picture you see. */
import { GMASK, GRAIN, type Paper, type PaperId, grainOf, paperOf } from './paper';
import { clamp } from './util';

export const TILE = 64;
export type Blend = 'normal' | 'multiply';
export interface Layer { id: number; name: string; visible: boolean; opacity: number; blend: Blend; px: Uint8Array; ht: Uint8Array; /** New paint only lands where there is paint already. */ locked: boolean; /** Goes up whenever the paint changes. */ rev: number }
export type LayerInfo = Omit<Layer, 'px' | 'ht' | 'rev'>;
export interface Rect { x0: number; y0: number; x1: number; y1: number }

export const emptyRect = (): Rect => ({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
export const grow = (r: Rect, x0: number, y0: number, x1: number, y1: number) => {
  if (x0 < r.x0) r.x0 = x0;
  if (y0 < r.y0) r.y0 = y0;
  if (x1 > r.x1) r.x1 = x1;
  if (y1 > r.y1) r.y1 = y1;
};

/** Something wet that sits on a layer and is not part of it yet. */
export interface Overlay {
  /** Multiplies the light coming back from `out` by what this film lets through. */
  shade(x0: number, x1: number, y: number, out: Float32Array): void;
  layerId: number;
}

export class Doc {
  readonly w: number;
  readonly h: number;
  readonly tw: number;
  readonly th: number;
  layers: Layer[] = [];
  active = 0;
  paper: Paper;
  grain: Uint8Array;
  /** 0 is flat, 1 is raking light across thick paint. */
  relief = 0.7;
  nextId = 1;
  dirty: Rect = emptyRect();
  /** What brushes have changed since this was last emptied. */
  touched: Rect = emptyRect();
  overlay: Overlay | null = null;
  /** Coverage of the stroke being made, so a stroke never piles up on itself. */
  readonly mask: Float32Array;
  private maskTiles = new Set<number>();
  private hBuf: Float32Array;
  /** Called with a tile just before it changes for the first time in a step. */
  beforeTile: ((layer: Layer, tile: number) => void) | null = null;

  constructor(w: number, h: number, paper: PaperId) {
    this.w = w; this.h = h;
    this.tw = Math.ceil(w / TILE); this.th = Math.ceil(h / TILE);
    this.paper = paperOf(paper);
    this.grain = grainOf(this.paper.weave);
    this.mask = new Float32Array(w * h);
    this.hBuf = new Float32Array(w * h);
    this.addLayer('Layer 1');
  }
  setPaper(id: PaperId) { this.paper = paperOf(id); this.grain = grainOf(this.paper.weave); this.dirtyAll(); }
  makeLayer(name: string): Layer {
    return { id: this.nextId++, name, visible: true, opacity: 1, blend: 'normal', locked: false, px: new Uint8Array(this.w * this.h * 4), ht: new Uint8Array(this.w * this.h), rev: 0 };
  }
  addLayer(name: string): Layer {
    const layer = this.makeLayer(name);
    this.layers.splice(this.active + 1, 0, layer);
    this.active = this.layers.indexOf(layer);
    return layer;
  }
  get layer(): Layer { return this.layers[this.active]!; }
  dirtyAll() { this.dirty = { x0: 0, y0: 0, x1: this.w, y1: this.h }; }

  /** Say you are about to change this area of the active layer. Returns it clipped to the page, or null. */
  touch(x0: number, y0: number, x1: number, y1: number): Rect | null {
    const r = { x0: Math.max(0, Math.floor(x0)), y0: Math.max(0, Math.floor(y0)), x1: Math.min(this.w, Math.ceil(x1)), y1: Math.min(this.h, Math.ceil(y1)) };
    if (r.x0 >= r.x1 || r.y0 >= r.y1) return null;
    const layer = this.layer;
    layer.rev++;
    for (let ty = (r.y0 / TILE) | 0; ty <= (((r.y1 - 1) / TILE) | 0); ty++) for (let tx = (r.x0 / TILE) | 0; tx <= (((r.x1 - 1) / TILE) | 0); tx++) {
      const t = ty * this.tw + tx;
      this.beforeTile?.(layer, t);
      this.maskTiles.add(t);
    }
    grow(this.dirty, r.x0, r.y0, r.x1, r.y1);
    grow(this.touched, r.x0, r.y0, r.x1, r.y1);
    return r;
  }
  clearMask() {
    for (const t of this.maskTiles) {
      const x = (t % this.tw) * TILE, y = ((t / this.tw) | 0) * TILE, n = Math.min(TILE, this.w - x);
      for (let j = y; j < Math.min(y + TILE, this.h); j++) this.mask.fill(0, j * this.w + x, j * this.w + x + n);
    }
    this.maskTiles.clear();
  }
  tileSize(t: number) {
    const x = (t % this.tw) * TILE, y = ((t / this.tw) | 0) * TILE;
    return { x, y, w: Math.min(TILE, this.w - x), h: Math.min(TILE, this.h - y) };
  }
  copyTile(layer: Layer, t: number): Uint8Array {
    const { x, y, w, h } = this.tileSize(t), out = new Uint8Array(w * h * 5);
    for (let j = 0; j < h; j++) {
      const p = (y + j) * this.w + x;
      out.set(layer.px.subarray(p * 4, (p + w) * 4), j * w * 4);
      out.set(layer.ht.subarray(p, p + w), w * h * 4 + j * w);
    }
    return out;
  }
  putTile(layer: Layer, t: number, data: Uint8Array) {
    const { x, y, w, h } = this.tileSize(t);
    layer.rev++;
    for (let j = 0; j < h; j++) {
      const p = (y + j) * this.w + x;
      layer.px.set(data.subarray(j * w * 4, (j + 1) * w * 4), p * 4);
      layer.ht.set(data.subarray(w * h * 4 + j * w, w * h * 4 + (j + 1) * w), p);
    }
    grow(this.dirty, x, y, x + w, y + h);
  }

  /** Paints the lit picture for an area into `out` (RGBA, area sized). */
  render(area: Rect, out: Uint8ClampedArray) {
    const { w, h, grain, paper, layers } = this;
    const shown = layers.filter((l) => l.visible && l.opacity > 0);
    const hb = this.hBuf, x0 = area.x0, x1 = area.x1, aw = x1 - x0;
    const relief = this.relief, tooth = paper.relief * 0.055;
    // Heights first, one pixel wider, because light depends on the neighbours.
    const hx0 = Math.max(0, x0 - 1), hx1 = Math.min(w, x1 + 1);
    for (let y = Math.max(0, area.y0 - 1); y < Math.min(h, area.y1 + 1); y++) {
      const gy = (y & GMASK) * GRAIN;
      for (let x = hx0, i = y * w + hx0; x < hx1; x++, i++) {
        let t = 0, bare = 1;
        for (const l of shown) { const a = l.ht[i]!; if (a) { t += a * l.opacity; } bare *= 1 - (l.px[i * 4 + 3]! / 255) * 0.45; }
        hb[i] = t + grain[gy + (x & GMASK)]! * tooth * bare * (t > 0 ? 40 / (40 + t) : 1);
      }
    }
    const row = new Float32Array(aw * 3), [pr, pg, pb] = paper.color, k = relief * 0.026;
    for (let y = area.y0; y < area.y1; y++) {
      for (let q = 0; q < row.length; q += 3) { row[q] = pr; row[q + 1] = pg; row[q + 2] = pb; }
      for (const l of layers) {
        if (l.visible && l.opacity > 0) {
          const px = l.px, op = l.opacity / 255, mult = l.blend === 'multiply';
          for (let q = 0, i = (y * w + x0) * 4; q < row.length; q += 3, i += 4) {
            const pa = px[i + 3]!;
            if (!pa) continue;
            const a = pa * op;
            if (mult) {
              row[q] = row[q]! * (1 - a + (a * px[i]!) / 255); row[q + 1] = row[q + 1]! * (1 - a + (a * px[i + 1]!) / 255); row[q + 2] = row[q + 2]! * (1 - a + (a * px[i + 2]!) / 255);
            } else {
              row[q] = row[q]! + (px[i]! - row[q]!) * a; row[q + 1] = row[q + 1]! + (px[i + 1]! - row[q + 1]!) * a; row[q + 2] = row[q + 2]! + (px[i + 2]! - row[q + 2]!) * a;
            }
          }
        }
        if (this.overlay && this.overlay.layerId === l.id && l.visible) {
          const dry = l.locked ? row.slice() : null;
          this.overlay.shade(x0, x1, y, row);
          if (dry) for (let q = 0, i = (y * w + x0) * 4 + 3; q < row.length; q += 3, i += 4) { const a = l.px[i]! / 255; for (let c = 0; c < 3; c++) row[q + c] = dry[q + c]! + (row[q + c]! - dry[q + c]!) * a; }
        }
      }
      const up = y > 0 ? -w : 0, dn = y < h - 1 ? w : 0;
      for (let x = x0, q = 0, o = (y - area.y0) * aw * 4, i = y * w + x0; x < x1; x++, q += 3, o += 4, i++) {
        const dx = hb[x < w - 1 ? i + 1 : i]! - hb[x > 0 ? i - 1 : i]!, dy = hb[i + dn]! - hb[i + up]!;
        // Light from the upper left.
        let d = (dx * 0.62 + dy * 0.78) * k;
        d = d > 0.55 ? 0.55 : d < -0.42 ? -0.42 : d;
        const shine = d > 0.1 ? (d - 0.1) * (d - 0.1) * 210 * relief : 0;
        const s = 1 + d * 0.72;
        out[o] = row[q]! * s + shine; out[o + 1] = row[q + 1]! * s + shine; out[o + 2] = row[q + 2]! * s + shine; out[o + 3] = 255;
      }
    }
  }
  /** The colour you see at a point, without the light on it. */
  colorAt(x: number, y: number): [number, number, number] {
    const xi = clamp(Math.floor(x), 0, this.w - 1), yi = clamp(Math.floor(y), 0, this.h - 1), keep = this.relief;
    this.relief = 0;
    const out = new Uint8ClampedArray(4);
    this.render({ x0: xi, y0: yi, x1: xi + 1, y1: yi + 1 }, out);
    this.relief = keep;
    return [out[0]!, out[1]!, out[2]!];
  }
}

let ds = 12345;
/** Rounds up or down at random, so very light touches still add up. */
export const dither = (v: number) => { ds = (Math.imul(ds, 1103515245) + 12345) & 0x7fffffff; return Math.min(255, (v + ds / 0x7fffffff) | 0); };

/** Lays opaque-ish colour over a pixel. `a` is 0 to 1. */
export function over(px: Uint8Array, i: number, r: number, g: number, b: number, a: number) {
  const da = px[i + 3]! / 255, na = a + da * (1 - a);
  if (na <= 0) return;
  const k = a / na;
  px[i] = dither(px[i]! + (r - px[i]!) * k); px[i + 1] = dither(px[i + 1]! + (g - px[i + 1]!) * k); px[i + 2] = dither(px[i + 2]! + (b - px[i + 2]!) * k);
  px[i + 3] = dither(na * 255);
}
