/** Every brush in the box: what it is called, and how it moves. */
import { bright } from './bright';
import { craft } from './craft';
import type { Doc } from './doc';
import { Smudge, capsule } from './dry';
import { IMPASTO, type Stroke, type StrokeSettings, dash, tone } from './marks';
import type { PaperId } from './paper';
import { Ribbon, type RibbonStyle } from './ribbon';
import { Path, type PathPoint, type Sample } from './stroke';
import { type RGB, Rand, clamp, hslToRgb, lerp, mixPaint, rgbToHsl, smooth } from './util';
import type { Water } from './water';

export type { Stroke, StrokeSettings } from './marks';
export type MediumId = 'vangogh' | 'oil' | 'water' | 'pencil' | 'dots' | 'charcoal' | 'pastel' | 'ink' | 'spray' | 'neon' | 'pop' | 'mosaic' | 'block' | 'gold' | 'engrave' | 'stitch';
export type GroupId = 'paint' | 'draw' | 'craft';
export interface BrushDef {
  id: string; name: string; medium: MediumId;
  /** Widths in painting pixels: smallest, largest, and where it starts. */
  min: number; max: number; size: number;
  /** What the second slider is called, and where it starts. */
  flowName: string; flow: number;
  hint: string;
  /** What the first slider is called, when it is not the size. */
  sizeName?: string;
}
export interface Medium {
  id: MediumId; name: string; blurb: string; paper: PaperId; group: GroupId;
  /** A colour this style starts with, where any other would hide what it is. */
  color?: string;
}

/** The styles sit in three drawers, so a phone can show one drawer without scrolling. */
export const GROUPS: readonly { id: GroupId; name: string }[] = [{ id: 'paint', name: 'Paint' }, { id: 'draw', name: 'Draw' }, { id: 'craft', name: 'Craft' }];
export const MEDIA: readonly Medium[] = [
  { id: 'vangogh', name: 'Van Gogh', blurb: 'Thick strokes that swirl', paper: 'linen', group: 'paint' },
  { id: 'oil', name: 'Oil', blurb: 'Loaded, mixing paint', paper: 'linen', group: 'paint' },
  { id: 'water', name: 'Watercolour', blurb: 'Wet washes that spread', paper: 'cold', group: 'paint' },
  { id: 'dots', name: 'Impressionist', blurb: 'Broken colour and dots', paper: 'linen', group: 'paint' },
  { id: 'spray', name: 'Spray paint', blurb: 'Mist, fat caps and drips', paper: 'grey', group: 'paint' },
  { id: 'neon', name: 'Neon', blurb: 'Light that glows in the dark', paper: 'night', group: 'paint' },
  { id: 'pencil', name: 'Pencil', blurb: 'Grain, pressure and tilt', paper: 'cartridge', group: 'draw' },
  { id: 'charcoal', name: 'Charcoal', blurb: 'Deep, dusty and smudgy', paper: 'cartridge', group: 'draw' },
  { id: 'pastel', name: 'Pastel', blurb: 'Soft, bright and chalky', paper: 'tan', group: 'draw' },
  { id: 'ink', name: 'Ink', blurb: 'Brush pen, nib and marker', paper: 'cartridge', group: 'draw' },
  { id: 'engrave', name: 'Engraving', blurb: 'Cut lines that build shade', paper: 'cartridge', group: 'draw' },
  { id: 'pop', name: 'Pop art', blurb: 'Comic dots and bold outlines', paper: 'cartridge', group: 'draw' },
  { id: 'mosaic', name: 'Mosaic', blurb: 'Tiles, pebbles and stained glass', paper: 'cartridge', group: 'craft' },
  { id: 'block', name: 'Woodblock', blurb: 'Printed waves, foam and fades', paper: 'cartridge', group: 'craft' },
  { id: 'gold', name: 'Gold leaf', blurb: 'Metal leaf and golden spirals', paper: 'tan', group: 'craft', color: '#d9a62e' },
  { id: 'stitch', name: 'Embroidery', blurb: 'Raised, shining thread', paper: 'linen', group: 'craft' },
];

