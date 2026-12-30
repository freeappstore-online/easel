import { describe, expect, it } from 'vitest';
import { BRUSHES, MEDIA } from './brushes';
import type { Sample } from './stroke';
import { MAX_LAYERS, Studio } from './studio';

const at = (x: number, y: number, p = 0.7): Sample => ({ x, y, p, tilt: 0, lean: 0 });
const row = (y: number, n = 12): Sample[] => Array.from({ length: n }, (_, i) => at(40 + (i * 220) / n, y + Math.sin(i) * 6));
const set = (brush: string, extra = {}) => ({ brush, size: BRUSHES.find((b) => b.id === brush)?.size ?? 40, flow: 0.8, color: [40, 80, 190] as [number, number, number], seed: 5, ...extra });
const draw = (s: Studio, brush: string, y = 100, extra = {}) => { const ps = row(y); s.begin(set(brush, extra), ps[0]!); s.move(ps.slice(1)); s.end(); };
const look = (s: Studio) => Buffer.from(s.picture().data);
const make = (paper: 'linen' | 'cold' = 'linen') => new Studio(300, 200, paper);

describe('brushes', () => {
  it.each(BRUSHES.filter((b) => !/smudge|blend|clean/.test(b.id)).map((b) => b.id))('%s leaves a mark, and undo and redo are exact', (id) => {
    const s = make(), blank = look(s);
    draw(s, id);
    const drawn = look(s);
    expect(drawn.equals(blank)).toBe(false);
    s.undo(); expect(look(s).equals(blank)).toBe(true);
    s.redo(); expect(look(s).equals(drawn)).toBe(true);
  });
  it('smudging, blending, clean water and the eraser change what is there', () => {
    for (const id of ['ch-smudge', 'ps-smudge', 'oil-blend', 'eraser']) {
      const s = make(); draw(s, 'oil-flat', 90); draw(s, 'oil-flat', 130, { color: [220, 40, 30] });
      const was = look(s); draw(s, id, 110); expect(look(s).equals(was), id).toBe(false);
      s.undo(); expect(look(s).equals(was), id).toBe(true);
    }
  });
  it('a tap with any brush leaves a mark', () => {
    for (const b of BRUSHES.filter((x) => !/smudge|blend|clean/.test(x.id))) { const s = make(), was = look(s); s.begin(set(b.id), at(150, 100)); s.end(); expect(look(s).equals(was), b.id).toBe(false); }
  });
  it('strokes off the page and across its edges are safe', () => {
    for (const b of BRUSHES) { const s = make(); s.begin(set(b.id), at(-80, -60)); s.move([at(-10, 20), at(150, 100), at(420, 260), at(900, 900)]); s.end(); s.frame(); }
  });
  it('every style has brushes of its own', () => { for (const m of MEDIA) expect(BRUSHES.filter((b) => b.medium === m.id).length).toBeGreaterThan(2); });
});

describe('watercolour', () => {
  it('spreads while wet, dries, and keeps its look when it dries', () => {
    const s = make('cold');
    draw(s, 'wc-wash');
    const wet = look(s);
    for (let i = 0; i < 20; i++) s.tick();
    expect(look(s).equals(wet)).toBe(false);
    let n = 0;
    while (s.water.wet && n++ < 2500) s.tick();
    expect(s.water.wet).toBe(false);
    expect(s.undo()).toBe(true);
    expect(look(s).equals(look(make('cold')))).toBe(true);
  });
  it('undo goes back through strokes laid wet on wet', () => {
    const s = make('cold'), blank = look(s);
    draw(s, 'wc-wash', 80); for (let i = 0; i < 5; i++) s.tick();
    const one = look(s);
    draw(s, 'wc-drop', 80, { color: [200, 40, 30] });
    for (let i = 0; i < 1500 && s.water.wet; i++) s.tick();
    s.undo(); expect(look(s).equals(one)).toBe(true);
    expect(s.tick()).toBe(false);
    s.undo(); expect(look(s).equals(blank)).toBe(true);
    s.redo(); s.redo(); expect(s.water.wet).toBe(false);
  });
  it('changing to a dry brush dries the wash into its own undo step', () => {
    const s = make('cold'), blank = look(s);
    draw(s, 'wc-wash', 80); draw(s, 'pc-hb', 120);
    s.undo(); s.undo(); expect(look(s).equals(blank)).toBe(true);
  });
});

