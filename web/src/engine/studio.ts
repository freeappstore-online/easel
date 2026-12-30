/**
 * One open painting: strokes, layers, undo, drying, and turning it into a file and back.
 * It has no idea it runs in a worker, so tests can drive it directly.
 */
import { MAX_LAYERS } from './limits';
import { type Stroke, type StrokeSettings, startStroke } from './brushes';
import { Doc, type Layer, type LayerInfo, type Rect, emptyRect, grow } from './doc';
import type { PaperId } from './paper';
import type { Sample } from './stroke';
import { type Copy, Field, Fill, type Symmetry, Warp, copies } from './tools';
import type { RGB } from './util';
import { Water, type WetState } from './water';

export { MAX_LAYERS };
const UNDO_BYTES = 170e6, UNDO_STEPS = 120;

interface PaintStep { kind: 'paint'; layer: Layer; tiles: Map<number, Uint8Array>; wet: WetState | null; bytes: number }
interface StackStep { kind: 'stack'; layers: Layer[]; active: number; bytes: number }
type Step = PaintStep | StackStep;

export interface StudioState { w: number; h: number; paper: PaperId; relief: number; layers: LayerInfo[]; active: number; canUndo: boolean; canRedo: boolean; wet: boolean; /** Goes up with every change worth saving. */ change: number }
export type LayerAct =
  | { do: 'add' } | { do: 'copy' } | { do: 'delete' } | { do: 'clear' } | { do: 'merge' }
  | { do: 'pick'; index: number } | { do: 'move'; to: number }
  | { do: 'set'; index: number; props: Partial<Pick<LayerInfo, 'name' | 'visible' | 'opacity' | 'blend' | 'locked'>> };
export interface Frame { x: number; y: number; w: number; h: number; data: Uint8ClampedArray<ArrayBuffer> }

const wetBytes = (s: WetState | null) => (s ? s.tiles.size * 32 * 32 * 20 : 0);
const info = ({ id, name, visible, opacity, blend, locked }: Layer): LayerInfo => ({ id, name, visible, opacity, blend, locked });
/** Dries the water into a picture, keeping inside what is painted when the layer is locked. */
function soak(water: Water, px: Uint8Array, locked: boolean, touch: (r: Rect) => void) {
  const was = locked ? px.slice() : null;
  water.bakeInto(px, touch);
  if (was) for (let i = 3; i < px.length; i += 4) if (px[i]! > was[i]!) { px[i] = was[i]!; if (!was[i]) { px[i - 3] = was[i - 3]!; px[i - 2] = was[i - 2]!; px[i - 1] = was[i - 1]!; } }
}

export class Studio {
  doc: Doc; water: Water;
  private undoes: Step[] = []; private redoes: Step[] = [];
  private strokes: Stroke[] = []; private places: Copy[] = [];
  /** Whether this stroke has to stay inside the paint already there. */
  private inside = false;
  private stroke: PaintStep | null = null;
  private photo: Uint8ClampedArray | null = null;
  /** Wet areas change slowly, so they are repainted a band at a time behind the brush. */
  private slow: Rect = emptyRect();
  private now: Rect = { x0: 0, y0: 0, x1: 0, y1: 0 };
  private ticks = 0;
  change = 0;

  constructor(w: number, h: number, paper: PaperId) { this.doc = new Doc(w, h, paper); this.water = new Water(this.doc); this.join(); this.doc.dirtyAll(); }
  private join() {
    this.water.layerId = this.doc.layer.id;
    this.doc.overlay = this.water;
    this.doc.beforeTile = (layer, t) => {
      const s = this.stroke ?? this.latest();
      if (!s || s.layer !== layer || s.tiles.has(t)) return;
      const copy = this.doc.copyTile(layer, t);
      s.tiles.set(t, copy); s.bytes += copy.length;
    };
  }
  private latest(): PaintStep | null { const s = this.undoes[this.undoes.length - 1]; return s?.kind === 'paint' ? s : null; }
  get drawing() { return this.stroke !== null; }

  state(): StudioState {
    const d = this.doc;
    return { w: d.w, h: d.h, paper: d.paper.id, relief: d.relief, layers: d.layers.map(info), active: d.active, canUndo: this.undoes.length > 0, canRedo: this.redoes.length > 0, wet: this.water.wet, change: this.change };
  }