const b = (medium: MediumId, id: string, name: string, min: number, max: number, size: number, flowName: string, flow: number, hint: string): BrushDef => ({ medium, id, name, min, max, size, flowName, flow, hint });
export const BRUSHES: readonly BrushDef[] = [
  b('vangogh', 'vg-flow', 'Flowing strokes', 24, 260, 110, 'Paint', 0.8, 'Drag to lay rows of thick strokes that follow your hand'),
  b('vangogh', 'vg-swirl', 'Swirl', 14, 60, 26, 'Paint', 0.8, 'Press where the centre goes, then drag outwards'),
  b('vangogh', 'vg-dash', 'Short dashes', 24, 260, 120, 'Paint', 0.8, 'Drag to fill an area with short, thick marks'),
  b('vangogh', 'vg-line', 'Dark outline', 5, 50, 15, 'Paint', 0.85, 'The heavy contour around his trees and roofs'),
  b('oil', 'oil-flat', 'Flat', 8, 220, 64, 'Paint', 0.8, 'A wide brush that mixes with wet paint'),
  b('oil', 'oil-round', 'Round', 4, 120, 26, 'Paint', 0.8, 'Press harder for a wider stroke'),
  b('oil', 'oil-dry', 'Dry brush', 12, 240, 90, 'Paint', 0.35, 'Little paint, so the canvas shows through'),
  b('oil', 'oil-knife', 'Palette knife', 14, 240, 80, 'Paint', 0.9, 'Smooth, thick slabs of paint'),
  b('oil', 'oil-blend', 'Blender', 12, 240, 70, 'Softness', 0.6, 'A clean brush that softens and mixes'),
  b('water', 'wc-wash', 'Wash', 30, 320, 130, 'Pigment', 0.45, 'Broad, wet colour that pools at the edges'),
  b('water', 'wc-round', 'Round', 4, 110, 30, 'Pigment', 0.6, 'Press harder for a wider stroke'),
  b('water', 'wc-drop', 'Wet drops', 16, 200, 60, 'Pigment', 0.8, 'Touch into a wet area and watch it spread'),
  b('water', 'wc-clean', 'Clean water', 16, 260, 80, 'Water', 0.8, 'Wet the paper first, or push colour into blooms'),
  b('water', 'wc-splat', 'Splatter', 40, 400, 180, 'Pigment', 0.7, 'Flicks of colour'),
  b('pencil', 'pc-hb', 'Sketch pencil', 2, 14, 4, 'Darkness', 0.75, 'Tilt the pen to shade with the side'),
  b('pencil', 'pc-4b', 'Soft 4B', 4, 40, 11, 'Darkness', 0.9, 'Dark and grainy for shadows'),
  b('pencil', 'pc-shade', 'Side shading', 16, 140, 56, 'Darkness', 0.5, 'The side of the lead, for broad soft tone'),
  b('pencil', 'pc-colour', 'Coloured pencil', 3, 30, 8, 'Darkness', 0.8, 'Layer light colours to mix them'),
  b('dots', 'im-dab', 'Broken colour', 24, 260, 110, 'Paint', 0.75, 'Little touches of neighbouring colours, like Monet'),
  b('dots', 'im-dots', 'Dots', 24, 280, 120, 'Coverage', 0.7, 'Pure dots that mix in the eye, like Seurat'),
  b('dots', 'im-ripple', 'Water ripples', 30, 300, 130, 'Paint', 0.7, 'Level strokes for ponds and reflections'),
  b('charcoal', 'ch-stick', 'Charcoal stick', 6, 120, 30, 'Darkness', 0.85, 'Press hard for black, lightly for grey'),
  b('charcoal', 'ch-side', 'Broad side', 40, 260, 120, 'Darkness', 0.6, 'The long side of the stick'),
  b('charcoal', 'ch-pencil', 'Charcoal pencil', 3, 20, 7, 'Darkness', 0.95, 'Fine dark lines'),
  b('charcoal', 'ch-smudge', 'Smudge', 12, 160, 54, 'Softness', 0.6, 'A fingertip to soften the dust'),
  b('pastel', 'ps-soft', 'Soft pastel', 8, 160, 44, 'Pressure', 0.7, 'Chalky colour that catches the paper'),
  b('pastel', 'ps-oil', 'Oil pastel', 6, 100, 26, 'Pressure', 0.7, 'Waxy and dense'),
  b('pastel', 'ps-smudge', 'Finger blend', 12, 160, 54, 'Softness', 0.6, 'Rub colours together'),
  b('ink', 'in-brush', 'Brush pen', 4, 90, 24, 'Ink', 1, 'Thin to thick with pressure or speed'),
  b('ink', 'in-nib', 'Broad nib', 6, 60, 20, 'Ink', 1, 'Thick and thin with direction, for lettering'),
  b('ink', 'in-fine', 'Fine liner', 1.5, 14, 4, 'Ink', 1, 'An even line'),
  b('ink', 'in-sumi', 'Dry ink brush', 14, 200, 70, 'Ink', 0.55, 'Streaky strokes that run out'),
  b('ink', 'in-marker', 'Marker', 10, 120, 40, 'Ink', 0.55, 'See-through colour that darkens in layers'),
  b('spray', 'sp-soft', 'Soft spray', 24, 420, 150, 'Paint', 0.6, 'Fine mist for shading and glow'),
  b('spray', 'sp-fat', 'Fat cap', 16, 220, 74, 'Paint', 0.75, 'Heavy paint that runs down the wall'),
  b('spray', 'sp-thin', 'Skinny cap', 6, 60, 16, 'Paint', 0.8, 'A tight line with a little mist around it'),
  b('spray', 'sp-mop', 'Drip marker', 8, 110, 34, 'Drips', 0.6, 'A solid, dripping line'),
  b('spray', 'sp-splash', 'Paint splash', 50, 460, 220, 'Splash', 0.6, 'Tap to throw paint'),
  b('neon', 'ne-tube', 'Neon tube', 4, 46, 12, 'Glow', 0.6, 'A bright glass tube with a glow around it'),
  b('neon', 'ne-ribbon', 'Light ribbon', 30, 340, 130, 'Brightness', 0.6, 'Fine threads of light that twist'),
  b('neon', 'ne-aurora', 'Northern lights', 60, 460, 220, 'Brightness', 0.6, 'Drag sideways to hang a curtain of light'),
  b('neon', 'ne-star', 'Sparkles', 30, 360, 140, 'How many', 0.5, 'Stars and glints'),
  b('neon', 'ne-glow', 'Soft glow', 30, 420, 170, 'Brightness', 0.5, 'A haze of light'),
  b('pop', 'po-dots', 'Comic dots', 30, 340, 140, 'Dot size', 0.6, 'Printed dots that always line up'),
  b('pop', 'po-lines', 'Comic stripes', 30, 340, 140, 'Thickness', 0.5, 'Slanted lines that always line up'),
  b('pop', 'po-outline', 'Outlined colour', 8, 130, 38, 'Pressure', 0.7, 'Colour with its own black outline and shine'),
  b('pop', 'po-burst', 'Speed lines', 30, 340, 110, 'How many', 0.5, 'Press where the centre goes, then drag outwards'),
  b('mosaic', 'mo-tile', 'Square tiles', 30, 300, 110, 'Variety', 0.6, 'Rows of tiles that follow your hand'),
  b('mosaic', 'mo-broken', 'Broken tile', 40, 340, 130, 'Variety', 0.6, 'Shards that fit together'),
  b('mosaic', 'mo-pebble', 'Pebbles', 40, 340, 130, 'Variety', 0.6, 'Smooth stones set in sand'),
  b('mosaic', 'mo-glass', 'Stained glass', 60, 420, 200, 'Variety', 0.6, 'Glowing panes held by lead'),
  b('mosaic', 'mo-lead', 'Lead line', 4, 50, 14, 'Thickness', 0.6, 'The dark metal between panes'),
  b('block', 'wb-line', 'Key line', 3, 60, 16, 'Ink', 0.85, 'A carved line, thin to thick with pressure'),
  b('block', 'wb-flat', 'Flat colour', 14, 320, 100, 'Ink', 0.8, 'Even colour with the grain of the wood in it'),
  b('block', 'wb-fade', 'Fading colour', 40, 460, 190, 'Ink', 0.9, 'Full on one side of the stroke, gone on the other'),
  b('block', 'wb-waves', 'Wave pattern', 50, 400, 180, 'Ink', 0.5, 'Rows of round waves'),
  b('block', 'wb-foam', 'Foam and clouds', 40, 340, 140, 'Outline', 0.5, 'Piled curls for breaking waves'),
  b('gold', 'go-leaf', 'Gold leaf', 40, 420, 170, 'Cover', 0.7, 'Creased, shining sheets of metal'),
  b('gold', 'go-spiral', 'Spirals', 50, 400, 170, 'Thickness', 0.5, 'A stem that sprouts golden curls'),
  b('gold', 'go-ornament', 'Ornaments', 50, 400, 180, 'Variety', 0.6, 'Eyes, rounds and checks on gold'),
  b('gold', 'go-line', 'Raised line', 3, 50, 13, 'Shine', 0.6, 'A rounded line of metal'),
  b('gold', 'go-dust', 'Glitter', 24, 360, 120, 'How much', 0.5, 'Loose flakes that catch the light'),
  b('engrave', 'en-hatch', 'Hatching', 24, 340, 130, 'Depth', 0.6, 'Press harder and the lines swell'),
  b('engrave', 'en-cross', 'Cross-hatching', 24, 340, 130, 'Depth', 0.75, 'More layers of line as you press'),
  b('engrave', 'en-round', 'Round form', 20, 260, 90, 'Depth', 0.7, 'Curved lines that make a stroke look solid'),
  b('engrave', 'en-dots', 'Stipple', 24, 340, 130, 'Depth', 0.6, 'Shade built from tiny dots'),
  b('stitch', 'em-satin', 'Satin stitch', 14, 180, 56, 'Closeness', 0.7, 'Smooth bands of thread, for petals and leaves'),
  b('stitch', 'em-fill', 'Thread painting', 30, 300, 110, 'Closeness', 0.7, 'Long and short stitches that follow your hand'),
  b('stitch', 'em-cross', 'Cross stitch', 24, 320, 120, 'Thread', 0.6, 'Little crosses on an even grid'),
  b('stitch', 'em-chain', 'Chain stitch', 12, 90, 30, 'Thread', 0.6, 'Linked loops, for stems and outlines'),
  b('stitch', 'em-run', 'Running stitch', 8, 60, 20, 'Thread', 0.6, 'A dashed line of thread'),
];
export const ERASER: BrushDef = b('pencil', 'eraser', 'Eraser', 4, 260, 60, 'Strength', 1, 'Rubs out on this layer');
/** What the hand can hold in place of a brush. */
export const TOOLS: readonly BrushDef[] = [
  ERASER,
  { ...b('pencil', 'tl-fill', 'Fill', 1, 24, 4, 'Reach', 0.35, 'Tap an area to pour colour into it'), sizeName: 'Gaps' },
  b('pencil', 'tl-push', 'Push', 30, 600, 170, 'Strength', 0.8, 'Drag the paint about'),
  b('pencil', 'tl-twirl', 'Twirl', 40, 700, 240, 'Strength', 0.6, 'Hold to wind the paint round'),
  b('pencil', 'tl-swell', 'Swell', 40, 700, 220, 'Strength', 0.6, 'Hold to blow it up'),
  b('pencil', 'tl-pinch', 'Pinch', 40, 700, 220, 'Strength', 0.6, 'Hold to draw it in'),
];
export const brushOf = (id: string): BrushDef => (TOOLS.find((x) => x.id === id) ?? BRUSHES.find((x) => x.id === id) ?? BRUSHES[0]!);

