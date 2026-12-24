/**
 * Watercolour. Water and pigment live on a grid at half the painting's size. Pigment spreads where it
 * is wet, water drains to the drying edge and carries pigment with it, and heavy pigment settles in the
 * dips of the paper. When an area is dry it becomes part of the layer.
 */
import { type Doc, type Overlay, type Rect, grow } from './doc';
import { GMASK, GRAIN } from './paper';
import { type RGB, clamp, hash2, smooth, tileNoise } from './util';

const T = 32;
export interface WetState { tiles: Map<number, Float32Array>; layerId: number }

export class Water implements Overlay {
  layerId = -1;
  private readonly doc: Doc;
  readonly w: number; readonly h: number; private readonly tw: number; private readonly th: number;
  /** Water, wetted area, and pigment as light absorbed in red, green and blue. */
  private W: Float32Array; private M: Float32Array; private R: Float32Array; private G: Float32Array; private B: Float32Array;
  private dW = new Float32Array(T * T); private dR = new Float32Array(T * T); private dG = new Float32Array(T * T); private dB = new Float32Array(T * T);
  private put: Float32Array;
  private putTiles = new Set<number>();
  tiles = new Set<number>();
  private tick = 0;
  granulation = 0.34;
  /** Slow currents in the water, made once per tile, so colour runs in fingers and not in circles. */
  private flow = new Map<number, Float32Array>();
  private currents(t: number): Float32Array {
    let f = this.flow.get(t);
    if (f) return f;
    f = new Float32Array(T * T * 3);
    const X = (t % this.tw) * T, Y = ((t / this.tw) | 0) * T;
    const n = (x: number, y: number) => tileNoise(x / 21, y / 21, 4096, 51) + 0.55 * tileNoise(x / 8, y / 8, 4096, 52) + 0.3 * tileNoise(x / 3.5, y / 3.5, 4096, 53);
    for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) { const x = X + i, y = Y + j; f[(j * T + i) * 3 + 2] = 0.0015 + 0.021 * smooth(0.35, 0.8, tileNoise(x / 26, y / 26, 4096, 54)); f[(j * T + i) * 3] = (n(x + 1, y) - n(x - 1, y)) * 1.5; f[(j * T + i) * 3 + 1] = (n(x, y + 1) - n(x, y - 1)) * 1.5 + 0.018; }
    this.flow.set(t, f);
    return f;
  }

  constructor(doc: Doc) {
    this.doc = doc;
    this.w = Math.ceil(doc.w / 2) + 1; this.h = Math.ceil(doc.h / 2) + 1;
    this.tw = Math.ceil(this.w / T); this.th = Math.ceil(this.h / T);
    const n = this.w * this.h;
    this.W = new Float32Array(n); this.M = new Float32Array(n); this.R = new Float32Array(n); this.G = new Float32Array(n); this.B = new Float32Array(n);
    this.put = new Float32Array(n);
  }
  get wet() { return this.tiles.size > 0; }

  beginStroke() {
    for (const t of this.putTiles) this.eachRow(t, (a, b) => this.put.fill(0, a, b));
    this.putTiles.clear();
  }
  private eachRow(t: number, fn: (from: number, to: number) => void) {
    const x = (t % this.tw) * T, y = ((t / this.tw) | 0) * T, n = Math.min(T, this.w - x);
    for (let j = y; j < Math.min(y + T, this.h); j++) fn(j * this.w + x, j * this.w + x + n);
  }
  private markDirty(x0: number, y0: number, x1: number, y1: number) {
    const d = this.doc;
    grow(d.dirty, Math.max(0, (x0 - 2) * 2), Math.max(0, (y0 - 2) * 2), Math.min(d.w, (x1 + 2) * 2), Math.min(d.h, (y1 + 2) * 2));
  }

  /**
   * One touch of a wet brush. Sizes are in painting pixels. `pigment` 0 lays clean water, which pushes
   * colour away and makes blooms. `soft` fades the edge of the colour inside the wet area.
   */
  dab(cx: number, cy: number, radius: number, color: RGB, pigment: number, water: number, soft: number, seed: number, stretch = 1, dir = 0) {
    const { w, h, W, M, put } = this, x = cx / 2, y = cy / 2, r = Math.max(0.8, radius / 2);
    const x0 = Math.max(1, Math.floor(x - r * 1.25)), x1 = Math.min(w - 1, Math.ceil(x + r * 1.25)), y0 = Math.max(1, Math.floor(y - r * 1.25)), y1 = Math.min(h - 1, Math.ceil(y + r * 1.25));
    if (x0 >= x1 || y0 >= y1) return;
    for (let ty = (y0 / T) | 0; ty <= (((y1 - 1) / T) | 0); ty++) for (let tx = (x0 / T) | 0; tx <= (((x1 - 1) / T) | 0); tx++) { this.tiles.add(ty * this.tw + tx); this.putTiles.add(ty * this.tw + tx); }
    const dr = -Math.log((color[0] + 3) / 259), dg = -Math.log((color[1] + 3) / 259), db = -Math.log((color[2] + 3) / 259);
    const co = Math.cos(dir), si = Math.sin(dir);
    for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) {
      let ux = i - x, uy = j - y;
      if (stretch !== 1) { const a = ux * co + uy * si, b = -ux * si + uy * co; ux = a * stretch; uy = b; }
      // The edge follows the paper, so it wanders the way a loaded brush does.
      const wob = (tileNoise(i / 9, j / 9, 4096, 61) - 0.5) * 0.16 + (tileNoise(i / 3.2, j / 3.2, 4096, 62 + (seed & 3)) - 0.5) * 0.10;
      const d = Math.sqrt(ux * ux + uy * uy) / r + wob * Math.min(1, 6 / r + 0.35);
      if (d >= 1) continue;
      const p = j * w + i, edge = clamp((1 - d) * r * 0.9);
      if (edge > M[p]!) M[p] = edge;
      const t = water * (0.55 + 0.45 * smooth(1, 0.3, d));
      if (W[p]! < t) W[p] = W[p]! + (t - W[p]!) * 0.7;
      if (pigment > 0) {
        const pool = 0.72 + 0.56 * tileNoise(i / 34, j / 34, 4096, 64);
        const k = pool * pigment * edge * (soft > 0 ? 1 - soft * smooth(0.1, 1, d) : 1), more = k - put[p]!;
        if (more > 0) { put[p] = k; this.R[p] = this.R[p]! + dr * more; this.G[p] = this.G[p]! + dg * more; this.B[p] = this.B[p]! + db * more; }
      } else {
        // Clean water lifts what is there and lets it run.
        const lift = 0.05 * edge;
        this.R[p] = this.R[p]! * (1 - lift); this.G[p] = this.G[p]! * (1 - lift); this.B[p] = this.B[p]! * (1 - lift);
      }
    }
    this.markDirty(x0, y0, x1, y1);
  }

  /** Moves time on a little. `speed` above 1 dries faster. Returns false once nothing is wet. */
  step(speed = 1) { this.sub(speed); return this.sub(speed); }
  sub(speed: number) {
    this.tick++;
    const { w, h, W, M, R, G, B, dW, dR, dG, dB, tw, th } = this, grain = this.doc.grain;
    let bx0 = Infinity, by0 = Infinity, bx1 = -1, by1 = -1;
    const add: number[] = [];
    const evap = 0.0026 * speed;
    // Each tile reads its neighbours in place; the small error this makes is invisible and saves a copy.
    for (const t of this.tiles) {
      const X = (t % tw) * T, Y = ((t / tw) | 0) * T, xe = Math.min(X + T, w - 1), ye = Math.min(Y + T, h - 1);
      dW.fill(0); dR.fill(0); dG.fill(0); dB.fill(0);
      let any = false;
      const cur = this.currents(t);
      for (let j = Math.max(1, Y); j < ye; j++) for (let i = Math.max(1, X); i < xe; i++) {
        const p = j * w + i, m = M[p]!, wa = W[p]!;
        if (m <= 0 || wa <= 0.02) continue;
        any = true;
        const k = (j - Y) * T + i - X;
        const rim = cur[k * 3 + 2]!;
        let sw = 0, sr = 0, sg = 0, sb = 0;
        for (let q = 0; q < 4; q++) {
          const o = q === 0 ? p - 1 : q === 1 ? p + 1 : q === 2 ? p - w : p + w, mo = M[o]!, wo = W[o]!;
          if (mo <= 0.3) { sw -= rim * wa; continue; }
          const both = wa < wo ? wa : wo, dif = 0.2 * clamp(both * 1.6 - 0.14), diff = wo - wa;
          sw += diff * 0.17 * clamp(both * 2);
          // Diffusion, plus pigment riding the water downhill.
          let f = dif; sr += (R[o]! - R[p]!) * f; sg += (G[o]! - G[p]!) * f; sb += (B[o]! - B[p]!) * f;
          f = diff * 0.5; f = f > 0.16 ? 0.16 : f < -0.16 ? -0.16 : f;
          // The currents, strongest where the water stands deep. Seen from this cell, positive means arriving.
          if (both > 0.55) { const v = q === 0 ? cur[k * 3]! : q === 1 ? -cur[k * 3]! : q === 2 ? cur[k * 3 + 1]! : -cur[k * 3 + 1]!; f += clamp(v * (both - 0.55) * 1.5, -0.1, 0.1); }
          if (f > 0) { sr += R[o]! * f; sg += G[o]! * f; sb += B[o]! * f; } else { sr += R[p]! * f; sg += G[p]! * f; sb += B[p]! * f; }
        }
        dW[k] = sw - evap; dR[k] = sr; dG[k] = sg; dB[k] = sb;
        // Very wet areas creep along the paper's fibres.
        if (wa > 1.12 && (this.tick + i + j) % 3 === 0) {
          const o = p + (hash2(i, j, this.tick) < 0.5 ? (hash2(j, i, this.tick) < 0.5 ? 1 : -1) : hash2(j, i, this.tick) < 0.5 ? w : -w);
          if (M[o]! < 0.3 && grain[((((o / w) | 0) * 2) & GMASK) * GRAIN + (((o % w) * 2) & GMASK)]! < 105 && tileNoise(i / 7, j / 7, 4096, 77) > 0.52) {
            M[o] = 1; W[o] = wa * 0.6; const ox = o % w, oy = (o / w) | 0; add.push(((oy / T) | 0) * tw + ((ox / T) | 0));
            R[o] = R[o]! + R[p]! * 0.3; G[o] = G[o]! + G[p]! * 0.3; B[o] = B[o]! + B[p]! * 0.3; dR[k] = dR[k]! - R[p]! * 0.3; dG[k] = dG[k]! - G[p]! * 0.3; dB[k] = dB[k]! - B[p]! * 0.3;
          }
        }
      }
      if (!any) continue;
      for (let j = Math.max(1, Y); j < ye; j++) for (let i = Math.max(1, X); i < xe; i++) {
        const k = (j - Y) * T + i - X, p = j * w + i;
        if (dW[k] === 0 && dR[k] === 0 && dG[k] === 0 && dB[k] === 0) continue;
        const nw = W[p]! + dW[k]!; W[p] = nw > 0 ? nw : 0;
        const a = R[p]! + dR[k]!, b = G[p]! + dG[k]!, c = B[p]! + dB[k]!;
        R[p] = a > 0 ? a : 0; G[p] = b > 0 ? b : 0; B[p] = c > 0 ? c : 0;
      }
      if (X < bx0) bx0 = X; if (Y < by0) by0 = Y; if (xe > bx1) bx1 = xe; if (ye > by1) by1 = ye;
    }
    for (const t of add) if (t >= 0 && t < tw * th) this.tiles.add(t);
    if (bx1 > 0) this.markDirty(bx0, by0, bx1, by1);
    return bx1 > 0;
  }
  /** True when nothing on the page is still moving. */
  dry() {
    for (const t of this.tiles) { let wet = false; this.eachRow(t, (a, b) => { for (let i = a; i < b && !wet; i++) if (this.W[i]! > 0.02 && this.M[i]! > 0) wet = true; }); if (wet) return false; }
    return true;
  }

  /** The film's light at each pixel of a row, as three numbers from 0 to 1. Returns false if the row is clear. */
  private film(x0: number, x1: number, y: number, out: Float32Array): boolean {
    const { w, M, R, G, B, tw } = this, v = (y - 0.5) / 2, j = Math.max(0, Math.floor(v)), fy = clamp(v - j), row = j * w, grain = this.doc.grain, gy = (y & GMASK) * GRAIN;
    const tr = ((j / T) | 0) * tw, tr2 = (((j + 1) / T) | 0) * tw;
    let any = false;
    for (let x = x0, q = 0; x < x1; x++, q += 3) {
      const u = (x - 0.5) / 2, i = u < 0 ? 0 : u | 0, tx = (i / T) | 0;
      if ((i & (T - 1)) === 0 || x === x0) {
        if (!this.tiles.has(tr + tx) && !this.tiles.has(tr2 + tx) && (((i + 1) / T) | 0) === tx) {
          // Skip a whole clear tile.
          const stop = Math.min(x1, (tx + 1) * T * 2 - 1);
          for (; x < stop; x++, q += 3) { out[q] = 1; out[q + 1] = 1; out[q + 2] = 1; }
          x--; q -= 3; continue;
        }
      }
      const fx = clamp(u - i), p = row + i, a = (1 - fx) * (1 - fy), b = fx * (1 - fy), c = (1 - fx) * fy, d = fx * fy;
      const g = grain[gy + (x & GMASK)]! / 255;
      const m = smooth(0.34, 0.62, M[p]! * a + M[p + 1]! * b + M[p + w]! * c + M[p + w + 1]! * d + (g - 0.5) * 0.12);
      if (m <= 0) { out[q] = 1; out[q + 1] = 1; out[q + 2] = 1; continue; }
      any = true;
      // Pigment sits thicker in the dips; strong colour hides the paper more.
      const r = R[p]! * a + R[p + 1]! * b + R[p + w]! * c + R[p + w + 1]! * d, gg = G[p]! * a + G[p + 1]! * b + G[p + w]! * c + G[p + w + 1]! * d, bb = B[p]! * a + B[p + 1]! * b + B[p + w]! * c + B[p + w + 1]! * d;
      const k = m * (1 + this.granulation * (0.5 - g) * (1.15 - 0.35 * Math.min(1, r + gg + bb)));
      out[q] = Math.exp(-r * k); out[q + 1] = Math.exp(-gg * k); out[q + 2] = Math.exp(-bb * k);
    }
    return any;
  }
  private rowBuf = new Float32Array(0);
  shade(x0: number, x1: number, y: number, out: Float32Array) {
    if (!this.tiles.size) return;
    const n = (x1 - x0) * 3;
    if (this.rowBuf.length < n) this.rowBuf = new Float32Array(n);
    if (this.film(x0, x1, y, this.rowBuf)) for (let q = 0; q < n; q++) out[q] = out[q]! * this.rowBuf[q]!;
  }

  /** Makes the film part of a layer's pixels. The colour is chosen to look the same on this paper. */
  bakeInto(px: Uint8Array, touch: (r: Rect) => void) {
    const d = this.doc, paper = d.paper.color;
    for (const t of [...this.tiles]) {
      const X = (t % this.tw) * T * 2, Y = ((t / this.tw) | 0) * T * 2;
      // A film pixel reads up to one grid cell away, so each tile owns pixels from 1 to 65.
      const r = { x0: X === 0 ? 0 : X + 1, y0: Y === 0 ? 0 : Y + 1, x1: Math.min(d.w, X + T * 2 + 1), y1: Math.min(d.h, Y + T * 2 + 1) };
      if (r.x0 >= r.x1 || r.y0 >= r.y1) continue;
      touch(r);
      const f = new Float32Array((r.x1 - r.x0) * 3);
      for (let y = r.y0; y < r.y1; y++) {
        if (!this.film(r.x0, r.x1, y, f)) continue;
        for (let x = r.x0, q = 0; x < r.x1; x++, q += 3) {
          const lo = Math.min(f[q]!, f[q + 1]!, f[q + 2]!);
          if (lo > 0.997) continue;
          const i = (y * d.w + x) * 4, a = px[i + 3]! / 255, na = 1 - (1 - a) * lo;
          for (let c = 0; c < 3; c++) { const v = px[i + c]! * a + paper[c]! * (1 - a); px[i + c] = clamp((v * f[q + c]! - paper[c]! * (1 - na)) / na, 0, 255) + 0.5; }
          px[i + 3] = na * 255 + 0.5;
        }
      }
    }
  }
  clear() {
    for (const t of this.tiles) { this.eachRow(t, (a, b) => { this.W.fill(0, a, b); this.M.fill(0, a, b); this.R.fill(0, a, b); this.G.fill(0, a, b); this.B.fill(0, a, b); }); const x = (t % this.tw) * T, y = ((t / this.tw) | 0) * T; this.markDirty(x, y, x + T, y + T); }
    this.tiles.clear();
  }
  save(): WetState {
    const tiles = new Map<number, Float32Array>();
    for (const t of this.tiles) {
      const out = new Float32Array(T * T * 5); let o = 0;
      for (const f of [this.W, this.M, this.R, this.G, this.B]) this.eachRow(t, (a, b) => { out.set(f.subarray(a, b), o); o += b - a; });
      tiles.set(t, out);
    }
    return { tiles, layerId: this.layerId };
  }
  load(s: WetState) {
    this.clear();
    this.layerId = s.layerId;
    for (const [t, data] of s.tiles) {
      let o = 0;
      for (const f of [this.W, this.M, this.R, this.G, this.B]) this.eachRow(t, (a, b) => { f.set(data.subarray(o, o + b - a), a); o += b - a; });
      this.tiles.add(t);
      const x = (t % this.tw) * T, y = ((t / this.tw) | 0) * T; this.markDirty(x, y, x + T, y + T);
    }
  }
}
