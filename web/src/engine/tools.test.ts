import { describe, expect, it } from 'vitest';
import { recognise } from '../lib/shapes';
import { Steady } from '../lib/view';
import { thin } from '../lib/film';
import { type Tools, restore } from '../lib/store';
import type { StrokeSettings } from './marks';
import type { Sample } from './stroke';
import { Studio } from './studio';
import { SYMMETRIES, copies } from './tools';

const W = 300, H = 200;
const make = () => new Studio(W, H, 'cartridge');
const at = (x: number, y: number, p = 0.6): Sample => ({ x, y, p, tilt: 0, lean: 0 });
const set = (brush: string, more: Partial<StrokeSettings> = {}): StrokeSettings => ({ brush, size: 12, flow: 0.5, color: [200, 30, 30], seed: 5, ...more });
const look = (s: Studio) => { const o = new Uint8ClampedArray(W * H * 4); s.doc.render({ x0: 0, y0: 0, x1: W, y1: H }, o); return Buffer.from(o); };
const go = (s: Studio, b: string, pts: Sample[], more: Parameters<typeof set>[1] & { symmetry?: never } = {}) => { s.begin(set(b, more), pts[0]!); s.move(pts.slice(1)); s.end(); };
const alpha = (s: Studio, x: number, y: number) => s.doc.layer.px[(y * W + x) * 4 + 3]!;
/** A box drawn in ink, with a gap in its top edge. */
const box = (s: Studio, gap = 0) => { const l = (a: [number, number], b: [number, number]) => go(s, 'in-fine', Array.from({ length: 41 }, (_, i) => at(a[0] + ((b[0] - a[0]) * i) / 40, a[1] + ((b[1] - a[1]) * i) / 40, 0.9)), { size: 8, flow: 1, color: [10, 10, 10] }); l([60, 40], [150 - gap / 2, 40]); l([150 + gap / 2, 40], [240, 40]); l([240, 40], [240, 160]); l([240, 160], [60, 160]); l([60, 160], [60, 40]); };

