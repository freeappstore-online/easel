/** Drawings on the go: the row beside the easel, and the dialogs it shares with the gallery. */
import { ConfirmDialog, Modal, useToast } from '@freeappstore/sdk/ui';
import { type FormEvent, type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { BRUSHES, MEDIA, type MediumId, brushOf } from '../engine/brushes';
import { PAPERS } from '../engine/paper';
import { session } from '../lib/session';
import { download, fileName } from '../lib/share';
import { type Card, type Shape, Unkept, backup, blank, duplicate, openCard, pageSize, paperFor, pickBrush, remove, rename, setTools, useStore } from '../lib/store';
import { Button, Icon, IconButton, useLayout } from '../ui';

const SHAPES: { id: Shape; name: string; box: string }[] = [
  { id: 'screen', name: 'Fits my screen', box: 'h-9 w-6' }, { id: 'square', name: 'Square', box: 'size-8' }, { id: 'portrait', name: 'Portrait', box: 'h-9 w-7' }, { id: 'landscape', name: 'Landscape', box: 'h-7 w-9' },
];
/** Runs one thing at a time, says what went wrong, and asks before anything would be lost. */
export function useRun(): { busy: boolean; run: (f: (lose: boolean) => Promise<unknown>) => Promise<void>; ask: ReactNode } {
  const toast = useToast(), [busy, setBusy] = useState(false), [risky, setRisky] = useState<((lose: boolean) => Promise<unknown>) | null>(null);
  const go = async (f: (lose: boolean) => Promise<unknown>, lose: boolean) => {
    if (busy) return;
    setBusy(true);
    try { await f(lose); } catch (e) { if (e instanceof Unkept) setRisky(() => f); else toast.show(e instanceof Error ? e.message : 'That did not work. Try again.', { variant: 'error' }); } finally { setBusy(false); }
  };
  return { busy, run: (f) => go(f, false), ask: <ConfirmDialog open={risky !== null} variant="danger" title="Leave this drawing?" message="It could not be kept on this device, so it will be lost. You can save it as a picture first." confirmLabel="Leave it" onCancel={() => setRisky(null)} onConfirm={() => { const f = risky!; setRisky(null); void go(f, true); }} /> };
}

/** Every drawing on the go, one tap away. The one on the easel opens its own menu. */
export function DrawingRow() {
  const { desk, cards, id, name } = useStore(), { kind } = useLayout(), down = kind === 'side', { busy, run, ask } = useRun();
  const row = useRef<HTMLDivElement>(null), [room, setRoom] = useState(5), [making, setMaking] = useState(false), [about, setAbout] = useState(false);
  useLayoutEffect(() => {
    const el = row.current;
    if (!el) return;
    const o = new ResizeObserver(([e]) => { const { width, height } = e!.contentRect; setRoom(Math.max(1, Math.floor(((down ? height : width) + 4) / 48))); });
    o.observe(el);
    return () => o.disconnect();
  }, [down]);
  // The newest that fit, but never without the one on the easel.
  const at = desk.indexOf(id), from = Math.max(0, Math.min(desk.length - room, at)), shown = desk.slice(from, from + room), card = cards.find((c) => c.id === id);
  return (
    <nav aria-label="Drawings on the go" className={`flex shrink-0 gap-1 bg-panel ${down ? 'w-14 flex-col items-center border-r border-line py-1' : 'h-12 items-center border-b border-line px-1.5'}`}>
      <div ref={row} className={`flex min-h-0 min-w-0 flex-1 gap-1 ${down ? 'flex-col' : ''}`}>
        {shown.map((d) => {
          const c = cards.find((x) => x.id === d), on = d === id, title = on ? name : c?.name ?? 'Drawing';
          return (
            <button key={d} type="button" aria-current={on ? 'true' : undefined} aria-label={on ? `${title}, on the easel. Name, copy or delete it` : `Switch to ${title}`} title={title} disabled={busy} onClick={() => (on ? setAbout(true) : void run(async (lose) => { if (!(await openCard(d, lose))) throw new Error('This drawing could not be opened.'); }))}
              className={`relative grid size-11 shrink-0 cursor-pointer place-items-center overflow-hidden rounded-xl border-2 bg-stage p-0.5 outline-none focus-visible:ring-2 focus-visible:ring-accent ${on ? 'border-accent' : 'border-line hover:border-line-strong'}`}>
              {c ? <img src={c.thumb} alt="" className="size-full rounded-md object-cover" /> : <Blank />}
            </button>
          );
        })}
      </div>
      <IconButton icon="plus" label="New drawing" disabled={busy} onClick={() => setMaking(true)} />
      <NewDialog open={making} close={() => setMaking(false)} />
      <DrawingDialog card={about ? card ?? null : null} close={() => setAbout(false)} />
      <Modal open={about && !card} onClose={() => setAbout(false)} title={name} maxWidth={352}><p className="text-sm text-muted">This page is still blank. It is kept as soon as you paint on it.</p></Modal>
      {ask}
    </nav>
  );
}
function Blank() {
  const paper = PAPERS.find((p) => p.id === session().state?.paper) ?? PAPERS[0]!;
  // The paper's own colour, with a pencil on it.
  return <span className="grid size-full place-items-center rounded-md text-black/40" style={{ background: `rgb(${paper.color.join(' ')})` }}><Icon name="brush" size={16} /></span>;
}

/** Shape and size first; each new page takes the surface that suits the style. */
export function NewDialog({ open, close, done }: { open: boolean; close: () => void; done?: () => void }) {
  const { tools } = useStore(), { busy, run, ask } = useRun();
  return <>
    <Modal open={open} onClose={close} title="New drawing" maxWidth={384}>
      <New busy={busy} make={(shape, large, medium) => void run(async (lose) => {
        if (medium !== brushOf(tools.brush).medium) pickBrush(tools.last[medium] ?? BRUSHES.find((b) => b.medium === medium)!.id);
        close();
        await blank(pageSize(shape, large), paperFor(medium), lose);
        setTools({ erasing: false });
        done?.();
      })} />
    </Modal>
    {ask}
  </>;
}
function New({ make, busy }: { make: (s: Shape, large: boolean, m: MediumId) => void; busy: boolean }) {
  const { tools } = useStore(), [shape, setShape] = useState<Shape>('screen'), [large, setLarge] = useState(false), [medium, setMedium] = useState(brushOf(tools.brush).medium), s = pageSize(shape, large), screen = pageSize('screen');
  const tile = (on: boolean) => `min-h-11 cursor-pointer rounded-xl border-2 p-1 text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-accent ${on ? 'border-accent bg-accent-soft' : 'border-line hover:bg-paper-deep'}`;
  return (
    <div className="grid gap-2.5">
      <div role="group" aria-label="Shape" className="grid grid-cols-4 gap-1.5">{SHAPES.map((p) => <button key={p.id} type="button" aria-pressed={p.id === shape} onClick={() => setShape(p.id)} className={`${tile(p.id === shape)} grid content-between justify-items-center gap-1 text-xs`}><span className="grid h-9 place-items-center"><span className={`rounded-sm border border-line-strong bg-paper ${p.id === 'screen' && screen.w > screen.h ? 'h-6 w-9' : p.box}`} /></span>{p.name}</button>)}</div>
      <div role="group" aria-label="Style" className="grid grid-cols-3 gap-1.5">{MEDIA.map((m) => <button key={m.id} type="button" aria-pressed={m.id === medium} onClick={() => setMedium(m.id)} className={`${tile(m.id === medium)} text-xs`}>{m.name}</button>)}</div>
      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-semibold"><input type="checkbox" className="size-5 accent-accent" checked={large} onChange={(e) => setLarge(e.target.checked)} />Large, for printing<span className="ml-auto text-xs font-normal tabular-nums text-muted">{s.w} × {s.h}</span></label>
      <Button main disabled={busy} onClick={() => make(shape, large, medium)}>Start drawing</Button>
    </div>
  );
}
/** Everything you can do with one drawing: name it, copy it, keep its file, delete it. */
export function DrawingDialog({ card, close, copied }: { card: Card | null; close: () => void; copied?: () => void }) {
  const toast = useToast(), { busy, run } = useRun(), [doomed, setDoomed] = useState<Card | null>(null);
  return <>
    <Modal open={!!card} onClose={close} title={card?.name} maxWidth={352}>
      {card && <Details key={card.id} card={card} busy={busy}
        rename={(n) => void run(async () => { if (!(await rename(card.id, n))) throw new Error('Type a name first.'); close(); })}
        copy={() => void run(async () => { if (!(await duplicate(card.id))) throw new Error('The copy could not be made.'); close(); copied?.(); })}
        keep={() => void run(async () => { const b = await backup(card.id); if (!b) throw new Error('This drawing could not be read.'); download(b, fileName(card.name, 'easel')); toast.show('Painting file saved. Open it here on any device.', { variant: 'success' }); close(); })}
        remove={() => { setDoomed(card); close(); }} />}
    </Modal>
    <ConfirmDialog open={doomed !== null} variant="danger" title="Delete this drawing?" message={`${doomed?.name ?? 'It'} will be gone from this device for good.`} confirmLabel="Delete" onCancel={() => setDoomed(null)} onConfirm={() => { const d = doomed!.id; setDoomed(null); void run(async () => { if (!(await remove(d))) throw new Error('It could not be deleted.'); }); }} />
  </>;
}
function Details({ card, rename: save, copy, keep, remove: del, busy }: { card: Card; rename: (n: string) => void; copy: () => void; keep: () => void; remove: () => void; busy: boolean }) {
  const [name, setName] = useState(card.name);
  const submit = (e: FormEvent) => { e.preventDefault(); save(name); };
  return (
    <div className="grid gap-2.5">
      <form onSubmit={submit} className="flex gap-2"><label className="min-w-0 flex-1"><span className="sr-only">Name</span><input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} className="h-11 w-full rounded-xl border border-line bg-paper px-3 outline-none focus-visible:ring-2 focus-visible:ring-accent" /></label><button type="submit" disabled={busy || !name.trim()} className="min-h-11 cursor-pointer rounded-xl bg-accent px-4 text-sm font-semibold text-paper outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 disabled:opacity-40">Rename</button></form>
      <Button icon="copy" disabled={busy} onClick={copy}>Make a copy</Button>
      <Button icon="save" disabled={busy} onClick={keep}>Save painting file</Button>
      <Button icon="trash" bad disabled={busy} onClick={del}>Delete</Button>
    </div>
  );
}
