/** Hands on the canvas: drawing, pinching, tapping to undo, and the wheel. */
import type { Sample } from '../engine/stroke';
import type { StrokeStart } from '../engine/engine.worker';
import { toRgb } from './palettes';
import { session } from './session';
import { active, handling, store, used } from './store';
import { Hand, type View, fit, keep, penPressure, tiltOf, zoomAt } from './view';

export interface Hooks {
  /** The painting's frame, moved by its transform. */
  page: HTMLElement; ring: HTMLElement;
  picking: () => boolean;
  picked: (x: number, y: number) => void;
  blocked: () => void;
  started: () => void;
}
interface Finger { x: number; y: number }
let penSeen = false;

export class Stage {
  view: View = { k: 1, x: 0, y: 0 };
  private box: DOMRect;
  private fingers = new Map<number, Finger>();
  private mode: 'idle' | 'draw' | 'move' | 'pick' = 'idle';
  private drawer = -1; private hand = new Hand();
  private from = { x: 0, y: 0, t: 0 }; private far = 0; private most = 0;
  private space = false; private fitted = true; private size = '';
  private hover: { x: number; y: number } | null = null;
  private ringTimer: ReturnType<typeof setTimeout> | undefined;
  private off = new AbortController();
  private watch: ResizeObserver;

  constructor(private el: HTMLElement, private hooks: Hooks) {
    this.box = el.getBoundingClientRect();
    const on = <K extends keyof HTMLElementEventMap>(t: K, f: (e: HTMLElementEventMap[K]) => void, o: AddEventListenerOptions = {}) => el.addEventListener(t, f, { ...o, signal: this.off.signal });
    on('pointerdown', this.down); on('pointermove', this.move); on('pointerup', this.up); on('pointercancel', this.up);
    on('pointerleave', () => { if (this.mode !== 'draw') this.hide(); });
    on('wheel', this.wheel, { passive: false });
    on('contextmenu', (e) => e.preventDefault());
    // Stops iOS magnifying or selecting while painting; the rest of the page still zooms.
    on('touchstart', (e) => e.preventDefault(), { passive: false });
    this.watch = new ResizeObserver(() => this.resize());
    this.watch.observe(el);
    this.resize();
  }
  stop() { if (this.mode === 'draw') session().tell({ t: 'end' }); this.off.abort(); this.watch.disconnect(); clearTimeout(this.ringTimer); }

  // View ---------------------------------------------------------------------
  private get paper() { const s = session().state; return { w: s?.w ?? 1, h: s?.h ?? 1 }; }
  private get room() { return { w: this.box.width, h: this.box.height }; }
  private resize() { this.box = this.el.getBoundingClientRect(); if (this.fitted) this.fit(); else this.set(this.view); }
  /** Call when the painting changes; a new page is always shown whole. */
  sync() { const { w, h } = this.paper, size = `${w}x${h}`; if (size !== this.size) { this.size = size; this.fit(); } }
  fit = () => { this.set(fit(this.paper, this.room, Math.min(this.box.width, this.box.height) < 500 ? 6 : 16)); this.fitted = true; };
  private set(v: View) {
    this.view = keep(v, this.paper, this.room);
    const { k, x, y } = this.view;
    this.hooks.page.style.transform = `translate(${x}px, ${y}px) scale(${k})`;
    this.place();
  }
  private to(cx: number, cy: number) { return { x: (cx - this.box.left - this.view.x) / this.view.k, y: (cy - this.box.top - this.view.y) / this.view.k }; }
  hold(space: boolean) { this.space = space; this.el.style.cursor = space ? 'grab' : ''; }

  // The ring that shows the brush's size -------------------------------------
  private place() {
    const r = this.hooks.ring, h = this.hover;
    if (!h) return;
    const d = Math.max(4, handling(store().tools).size * this.view.k);
    r.style.width = r.style.height = `${d}px`;
    r.style.transform = `translate(${h.x - d / 2}px, ${h.y - d / 2}px)`;
    r.style.opacity = '1';
  }
  private hide() { this.hover = null; this.hooks.ring.style.opacity = '0'; }
  /** Shows the size in the middle for a moment while the slider moves. */
  flash() { this.hover = { x: this.box.width / 2, y: this.box.height / 2 }; this.place(); clearTimeout(this.ringTimer); this.ringTimer = setTimeout(() => this.hide(), 900); }

