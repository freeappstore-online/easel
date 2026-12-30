import { beforeAll, expect, it } from 'vitest';
import type { Ask, FromWorker, Tell, ToWorker } from './engine.worker';
import type { StudioState } from './studio';

/** Runs the worker in this thread, to check that paintings can be set aside and taken up again. */
const host: { postMessage: (m: FromWorker) => void; onmessage?: (e: { data: ToWorker }) => void } = { postMessage: (m) => { if (m.t === 'state') state = m.state; else if (m.t === 'answer') { waits.get(m.id)?.(m.value); waits.delete(m.id); } } };
const waits = new Map<number, (v: unknown) => void>();
let state: StudioState, n = 0;
const ask = <T = true>(a: Ask) => new Promise<T>((ok) => { waits.set(++n, ok as (v: unknown) => void); host.onmessage!({ data: { t: 'ask', id: n, ask: a } }); });
const tell = (m: Tell) => host.onmessage!({ data: m });
const paint = (y: number) => { tell({ t: 'begin', set: { brush: 'in-fine', size: 12, flow: 1, color: [20, 20, 20], seed: 1 }, p: { x: 20, y, p: 0.5, tilt: 0, lean: 0 } }); tell({ t: 'move', ps: [{ x: 120, y, p: 0.5, tilt: 0, lean: 0 }] }); tell({ t: 'end' }); };
const look = async () => (await ask<{ data: Uint8ClampedArray }>({ t: 'picture' })).data;

beforeAll(async () => { Object.assign(globalThis, { self: host }); await import('./engine.worker'); });

it('keeps a painting whole, undo steps too, while another is on the easel', async () => {
  await ask({ t: 'new', w: 200, h: 160, paper: 'cartridge' });
  const bare = await look(); paint(60);
  const one = await look();
  expect(one).not.toEqual(bare);
  await ask({ t: 'park', key: 'a' });
  await ask({ t: 'new', w: 160, h: 200, paper: 'night' }); paint(30);
  const two = await look();
  await ask({ t: 'park', key: 'b' });
  expect(await ask<number>({ t: 'resume', key: 'a' })).toBeGreaterThan(0);
  expect([state.w, state.h, state.paper]).toEqual([200, 160, 'cartridge']);
  expect(await look()).toEqual(one);
  tell({ t: 'undo' });
  expect(await look()).toEqual(bare);
  await ask({ t: 'park', key: 'a' });
  await ask({ t: 'resume', key: 'b' });
  expect(state.paper).toBe('night');
  expect(await look()).toEqual(two);
});
it('says when a painting is no longer set aside', async () => {
  for (const k of ['c', 'd', 'e']) { await ask({ t: 'new', w: 40, h: 40, paper: 'linen' }); await ask({ t: 'park', key: k }); }
  expect(await ask<number>({ t: 'resume', key: 'c' })).toBe(-1);
  expect(await ask<number>({ t: 'resume', key: 'e' })).toBe(0);
});
