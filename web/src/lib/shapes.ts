/** Turns a shaky line, circle or box into the clean one the hand meant. */
export interface Pt { x: number; y: number }
export type Kind = 'line' | 'curve' | 'circle' | 'ellipse' | 'triangle' | 'box' | 'corners';
export interface Found { kind: Kind; pts: Pt[] }
const gap = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y), mix = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
export const lengthOf = (p: readonly Pt[]) => p.reduce((l, q, i) => (i ? l + gap(q, p[i - 1]!) : 0), 0);
/** The same path with points an even distance apart. */
export function even(p: readonly Pt[], step: number): Pt[] {
  const out = [p[0]!];
  let need = step;
  for (let i = 1; i < p.length; i++) {
    let a = p[i - 1]!, d = gap(a, p[i]!);
    while (d >= need) { a = mix(a, p[i]!, need / d); out.push(a); d = gap(a, p[i]!); need = step; }
    need -= d;
  }
  if (gap(out[out.length - 1]!, p[p.length - 1]!) > step * 0.2) out.push(p[p.length - 1]!);
  return out;
}
function off(q: Pt, a: Pt, b: Pt) { const l = gap(a, b); if (l < 1e-6) return gap(q, a); const t = Math.min(1, Math.max(0, ((q.x - a.x) * (b.x - a.x) + (q.y - a.y) * (b.y - a.y)) / (l * l))); return gap(q, mix(a, b, t)); }
/** The points where a path really turns. */
function corners(p: readonly Pt[], eps: number): Pt[] {
  const a = p[0]!, b = p[p.length - 1]!;
  let far = 0, at = 0;
  for (let i = 1; i < p.length - 1; i++) { const d = off(p[i]!, a, b); if (d > far) { far = d; at = i; } }
  return far <= eps ? [a, b] : [...corners(p.slice(0, at + 1), eps).slice(0, -1), ...corners(p.slice(at), eps)];
}
const missBy = (p: readonly Pt[], c: readonly Pt[]) => Math.sqrt(p.reduce((s, q) => { let d = Infinity; for (let i = 1; i < c.length; i++) d = Math.min(d, off(q, c[i - 1]!, c[i]!)); return s + d * d; }, 0) / p.length);
const snap = (a: number, to: number, within: number) => { const n = Math.round(a / to) * to; return Math.abs(a - n) < within ? n : a; };
const DEG = Math.PI / 180;