const STYLES: Record<string, RibbonStyle> = {
  'oil-flat': { body: 96, groove: 0.7, ridge: 0.55, pickup: 0.42, reach: 17, load: 1.08, streak: 0.22, round: 0.12 },
  'oil-round': { body: 92, groove: 0.6, ridge: 0.5, pickup: 0.36, reach: 45, load: 1.1, streak: 0.18, round: 1 },
  'oil-dry': { body: 60, groove: 0.8, ridge: 0.1, pickup: 0.3, reach: 11, load: 0.62, streak: 0.24, round: 0.1 },
  'oil-knife': { body: 165, groove: 0.10, ridge: 0.95, pickup: 0.6, reach: 12, load: 1.1, streak: 0.38, round: 0 },
  'oil-blend': { body: 70, groove: 0.35, ridge: 0.08, pickup: 0.9, reach: 40, load: 1, streak: 0, round: 0.7, blend: true, opacity: 0.72 },
  'in-sumi': { body: 0, groove: 0.5, ridge: 0, pickup: 0, reach: 8, load: 0.86, streak: 0.12, round: 0.5, opacity: 0.94 },
  'vg-line': { body: 120, groove: 0.5, ridge: 0.6, pickup: 0.12, reach: 90, load: 1.05, streak: 0.2, round: 1 },
};

