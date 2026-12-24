/** Dry media and ink: marks that sit on the tooth of the paper, or flow from a nib. */
import { type Doc, dither, over } from './doc';
import { GMASK, GRAIN } from './paper';
import { type RGB, clamp, hash2, smooth, tileNoise } from './util';

export type DryKind = 'pencil' | 'charcoal' | 'pastel' | 'waxy' | 'ink' | 'marker' | 'eraser';

interface End { x: number; y: number; r: number; p: number }

/**
 * Draws the piece of a stroke between two points. The whole stroke shares one coverage mask, so going
 * back over the same spot in one movement does not make beads where the pieces meet.
 * `flat` squashes the tip to a chisel at angle `ang`.
 */
export function capsule(doc: Doc, a: End, b: End, color: RGB, kind: DryKind, flow: number, flat = 1, ang = 0) {
  const m = Math.max(a.r, b.r) + 2;
  const box = doc.touch(Math.min(a.x, b.x) - m, Math.min(a.y, b.y) - m, Math.max(a.x, b.x) + m, Math.max(a.y, b.y) + m);
  if (!box) return;
  const { w, mask, grain } = doc, px = doc.layer.px, ht = doc.layer.ht, [cr, cg, cb] = color;
  const co = Math.cos(ang), si = Math.sin(ang), kf = 1 / flat;
  const tr = (x: number, y: number): [number, number] => flat === 1 ? [x, y] : [x * co + y * si, (-x * si + y * co) * kf];
  const [ax, ay] = tr(a.x, a.y), [bx, by] = tr(b.x, b.y), vx = bx - ax, vy = by - ay, L = vx * vx + vy * vy || 1e-6;
  for (let y = box.y0; y < box.y1; y++) for (let x = box.x0; x < box.x1; x++) {
    let X = x + 0.5, Y = y + 0.5;
    if (flat !== 1) { const u = X * co + Y * si; Y = (-X * si + Y * co) * kf; X = u; }
    const t = clamp(((X - ax) * vx + (Y - ay) * vy) / L), dx = X - ax - vx * t, dy = Y - ay - vy * t, r = a.r + (b.r - a.r) * t, p = a.p + (b.p - a.p) * t;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist >= r + 0.7) continue;
    const i = y * w + x, g = grain[(y & GMASK) * GRAIN + (x & GMASK)]! / 255, d = dist / r;
    let c: number;
    if (kind === 'ink' || kind === 'marker') c = clamp(r + 0.5 - dist) * flow;
    else if (kind === 'eraser') c = clamp((r + 0.5 - dist) / Math.max(1, r * 0.25)) * flow;
    else if (kind === 'pencil') {
      // Light pressure only reaches the high points of the paper; more pressure fills the dips.
      const fine = hash2(x, y, 9), edge = r < 2.4 ? clamp(r + 0.5 - dist) : smooth(1.02, 0.45, d);
      const reach = 1.06 - (0.32 + 0.62 * p) * (0.55 + 0.45 * edge);
      c = smooth(reach - 0.52, reach + 0.34, g * 0.74 + fine * 0.26) * edge * (0.34 + 0.62 * p) * flow;
    } else if (kind === 'charcoal') {
      const clump = tileNoise(x / 5, y / 5, 4096, 71), fine = hash2(x, y, 5), edge = smooth(1.0, 0.72, d + (clump - 0.5) * 0.3);
      const reach = 0.98 - (0.28 + 0.66 * p);
      c = smooth(reach - 0.34, reach + 0.26, g * 0.64 + clump * 0.22 + fine * 0.14) * edge * (0.45 + 0.5 * p) * flow;
    } else if (kind === 'pastel') {
      const clump = tileNoise(x / 7, y / 7, 4096, 81), fine = hash2(x, y, 6), edge = smooth(1.0, 0.8, d + (clump - 0.5) * 0.34);
      const reach = 0.90 - (0.36 + 0.6 * p);
      c = smooth(reach - 0.10, reach + 0.13, g * 0.72 + clump * 0.16 + fine * 0.12) * edge * (0.72 + 0.26 * p) * flow;
    } else {
      // Oil pastel and crayon: waxy, dense, with bare specks.
      const clump = tileNoise(x / 4, y / 4, 4096, 91), edge = smooth(1.0, 0.82, d + (clump - 0.5) * 0.24);
      const reach = 0.70 - (0.40 + 0.5 * p);
      c = smooth(reach - 0.07, reach + 0.08, g * 0.75 + clump * 0.25) * edge * flow;
    }
    const was = mask[i]!;
    if (c <= was + 0.002) continue;
    mask[i] = c;
    const k = (c - was) / (1 - was), q = i * 4;
    if (kind === 'eraser') { px[q + 3] = dither(px[q + 3]! * (1 - k)); ht[i] = dither(ht[i]! * (1 - k)); continue; }
    if (kind === 'waxy') {
      const v = 1 + (tileNoise(x / 2.5, y / 2.5, 4096, 93) - 0.5) * 0.10;
      over(px, q, Math.min(255, cr * v), Math.min(255, cg * v), Math.min(255, cb * v), k);
      ht[i] = dither(ht[i]! + (30 + 34 * hash2(x >> 1, y >> 1, 3) - ht[i]!) * k * 0.8);
    } else if (kind === 'pastel') {
      const v = (hash2(x, y, 8) - 0.5) * 16;
      over(px, q, clamp(cr + v, 0, 255), clamp(cg + v, 0, 255), clamp(cb + v, 0, 255), k);
    } else if (kind === 'marker') {
      // Marker dye soaks in and darkens what is under it.
      const da = px[q + 3]! / 255;
      over(px, q, cr * (1 - da) + (cr * px[q]! / 255) * da, cg * (1 - da) + (cg * px[q + 1]! / 255) * da, cb * (1 - da) + (cb * px[q + 2]! / 255) * da, k);
    } else over(px, q, cr, cg, cb, k);
  }
}

