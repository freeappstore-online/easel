import { expect, it } from 'vitest';
import type { Sample } from './stroke';
import { Studio } from './studio';

const W = 300, H = 200, at = (x: number, y: number): Sample => ({ x, y, p: 0.6, tilt: 0, lean: 0 });
const go = (s: Studio, brush: string, pts: Sample[], size: number, flow: number, color: [number, number, number]) => { s.begin({ brush, size, flow, color, seed: 5 }, pts[0]!); s.move(pts.slice(1)); s.end(); };
it('a tap dyes a stitched shape, keeps its threads and leaves the next one alone', () => {
  const s = new Studio(W, H, 'cartridge'), row = (y: number, color: [number, number, number]) => go(s, 'em-satin', Array.from({ length: 50 }, (_, i) => at(30 + i * 4.8, y)), 50, 0.7, color);
  row(60, [217, 166, 46]); row(140, [43, 87, 160]);
  const was = s.doc.layer.px.slice(), shades = new Set<number>();
  go(s, 'tl-fill', [at(150, 60)], 4, 0.35, [200, 30, 30]);
  const now = s.doc.layer.px;
  let dyed = 0, all = 0;
  for (let q = 0; q < now.length; q += 4) {
    expect(now[q + 3]).toBe(was[q + 3]);
    if (q > 105 * W * 4) expect(now[q]).toBe(was[q]);
    else if (was[q + 3]! > 200) { all++; if (now[q]! > now[q + 1]! * 2) { dyed++; shades.add(now[q]!); } }
  }
  expect(dyed / all).toBeGreaterThan(0.95);
  expect(shades.size).toBeGreaterThan(20);
});