export function recognise(raw: readonly Pt[]): Found | null {
  const L = lengthOf(raw);
  if (raw.length < 3 || L < 40) return null;
  const p = even(raw, L / 72), a = p[0]!, b = p[p.length - 1]!, chord = gap(a, b);
  const xs = p.map((q) => q.x), ys = p.map((q) => q.y), D = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  if (Math.max(...p.map((q) => off(q, a, b))) < 0.07 * chord && L < chord * 1.25) {
    const t = snap(Math.atan2(b.y - a.y, b.x - a.x), 45 * DEG, 5 * DEG);
    return { kind: 'line', pts: [a, { x: a.x + Math.cos(t) * chord, y: a.y + Math.sin(t) * chord }] };
  }
  return chord < 0.2 * L ? closed(p, D) : open(p, L, D);
}
function open(p: Pt[], L: number, D: number): Found | null {
  // One smooth bend, by least squares on its middle handle.
  const a = p[0]!, b = p[p.length - 1]!, n = p.length - 1;
  let sx = 0, sy = 0, ss = 0;
  p.forEach((q, i) => { const t = i / n, k = 2 * t * (1 - t); sx += k * (q.x - (1 - t) ** 2 * a.x - t * t * b.x); sy += k * (q.y - (1 - t) ** 2 * a.y - t * t * b.y); ss += k * k; });
  const c = { x: sx / ss, y: sy / ss }, bend = Array.from({ length: 41 }, (_, i) => { const t = i / 40; return mix(mix(a, c, t), mix(c, b, t), t); });
  if (missBy(p, bend) < 0.018 * L) return { kind: 'curve', pts: bend };
  const k = corners(p, 0.06 * D);
  return k.length <= 8 && missBy(p, k) < 0.014 * L ? { kind: 'corners', pts: k } : null;
}
function closed(p: Pt[], D: number): Found | null {
  // Centre, size and lean of the area inside.
  let A = 0, cx = 0, cy = 0, xx = 0, yy = 0, xy = 0;
  const o = p[0]!;
  for (let i = 0; i < p.length; i++) {
    const u = p[i]!, v = p[(i + 1) % p.length]!, ux = u.x - o.x, uy = u.y - o.y, vx = v.x - o.x, vy = v.y - o.y, k = ux * vy - vx * uy;
    A += k / 2; cx += (ux + vx) * k / 6; cy += (uy + vy) * k / 6;
    xx += (ux * ux + ux * vx + vx * vx) * k / 12; yy += (uy * uy + uy * vy + vy * vy) * k / 12; xy += (ux * vy + 2 * ux * uy + 2 * vx * vy + vx * uy) * k / 24;
  }
  if (Math.abs(A) < 0.02 * D * D) return null;
  cx /= A; cy /= A; xx = xx / A - cx * cx; yy = yy / A - cy * cy; xy = xy / A - cx * cy;
  const mid = { x: cx + o.x, y: cy + o.y }, half = (xx + yy) / 2, diff = Math.hypot((xx - yy) / 2, xy);
  let r1 = 2 * Math.sqrt(half + diff), r2 = 2 * Math.sqrt(Math.max(1e-6, half - diff)), lean = snap(Math.atan2(2 * xy, xx - yy) / 2, 90 * DEG, 10 * DEG);
  const miss = Math.sqrt(p.reduce((s, q) => { const x = q.x - mid.x, y = q.y - mid.y, u = (x * Math.cos(lean) + y * Math.sin(lean)) / r1, v = (y * Math.cos(lean) - x * Math.sin(lean)) / r2; return s + (Math.hypot(u, v) - 1) ** 2; }, 0) / p.length);
  if (miss < 0.09) {
    const round = r1 / r2 < 1.2;
    if (round) { r1 = r2 = Math.sqrt(r1 * r2); lean = 0; }
    // Starts where the hand did and goes the same way round. A little past the start hides the join.
    const from = Math.atan2(((o.y - mid.y) * Math.cos(lean) - (o.x - mid.x) * Math.sin(lean)) / r2, ((o.x - mid.x) * Math.cos(lean) + (o.y - mid.y) * Math.sin(lean)) / r1);
    return { kind: round ? 'circle' : 'ellipse', pts: Array.from({ length: 101 }, (_, i) => { const t = from + Math.sign(A) * (i / 98) * Math.PI * 2, u = Math.cos(t) * r1, v = Math.sin(t) * r2; return { x: mid.x + u * Math.cos(lean) - v * Math.sin(lean), y: mid.y + u * Math.sin(lean) + v * Math.cos(lean) }; }) };
  }
  // Going round from the point furthest out, which has to be a corner.
  const at = p.reduce((m, q, i) => (gap(q, mid) > gap(p[m]!, mid) ? i : m), 0), loop = [...p.slice(at), ...p.slice(0, at + 1)], k = corners(loop, 0.085 * D);
  if (k.length < 4 || k.length > 13 || missBy(loop, k) > 0.035 * D) return null;
  if (k.length !== 5) return { kind: k.length === 4 ? 'triangle' : 'corners', pts: k };
  const [c0, c1, c2, c3] = k as [Pt, Pt, Pt, Pt], turn = (u: Pt, v: Pt, w: Pt) => { const x = Math.atan2(w.y - v.y, w.x - v.x) - Math.atan2(v.y - u.y, v.x - u.x); return Math.abs(Math.abs(Math.atan2(Math.sin(x), Math.cos(x))) - Math.PI / 2); };
  if (Math.max(turn(c0, c1, c2), turn(c1, c2, c3), turn(c2, c3, c0), turn(c3, c0, c1)) > 22 * DEG) return { kind: 'corners', pts: k };
  let w = (gap(c0, c1) + gap(c2, c3)) / 2, h = (gap(c1, c2) + gap(c3, c0)) / 2;
  if (Math.max(w, h) / Math.min(w, h) < 1.13) w = h = (w + h) / 2;
  const tilt = snap(Math.atan2(c1.y - c0.y + c2.y - c3.y, c1.x - c0.x + c2.x - c3.x), 90 * DEG, 9 * DEG), hand = Math.sign(A), m = { x: (c0.x + c1.x + c2.x + c3.x) / 4, y: (c0.y + c1.y + c2.y + c3.y) / 4 };
  const at4 = (u: number, v: number): Pt => ({ x: m.x + u * w * Math.cos(tilt) - v * hand * h * Math.sin(tilt), y: m.y + u * w * Math.sin(tilt) + v * hand * h * Math.cos(tilt) });
  return { kind: 'box', pts: [at4(-0.5, -0.5), at4(0.5, -0.5), at4(0.5, 0.5), at4(-0.5, 0.5), at4(-0.5, -0.5)] };
}