/** One brush following the hand. */
class Single implements Stroke {
  private path: Path; private ribbon: Ribbon | null = null; private moved = false;
  constructor(doc: Doc, set: StrokeSettings) {
    const st = { ...STYLES[set.brush]! }, id = set.brush, knife = id === 'oil-knife', round = st.round === 1;
    st.body *= 0.45 + 0.72 * set.flow;
    if (id === 'oil-dry') st.load = 0.40 + 0.5 * set.flow;
    else if (id === 'in-sumi') st.load = 0.55 + 0.55 * set.flow;
    else if (st.blend) st.opacity = 0.35 + 0.6 * set.flow;
    else st.load *= 0.72 + 0.30 * Math.min(1, set.flow * 1.2);
    const W = set.size;
    this.path = new Path(Math.max(1.2, W * 0.07), Math.max(5, W * (knife ? 0.5 : 0.32)), (p) => {
      if (!this.ribbon) this.ribbon = new Ribbon(doc, W, set.pick ? set.pick(p.x, p.y) : set.color, st, set.seed);
      this.moved = true;
      const hw = (W / 2) * (round ? 0.28 + 0.78 * p.p : id === 'in-sumi' ? 0.5 + 0.55 * p.p : 0.86 + 0.16 * p.p);
      this.ribbon.to(p.x, p.y, p.dir, hw, p.p);
    });
    this.dot = () => { const e = this.path.end; if (!e) return; const r = new Ribbon(doc, W, set.pick ? set.pick(e.x, e.y) : set.color, st, set.seed), hw = (W / 2) * (round ? 0.5 + 0.5 * e.p : 0.9); r.to(e.x - W * 0.1, e.y, 0.5, hw, e.p); r.to(e.x + W * 0.12, e.y + W * 0.06, 0.5, hw, e.p); r.lift(); };
  }
  private dot: () => void;
  add(p: Sample) { this.path.add(p); }
  end() { this.path.finish(); if (this.moved) this.ribbon?.lift(); else this.dot(); }
}

