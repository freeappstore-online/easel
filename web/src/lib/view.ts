/** Where the painting sits on the screen, and turning touches into brush samples. */
export interface View { k: number; x: number; y: number }
export interface Box { w: number; h: number }
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export type LayoutKind = 'wide' | 'dock' | 'side';
export const desktopPointer = () => matchMedia('(pointer: fine) and (hover: hover)');
export function layoutKind(width: number, height: number, desktop: boolean): LayoutKind {
  if ((width >= 1024 && height >= 600) || (desktop && width >= 960 && height >= 480)) return 'wide';
  return width > height && height < 600 ? 'side' : 'dock';
}

export function fit(page: Box, stage: Box, pad = 10): View {
  const k = Math.min((stage.w - pad * 2) / page.w, (stage.h - pad * 2) / page.h);
  const s = Math.max(0.02, k);
  return { k: s, x: (stage.w - page.w * s) / 2, y: (stage.h - page.h * s) / 2 };
}
/** Keeps some of the page in reach, whatever the pinch did. */
export function keep(v: View, page: Box, stage: Box): View {
  const min = fit(page, stage).k * 0.5, k = clamp(v.k, min, 8), m = 60;
  return { k, x: clamp(v.x, m - page.w * k, stage.w - m), y: clamp(v.y, m - page.h * k, stage.h - m) };
}
export function zoomAt(v: View, cx: number, cy: number, by: number): View {
  return { k: v.k * by, x: cx - (cx - v.x) * by, y: cy - (cy - v.y) * by };
}

export interface Tilted { pointerType: string; pressure: number; tiltX?: number; tiltY?: number; altitudeAngle?: number; azimuthAngle?: number }
/** How far a pen leans, 0 to 1, and which way. */
export function tiltOf(e: Tilted): { tilt: number; lean: number } {
  if (e.pointerType !== 'pen') return { tilt: 0, lean: 0 };
  if (typeof e.altitudeAngle === 'number' && typeof e.azimuthAngle === 'number') return { tilt: clamp(1 - e.altitudeAngle / (Math.PI / 2), 0, 1), lean: e.azimuthAngle };
  const tx = Math.tan(((e.tiltX ?? 0) * Math.PI) / 180), ty = Math.tan(((e.tiltY ?? 0) * Math.PI) / 180);
  return { tilt: clamp(Math.atan(Math.hypot(tx, ty)) / (Math.PI / 2), 0, 1), lean: Math.atan2(ty, tx) };
}
/** Fingers and mice have no pressure, so speed stands in for it: slow is heavy, fast is light. */
export class Hand {
  private x = 0; private y = 0; private t = 0; private p = 0.5; private on = false;
  start(x: number, y: number, t: number) { this.x = x; this.y = y; this.t = t; this.p = 0.5; this.on = true; return this.p; }
  next(x: number, y: number, t: number): number {
    if (!this.on) return this.start(x, y, t);
    const dt = Math.max(1, t - this.t), v = Math.hypot(x - this.x, y - this.y) / dt;
    const want = clamp(0.88 - v * 0.26, 0.32, 0.88);
    this.p += (want - this.p) * Math.min(1, dt / 90);
    this.x = x; this.y = y; this.t = t;
    return this.p;
  }
}
/** Follows a shaky hand a little behind, which smooths it. Slow or fast, it lags by the same time. */
export class Steady {
  private x = 0; private y = 0; private t = 0;
  constructor(private readonly by: number) {}
  start(x: number, y: number, t: number) { this.x = x; this.y = y; this.t = t; }
  next(x: number, y: number, t: number): { x: number; y: number } {
    if (this.by <= 0) return { x, y };
    const dt = Math.max(0, t - this.t), k = 1 - Math.exp(-dt / (12 + 210 * this.by * this.by));
    this.t = Math.max(t, this.t); this.x += (x - this.x) * k; this.y += (y - this.y) * k;
    return { x: this.x, y: this.y };
  }
  /** How far behind it is. */
  behind(x: number, y: number) { return this.by <= 0 ? 0 : Math.hypot(x - this.x, y - this.y); }
}
/** Pens rarely reach full pressure, so ease the curve a little. */
export const penPressure = (p: number) => clamp(Math.pow(p, 0.8) * 1.08, 0.02, 1);
