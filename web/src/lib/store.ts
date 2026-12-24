/** Paintings kept on this device, the one on the easel, and the tools in your hand. */
import { deleteRecord, getPreference, getRecord, type LocalStore, openStore, setPreference, withTransaction } from '@freeappstore/sdk/persist';
import { useSyncExternalStore } from 'react';
import { BRUSHES, MEDIA, type MediumId, brushOf } from '../engine/brushes';
import type { PaperId } from '../engine/paper';
import { isHex } from './palettes';
import { session } from './session';

export interface Card { id: string; name: string; at: number; w: number; h: number; rev: number; thumb: string }
export interface Tools {
  brush: string; color: string; recent: string[]; erasing: boolean; mirror: boolean;
  /** Size and second slider for each brush, as left. */
  set: Record<string, { size: number; flow: number }>;
  /** The brush last used in each style. */
  last: Partial<Record<MediumId, string>>;
}
export interface Shared {
  status: 'opening' | 'ready' | 'broken';
  /** Whether paintings can be kept on this device. */
  storage: 'ok' | 'off' | 'full';
  id: string; name: string; saving: boolean; dirty: boolean;
  cards: Card[]; tools: Tools;
  photo: { url: string; opacity: number; use: boolean } | null;
}

const NS = 'easel';
const first: Tools = { brush: 'vg-flow', color: '#2a5db0', recent: [], erasing: false, mirror: false, set: {}, last: {} };
const isTools = (v: unknown): v is Tools => { const t = v as Tools; return typeof t === 'object' && t !== null && BRUSHES.some((b) => b.id === t.brush) && isHex(t.color) && Array.isArray(t.recent) && typeof t.set === 'object' && typeof t.last === 'object'; };
const isCards = (v: unknown): v is Card[] => Array.isArray(v) && v.every((c) => typeof c?.id === 'string' && typeof c.name === 'string');

let state: Shared = { status: 'opening', storage: 'ok', id: '', name: '', saving: false, dirty: false, cards: [], tools: first, photo: null };
const ears = new Set<() => void>();
const put = (p: Partial<Shared>) => { state = { ...state, ...p }; for (const f of ears) f(); };
export const useStore = () => useSyncExternalStore((f) => { ears.add(f); return () => { ears.delete(f); }; }, () => state);
export const store = () => state;

// Tools ----------------------------------------------------------------------
export const active = (t: Tools) => (t.erasing ? 'eraser' : t.brush);
export function handling(t: Tools, id = active(t)) {
  const b = brushOf(id), s = t.set[id];
  return { size: Math.min(b.max, Math.max(b.min, s?.size ?? b.size)), flow: Math.min(1, Math.max(0, s?.flow ?? b.flow)) };
}
let keepTools: ReturnType<typeof setTimeout> | undefined;
export function setTools(p: Partial<Tools>) {
  put({ tools: { ...state.tools, ...p } });
  clearTimeout(keepTools);
  keepTools = setTimeout(() => { setPreference(NS, 'tools', state.tools); }, 400);
}
export function pickBrush(id: string) {
  const b = brushOf(id), was = brushOf(state.tools.brush).medium;
  setTools({ brush: id, erasing: false, last: { ...state.tools.last, [b.medium]: id } });
  // A blank page changes to the surface the new style is usually made on.
  const s = session().state;
  if (was !== b.medium && s && !s.canUndo && !s.canRedo && s.change === 0) session().tell({ t: 'paper', id: paperFor(b.medium) });
}
export const paperFor = (m: MediumId): PaperId => MEDIA.find((x) => x.id === m)?.paper ?? 'linen';
export function adjust(p: Partial<{ size: number; flow: number }>) {
  const t = state.tools, id = active(t);
  setTools({ set: { ...t.set, [id]: { ...handling(t), ...p } } });
}
export const pickColor = (color: string) => setTools({ color, erasing: false });
/** Remembers a colour once it has been painted with. */
export function used(color: string) {
  const r = state.tools.recent;
  if (r[0] !== color) setTools({ recent: [color, ...r.filter((c) => c !== color)].slice(0, 6) });
}