/** Van Gogh: many short, thick strokes side by side, all following the hand. */
class Lanes implements Stroke {
  private path: Path; private moved = false; private tap: () => void;
  constructor(doc: Doc, set: StrokeSettings) {
    const rnd = new Rand(set.seed), W = set.size, dw = clamp(W * 0.15, 7, 26), n = Math.max(1, Math.round(W / (dw * 0.86))), st = { ...IMPASTO, body: IMPASTO.body * (0.5 + 0.65 * set.flow) };
    interface Lane { r: Ribbon | null; until: number; wait: number; o: number; drift: number; from: number; w: number }
    const lanes: Lane[] = [];
    for (let i = 0; i < n; i++) lanes.push({ r: null, until: 0, wait: rnd.next() * dw * 2.2, o: n === 1 ? 0 : (i / (n - 1) - 0.5) * (W - dw), drift: 0, from: 0, w: dw });
    const base = set.color;
    const lay = (p: PathPoint) => {
      this.moved = true;
      const nx = -Math.sin(p.dir), ny = Math.cos(p.dir);
      for (const l of lanes) {
        if (!l.r) {
          if (p.s < l.wait) continue;
          const c = set.pick ? set.pick(p.x + nx * l.o, p.y + ny * l.o) : base;
          l.w = dw * rnd.range(0.8, 1.5);
          l.r = new Ribbon(doc, l.w, tone(c, rnd), st, (rnd.next() * 1e6) | 0);
          l.from = p.s; l.until = p.s + dw * rnd.range(2.2, 6.4); l.drift = rnd.bell() * dw * 1.3;
        }
        const t = (p.s - l.from) / (l.until - l.from), o = l.o + l.drift * (t - 0.5), k = smooth(0, 0.16, t) * 0.3 + 0.7;
        l.r.to(p.x + nx * o, p.y + ny * o, p.dir, (l.w / 2) * k, 0.4 + 0.6 * p.p);
        if (p.s >= l.until) { l.r.lift(); l.r = null; l.wait = p.s + dw * rnd.range(-0.9, 0.2); }
      }
    };
    this.path = new Path(Math.max(1.5, dw * 0.16), W * 0.42, lay);
    this.close = () => { for (const l of lanes) { l.r?.lift(); l.r = null; } };
    this.tap = () => { const e = this.path.end; if (!e) return; const a = rnd.range(-0.9, -0.3); dash(doc, e.x, e.y, a, dw * 1.15, dw * 3, tone(set.pick ? set.pick(e.x, e.y) : base, rnd), st, rnd); };
  }
  private close: () => void;
  add(p: Sample) { this.path.add(p); }
  end() { this.path.finish(); this.close(); if (!this.moved) this.tap(); }
}
/** Rings of strokes that grow from where you press, like the stars over Saint-Remy. */
class Swirl implements Stroke {
  private c: Sample | null = null; private ring = 0; private spin: number; private phase: number; private readonly rnd: Rand;
  private readonly doc: Doc; private readonly set: StrokeSettings;
  constructor(doc: Doc, set: StrokeSettings) { this.doc = doc; this.set = set; this.rnd = new Rand(set.seed); this.spin = this.rnd.next() < 0.5 ? 1 : -1; this.phase = this.rnd.next() * 7; }
  private get gap() { return this.set.size * 0.9; }
  add(p: Sample) {
    if (!this.c) { this.c = p; this.draw(0); this.ring = 1; return; }
    const r = Math.hypot(p.x - this.c.x, p.y - this.c.y);
    while (this.ring * this.gap <= r && this.ring < 90) this.draw(this.ring++);
  }
  end() { if (this.c && this.ring < 3) while (this.ring < 4) this.draw(this.ring++); }
  private draw(k: number) {
    const { doc, set, rnd } = this, c = this.c!, w = set.size, st = { ...IMPASTO, pickup: 0.06, body: IMPASTO.body * (0.5 + 0.65 * set.flow) }, R = k * this.gap;
    const col = (x: number, y: number) => tone(set.pick ? set.pick(x, y) : this.ringColor(k), rnd);
    if (k === 0) { for (let i = 0; i < 3; i++) dash(doc, c.x + rnd.bell() * w * 0.2, c.y + rnd.bell() * w * 0.2, this.phase + i * 1.1, w * 1.1, w * 1.7, col(c.x, c.y), st, rnd, 0.9 * this.spin); return; }
    let a = this.phase + k * 0.9;
    const stop = a + Math.PI * 2;
    while (a < stop - 0.12) {
      const arc = Math.min(stop - a, clamp((w * rnd.range(3, 6)) / R, 0.35, 2.1)), W = w * rnd.range(0.85, 1.2), rb = new Ribbon(doc, W, col(c.x + Math.cos(a) * R, c.y + Math.sin(a) * R), st, (rnd.next() * 1e6) | 0);
      const n = Math.max(4, Math.ceil((arc * R) / Math.max(1.5, w * 0.16))), wob = rnd.bell() * w * 0.16;
      for (let i = 0; i <= n; i++) {
        const t = this.spin > 0 ? a + (arc * 0.94 * i) / n : stop - (a - stop + Math.PI * 2) - (arc * 0.94 * i) / n, rr = R + wob + w * 0.2 * (i / n - 0.5);
        rb.to(c.x + Math.cos(t) * rr, c.y + Math.sin(t) * rr, t + (this.spin * Math.PI) / 2, W / 2, 0.8);
      }
      rb.lift();
      a += arc;
    }
  }
  /** Bright in the middle, settling to the chosen colour, with a paler ring now and then. */
  private ringColor(k: number): RGB {
    const [h, s, l] = rgbToHsl(this.set.color), glow = Math.exp(-k * 0.55);
    if (glow > 0.3) return hslToRgb(h, s, clamp(l + 0.24 * glow, 0, 0.93));
    return k % 3 === 0 ? hslToRgb(h - 10, clamp(s * 0.85), clamp(l + 0.14, 0, 0.93)) : this.set.color;
  }
}