describe('fill', () => {
  it('stays inside a closed line and undoes', () => {
    const s = make(); box(s); const was = look(s);
    go(s, 'tl-fill', [at(150, 100)], { size: 1, flow: 0.35 });
    expect([...s.doc.layer.px.subarray((100 * W + 150) * 4, (100 * W + 150) * 4 + 4)]).toEqual([200, 30, 30, 255]);
    expect(alpha(s, 20, 20)).toBe(0); s.undo(); expect(look(s).equals(was)).toBe(true);
  });
  it('closes a small gap when asked', () => {
    const open = make(); box(open, 14); go(open, 'tl-fill', [at(150, 100)], { size: 1, flow: 0.35 }); expect(alpha(open, 20, 20)).toBe(255);
    const shut = make(); box(shut, 14); go(shut, 'tl-fill', [at(150, 100)], { size: 14, flow: 0.35 }); expect(alpha(shut, 20, 20)).toBe(0); expect(alpha(shut, 150, 100)).toBe(255); expect(alpha(shut, 72, 52)).toBe(255);
  });
});
describe('symmetry', () => {
  it('draws the right number of copies, the hand first', () => { expect(SYMMETRIES.map((s) => copies(s.id, 10, 10).length)).toEqual([1, 2, 4, 6, 12]); for (const s of SYMMETRIES) expect(copies(s.id, 100, 100)[0]!.at(at(20, 30))).toMatchObject({ x: 20, y: 30 }); });
  it('four ways reaches every quarter', () => { const s = make(); s.begin({ ...set('in-marker', { size: 20, flow: 1 }), symmetry: 'quarters' }, at(40, 40)); s.move([at(60, 40), at(80, 40)]); s.end(); for (const [x, y] of [[60, 40], [239, 40], [60, 159], [239, 159]] as const) expect(alpha(s, x, y)).toBeGreaterThan(60); });
});
describe('moving paint', () => {
  for (const id of ['tl-push', 'tl-twirl', 'tl-swell', 'tl-pinch']) it(`${id} changes the picture and undoes exactly`, () => {
    const s = make(); box(s); const was = look(s), pts = [at(70, 60), ...Array.from({ length: 12 }, (_: unknown, i: number) => at(70 + i * 4, 60 + i * 2))];
    go(s, id, pts, { size: 90, flow: 0.8 }); const now = look(s); expect(now.equals(was)).toBe(false);
    s.undo(); expect(look(s).equals(was)).toBe(true); s.redo(); expect(look(s).equals(now)).toBe(true);
  });
  it('push carries paint the way the hand goes', () => { const s = make(); box(s); go(s, 'tl-push', Array.from({ length: 16 }, (_: unknown, i: number) => at(60 + i * 2, 100)), { size: 120, flow: 1 }); expect(alpha(s, 60, 100)).toBeLessThan(40); expect([75, 80, 85, 90].some((x) => alpha(s, x, 100) > 120)).toBe(true); });
});
describe('locked layers', () => {
  const row = (y: number) => Array.from({ length: 30 }, (_, i) => at(20 + i * 9, y));
  for (const id of ['oil-flat', 'wc-wash', 'pc-shade', 'sp-soft', 'ps-soft', 'em-satin', 'mo-tile']) it(`${id} stays inside what is painted`, async () => {
    const s = make(); box(s); go(s, 'tl-fill', [at(150, 100)], { size: 1, flow: 0.35, color: [240, 220, 90] });
    s.act({ do: 'set', index: 0, props: { locked: true } });
    const a = s.doc.layer.px.filter((_, i) => i % 4 === 3), was = look(s);
    go(s, id, row(100), { size: 60, flow: 0.8, color: [20, 40, 160] }); expect(look(s).equals(was)).toBe(false);
    const again = await Studio.open(await s.save()); expect(again.state().layers[0]!.locked).toBe(true);
    await s.settle();
    expect(Buffer.from(s.doc.layer.px.filter((_, i) => i % 4 === 3)).equals(Buffer.from(a))).toBe(true);
    expect(Buffer.from(again.doc.layer.px.filter((_, i) => i % 4 === 3)).equals(Buffer.from(a))).toBe(true);
  });
  it('the eraser still works', () => { const s = make(); box(s); s.act({ do: 'set', index: 0, props: { locked: true } }); go(s, 'eraser', [at(60, 80), at(60, 100), at(60, 120)], { size: 40, flow: 1 }); expect(alpha(s, 60, 100)).toBeLessThan(20); });
});
describe('perfect shapes', () => {
  const wob = (i: number) => Math.sin(i * 1.7) * 2.2, ring = (rx: number, ry: number, n = 60) => Array.from({ length: n + 1 }, (_, i) => ({ x: 200 + Math.cos((i / n) * 6.2) * rx + wob(i), y: 200 + Math.sin((i / n) * 6.2) * ry + wob(i + 9) }));
  const path = (c: [number, number][]) => c.slice(1).flatMap((b, i) => Array.from({ length: 25 }, (_, k) => ({ x: c[i]![0] + ((b[0] - c[i]![0]) * k) / 25 + wob(k + i), y: c[i]![1] + ((b[1] - c[i]![1]) * k) / 25 + wob(k * 2 + i) })));
  it.each([
    ['line', path([[10, 100], [300, 108]])], ['circle', ring(80, 84)], ['ellipse', ring(120, 60)], ['box', path([[50, 50], [250, 56], [246, 180], [52, 176], [50, 54]])],
    ['triangle', path([[150, 40], [260, 220], [40, 215], [148, 44]])], ['curve', Array.from({ length: 50 }, (_, i) => ({ x: 20 + i * 5, y: 200 - Math.sin((i / 49) * Math.PI) * 60 + wob(i) }))], ['corners', path([[20, 200], [120, 40], [220, 200]])],
  ] as const)('sees a %s', (kind, pts) => { expect(recognise(pts)?.kind).toBe(kind); });
  it('levels a nearly level line', () => { const f = recognise(path([[10, 100], [300, 108]]))!; expect(f.pts[1]!.y).toBeCloseTo(f.pts[0]!.y, 5); });
  it('leaves a scribble alone', () => { expect(recognise(Array.from({ length: 200 }, (_, i) => ({ x: 100 + i + Math.sin(i / 4) * 50, y: 100 + Math.cos(i / 5) * 50 })))).toBeNull(); });
});
describe('the hand and what is remembered', () => {
  it('a steady hand is smoother and arrives', () => { const s = new Steady(0.8); s.start(0, 0, 0); let most = 0; for (let i = 1; i <= 60; i++) most = Math.max(most, Math.abs(s.next(i * 4, i % 2 ? 8 : -8, i * 16).y)); expect(most).toBeLessThan(3); for (let i = 0; i < 60; i++) s.next(240, 0, 1000 + i * 33); expect(s.behind(240, 0)).toBeLessThan(0.5); });
  it('shows brushes remembered by older versions and fills an empty history', () => {
    const last = { oil: 'oil-flat', water: 'wc-wash', pencil: 'pc-4b' };
    const saved = { brush: 'oil-flat', color: '#112233', recent: ['#112233'], erasing: true, mirror: true, set: {}, last } as unknown as Tools;
    expect(restore(saved)).toEqual({ brush: 'oil-flat', color: '#112233', recent: ['#112233'], recentTools: ['oil-flat', 'pc-4b', 'wc-wash'], set: {}, last, tool: '', symmetry: 'off', shapes: false, steady: 0 });
    expect(restore({ ...saved, recentTools: [] }).recentTools).toEqual(['oil-flat', 'pc-4b', 'wc-wash']);
  });
  it('restores up to eight distinct and available recent tools in order', () => {
    const recentTools = ['unknown', 'pick', 'oil-flat', 'tl-fill', 'oil-flat', 42, 'eraser', 'vg-flow', 'oil-round', 'wc-round', 'pc-hb', 'pc-4b'];
    const t = restore({ brush: 'oil-flat', color: '#112233', recent: [], set: {}, last: {}, tool: '', symmetry: 'off', shapes: false, steady: 0, recentTools });
    expect(t.recentTools).toEqual(['pick', 'oil-flat', 'tl-fill', 'eraser', 'vg-flow', 'oil-round', 'wc-round', 'pc-hb']);
  });
  it('long films keep both ends', () => { const l = Array.from({ length: 241 }, (_, i) => i), t = thin(l, 240); expect(t.length).toBeLessThan(170); expect(t[0]).toBe(0); expect(t.at(-1)).toBe(240); expect(thin(l.slice(0, 240), 240).length).toBe(240); });
});
