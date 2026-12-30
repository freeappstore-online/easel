/** Small pictures taken as a drawing grows, so it can be watched being painted. Losing them never matters to the painting. */
import { deleteRecord, getRecord, type LocalStore, putRecord } from '@freeappstore/sdk/persist';
import { session } from './session';

const MOST = 240, SIDE = 560;
const isFilm = (v: unknown): v is Blob[] => Array.isArray(v) && v.every((b) => b instanceof Blob);
const key = (id: string) => `film-${id}`;
let id = '', shots: Blob[] = [], loading: Promise<void> = Promise.resolve(), unsaved = 0, seen = -1, timer: ReturnType<typeof setTimeout> | undefined;
const ears = new Set<() => void>();
export const onFilm = (f: () => void) => { ears.add(f); return () => { ears.delete(f); }; };
export const filmLength = () => shots.length;
export const film = async () => { await loading; return shots.slice(); };

/** Long films lose every second picture from their older half, so the whole story still fits. */
export function thin<T>(list: T[], most: number): T[] { return list.length <= most ? list : list.filter((_, i) => i % 2 === 0 || i > list.length - 3 || i > most * 0.8); }
function shoot() {
  const c = session().canvas, s = session().state, mine = id;
  if (!s || !c.width) return;
  const k = Math.min(1, SIDE / Math.max(c.width, c.height)), small = document.createElement('canvas');
  small.width = Math.round((c.width * k) / 2) * 2; small.height = Math.round((c.height * k) / 2) * 2;
  const g = small.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(c, 0, 0, small.width, small.height);
  small.toBlob((b) => { if (!b || mine !== id) return; void loading.then(() => { if (mine !== id) return; shots = thin([...shots, b], MOST); unsaved++; for (const f of ears) f(); }); }, 'image/jpeg', 0.76);
}
/** Call whenever the engine reports. Takes a picture once the hand has rested a moment. */
export function filmChange(change: number) {
  if (change === seen) return;
  seen = change;
  clearTimeout(timer);
  timer = setTimeout(shoot, 450);
}
/** Follows another drawing, carrying on from the pictures it already has. */
export function filmOpen(db: LocalStore | null, now: string, change: number) {
  clearTimeout(timer);
  id = now; shots = []; unsaved = 0; seen = change;
  loading = (async () => {
    if (db) { const r = await getRecord(db, key(now), isFilm).catch(() => null); if (r?.ok && r.value && id === now) shots = r.value; }
    // The first picture is how it looked before anything new was painted.
    if (id === now && !shots.length) timer = setTimeout(shoot, 500);
    for (const f of ears) f();
  })();
}
/** Keeps the pictures. Without `all`, waits until there are enough new ones to be worth writing. */
export async function filmKeep(db: LocalStore, all: boolean) {
  if (!unsaved || (!all && unsaved < 12)) return;
  unsaved = 0;
  await putRecord(db, key(id), shots, isFilm).catch(() => undefined);
}
export const filmRename = (now: string) => { id = now; unsaved++; };
export const filmDrop = (db: LocalStore, gone: string) => deleteRecord(db, key(gone)).catch(() => undefined);
export async function filmCopy(db: LocalStore, from: string, to: string) {
  const r = await getRecord(db, key(from), isFilm).catch(() => null);
  if (r?.ok && r.value) await putRecord(db, key(to), r.value, isFilm).catch(() => undefined);
}

// Playing it back ------------------------------------------------------------
export const pace = (n: number) => Math.min(260, Math.max(40, 9000 / n));
/** Plays onto a canvas once, holding the end. Stops early when told to. */
export async function play(shots: Blob[], c: HTMLCanvasElement, stop: AbortSignal, at?: (i: number) => void) {
  const g = c.getContext('2d')!, wait = (ms: number) => new Promise<void>((ok) => { const t = setTimeout(ok, ms); stop.addEventListener('abort', () => { clearTimeout(t); ok(); }, { once: true }); });
  for (let i = 0; i < shots.length && !stop.aborted; i++) {
    const from = performance.now(), pic = await createImageBitmap(shots[i]!);
    if (stop.aborted) { pic.close(); return; }
    g.drawImage(pic, 0, 0, c.width, c.height);
    pic.close(); at?.(i);
    await wait(Math.max(0, pace(shots.length) - (performance.now() - from)));
  }
  if (!stop.aborted) await wait(1200);
}
const KINDS = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
export const videoKind = (): string | null => (typeof MediaRecorder === 'function' && 'captureStream' in HTMLCanvasElement.prototype ? KINDS.find((k) => MediaRecorder.isTypeSupported(k)) ?? null : null);
/** Plays it once more while recording what shows. */
export async function record(shots: Blob[], c: HTMLCanvasElement, kind: string, stop: AbortSignal, at?: (i: number) => void): Promise<Blob | null> {
  const r = new MediaRecorder(c.captureStream(30), { mimeType: kind, videoBitsPerSecond: 5e6 }), parts: Blob[] = [];
  r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
  const done = new Promise<void>((ok) => { r.onstop = () => ok(); r.onerror = () => ok(); });
  r.start();
  try { await play(shots, c, stop, at); } finally { if (r.state !== 'inactive') r.stop(); }
  await done;
  return stop.aborted || !parts.length ? null : new Blob(parts, { type: kind.split(';')[0]! });
}