// The painting on the easel --------------------------------------------------
let db: LocalStore | null = null, savedAt = 0, rev = 0, timer: ReturnType<typeof setTimeout> | undefined, busy: Promise<void> | null = null, started = false;
const fresh = () => (typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now()}-${Math.floor(Math.random() * 1e9)}`);

/** A page that suits this screen, or one of the set shapes. */
export type Shape = 'screen' | 'landscape' | 'portrait' | 'square';
export function pageSize(shape: Shape, large = false): { w: number; h: number } {
  // Two panels stand beside the page on a big screen; see useLayout.
  const sides = innerWidth >= 1024 && innerHeight >= 600 ? 528 : 0, portrait = innerHeight > innerWidth - sides, a = shape === 'square' ? 1 : shape === 'landscape' ? 4 / 3 : shape === 'portrait' ? 3 / 4 : portrait ? Math.max(0.62, (innerWidth - sides) / Math.max(1, innerHeight - (sides ? 80 : 190))) : Math.min(1.7, (innerWidth - sides) / Math.max(1, innerHeight - 80));
  const small = Math.min(innerWidth, innerHeight) < 600, area = large ? 3.2e6 : small ? 1.25e6 : 1.7e6;
  const w = Math.round(Math.sqrt(area * a) / 4) * 4;
  return { w, h: Math.round(w / a / 4) * 4 };
}

export async function start() {
  if (started) return;
  started = true;
  const tools = getPreference(NS, 'tools', isTools);
  if (tools.ok && tools.value) put({ tools: { ...first, ...tools.value, erasing: false } });
  const s = session();
  s.subscribe(() => {
    if (s.broken) { put({ status: 'broken' }); return; }
    const dirty = (s.state?.change ?? 0) > savedAt;
    if (dirty !== state.dirty) put({ dirty });
    if (dirty) { clearTimeout(timer); timer = setTimeout(() => { void save(); }, 2500); }
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void save(); });
  window.addEventListener('pagehide', () => { void save(); });
  const o = await openStore({ namespace: NS, version: 1 });
  if (o.ok) {
    db = o.value;
    const cards = await getRecord(db, 'cards', isCards);
    if (cards.ok) put({ cards: cards.value ?? [] });
    else { db = null; put({ storage: 'off' }); }
  } else put({ storage: 'off' });
  const last = getPreference<string>(NS, 'open');
  const card = last.ok ? state.cards.find((c) => c.id === last.value) : undefined;
  try {
    if (!card || !(await openCard(card.id))) await blank(pageSize('screen'), paperFor(brushOf(state.tools.brush).medium));
    put({ status: 'ready' });
  } catch { put({ status: 'broken' }); }
}
function begin(id: string, name: string, at: number) {
  clearTimeout(timer);
  savedAt = 0; rev = at;
  setPhoto(null);
  put({ id, name, dirty: false });
}
function nextName() { for (let n = state.cards.length + 1; ; n++) { const name = `Painting ${n}`; if (!state.cards.some((c) => c.name === name)) return name; } }
export async function blank(size: { w: number; h: number }, paper: PaperId, name?: string) {
  await save();
  await session().ask<'new'>({ t: 'new', ...size, paper });
  begin(fresh(), name?.trim() || nextName(), 0);
}
export async function openCard(id: string): Promise<boolean> {
  if (!db) return false;
  if (id === state.id) return true;
  await save();
  const r = await getRecord<Blob>(db, `painting-${id}`), card = state.cards.find((c) => c.id === id);
  if (!r.ok || !r.value || !card) return false;
  const file = await r.value.arrayBuffer();
  await session().ask<'open'>({ t: 'open', file }, [file]);
  begin(id, card.name, card.rev);
  setPreference(NS, 'open', id);
  return true;
}

/** Draws engine pixels onto a canvas that can be saved as a picture. */
export async function picture(max?: number): Promise<HTMLCanvasElement> {
  const p = await session().ask<'picture'>({ t: 'picture', max }), c = document.createElement('canvas');
  c.width = p.w; c.height = p.h;
  c.getContext('2d')!.putImageData(new ImageData(p.data, p.w, p.h), 0, 0);
  return c;
}

/** Saves the painting if it has changed. Safe to call at any time. */
export function save(): Promise<void> {
  clearTimeout(timer);
  if (busy) return busy.then(save);
  const s = session();
  if (!db || s.broken || !s.state || s.state.change <= savedAt) return Promise.resolve();
  busy = write().finally(() => { busy = null; });
  return busy;
}
async function write() {
  put({ saving: true });
  try {
    const s = session(), file = await s.ask<'save'>({ t: 'save' }), thumb = (await picture(420)).toDataURL('image/jpeg', 0.82), { w, h } = s.state!;
    const mine = rev, blob = new Blob([file.bytes]);
    let id = state.id, name = state.name, cards = state.cards;
    const r = await withTransaction(db!, 'readwrite', async (tx) => {
      const have = await tx.get('cards');
      if (have !== undefined && !isCards(have)) throw new Error('unreadable');
      const list = (have as Card[] | undefined) ?? [], old = list.find((c) => c.id === id);
      // Changed in another tab since it was opened here: keep both.
      if (old && old.rev !== mine) { id = fresh(); name = `${name} (other copy)`; }
      const card: Card = { id, name, at: Date.now(), w, h, rev: (old && old.id === id ? old.rev : 0) + 1, thumb };
      cards = [card, ...list.filter((c) => c.id !== id)];
      await tx.put(`painting-${id}`, blob);
      await tx.put('cards', cards);
    });
    if (!r.ok) { put({ saving: false, storage: r.reason === 'quota' ? 'full' : 'off' }); return; }
    rev = cards[0]!.rev; savedAt = file.change;
    setPreference(NS, 'open', id);
    put({ saving: false, storage: 'ok', cards, id, name, dirty: (s.state?.change ?? 0) > savedAt });
  } catch { put({ saving: false, storage: 'off' }); }
}

// The gallery ----------------------------------------------------------------
async function change(run: (list: Card[]) => Card[]): Promise<boolean> {
  if (!db) return false;
  let cards = state.cards;
  const r = await withTransaction(db, 'readwrite', async (tx) => { cards = run(((await tx.get('cards')) as Card[] | undefined) ?? []); await tx.put('cards', cards); });
  if (r.ok) put({ cards });
  return r.ok;
}
export async function rename(id: string, name: string): Promise<boolean> {
  const n = name.trim().slice(0, 60);
  if (!n) return false;
  if (id === state.id) put({ name: n });
  return change((l) => l.map((c) => (c.id === id ? { ...c, name: n } : c)));
}
export async function duplicate(id: string): Promise<boolean> {
  if (!db) return false;
  if (id === state.id) await save();
  const file = await getRecord<Blob>(db, `painting-${id}`), old = state.cards.find((c) => c.id === id);
  if (!file.ok || !file.value || !old) return false;
  const copy: Card = { ...old, id: fresh(), name: `${old.name} copy`, at: Date.now(), rev: 1 }, data = file.value;
  let cards = state.cards;
  const r = await withTransaction(db, 'readwrite', async (tx) => { cards = [copy, ...(((await tx.get('cards')) as Card[] | undefined) ?? [])]; await tx.put(`painting-${copy.id}`, data); await tx.put('cards', cards); });
  if (r.ok) put({ cards });
  return r.ok;
}
export async function remove(id: string): Promise<boolean> {
  if (!db) return false;
  if (id === state.id) { savedAt = Infinity; clearTimeout(timer); await busy; }
  const ok = await change((l) => l.filter((c) => c.id !== id));
  if (ok) await deleteRecord(db, `painting-${id}`);
  if (id === state.id) await blank(pageSize('screen'), paperFor(brushOf(state.tools.brush).medium));
  return ok;
}
/** The file for one painting, to keep somewhere safe or open on another device. */
export async function backup(id: string): Promise<Blob | null> {
  if (id === state.id && session().state) { const f = await session().ask<'save'>({ t: 'save' }); return new Blob([f.bytes], { type: 'application/octet-stream' }); }
  if (!db) return null;
  const r = await getRecord<Blob>(db, `painting-${id}`);
  return r.ok && r.value ? new Blob([r.value], { type: 'application/octet-stream' }) : null;
}
export async function openFile(file: File) {
  await save();
  const data = await file.arrayBuffer();
  await session().ask<'open'>({ t: 'open', file: data }, [data]);
  begin(fresh(), file.name.replace(/\.easel$/i, '').slice(0, 60) || nextName(), 0);
  // Not in the gallery yet, so save it even before it changes.
  savedAt = -1;
  await save();
}

// A photo to paint from ------------------------------------------------------
export function setPhoto(p: { url: string; px: Uint8ClampedArray } | null) {
  if (state.photo) URL.revokeObjectURL(state.photo.url);
  session().tell({ t: 'photo', px: p?.px ?? null });
  put({ photo: p ? { url: p.url, opacity: 0.4, use: true } : null });
}
export const tunePhoto = (p: Partial<{ opacity: number; use: boolean }>) => { if (state.photo) put({ photo: { ...state.photo, ...p } }); };
export async function loadPhoto(file: File) {
  const s = session().state;
  if (!s) return;
  const pic = await decode(file), c = document.createElement('canvas');
  c.width = s.w; c.height = s.h;
  const g = c.getContext('2d', { willReadFrequently: true })!, k = Math.max(s.w / pic.width, s.h / pic.height), w = pic.width * k, h = pic.height * k;
  g.drawImage(pic, (s.w - w) / 2, (s.h - h) / 2, w, h);
  const px = g.getImageData(0, 0, s.w, s.h).data;
  const blob = await new Promise<Blob | null>((ok) => { c.toBlob(ok, 'image/jpeg', 0.88); });
  if (!blob) throw new Error('This picture could not be opened.');
  setPhoto({ url: URL.createObjectURL(blob), px });
}
async function decode(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file), img = new Image();
  img.src = url;
  try { await img.decode(); return img; } catch { throw new Error('This picture could not be opened. Try a JPEG or PNG.'); } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
