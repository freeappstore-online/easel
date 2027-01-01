/** Paintings kept on this device, the one on the easel, and the tools in your hand. */
import { deleteRecord, getPreference, getRecord, type LocalStore, openStore, setPreference, withTransaction } from '@freeappstore/sdk/persist';
import { useSyncExternalStore } from 'react';
import { BRUSHES, MEDIA, TOOLS, type MediumId, brushOf } from '../engine/brushes';
import type { PaperId } from '../engine/paper';
import { SYMMETRIES, type Symmetry } from '../engine/tools';
import { filmChange, filmCopy, filmDrop, filmKeep, filmOpen, filmRename } from './film';
import { isHex, toHsv } from './palettes';
import { session } from './session';
import { desktopPointer, layoutKind } from './view';

export interface Card { id: string; name: string; at: number; w: number; h: number; rev: number; thumb: string }
export interface Tools {
  brush: string; color: string; recent: string[];
  recentTools: string[];
  /** Held in place of the brush: the eraser, the fill or something that moves paint. Empty for the brush. */
  tool: string;
  symmetry: Symmetry;
  /** Whether holding still at the end of a line tidies it into a clean shape. */
  shapes: boolean;
  /** How much a shaky hand is smoothed, 0 to 1. */
  steady: number;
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
  /** Drawings on the go, in the order they stand beside the easel. They keep their places while you work. */
  desk: string[];
  photo: { url: string; opacity: number; use: boolean } | null;
}

const NS = 'easel';
const RECENT_TOOLS = 8;
const toolIds = new Set(['pick', ...BRUSHES.map((b) => b.id), ...TOOLS.map((b) => b.id)]);
const first: Tools = { brush: 'vg-flow', color: '#2a5db0', recent: [], recentTools: ['vg-flow'], tool: '', symmetry: 'off', shapes: false, steady: 0, set: {}, last: {} };
const isTools = (v: unknown): v is Tools => { const t = v as Tools; return typeof t === 'object' && t !== null && BRUSHES.some((b) => b.id === t.brush) && isHex(t.color) && Array.isArray(t.recent) && typeof t.set === 'object' && typeof t.last === 'object'; };
/** What was left from last time, whichever version of the app left it. */
export function restore(v: Omit<Tools, 'recentTools'> & { recentTools?: unknown }): Tools {
  const { brush, color, recent, set, last } = v, steady = Number(v.steady);
  const recorded = Array.isArray(v.recentTools) ? v.recentTools.filter((id): id is string => typeof id === 'string' && toolIds.has(id)) : [];
  // Older preferences only remember the current brush and one brush per style.
  const remembered = recorded.length ? recorded : [brush, ...Object.values(last ?? {}).reverse()].filter((id) => toolIds.has(id));
  const recentTools = [...new Set(remembered)].slice(0, RECENT_TOOLS);
  return { ...first, brush, color, recent, recentTools, set, last, symmetry: SYMMETRIES.some((s) => s.id === v.symmetry) ? v.symmetry : 'off', shapes: v.shapes === true, steady: steady > 0 && steady <= 1 ? steady : 0 };
}
const isIds = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
const DESK = 12;
const isCards = (v: unknown): v is Card[] => Array.isArray(v) && v.every((c) => typeof c?.id === 'string' && typeof c.name === 'string');

let state: Shared = { status: 'opening', storage: 'ok', id: '', name: '', saving: false, dirty: false, cards: [], tools: first, desk: [], photo: null };
const ears = new Set<() => void>();
const put = (p: Partial<Shared>) => { state = { ...state, ...p }; for (const f of ears) f(); };
export const useStore = () => useSyncExternalStore((f) => { ears.add(f); return () => { ears.delete(f); }; }, () => state);
export const store = () => state;