/** Fills the brush's circle with separate small marks as it moves. */
class Scatter implements Stroke {
  private path: Path; private seen = new Set<number>(); private place: (x: number, y: number, dir: number) => void;
  private placed = false;
  constructor(doc: Doc, set: StrokeSettings, kind: 'vg-dash' | 'im-dab' | 'im-dots' | 'im-ripple') {
    const rnd = new Rand(set.seed), W = set.size, mark = kind === 'im-dots' ? clamp(W * 0.085, 5, 15) : kind === 'im-ripple' ? clamp(W * 0.085, 6, 18) : clamp(W * 0.13, 7, 24);
    const cx = kind === 'im-ripple' ? mark * 4.2 : kind === 'im-dots' ? mark * 1.12 : mark * (kind === 'vg-dash' ? 1.9 : 1.5), cy = kind === 'im-dots' ? mark * 1.05 : kind === 'im-ripple' ? mark * 0.95 : mark * 0.92;
    const st: RibbonStyle = { ...IMPASTO, body: (kind === 'im-dots' ? 95 : kind === 'vg-dash' ? IMPASTO.body : 105) * (0.5 + 0.6 * set.flow), pickup: 0.14, groove: kind === 'im-dots' ? 0.18 : IMPASTO.groove, ridge: kind === 'im-dots' ? 0.3 : IMPASTO.ridge, round: 0.9, streak: 0.3 };
    this.place = (x, y, dir) => {
      this.placed = true;
      const R = W / 2;
      const spots: [number, number, number][] = [];
      for (let j = Math.floor((y - R) / cy); j <= (y + R) / cy; j++) for (let i = Math.floor((x - R) / cx); i <= (x + R) / cx; i++) {
        const key = (j + 4000) * 10000 + i + 4000;
        if (this.seen.has(key)) continue;
        const X = (i + 0.5 + (j & 1) * 0.5 + rnd.bell() * 0.42) * cx, Y = (j + 0.5 + rnd.bell() * 0.42) * cy;
        if (Math.hypot(X - x, Y - y) > R) continue;
        this.seen.add(key);
        spots.push([X, Y, rnd.next()]);
      }
      spots.sort((a, q) => a[2] - q[2]);
      for (const [X, Y] of spots) {
        const c = set.pick ? set.pick(X, Y) : set.color;
        if (kind === 'im-dots') {
          if (rnd.next() > 0.35 + 0.65 * set.flow) continue;
          const m = mark * rnd.range(0.8, 1.15); dash(doc, X, Y, rnd.next() * 6.3, m, m * 1.05, split(c, rnd), st, rnd);
        } else if (kind === 'im-ripple') dash(doc, X, Y, rnd.bell() * 0.08, mark * rnd.range(0.6, 1.1), mark * rnd.range(3.2, 7.5), broken(c, rnd), st, rnd, rnd.bell() * 0.28);
        else if (kind === 'im-dab') dash(doc, X, Y, dir + rnd.bell() * 0.75, mark * rnd.range(0.75, 1.2), mark * rnd.range(1.7, 2.8), broken(c, rnd), st, rnd, 0.7);
        else dash(doc, X, Y, dir + rnd.bell() * 0.28, mark * rnd.range(0.8, 1.15), mark * rnd.range(2.4, 3.8), tone(c, rnd), st, rnd, rnd.bell() * 0.4);
      }
    };
    this.path = new Path(Math.max(3, W * 0.09), W * 0.5, (p) => this.place(p.x, p.y, p.dir));
  }
  add(p: Sample) { this.path.add(p); }
  end() { this.path.finish(); const e = this.path.end; if (!this.placed && e) this.place(e.x, e.y, -0.6); }
}
/** Monet's trick: neighbours on the colour wheel, cool in the darks and warm in the lights. */
function broken(c: RGB, rnd: Rand): RGB {
  const [h, s, l] = rgbToHsl(c), k = rnd.bell();
  const v = hslToRgb(h + k * 30, clamp(s * rnd.range(0.75, 1.1)), clamp(l + rnd.bell() * 0.15, 0.05, 0.96));
  const t = rnd.next() < 0.22 ? 0.22 : 0.05, wash: RGB = l + k * 0.1 > 0.5 ? [255, 226, 190] : [96, 104, 186];
  return [mixPaint(v[0], wash[0], t), mixPaint(v[1], wash[1], t), mixPaint(v[2], wash[2], t)];
}
/** Seurat's: split a colour into purer dots whose average is close to it. */
function split(c: RGB, rnd: Rand): RGB {
  const [h, s, l] = rgbToHsl(c), k = rnd.next();
  if (k < 0.56) return hslToRgb(h + rnd.bell() * 10, clamp(s + 0.12), clamp(l + rnd.bell() * 0.07));
  if (k < 0.74) return hslToRgb(h + 34, clamp(s + 0.1), clamp(l + 0.07));
  if (k < 0.90) return hslToRgb(h - 34, clamp(s + 0.1), clamp(l - 0.05));
  return hslToRgb(h + 180, clamp(s * 0.7), clamp(l + 0.06));
}

