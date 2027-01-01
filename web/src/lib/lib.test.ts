import { expect, it } from 'vitest';
import { MEDIA } from '../engine/brushes';
import { PALETTES, SAMPLE, fromHsv, isHex, nameOf, toHex, toHsv, toRgb } from './palettes';
import { fileName } from './share';
import { Hand, fit, keep, layoutKind, penPressure, tiltOf, zoomAt } from './view';

it('gives every style twelve good colours and a sample', () => {
  for (const m of MEDIA) { expect(PALETTES[m.id]).toHaveLength(12); expect(new Set(PALETTES[m.id]).size).toBe(12); for (const c of [...PALETTES[m.id], ...SAMPLE[m.id]]) expect(isHex(c)).toBe(true); }
});
it('turns colours into shades and back without drifting', () => {
  for (const c of Object.values(PALETTES).flat()) { const back = toRgb(fromHsv(toHsv(c))); toRgb(c).forEach((v, i) => expect(Math.abs(v - back[i]!)).toBeLessThanOrEqual(1)); }
  expect(toHex([300, -4, 15.6])).toBe('#ff0010');
  expect([nameOf('#000000'), nameOf('#ffffff'), nameOf('#c23b22'), nameOf('#2a5db0'), nameOf('#f4c21f')]).toEqual(['Black', 'White', 'Red', 'Blue', 'Yellow']);
});
it('shows the whole page, zooms about the pointer, and never loses the page', () => {
  const page = { w: 1200, h: 900 }, stage = { w: 390, h: 600 }, v = fit(page, stage);
  expect(v.x).toBeGreaterThanOrEqual(0); expect(v.x + page.w * v.k).toBeLessThanOrEqual(stage.w); expect(v.y + page.h * v.k).toBeLessThanOrEqual(stage.h);
  const z = zoomAt(v, 100, 200, 3);
  expect((100 - z.x) / z.k).toBeCloseTo((100 - v.x) / v.k); expect((200 - z.y) / z.k).toBeCloseTo((200 - v.y) / v.k);
  const lost = keep({ k: 1, x: 99999, y: -99999 }, page, stage);
  expect(lost.x).toBeLessThan(stage.w); expect(lost.y + page.h).toBeGreaterThan(0);
});
it('reads a pen that leans, however the browser reports it', () => {
  expect(tiltOf({ pointerType: 'mouse', pressure: 0.5, tiltX: 60 }).tilt).toBe(0);
  expect(tiltOf({ pointerType: 'pen', pressure: 0.5, tiltX: 0, tiltY: 0 }).tilt).toBeCloseTo(0);
  expect(tiltOf({ pointerType: 'pen', pressure: 0.5, tiltX: 60, tiltY: 0 }).tilt).toBeCloseTo(60 / 90);
  expect(tiltOf({ pointerType: 'pen', pressure: 0.5, altitudeAngle: Math.PI / 6, azimuthAngle: 1 })).toEqual({ tilt: expect.closeTo(2 / 3), lean: 1 });
});
it('keeps the brush sidebar in shorter desktop windows and uses compact controls on phones', () => {
  expect(layoutKind(1024, 528, true)).toBe('wide');
  expect(layoutKind(960, 480, true)).toBe('wide');
  expect(layoutKind(1024, 528, false)).toBe('side');
  expect(layoutKind(844, 390, false)).toBe('side');
  expect(layoutKind(390, 844, false)).toBe('dock');
  expect(layoutKind(1024, 600, false)).toBe('wide');
});
it('presses harder when a finger moves slowly', () => {
  const run = (px: number) => { const h = new Hand(); let p = h.start(0, 0, 0); for (let i = 1; i < 40; i++) p = h.next(i * px, 0, i * 8); return p; };
  expect(run(1)).toBeGreaterThan(run(24) + 0.2);
  expect(penPressure(0)).toBeGreaterThan(0); expect(penPressure(1)).toBe(1);
});
it('makes safe file names', () => { expect(fileName('My / painting: "one"?', 'png')).toBe('My  painting one.png'); expect(fileName('***', 'easel')).toBe('Painting.easel'); });