// Tools ----------------------------------------------------------------------
export const active = (t: Tools) => t.tool || t.brush;
export function handling(t: Tools, id = active(t)) {
  const b = brushOf(id), s = t.set[id];
  return { size: Math.min(b.max, Math.max(b.min, s?.size ?? b.size)), flow: Math.min(1, Math.max(0, s?.flow ?? b.flow)) };
}
let keepTools: ReturnType<typeof setTimeout> | undefined;
function keepToolPreferences() {
  if (keepTools === undefined) return;
  clearTimeout(keepTools);
  keepTools = undefined;
  setPreference(NS, 'tools', state.tools);
}
export function setTools(p: Partial<Tools>) {
  put({ tools: { ...state.tools, ...p } });
  clearTimeout(keepTools);
  keepTools = setTimeout(keepToolPreferences, 400);
}
export function pickBrush(id: string) {
  const b = brushOf(id), was = brushOf(state.tools.brush).medium;
  // Gold leaf in blue looks like a mistake, so a metal starts out as itself.
  const metal = MEDIA.find((m) => m.id === b.medium)!.color, hsv = toHsv(state.tools.color);
  setTools({ brush: id, tool: '', recentTools: rememberTool(id), last: { ...state.tools.last, [b.medium]: id }, ...(metal && was !== b.medium && !(hsv.h > 25 && hsv.h < 60 && hsv.s > 0.35) ? { color: metal } : {}) });
  // A blank page changes to the surface the new style is usually made on.
  const s = session().state;
  if (was !== b.medium && s && !s.canUndo && !s.canRedo && s.change === 0) session().tell({ t: 'paper', id: paperFor(b.medium) });
}
export const paperFor = (m: MediumId): PaperId => MEDIA.find((x) => x.id === m)?.paper ?? 'linen';
export function adjust(p: Partial<{ size: number; flow: number }>) {
  const t = state.tools, id = active(t);
  setTools({ set: { ...t.set, [id]: { ...handling(t), ...p } } });
}
export const pickColor = (color: string) => setTools({ color, tool: state.tools.tool === 'tl-fill' ? 'tl-fill' : '' });
/** Remembers a colour once it has been painted with. */
export function used(color: string) {
  const r = state.tools.recent;
  if (r[0] !== color) setTools({ recent: [color, ...r.filter((c) => c !== color)].slice(0, 6) });
}
function rememberTool(id: string) {
  const recentTools = state.tools.recentTools;
  return id === recentTools[0] ? recentTools : [id, ...recentTools.filter((tool) => tool !== id)].slice(0, RECENT_TOOLS);
}
/** Remembers the tool used for a completed stroke or colour pick. */
export function usedTool(id: string) {
  const recentTools = rememberTool(id);
  if (recentTools !== state.tools.recentTools) setTools({ recentTools });
}

