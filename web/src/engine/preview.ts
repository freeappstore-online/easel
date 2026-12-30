/** A little sample of what each brush does, painted by the brush itself. */
import { brushOf, startStroke } from './brushes';
import { Doc } from './doc';
import type { PaperId } from './paper';
import type { RGB } from './util';
import { Water } from './water';

export const PREVIEW_W = 220, PREVIEW_H = 72;

/** Brushes that show themselves better broad: width, height on the card, swing, and where they start and stop. */
const BIG: Record<string, [number, number, number, number, number]> = {
  'sp-soft': [46, 36, 9, 24, 196], 'sp-fat': [26, 26, 7, 20, 200], 'sp-mop': [16, 22, 6, 20, 200], 'ne-ribbon': [44, 36, 10, 10, 210], 'ne-aurora': [72, 58, 5, 6, 214], 'ne-star': [54, 36, 6, 20, 200], 'ne-glow': [44, 36, 9, 26, 194],
  'po-dots': [46, 36, 5, 24, 196], 'po-lines': [46, 36, 5, 24, 196], 'po-outline': [20, 36, 12, 20, 200],
  'mo-tile': [48, 36, 6, 12, 208], 'mo-broken': [54, 36, 4, 20, 200], 'mo-pebble': [54, 36, 4, 20, 200], 'mo-glass': [76, 36, 0, 10, 210], 'mo-lead': [9, 36, 13, 16, 204],
  'wb-line': [18, 36, 13, 16, 204], 'wb-flat': [42, 36, 5, 26, 194], 'wb-fade': [58, 38, 0, 6, 214], 'wb-waves': [72, 36, 0, 14, 206], 'wb-foam': [58, 36, 4, 26, 194],
  'go-leaf': [54, 36, 3, 24, 196], 'go-spiral': [60, 36, 3, 14, 206], 'go-ornament': [62, 36, 0, 12, 208], 'go-line': [10, 36, 13, 16, 204], 'go-dust': [40, 36, 8, 22, 198],
  'en-hatch': [46, 36, 6, 24, 196], 'en-cross': [46, 36, 6, 24, 196], 'en-round': [36, 36, 9, 20, 200], 'en-dots': [48, 36, 6, 24, 196],
  'em-satin': [32, 36, 9, 20, 200], 'em-fill': [44, 36, 6, 14, 206], 'em-cross': [50, 36, 4, 24, 196], 'em-chain': [22, 36, 10, 18, 202], 'em-run': [15, 36, 12, 16, 204],
};

export function preview(id: string, color: RGB, other: RGB, paper: PaperId): Uint8ClampedArray<ArrayBuffer> {
  const d = new Doc(PREVIEW_W, PREVIEW_H, paper), water = new Water(d), def = brushOf(id);
  water.layerId = d.layer.id; d.overlay = water;
  const run = (brush: string, size: number, c: RGB, pts: [number, number, number][], flow?: number) => {
    d.clearMask();
    const s = startStroke(d, water, { brush, size, flow: flow ?? brushOf(brush).flow, color: c, seed: 12 });
    for (const [x, y, p] of pts) s.add({ x, y, p, tilt: 0, lean: 0 });
    s.end();
  };
  const wave = (y: number, amp: number, x0 = 16, x1 = 204): [number, number, number][] => Array.from({ length: 41 }, (_, i) => { const t = i / 40; return [x0 + (x1 - x0) * t, y - Math.sin(t * Math.PI * 2) * amp, 0.25 + 0.7 * Math.sin(t * Math.PI)]; });
  const still = (x: number, y: number): [number, number, number][] => [[x, y, 0.8]];
  if (/smudge|blend/.test(id)) {
    const under = id === 'oil-blend' ? 'oil-flat' : id === 'ps-smudge' ? 'ps-soft' : 'ch-stick';
    run(under, 40, color, [[14, 36, 0.8], [104, 36, 0.8]], 0.8);
    if (id !== 'ch-smudge') run(under, 40, other, [[120, 36, 0.8], [206, 36, 0.8]], 0.8);
    run(id, 30, color, wave(36, 7, 50, 180));
  } else if (id === 'wc-clean') { run('wc-wash', 46, color, wave(36, 3, 26, 194)); for (let i = 0; i < 5; i++) run(id, 26, color, [[70, 36, 0.8], [130, 34, 0.8]], 1); for (let i = 0; i < 10; i++) water.step(1); }
  else if (id === 'wc-drop') { run('wc-wash', 50, other, wave(36, 2, 28, 192)); run(id, 24, color, still(66, 34), 1); run(id, 32, color, still(112, 40), 1); run(id, 20, color, still(156, 32), 1); for (let i = 0; i < 9; i++) water.step(1); }
  else if (id === 'wc-splat') { run(id, 66, color, [[30, 36, 0.8], [190, 36, 0.8]]); run(id, 60, other, [[190, 36, 0.8], [30, 34, 0.8]]); }
  else if (id === 'vg-swirl') { for (const x of [42, 110, 178]) run(id, 9, x === 110 ? other : color, [[x, 36, 0.8], [x + 29, 36, 0.8]]); }
  else if (BIG[id]) { const [size, y, amp, x0, x1] = BIG[id]!; run(id, size, color, wave(y, amp, x0, x1)); }
  else if (id === 'po-burst') { run(id, 60, color, [[110, 36, 0.8], [196, 36, 0.8]]); }
  else if (id === 'sp-splash') { run(id, 62, other, still(168, 38)); run(id, 78, color, still(76, 36)); }
  else if (/^(vg-flow|vg-dash|im-)/.test(id)) run(id, 50, color, wave(36, 7, 18, 202));
  else {
    const size = Math.min(34, Math.max(def.min, def.medium === 'pencil' && id !== 'pc-shade' ? def.size * 1.3 : def.size * 0.6));
    run(id, size, id === 'pc-colour' ? other : color, wave(36, id === 'wc-wash' ? 4 : 13));
    if (id.startsWith('wc')) for (let i = 0; i < 24; i++) water.step(1);
  }
  const out = new Uint8ClampedArray(PREVIEW_W * PREVIEW_H * 4);
  d.render({ x0: 0, y0: 0, x1: PREVIEW_W, y1: PREVIEW_H }, out);
  return out;
}