  // Drawing ------------------------------------------------------------------
  begin(set: Omit<StrokeSettings, 'pick'> & { photo?: boolean; symmetry?: Symmetry }, p: Sample): boolean {
    if (this.stroke) this.end();
    const d = this.doc;
    if (!d.layer.visible) return false;
    const wet = set.brush.startsWith('wc-');
    if (this.water.wet && (!wet || this.water.layerId !== d.layer.id)) this.settle();
    this.redoes = [];
    if (!this.water.wet) this.water.layerId = d.layer.id;
    d.clearMask();
    const before = wet && this.water.wet ? this.water.save() : null;
    this.stroke = { kind: 'paint', layer: d.layer, tiles: new Map(), wet: before, bytes: wetBytes(before) };
    const pick = set.photo && this.photo ? (x: number, y: number) => this.photoAt(x, y) : null;
    this.places = copies(set.symmetry ?? 'off', d.w, d.h);
    this.inside = d.layer.locked && !wet && !/^(eraser$|tl-[^f])/.test(set.brush);
    d.touched = emptyRect();
    const field = /^tl-[^f]/.test(set.brush) ? new Field(d) : null;
    this.strokes = this.places.map(({ flip }, i) => { const mine = { ...set, seed: set.seed + i * 7, pick }; return field ? new Warp(field, mine, flip) : set.brush === 'tl-fill' ? new Fill(d, mine) : startStroke(d, this.water, mine); });
    this.move([p]);
    return true;
  }
  move(ps: readonly Sample[]) {
    if (!this.stroke) return;
    for (const p of ps) this.strokes.forEach((s, i) => s.add(this.places[i]!.at(p)));
    this.trimEdges();
  }
  /** Takes away paint that fell outside what was there when the stroke began. */
  private trimEdges() {
    const d = this.doc, r = d.touched, s = this.stroke;
    d.touched = emptyRect();
    if (!this.inside || !s || !(r.x0 < r.x1)) return;
    const { px, ht } = s.layer;
    for (const [t, was] of s.tiles) {
      const { x, y, w, h } = d.tileSize(t);
      if (x >= r.x1 || y >= r.y1 || x + w <= r.x0 || y + h <= r.y0) continue;
      for (let j = 0, q = 0; j < h; j++) for (let i = 0, o = (y + j) * d.w + x; i < w; i++, o++, q++) {
        const a = was[q * 4 + 3]!;
        if (!a) { px[o * 4] = was[q * 4]!; px[o * 4 + 1] = was[q * 4 + 1]!; px[o * 4 + 2] = was[q * 4 + 2]!; px[o * 4 + 3] = 0; ht[o] = was[w * h * 4 + q]!; } else if (px[o * 4 + 3]! > a) px[o * 4 + 3] = a;
      }
    }
  }
  end() {
    const s = this.stroke;
    if (!s) return;
    for (const k of this.strokes) k.end();
    this.trimEdges();
    this.strokes = []; this.stroke = null;
    this.push(s);
    this.change++;
  }
  /** Takes back a stroke that turned out to be the start of a pinch. */
  cancel() {
    const s = this.stroke;
    if (!s) return;
    this.strokes = []; this.stroke = null;
    this.swap(s);
  }
  private push(s: Step) {
    this.undoes.push(s);
    this.redoes = [];
    this.trim(UNDO_BYTES);
  }
  /** Forgets the oldest steps until the rest fit in this many bytes. */
  trim(most: number) {
    let n = this.undoes.reduce((a, x) => a + x.bytes, 0);
    while (this.undoes.length > 1 && (n > most || this.undoes.length > UNDO_STEPS)) n -= this.undoes.shift()!.bytes;
  }

  // Undo ---------------------------------------------------------------------
  /** Puts a step's picture back, and returns the step that would reverse that. */
  private swap(s: Step): Step {
    const d = this.doc;
    if (s.kind === 'stack') {
      const back: StackStep = { kind: 'stack', layers: d.layers, active: d.active, bytes: s.bytes };
      d.layers = s.layers; d.active = s.active; d.dirtyAll();
      return back;
    }
    const now = this.water.wet ? this.water.save() : null, tiles = new Map<number, Uint8Array>();
    let bytes = wetBytes(now);
    for (const [t, data] of s.tiles) { const c = d.copyTile(s.layer, t); tiles.set(t, c); bytes += c.length; d.putTile(s.layer, t, data); }
    if (s.wet) this.water.load(s.wet); else this.water.clear();
    if (!this.water.wet) this.water.layerId = s.layer.id;
    return { kind: 'paint', layer: s.layer, tiles, wet: now, bytes };
  }
  undo(): boolean {
    if (this.stroke) { this.end(); }
    const s = this.undoes.pop();
    if (!s) return false;
    this.redoes.push(this.swap(s)); this.change++;
    return true;
  }
  redo(): boolean {
    const s = this.redoes.pop();
    if (!s || this.stroke) return false;
    this.undoes.push(this.swap(s)); this.change++;
    return true;
  }

