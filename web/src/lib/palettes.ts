/** Starting colours for each style, after the paints its painters used. */
import type { MediumId } from '../engine/brushes';
import type { RGB } from '../engine/util';

export const PALETTES: Record<MediumId, readonly string[]> = {
  vangogh: ['#1d2f66', '#2a5db0', '#5b9fd0', '#bcd9de', '#1f6b57', '#7f9130', '#f4c21f', '#f6e3a0', '#e4812a', '#c23b22', '#5c3b25', '#1c2130'],
  oil: ['#f4efe2', '#e9b63a', '#c98a2b', '#a5461f', '#b3202c', '#7a1f3d', '#2b3f8c', '#2f7fa8', '#2d6a4a', '#7d8747', '#6b4a2f', '#231f20'],
  water: ['#24408e', '#3f86c6', '#58b0b8', '#2f7d5b', '#8aa23a', '#f0c33c', '#ea8f3c', '#d9503f', '#b8396f', '#6d4a94', '#8a5a34', '#3e4557'],
  pencil: ['#2e2e32', '#5a5a60', '#8c8c92', '#8a3324', '#c4502e', '#dc9a35', '#e6c84a', '#4d7c43', '#2c6e7f', '#2f4f9b', '#6a4590', '#6b4630'],
  dots: ['#2c4fa3', '#5f8fd0', '#8bbfd9', '#3c8f6b', '#93b04a', '#f2d14e', '#f3a24a', '#ea6f52', '#d9789f', '#9a7cc0', '#f3e6d3', '#4a4470'],
  charcoal: ['#1b1a1c', '#3a383b', '#625f62', '#8f8b8c', '#c6c1bd', '#f5f1ea', '#7d2f20', '#a8512f', '#5a3423', '#c79a6b', '#33475f', '#4a4f3f'],
  pastel: ['#f7f2e8', '#f3cf6b', '#ef9f63', '#e2695a', '#d97aa0', '#a886c9', '#6b84cf', '#69b3cf', '#6fb59a', '#9dbb63', '#8a5b46', '#33303a'],
  ink: ['#15151a', '#1f2f5c', '#4a2a22', '#8f1d22', '#1d4f42', '#5b5b66', '#e0402f', '#f08a24', '#f5cb2e', '#3aa35c', '#2f7fd0', '#8a4fc0'],
};
/** What each brush's sample is painted with. */
export const SAMPLE: Record<MediumId, readonly [string, string]> = {
  vangogh: ['#2a5db0', '#f4c21f'], oil: ['#b3202c', '#e9b63a'], water: ['#24408e', '#58b0b8'], pencil: ['#2e2e32', '#c4502e'],
  dots: ['#5f8fd0', '#f3a24a'], charcoal: ['#1b1a1c', '#7d2f20'], pastel: ['#e2695a', '#f3cf6b'], ink: ['#15151a', '#8f1d22'],
};
export const toRgb = (hex: string): RGB => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
export const toHex = (c: readonly number[]) => `#${c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
export const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

export interface Hsv { h: number; s: number; v: number }
export function toHsv(hex: string): Hsv {
  const [r, g, b] = toRgb(hex).map((x) => x / 255) as unknown as RGB, hi = Math.max(r, g, b), d = hi - Math.min(r, g, b);
  const h = d === 0 ? 0 : hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: hi === 0 ? 0 : d / hi, v: hi };
}
export function fromHsv({ h, s, v }: Hsv): string {
  const f = (n: number) => { const k = (n + h / 60) % 6; return (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255; };
  return toHex([f(5), f(3), f(1)]);
}
/** Names a colour for people who can't see it. */
export function nameOf(hex: string): string {
  const { h, s, v } = toHsv(hex);
  if (v < 0.16) return 'Black';
  if (s < 0.1) return v > 0.92 ? 'White' : v > 0.62 ? 'Light grey' : 'Grey';
  const hue = h < 14 || h >= 346 ? 'red' : h < 42 ? (v < 0.62 ? 'brown' : 'orange') : h < 68 ? 'yellow' : h < 160 ? 'green' : h < 195 ? 'teal' : h < 255 ? 'blue' : h < 292 ? 'purple' : 'pink';
  const tone = v < 0.45 ? 'Dark ' : s < 0.35 && v > 0.75 ? 'Pale ' : '';
  return tone ? tone + hue : hue.charAt(0).toUpperCase() + hue.slice(1);
}
