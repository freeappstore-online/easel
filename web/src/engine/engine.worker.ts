/** Runs the painting away from the page, so the page never stutters. */
import type { StrokeSettings } from './brushes';
import type { PaperId } from './paper';
import { preview } from './preview';
import type { Sample } from './stroke';
import { type LayerAct, Studio, type StudioState } from './studio';
import type { Symmetry } from './tools';
import type { RGB } from './util';

export type StrokeStart = Omit<StrokeSettings, 'pick'> & { photo?: boolean; symmetry?: Symmetry };
export type Ask =
  | { t: 'new'; w: number; h: number; paper: PaperId }
  | { t: 'open'; file: ArrayBuffer }
  /** Sets the painting aside with its undo steps, so coming straight back to it loses nothing. */
  | { t: 'park'; key: string }
  /** Answers with its change count, or -1 if it is no longer set aside. */
  | { t: 'resume'; key: string }
  | { t: 'save' }
  | { t: 'picture'; max?: number }
  | { t: 'color'; x: number; y: number }
  | { t: 'preview'; id: string; color: RGB; other: RGB; paper: PaperId }
  | { t: 'settle' };
export type Tell =
  | { t: 'begin'; set: StrokeStart; p: Sample } | { t: 'move'; ps: Sample[] } | { t: 'end' } | { t: 'cancel' }
  | { t: 'undo' } | { t: 'redo' } | { t: 'act'; act: LayerAct } | { t: 'paper'; id: PaperId } | { t: 'relief'; v: number }
  | { t: 'photo'; px: Uint8ClampedArray | null } | { t: 'shown' };
export type ToWorker = Tell | { t: 'ask'; id: number; ask: Ask };
export type FromWorker =
  | { t: 'frame'; x: number; y: number; w: number; h: number; data: Uint8ClampedArray<ArrayBuffer> }
  | { t: 'state'; state: StudioState }
  | { t: 'answer'; id: number; value: unknown }
  | { t: 'error'; id: number; message: string };

const post = (m: FromWorker, move: Transferable[] = []) => (self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage(m, move);
let studio: Studio | null = null, waiting = false, timer: ReturnType<typeof setTimeout> | null = null, told = '', lastTick = 0;
const queue: { ps: Sample[] }[] = [];
/** Paintings set aside, newest last. Each can hold tens of megabytes, so only a couple are kept. */
const parked = new Map<string, Studio>();
const PARKED = 2, PARKED_UNDO = 40e6;

const state = () => {
  if (!studio) return;
  const s = studio.state(), text = JSON.stringify(s);
  if (text !== told) { told = text; post({ t: 'state', state: s }); }
};
const drain = () => { for (const q of queue.splice(0)) studio?.move(q.ps); };

/** One turn: paint what the hand did, let the water move, show the result. */
function turn() {
  timer = null;
  if (!studio) return;
  drain();
  const now = performance.now(), gap = studio.drawing ? 60 : 33;
  let busy = false;
  if (now - lastTick >= gap - 2) { busy = studio.tick(); if (busy) lastTick = now; } else busy = studio.water.wet;
  let sent = false;
  if (!waiting) {
    const f = studio.frame();
    if (f) { waiting = true; sent = true; post({ t: 'frame', ...f }, [f.data.buffer]); }
  }
  state();
  if (busy && studio.state().canRedo && !studio.drawing) busy = false;
  if (busy || sent) wake(sent ? 4 : Math.max(4, gap - (performance.now() - lastTick)));
}
const wake = (ms = 0) => { if (timer !== null) { if (ms > 0) return; clearTimeout(timer); } timer = setTimeout(turn, ms); };

async function answer(ask: Ask): Promise<{ value: unknown; move?: Transferable[] }> {
  if (ask.t === 'new') { studio = new Studio(ask.w, ask.h, ask.paper); told = ''; return { value: true }; }
  if (ask.t === 'open') { const next = await Studio.open(new Uint8Array(ask.file)); studio = next; told = ''; return { value: true }; }
  if (ask.t === 'resume') {
    const s = parked.get(ask.key);
    if (!s) return { value: -1 };
    parked.delete(ask.key);
    s.doc.dirtyAll();
    studio = s; told = '';
    return { value: s.change };
  }
  if (ask.t === 'preview') { const px = preview(ask.id, ask.color, ask.other, ask.paper); return { value: px, move: [px.buffer] }; }
  if (!studio) throw new Error('No painting is open.');
  drain();
  if (ask.t === 'park') {
    studio.end(); studio.trim(PARKED_UNDO); studio.setPhoto(null);
    parked.set(ask.key, studio);
    while (parked.size > PARKED) parked.delete(parked.keys().next().value!);
    return { value: true };
  }
  if (ask.t === 'save') { const change = studio.change, bytes = await studio.save(); return { value: { bytes, change }, move: [bytes.buffer] }; }
  if (ask.t === 'picture') { const p = studio.picture(ask.max); return { value: p, move: [p.data.buffer] }; }
  if (ask.t === 'color') return { value: studio.doc.colorAt(ask.x, ask.y) };
  studio.settle();
  return { value: true };
}

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.t === 'ask') {
    answer(m.ask).then((r) => { state(); post({ t: 'answer', id: m.id, value: r.value }, r.move); wake(); }, (err: unknown) => post({ t: 'error', id: m.id, message: err instanceof Error ? err.message : 'Something went wrong.' }));
    return;
  }
  if (m.t === 'shown') { waiting = false; wake(); return; }
  if (!studio) return;
  if (m.t === 'move') { queue.push(m); wake(); return; }
  drain();
  if (m.t === 'begin') studio.begin(m.set, m.p);
  else if (m.t === 'end') studio.end();
  else if (m.t === 'cancel') studio.cancel();
  else if (m.t === 'undo') studio.undo();
  else if (m.t === 'redo') studio.redo();
  else if (m.t === 'act') studio.act(m.act);
  else if (m.t === 'paper') studio.setPaper(m.id);
  else if (m.t === 'relief') studio.setRelief(m.v);
  else if (m.t === 'photo') studio.setPhoto(m.px);
  wake();
};