  // Water --------------------------------------------------------------------
  /** Lets the water move on. Returns true while there is something to watch. */
  tick(): boolean {
    if (!this.water.wet || (this.redoes.length && !this.stroke)) return false;
    const d = this.doc, keep = d.dirty;
    d.dirty = emptyRect();
    if (this.water.tiles.size > 220) this.water.sub(2); else this.water.step(1);
    const s = d.dirty;
    d.dirty = keep;
    if (s.x0 < s.x1) grow(this.slow, s.x0, s.y0, s.x1, s.y1);
    if (++this.ticks % 12 === 0 && !this.stroke && this.water.dry()) { this.bake(); this.change++; }
    return true;
  }
  private bake() {
    const d = this.doc, at = d.layers.findIndex((l) => l.id === this.water.layerId);
    if (at < 0) { this.water.clear(); return; }
    const was = d.active;
    d.active = at;
    const keep = d.dirty;
    d.dirty = emptyRect();
    soak(this.water, d.layer.px, d.layer.locked, (r) => { d.touch(r.x0, r.y0, r.x1, r.y1); });
    this.water.clear();
    // What you see is the same as before, so it can be repainted in bands too.
    const s = d.dirty;
    d.dirty = keep;
    if (s.x0 < s.x1) grow(this.slow, s.x0, s.y0, s.x1, s.y1);
    d.active = was;
  }
  /** Dries the page now. */
  settle() {
    if (!this.water.wet) return;
    this.redoes = [];
    if (this.water.tiles.size < 300) for (let i = 0; i < 6; i++) this.water.sub(3);
    this.bake(); this.change++;
  }