/** A fingertip or paper stump: carries what it touches and lets it go further on. */
export class Smudge {
  private buf: Float32Array; private n: number; private has = false;
  private readonly doc: Doc; private readonly r: number; private readonly hold: number;
  constructor(doc: Doc, r: number, hold: number) { this.doc = doc; this.r = Math.max(2, r); this.hold = hold; this.n = Math.ceil(this.r) * 2 + 1; this.buf = new Float32Array(this.n * this.n * 5); }
  at(cx: number, cy: number, p: number) {
    const { doc, r, n, buf } = this, x0 = Math.round(cx) - ((n - 1) >> 1), y0 = Math.round(cy) - ((n - 1) >> 1);
    const box = doc.touch(x0, y0, x0 + n, y0 + n);
    if (!box) return;
    const { w, grain } = doc, px = doc.layer.px, ht = doc.layer.ht, hold = this.hold;
    for (let y = box.y0; y < box.y1; y++) for (let x = box.x0; x < box.x1; x++) {
      const d = Math.hypot(x - cx, y - cy) / r;
      if (d >= 1) continue;
      const i = y * w + x, q = i * 4, b = ((y - y0) * n + (x - x0)) * 5, a = px[q + 3]!;
      if (this.has) {
        const g = grain[(y & GMASK) * GRAIN + (x & GMASK)]! / 255, k = smooth(1, 0.35, d) * (0.35 + 0.6 * p) * (0.7 + 0.3 * g), ba = buf[b + 3]!, na = a + (ba - a) * k;
        if (na > 0.5) { const f = (ba * k) / na; for (let c = 0; c < 3; c++) px[q + c] = dither(px[q + c]! + (buf[b + c]! - px[q + c]!) * clamp(f)); }
        px[q + 3] = dither(na); ht[i] = dither(ht[i]! + (buf[b + 4]! * 0.9 - ht[i]!) * k);
      }
      const t = this.has ? 1 - hold : 1, A = px[q + 3]!, oa = buf[b + 3]!, nb = oa + (A - oa) * t, f = nb > 0 ? clamp((A * t) / nb) : 1;
      for (let c = 0; c < 3; c++) buf[b + c] = buf[b + c]! + (px[q + c]! - buf[b + c]!) * f;
      buf[b + 3] = nb; buf[b + 4] = buf[b + 4]! + (ht[i]! - buf[b + 4]!) * t;
    }
    this.has = true;
  }
}
