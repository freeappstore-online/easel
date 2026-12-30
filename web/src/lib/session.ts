/** The page's side of the painting: one canvas, one worker, and what the worker last said. */
import type { Ask, FromWorker, Tell, ToWorker } from '../engine/engine.worker';
import { paperOf } from '../engine/paper';
import type { StudioState } from '../engine/studio';

type Answers = {
  new: true; open: true; settle: true; park: true; resume: number;
  save: { bytes: Uint8Array<ArrayBuffer>; change: number };
  picture: { w: number; h: number; data: Uint8ClampedArray<ArrayBuffer> };
  color: [number, number, number];
  preview: Uint8ClampedArray<ArrayBuffer>;
};

class Session {
  /** Kept for the life of the app, so leaving the easel and coming back is instant. */
  readonly canvas = document.createElement('canvas');
  private readonly ctx = this.canvas.getContext('2d', { alpha: false });
  private readonly worker = new Worker(new URL('../engine/engine.worker.ts', import.meta.url), { type: 'module' });
  private readonly open = new Map<number, { ok: (v: unknown) => void; no: (e: Error) => void }>();
  private readonly ears = new Set<() => void>();
  private n = 0;
  state: StudioState | null = null;
  broken = false;

  constructor() {
    this.worker.onmessage = (e: MessageEvent<FromWorker>) => this.hear(e.data);
    this.worker.onerror = () => { this.broken = true; for (const w of this.open.values()) w.no(new Error('The painting engine stopped.')); this.open.clear(); this.call(); };
  }
  private hear(m: FromWorker) {
    if (m.t === 'frame') {
      this.ctx?.putImageData(new ImageData(m.data, m.w, m.h), m.x, m.y);
      this.tell({ t: 'shown' });
    } else if (m.t === 'state') {
      if (this.canvas.width !== m.state.w || this.canvas.height !== m.state.h) {
        this.canvas.width = m.state.w; this.canvas.height = m.state.h;
        // A resized canvas is black. Show bare paper until the first frame lands.
        if (this.ctx) { this.ctx.fillStyle = `rgb(${paperOf(m.state.paper).color.join(' ')})`; this.ctx.fillRect(0, 0, m.state.w, m.state.h); }
      }
      this.state = m.state;
      this.call();
    } else {
      const w = this.open.get(m.id);
      this.open.delete(m.id);
      if (m.t === 'answer') w?.ok(m.value); else w?.no(new Error(m.message));
    }
  }
  private call() { for (const f of this.ears) f(); }
  subscribe = (f: () => void) => { this.ears.add(f); return () => { this.ears.delete(f); }; };
  tell(m: Tell) { this.worker.postMessage(m); }
  ask<K extends Ask['t']>(ask: Extract<Ask, { t: K }>, move: Transferable[] = []): Promise<Answers[K]> {
    if (this.broken) return Promise.reject(new Error('The painting engine stopped.'));
    const id = ++this.n;
    return new Promise((ok, no) => { this.open.set(id, { ok: ok as (v: unknown) => void, no }); this.worker.postMessage({ t: 'ask', id, ask } satisfies ToWorker, move); });
  }
}
let made: Session | null = null;
/** Made on first use, never while the module loads. */
export const session = (): Session => (made ??= new Session());