  // Layers and page ----------------------------------------------------------
  act(a: LayerAct) {
    const d = this.doc;
    if (this.stroke) this.end();
    this.change++;
    if (a.do === 'pick') { if (d.layers[a.index]) d.active = a.index; return; }
    if (a.do === 'set' && a.props.locked !== undefined) this.settle();
    if (a.do === 'set') { const l = d.layers[a.index]; if (l) { Object.assign(l, a.props); d.dirtyAll(); } return; }
    if (a.do === 'add' && d.layers.length >= MAX_LAYERS) return;
    if (a.do === 'copy' && d.layers.length >= MAX_LAYERS) return;
    if (a.do === 'merge' && d.active === 0) return;
    if (a.do === 'move' && (a.to < 0 || a.to >= d.layers.length || a.to === d.active)) return;
    this.settle();
    const size = d.w * d.h * 5, before: StackStep = { kind: 'stack', layers: d.layers, active: d.active, bytes: a.do === 'merge' ? size * 2 : a.do === 'delete' || a.do === 'clear' ? size : 100 };
    const list = d.layers.slice(), top = d.layer;
    const free = () => { for (let n = 1; ; n++) if (!list.some((l) => l.name === `Layer ${n}`)) return `Layer ${n}`; };
    if (a.do === 'add') { list.splice(d.active + 1, 0, d.makeLayer(free())); d.active++; }
    else if (a.do === 'copy') { const c = d.makeLayer(`${top.name.slice(0, 32)} copy`); c.px.set(top.px); c.ht.set(top.ht); c.opacity = top.opacity; c.blend = top.blend; c.locked = top.locked; list.splice(d.active + 1, 0, c); d.active++; }
    else if (a.do === 'delete') { if (list.length === 1) list[0] = d.makeLayer(top.name); else { list.splice(d.active, 1); d.active = Math.max(0, d.active - 1); } }
    else if (a.do === 'clear') { list[d.active] = { ...d.makeLayer(top.name), opacity: top.opacity, blend: top.blend }; }
    else if (a.do === 'move') { list.splice(d.active, 1); list.splice(a.to, 0, top); d.active = a.to; }
    else if (a.do === 'merge') { list.splice(d.active - 1, 2, mergeDown(d, list[d.active - 1]!, top)); d.active--; }
    d.layers = list;
    d.dirtyAll();
    this.push(before);
  }
  setPaper(id: PaperId) { this.settle(); this.doc.setPaper(id); this.change++; }
  setRelief(v: number) { this.doc.relief = v; this.doc.dirtyAll(); this.change++; }
  /** A picture the size of the page. Brushes can take their colours from it. */
  setPhoto(px: Uint8ClampedArray | null) { this.photo = px && px.length === this.doc.w * this.doc.h * 4 ? px : null; }
  private photoAt(x: number, y: number): RGB {
    const { w, h } = this.doc, p = this.photo!;
    let r = 0, g = 0, b = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const xi = Math.min(w - 1, Math.max(0, Math.round(x + i * 2))), yi = Math.min(h - 1, Math.max(0, Math.round(y + j * 2))), q = (yi * w + xi) * 4;
      r += p[q]!; g += p[q + 1]!; b += p[q + 2]!;
    }
    return [r / 9, g / 9, b / 9];
  }

  // Pictures -----------------------------------------------------------------
  /** The next piece of the page to show, or null when the screen is up to date. */
  frame(): Frame | null {
    const d = this.doc;
    let r = d.dirty;
    if (r.x0 < r.x1 && r.y0 < r.y1) d.dirty = emptyRect();
    else {
      if (!(this.now.y0 < this.now.y1)) { this.now = this.slow; this.slow = emptyRect(); }
      const n = this.now;
      if (!(n.x0 < n.x1 && n.y0 < n.y1)) return null;
      const y1 = Math.min(n.y1, n.y0 + Math.max(48, Math.floor(260000 / (n.x1 - n.x0))));
      r = { x0: n.x0, y0: n.y0, x1: n.x1, y1 };
      n.y0 = y1;
    }
    const x0 = Math.max(0, Math.floor(r.x0) - 1), y0 = Math.max(0, Math.floor(r.y0) - 1), x1 = Math.min(d.w, Math.ceil(r.x1) + 1), y1 = Math.min(d.h, Math.ceil(r.y1) + 1);
    if (x0 >= x1 || y0 >= y1) return null;
    const data = new Uint8ClampedArray((x1 - x0) * (y1 - y0) * 4);
    d.render({ x0, y0, x1, y1 }, data);
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, data };
  }
  /** The finished picture, no wider or taller than `max`. */
  picture(max = Infinity): { w: number; h: number; data: Uint8ClampedArray<ArrayBuffer> } {
    const d = this.doc, full = new Uint8ClampedArray(d.w * d.h * 4);
    d.render({ x0: 0, y0: 0, x1: d.w, y1: d.h }, full);
    const k = Math.min(1, max / Math.max(d.w, d.h));
    if (k === 1) return { w: d.w, h: d.h, data: full };
    const w = Math.max(1, Math.round(d.w * k)), h = Math.max(1, Math.round(d.h * k)), data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const ax = Math.floor(x / k), bx = Math.min(d.w, Math.max(ax + 1, Math.floor((x + 1) / k))), ay = Math.floor(y / k), by = Math.min(d.h, Math.max(ay + 1, Math.floor((y + 1) / k)));
      let r = 0, g = 0, b = 0;
      for (let j = ay; j < by; j++) for (let i = ax; i < bx; i++) { const q = (j * d.w + i) * 4; r += full[q]!; g += full[q + 1]!; b += full[q + 2]!; }
      const n = (bx - ax) * (by - ay), o = (y * w + x) * 4;
      data[o] = r / n; data[o + 1] = g / n; data[o + 2] = b / n; data[o + 3] = 255;
    }
    return { w, h, data };
  }

  // Files --------------------------------------------------------------------
  private packed = new WeakMap<Layer, { rev: number; bytes: Uint8Array<ArrayBuffer> }>();
  /** The whole painting as one file. Wet paint is saved as if it had just dried. */
  async save(): Promise<Uint8Array<ArrayBuffer>> {
    const d = this.doc, wetAt = this.water.wet ? this.water.layerId : -1;
    const head = { v: 1, w: d.w, h: d.h, paper: d.paper.id, relief: d.relief, active: d.active, gz: typeof CompressionStream !== 'undefined', layers: [] as (LayerInfo & { bytes: number })[] };
    // Copy first: the brush may move again while this waits for the compressor.
    const jobs = d.layers.map((l) => {
      const have = this.packed.get(l), about = info(l);
      if (l.id !== wetAt && have && have.rev === l.rev) return { l, about, rev: l.rev, raw: null, have: have.bytes };
      const raw = new Uint8Array(l.px.length + l.ht.length);
      raw.set(l.px); raw.set(l.ht, l.px.length);
      if (l.id === wetAt) soak(this.water, raw.subarray(0, l.px.length), l.locked, () => {});
      return { l, about, rev: l.id === wetAt ? -1 : l.rev, raw, have: null };
    });
    const parts: Uint8Array<ArrayBuffer>[] = [];
    for (const j of jobs) {
      const bytes = j.have ?? (head.gz ? await pipe(j.raw!, new CompressionStream('gzip')) : j.raw!);
      if (j.raw && j.rev >= 0) this.packed.set(j.l, { rev: j.rev, bytes });
      parts.push(bytes);
      head.layers.push({ ...j.about, bytes: bytes.length });
    }
    const text = new TextEncoder().encode(JSON.stringify(head)), out = new Uint8Array(12 + text.length + parts.reduce((a, p) => a + p.length, 0));
    out.set(new TextEncoder().encode(MAGIC)); new DataView(out.buffer).setUint32(8, text.length, true);
    out.set(text, 12);
    let at = 12 + text.length;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  }
  static async open(file: Uint8Array<ArrayBuffer>): Promise<Studio> {
    if (file.length < 12 || new TextDecoder().decode(file.subarray(0, 8)) !== MAGIC) throw new Error('This is not an Easel painting.');
    const size = new DataView(file.buffer, file.byteOffset).getUint32(8, true), bad = new Error('This painting file is damaged.');
    let head: { v: number; w: number; h: number; paper: PaperId; relief: number; active: number; gz: boolean; layers: (LayerInfo & { bytes: number })[] };
    try { head = JSON.parse(new TextDecoder().decode(file.subarray(12, 12 + size))); } catch { throw bad; }
    const { w, h } = head;
    if (!(Number.isInteger(w) && Number.isInteger(h) && w >= 64 && h >= 64 && w <= 4096 && h <= 4096 && Array.isArray(head.layers) && head.layers.length > 0 && head.layers.length <= MAX_LAYERS)) throw bad;
    if (head.v !== 1) throw new Error('This painting was made by a newer version of Easel.');
    const s = new Studio(w, h, head.paper), d = s.doc;
    d.relief = Math.min(2, Math.max(0, Number(head.relief) || 0));
    d.layers = [];
    let at = 12 + size;
    for (const l of head.layers) {
      const part = file.slice(at, at + l.bytes);
      at += l.bytes;
      let raw: Uint8Array;
      try { raw = head.gz ? await pipe(part, new DecompressionStream('gzip')) : part; } catch { throw bad; }
      if (raw.length !== w * h * 5) throw bad;
      const made = d.makeLayer(String(l.name).slice(0, 40));
      made.px.set(raw.subarray(0, w * h * 4)); made.ht.set(raw.subarray(w * h * 4));
      made.visible = l.visible !== false; made.opacity = Math.min(1, Math.max(0, Number(l.opacity) || 0)); made.blend = l.blend === 'multiply' ? 'multiply' : 'normal'; made.locked = l.locked === true;
      s.packed.set(made, { rev: 0, bytes: part });
      d.layers.push(made);
    }
    if (!head.gz) s.packed = new WeakMap();
    d.active = Math.min(d.layers.length - 1, Math.max(0, head.active | 0));
    s.water.layerId = d.layer.id;
    d.dirtyAll();
    return s;
  }
}