// The painting on the easel --------------------------------------------------
let db: LocalStore | null = null, savedAt = 0, rev = 0, unsavedSince = 0, timer: ReturnType<typeof setTimeout> | undefined, busy: Promise<void> | null = null, started = false;
const fresh = () => (typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now()}-${Math.floor(Math.random() * 1e9)}`);

/** How long to wait before saving: a short rest after a stroke, but never long while strokes keep coming. */
const saveWait = (since: number, now: number) => Math.max(0, Math.min(1200, 15000 - (now - since)));
function saveSoon() {
  unsavedSince ||= Date.now();
  clearTimeout(timer);
  timer = setTimeout(() => { void save(); }, saveWait(unsavedSince, Date.now()));
}

/** A page that suits this screen, or one of the set shapes. */
export type Shape = 'screen' | 'landscape' | 'portrait' | 'square';
export function pageSize(shape: Shape, large = false): { w: number; h: number } {
  // Two panels stand beside the page on a big screen; see useLayout.
  const sides = layoutKind(innerWidth, innerHeight, desktopPointer().matches) === 'wide' ? 528 : 0, portrait = innerHeight > innerWidth - sides, a = shape === 'square' ? 1 : shape === 'landscape' ? 4 / 3 : shape === 'portrait' ? 3 / 4 : portrait ? Math.max(0.62, (innerWidth - sides) / Math.max(1, innerHeight - (sides ? 128 : 240))) : Math.min(1.7, (innerWidth - sides) / Math.max(1, innerHeight - (sides ? 128 : 80)));
  const small = Math.min(innerWidth, innerHeight) < 600, area = large ? 3.2e6 : small ? 1.25e6 : 1.7e6;
  const w = Math.round(Math.sqrt(area * a) / 4) * 4;
  return { w, h: Math.round(w / a / 4) * 4 };
}

export async function start() {
  if (started) return;
  started = true;
  const tools = getPreference(NS, 'tools', isTools);
  if (tools.ok && tools.value) put({ tools: restore(tools.value) });
  const s = session();
  s.subscribe(() => {
    if (s.broken) { put({ status: 'broken' }); return; }
    filmChange(s.state?.change ?? 0);
    const dirty = (s.state?.change ?? 0) > savedAt;
    if (dirty !== state.dirty) put({ dirty });
    if (dirty) saveSoon();
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void save().then(() => (db && inGallery() ? filmKeep(db, true) : undefined)); });
  window.addEventListener('pagehide', () => { keepToolPreferences(); void save(); });
  const o = await openStore({ namespace: NS, version: 1 });
  if (o.ok) {
    db = o.value;
    const cards = await getRecord(db, 'cards', isCards);
    if (cards.ok) put({ cards: cards.value ?? [] });
    else { db = null; put({ storage: 'off' }); }
  } else put({ storage: 'off' });
  const desk = getPreference(NS, 'desk', isIds), kept = (desk.ok && desk.value ? desk.value : state.cards.slice(0, 8).map((c) => c.id).reverse()).filter((d) => state.cards.some((c) => c.id === d));
  put({ desk: kept });
  const last = getPreference<string>(NS, 'open');
  const card = last.ok ? state.cards.find((c) => c.id === last.value) : undefined;
  try {
    if (!card || !(await openCard(card.id))) await blank(pageSize('screen'), paperFor(brushOf(state.tools.brush).medium));
    put({ status: 'ready' });
  } catch { put({ status: 'broken' }); }
}
/** Whether the drawing on the easel is in the gallery. A film is only kept beside a painting. */
const inGallery = () => state.cards.some((c) => c.id === state.id);
function begin(id: string, name: string, at: number, change = 0) {
  clearTimeout(timer);
  savedAt = change; rev = at; unsavedSince = 0;
  setPhoto(null);
  // A page left blank was never kept, so it leaves no gap behind.
  const desk = state.desk.filter((d) => d === id || state.cards.some((c) => c.id === d));
  const dirty = change < (session().state?.change ?? 0) && at > 0;
  put({ id, name, dirty });
  filmOpen(db, id, session().state?.change ?? 0);
  if (dirty) saveSoon();
  seat(desk.includes(id) ? desk : [...desk, id]);
}
/** Keeps the row of drawings, dropping the one untouched for longest when it is full. */
function seat(desk: string[]) {
  const age = (d: string) => (d === state.id ? Infinity : state.cards.find((c) => c.id === d)?.at ?? 0), list = [...desk];
  while (list.length > DESK) list.splice(list.reduce((m, d, i) => (age(d) < age(list[m]!) ? i : m), 0), 1);
  put({ desk: list });
  setPreference(NS, 'desk', list);
}
function nextName() { for (let n = state.cards.length + 1; ; n++) { const name = `Painting ${n}`; if (!state.cards.some((c) => c.name === name)) return name; } }
/** Thrown when the painting on the easel could not be kept and would be lost by moving on. */
export class Unkept extends Error { constructor() { super('This drawing could not be kept on this device.'); } }
const spot = (id: string, r: number) => `${id}:${r}`;
/** How much of each painting set aside in the engine had been saved. */
const aside = new Map<string, number>();
/** Puts the painting on the easel away safely. With `lose`, moves on even if it can't be kept. */
async function leave(lose: boolean) {
  const s = session();
  await save();
  // A stroke may have landed while that was being written.
  if ((s.state?.change ?? 0) > savedAt) await save();
  if (db && savedAt !== Infinity && inGallery()) await filmKeep(db, true);
  if ((s.state?.change ?? 0) > savedAt && savedAt !== Infinity) { if (!lose) throw new Unkept(); return; }
  if (db && state.id && savedAt !== Infinity && state.cards.some((c) => c.id === state.id)) { const key = spot(state.id, rev); await s.ask<'park'>({ t: 'park', key }); aside.set(key, savedAt); }
}
let moves: Promise<unknown> = Promise.resolve();
/** One move at a time, in the order they were asked for. */
function move<T>(f: () => Promise<T>): Promise<T> {
  const mine = moves.then(f);
  moves = mine.catch(() => undefined);
  return mine;
}
export const blank = (size: { w: number; h: number }, paper: PaperId, lose = false) => move(async () => {
  await leave(lose);
  await session().ask<'new'>({ t: 'new', ...size, paper });
  begin(fresh(), nextName(), 0);
});
export const openCard = (id: string, lose = false): Promise<boolean> => move(async () => {
  if (!db) return false;
  if (id === state.id) return true;
  await leave(lose);
  const card = state.cards.find((c) => c.id === id);
  if (!card) return false;
  const change = await session().ask<'resume'>({ t: 'resume', key: spot(id, card.rev) });
  if (change < 0) {
    const r = await getRecord<Blob>(db, `painting-${id}`);
    if (!r.ok || !r.value) return false;
    const file = await r.value.arrayBuffer();
    await session().ask<'open'>({ t: 'open', file }, [file]);
  }
  begin(id, card.name, card.rev, change < 0 ? 0 : aside.get(spot(id, card.rev)) ?? 0);
  setPreference(NS, 'open', id);
  return true;
});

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
  unsavedSince = 0;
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
    const was = state.id;
    if (id !== was) filmRename(id);
    void filmKeep(db!, false);
    put({ saving: false, storage: 'ok', cards, id, name, dirty: (s.state?.change ?? 0) > savedAt });
    seat(state.desk.map((d) => (d === was ? id : d)));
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
  if (r.ok) { if (id === state.id) await filmKeep(db, true); await filmCopy(db, id, copy.id); put({ cards }); const at = state.desk.indexOf(id); seat([...state.desk.slice(0, at + 1), copy.id, ...state.desk.slice(at + 1)]); }
  return r.ok;
}
export async function remove(id: string): Promise<boolean> {
  if (!db) return false;
  if (id === state.id) { savedAt = Infinity; clearTimeout(timer); await busy; }
  const ok = await change((l) => l.filter((c) => c.id !== id));
  if (ok) { await deleteRecord(db, `painting-${id}`); await filmDrop(db, id); if (id !== state.id) seat(state.desk.filter((d) => d !== id)); }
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
export const openFile = (file: File, lose = false) => move(async () => {
  await leave(lose);
  const data = await file.arrayBuffer();
  await session().ask<'open'>({ t: 'open', file: data }, [data]);
  begin(fresh(), file.name.replace(/\.easel$/i, '').slice(0, 60) || nextName(), 0);
  // Not in the gallery yet, so save it even before it changes.
  savedAt = -1;
  await save();
});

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