describe('layers', () => {
  it('adds, copies, moves, clears, deletes, and undoes each', () => {
    const s = make();
    draw(s, 'oil-flat');
    s.act({ do: 'add' }); draw(s, 'pc-4b', 60);
    s.act({ do: 'copy' });
    expect(s.state().layers.map((l) => l.name)).toEqual(['Layer 1', 'Layer 2', 'Layer 2 copy']);
    s.act({ do: 'move', to: 0 }); expect(s.state().layers[0]!.name).toBe('Layer 2 copy');
    const was = look(s);
    s.act({ do: 'delete' }); s.act({ do: 'clear' });
    s.undo(); s.undo(); expect(look(s).equals(was)).toBe(true);
    for (let i = 0; i < 12; i++) s.act({ do: 'add' });
    expect(s.state().layers.length).toBe(MAX_LAYERS);
  });
  it('merging down looks the same', () => {
    const s = make(); draw(s, 'oil-flat', 100); s.act({ do: 'add' }); draw(s, 'ps-soft', 110, { color: [230, 180, 40] }); s.act({ do: 'set', index: 1, props: { opacity: 0.6 } });
    s.setRelief(0);
    const a = look(s); s.act({ do: 'merge' }); const b = look(s);
    let worst = 0; for (let i = 0; i < a.length; i++) worst = Math.max(worst, Math.abs(a[i]! - b[i]!));
    expect(s.state().layers.length).toBe(1); expect(worst).toBeLessThanOrEqual(4);
  });
  it('never draws on a hidden layer', () => { const s = make(); s.act({ do: 'set', index: 0, props: { visible: false } }); expect(s.begin(set('oil-flat'), at(50, 50))).toBe(false); });
});

describe('files', () => {
  it('opens exactly what was saved, wet paint included', async () => {
    const s = make('cold'); draw(s, 'oil-flat', 150); s.act({ do: 'add' }); draw(s, 'wc-wash', 70); s.setRelief(0.3);
    const file = await s.save(), again = await Studio.open(file);
    expect(s.water.wet).toBe(true);
    expect(again.state().layers.length).toBe(2); expect(again.state().relief).toBe(0.3);
    const a = look(s), b = look(again); let sum = 0; for (let i = 0; i < a.length; i++) sum += Math.abs(a[i]! - b[i]!);
    expect(sum / a.length).toBeLessThan(1.5);
    expect(look(await Studio.open(await again.save())).equals(b)).toBe(true);
  });
  it('refuses other files and damaged ones', async () => {
    await expect(Studio.open(new Uint8Array(40))).rejects.toThrow('not an Easel');
    const f = await make().save(); await expect(Studio.open(f.slice(0, f.length - 60))).rejects.toThrow('damaged');
  });
});

describe('what the hand does', () => {
  it('a cancelled stroke leaves nothing and no undo step', () => {
    const s = make('cold'); draw(s, 'wc-wash', 60); const was = look(s);
    s.begin(set('wc-round'), at(60, 60)); s.move(row(60)); s.cancel();
    expect(look(s).equals(was)).toBe(true);
    s.undo(); expect(s.state().canUndo).toBe(false);
  });
  it('mirror paints both sides', () => { const s = make(), blank = look(s); s.begin(set('in-fine', { symmetry: 'mirror' }), at(20, 100)); s.move([at(60, 100), at(80, 100)]); s.end(); const px = look(s), q = (100 * 300 + 300 - 60) * 4; expect(px[q]).not.toBe(blank[q]); });
  it('takes colours from a photo', () => {
    const s = make(), px = new Uint8ClampedArray(300 * 200 * 4); for (let i = 0; i < px.length; i += 4) { px[i] = 230; px[i + 1] = 20; px[i + 2] = 20; px[i + 3] = 255; }
    s.setPhoto(px); draw(s, 'oil-flat', 100, { photo: true }); const c = s.doc.colorAt(150, 100); expect(c[0]).toBeGreaterThan(170); expect(c[2]).toBeLessThan(90);
  });
  it('shows everything that changed, piece by piece', () => {
    const s = make('cold'), seen = new Uint8ClampedArray(300 * 200 * 4);
    const show = () => { for (let f = s.frame(); f; f = s.frame()) for (let y = 0; y < f.h; y++) seen.set(f.data.subarray(y * f.w * 4, (y + 1) * f.w * 4), ((f.y + y) * 300 + f.x) * 4); };
    show(); draw(s, 'wc-wash'); for (let i = 0; i < 30; i++) { s.tick(); s.frame(); } draw(s, 'vg-flow', 150); show();
    expect(Buffer.from(seen).equals(look(s))).toBe(true);
  });
});