/** Pencils, sticks, pens, markers and the eraser. */
class Mark implements Stroke {
  private path: Path; private prev: { x: number; y: number; r: number; p: number } | null = null; private readonly put: (p: PathPoint | (Sample & { dir: number; s: number })) => void;
  constructor(doc: Doc, set: StrokeSettings) {
    const id = set.brush, W = set.size, rnd = new Rand(set.seed);
    const kind = id === 'eraser' ? 'eraser' : id.startsWith('pc') ? 'pencil' : id.startsWith('ch') ? 'charcoal' : id === 'ps-soft' ? 'pastel' : id === 'ps-oil' ? 'waxy' : id === 'in-marker' ? 'marker' : 'ink';
    const base = set.color;
    let wob = 0;
    this.put = (p) => {
      const c = set.pick ? set.pick(p.x, p.y) : base;
      let r = W / 2, q = p.p, flow = set.flow, flat = 1, ang = 0;
      if (kind === 'pencil') {
        const lean = id === 'pc-shade' ? 0 : smooth(0.35, 0.85, p.tilt);
        r *= (id === 'pc-shade' ? 0.8 + 0.25 * q : 0.55 + 0.55 * q) * (1 + lean * 5);
        q = clamp(q * (id === 'pc-4b' ? 1.12 : id === 'pc-colour' ? 1.0 : 0.94) * (1 - lean * 0.45) * (id === 'pc-shade' ? 0.75 : 1)); flow *= id === 'pc-4b' ? 1.05 : 0.98;
      } else if (kind === 'charcoal') {
        const lean = smooth(0.35, 0.85, p.tilt);
        r *= id === 'ch-side' ? 1 : (0.7 + 0.4 * q) * (1 + lean * 2.2); q *= id === 'ch-side' ? 0.62 : 1 - 0.35 * lean;
        if (id === 'ch-side') { flat = 0.34; ang = p.tilt > 0.2 ? p.lean + Math.PI / 2 : -0.5; }
      } else if (kind === 'pastel' || kind === 'waxy') { r *= 0.82 + 0.22 * q; q = clamp(q * 0.55 + set.flow * 0.5); flow = kind === 'waxy' ? 0.97 : 1; }
      else if (id === 'in-brush') { wob = lerp(wob, rnd.bell(), 0.12); r *= (0.12 + 0.98 * q * q * 0.9 + 0.06) * (1 + wob * 0.08); }
      else if (id === 'in-nib') { flat = 0.16; ang = -Math.PI / 4; }
      else if (id === 'in-fine') r *= 0.9 + 0.2 * q;
      else if (kind === 'marker') { flat = 0.55; ang = -Math.PI / 4; flow *= 0.85; }
      else r *= 0.75 + 0.3 * q;
      if (kind === 'pencil' || kind === 'charcoal') q = clamp(q * (0.93 + rnd.next() * 0.14));
      const now = { x: p.x, y: p.y, r: Math.max(0.6, r), p: q };
      capsule(doc, this.prev ?? now, now, c, kind, clamp(flow), flat, ang);
      this.prev = now;
    };
    this.path = new Path(id === 'in-brush' || W < 12 ? 1.4 : Math.max(1.6, W * 0.08), 6, this.put);
  }
  add(p: Sample) { this.path.add(p); }
  end() { this.path.finish(); const e = this.path.end; if (!this.prev && e) this.put({ ...e, dir: 0, s: 0 }); }
}