const MAGIC = 'EASEL-1\n';
async function pipe(data: Uint8Array<ArrayBuffer>, through: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(through)).arrayBuffer());
}

/** Two layers become one that looks the same. */
function mergeDown(d: Doc, under: Layer, top: Layer): Layer {
  const m = d.makeLayer(under.name), A = under.px, B = top.px, O = m.px;
  m.blend = under.blend; m.visible = under.visible || top.visible;
  const ua = under.visible ? under.opacity : 0, ta = top.visible ? top.opacity : 0, paper = d.paper.color;
  for (let i = 0, p = 0; i < O.length; i += 4, p++) {
    const a = (A[i + 3]! / 255) * ua, b = (B[i + 3]! / 255) * ta;
    m.ht[p] = Math.min(255, under.ht[p]! * ua + top.ht[p]! * ta);
    if (a <= 0 && b <= 0) continue;
    const na = a + b * (1 - a);
    for (let c = 0; c < 3; c++) {
      const bc = B[i + c]!, base = A[i + c]!;
      // Multiply needs something to darken: the paint below, or the paper where there is none.
      const over = top.blend === 'multiply' ? (bc * (a > 0 ? base * a + paper[c]! * (1 - a) : paper[c]!)) / 255 : bc;
      O[i + c] = (over * b + base * a * (1 - b)) / na + 0.5;
    }
    O[i + 3] = na * 255 + 0.5;
  }
  return m;
}