  // Pointers -----------------------------------------------------------------
  private sample(e: PointerEvent, first: boolean): Sample {
    const at = this.to(e.clientX, e.clientY), t = e.timeStamp;
    const p = e.pointerType === 'pen' ? penPressure(e.pressure || 0.02) : first ? this.hand.start(e.clientX, e.clientY, t) : this.hand.next(e.clientX, e.clientY, t);
    return { ...at, p, ...tiltOf(e) };
  }
  private down = (e: PointerEvent) => {
    e.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (e.pointerType === 'pen') penSeen = true;
    if (this.mode === 'draw' && e.pointerType === 'touch') {
      // A second finger just after the first means a pinch, not a stroke. A resting palm is ignored.
      if (!this.fingers.size || (this.far > 14 && e.timeStamp - this.from.t > 260)) return;
      session().tell({ t: 'cancel' });
      this.mode = 'idle';
    } else if (this.mode === 'draw') return;
    this.box = this.el.getBoundingClientRect();
    this.el.setPointerCapture(e.pointerId);
    const touch = e.pointerType === 'touch';
    if (touch) {
      this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.most = Math.max(this.most, this.fingers.size);
      this.hide();
    }
    if (this.fingers.size === 1 || !touch) { this.from = { x: e.clientX, y: e.clientY, t: e.timeStamp }; this.far = 0; }
    if (this.fingers.size > 1 || (touch && penSeen) || (!touch && (this.space || e.button === 1))) { this.mode = 'move'; this.drawer = e.pointerId; return; }
    if (e.button !== 0) return;
    if (this.hooks.picking() || e.altKey) { this.mode = 'pick'; this.drawer = e.pointerId; const p = this.to(e.clientX, e.clientY); this.hooks.picked(p.x, p.y); return; }
    const s = session().state, t = store().tools, photo = store().photo;
    if (!s) return;
    if (!s.layers[s.active]!.visible) { this.hooks.blocked(); return; }
    this.mode = 'draw'; this.drawer = e.pointerId;
    const set: StrokeStart = { brush: active(t), color: toRgb(t.color), seed: Math.floor(Math.random() * 1e9), mirror: t.mirror, photo: !!photo?.use, ...handling(t) };
    session().tell({ t: 'begin', set, p: this.sample(e, true) });
    if (!t.erasing) used(t.color);
    this.hooks.started();
  };
  private move = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') { this.hover = { x: e.clientX - this.box.left, y: e.clientY - this.box.top }; this.place(); }
    this.far = Math.max(this.far, Math.hypot(e.clientX - this.from.x, e.clientY - this.from.y));
    if (this.mode === 'draw' && e.pointerId === this.drawer) {
      const all = e.getCoalescedEvents?.() ?? [];
      session().tell({ t: 'move', ps: (all.length ? all : [e]).map((c) => this.sample(c, false)) });
      return;
    }
    if (this.mode === 'pick' && e.pointerId === this.drawer) { const p = this.to(e.clientX, e.clientY); this.hooks.picked(p.x, p.y); return; }
    if (this.mode !== 'move') return;
    const f = this.fingers.get(e.pointerId);
    if (!f) { if (e.pointerId === this.drawer) this.pan(e.clientX - this.from.x, e.clientY - this.from.y), this.from = { ...this.from, x: e.clientX, y: e.clientY }; return; }
    const other = [...this.fingers].find(([id]) => id !== e.pointerId)?.[1];
    if (!other) this.pan(e.clientX - f.x, e.clientY - f.y);
    else {
      const was = Math.hypot(f.x - other.x, f.y - other.y), now = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      const mx = (f.x + other.x) / 2 - this.box.left, my = (f.y + other.y) / 2 - this.box.top, dx = (e.clientX - f.x) / 2, dy = (e.clientY - f.y) / 2;
      const z = zoomAt(this.view, mx, my, was > 10 ? now / was : 1);
      this.fitted = false;
      this.set({ k: z.k, x: z.x + dx, y: z.y + dy });
    }
    f.x = e.clientX; f.y = e.clientY;
  };
  private pan(dx: number, dy: number) { this.fitted = false; this.set({ ...this.view, x: this.view.x + dx, y: this.view.y + dy }); }
  private up = (e: PointerEvent) => {
    const had = this.fingers.delete(e.pointerId);
    if (this.mode === 'draw' && e.pointerId === this.drawer) { session().tell({ t: e.type === 'pointercancel' ? 'cancel' : 'end' }); this.mode = 'idle'; }
    if (this.fingers.size) return;
    if (had && this.mode === 'move' && this.far < 14 && e.timeStamp - this.from.t < 420 && e.type === 'pointerup') {
      if (this.most === 2) session().tell({ t: 'undo' });
      if (this.most === 3) session().tell({ t: 'redo' });
    }
    if (had || e.pointerId === this.drawer) { this.mode = 'idle'; this.most = 0; }
  };
  private wheel = (e: WheelEvent) => {
    e.preventDefault();
    this.box = this.el.getBoundingClientRect();
    const x = e.clientX - this.box.left, y = e.clientY - this.box.top;
    // A trackpad sends small steps, which feel like pushing the page; a wheel or a pinch zooms.
    if (!e.ctrlKey && !e.metaKey && e.deltaMode === 0 && (e.deltaX !== 0 || Math.abs(e.deltaY) < 50)) { this.pan(-e.deltaX, -e.deltaY); return; }
    this.fitted = false;
    this.set(zoomAt(this.view, x, y, Math.exp(-Math.max(-120, Math.min(120, e.deltaY)) * (e.ctrlKey && Math.abs(e.deltaY) < 50 ? 0.012 : 0.0022))));
  };
}