class Rub implements Stroke {
  private path: Path;
  constructor(doc: Doc, set: StrokeSettings) {
    const s = new Smudge(doc, set.size / 2, 0.55 + 0.42 * set.flow);
    this.path = new Path(Math.max(1.5, set.size * 0.06), 5, (p) => s.at(p.x, p.y, p.p));
  }
  add(p: Sample) { this.path.add(p); }
  end() { this.path.finish(); }
}

class Wet implements Stroke {
  private path: Path; private laid = false; private readonly one: (x: number, y: number, p: number, dir: number, first: boolean) => void;
  constructor(water: Water, set: StrokeSettings) {
    const id = set.brush, W = set.size, rnd = new Rand(set.seed), pig = id === 'wc-clean' ? 0 : id === 'wc-drop' ? 0.35 + 1.5 * set.flow : 0.12 + 1.15 * set.flow;
    water.beginStroke();
    this.one = (x, y, p, dir) => {
      const c = set.pick ? set.pick(x, y) : set.color;
      this.laid = true;
      if (id === 'wc-splat') {
        const n = 2 + (rnd.next() < 0.6 ? 1 : 0);
        for (let i = 0; i < n; i++) { const a = rnd.next() * 6.283, d = Math.sqrt(rnd.next()) * W * 0.5, r = W * (0.006 + 0.05 * Math.pow(rnd.next(), 3.2)) + 1.6; water.dab(x + Math.cos(a) * d, y + Math.sin(a) * d, r, c, pig * rnd.range(0.7, 1.2), 0.75, 0, i, 1 + rnd.next() * 0.4, a); }
        return;
      }
      const r = (W / 2) * (id === 'wc-round' ? 0.22 + 0.86 * p : id === 'wc-drop' ? 0.62 + 0.4 * p : 0.9 + 0.12 * p);
      water.dab(x, y, r, c, pig * (0.72 + 0.4 * p), id === 'wc-drop' ? 1.7 : id === 'wc-clean' ? 0.6 + 0.8 * set.flow : id === 'wc-wash' ? 1.02 : 0.85, id === 'wc-drop' ? 0.75 : 0, set.seed, id === 'wc-wash' ? 1.25 : 1, dir);
    };
    const step = id === 'wc-splat' ? Math.max(6, W * 0.10) : Math.max(1.6, W * (id === 'wc-drop' ? 0.16 : 0.07));
    this.path = new Path(step, W * 0.3, (p) => this.one(p.x, p.y, p.p, p.dir, false));
  }
  add(p: Sample) { this.path.add(p); }
  end() { this.path.finish(); const e = this.path.end; if (!this.laid && e) for (let i = 0; i < 6; i++) { this.one(e.x, e.y, e.p, 0, true); } }
}

export function startStroke(doc: Doc, water: Water, set: StrokeSettings): Stroke {
  switch (set.brush) {
    case 'vg-flow': return new Lanes(doc, set);
    case 'vg-swirl': return new Swirl(doc, set);
    case 'vg-dash': case 'im-dab': case 'im-dots': case 'im-ripple': return new Scatter(doc, set, set.brush);
    case 'ch-smudge': case 'ps-smudge': return new Rub(doc, set);
  }
  if (set.brush.startsWith('wc-')) return new Wet(water, set);
  if (/^(sp|ne|po)-/.test(set.brush)) return bright(doc, set);
  if (/^(mo|wb|go|en|em)-/.test(set.brush)) return craft(doc, set);
  return STYLES[set.brush] ? new Single(doc, set) : new Mark(doc, set);
}
