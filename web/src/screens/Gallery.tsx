import { ConfirmDialog, Modal, useToast } from '@freeappstore/sdk/ui';
import { type ChangeEvent, type FormEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BRUSHES, MEDIA, brushOf } from '../engine/brushes';
import { download, fileName } from '../lib/share';
import { type Card, type Shape, backup, blank, duplicate, openCard, openFile, pageSize, paperFor, pickBrush, remove, rename, save, setTools, start, useStore } from '../lib/store';
import { Button, IconButton } from '../ui';

const SHAPES: { id: Shape; name: string; box: string }[] = [
  { id: 'screen', name: 'Fits my screen', box: 'h-9 w-6' }, { id: 'square', name: 'Square', box: 'size-8' }, { id: 'portrait', name: 'Portrait', box: 'h-9 w-7' }, { id: 'landscape', name: 'Landscape', box: 'h-7 w-9' },
];
const when = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

export function Gallery({ paint }: { paint: () => void }) {
  const { cards, id: current, status, storage, tools } = useStore(), toast = useToast();
  const [making, setMaking] = useState(false), [chosen, setChosen] = useState<string | null>(null), [doomed, setDoomed] = useState<string | null>(null), [page, setPage] = useState(0), [busy, setBusy] = useState(false);
  const grid = useRef<HTMLDivElement>(null), pick = useRef<HTMLInputElement>(null), [fits, setFits] = useState({ cols: 2, rows: 2 });
  const card = cards.find((c) => c.id === chosen);

  useEffect(() => { void start().then(save); }, []);
  // As many as fit, then pages, so the gallery never scrolls.
  useLayoutEffect(() => {
    const el = grid.current;
    if (!el) return;
    const o = new ResizeObserver(([e]) => { const { width, height } = e!.contentRect; setFits({ cols: Math.max(2, Math.floor((width + 10) / 200)), rows: Math.max(1, Math.floor((height + 10) / (height < 300 ? 130 : 190))) }); });
    o.observe(el);
    return () => o.disconnect();
  }, []);
  const per = fits.cols * fits.rows, pages = Math.max(1, Math.ceil(cards.length / per)), at = Math.min(page, pages - 1);
  const run = async (f: () => Promise<unknown>) => { if (busy) return; setBusy(true); try { await f(); } catch (e) { toast.show(e instanceof Error ? e.message : 'That did not work. Try again.', { variant: 'error' }); } finally { setBusy(false); } };
  const open = (c: Card) => run(async () => { if (await openCard(c.id)) paint(); else throw new Error('This painting could not be opened.'); });
  const file = (e: ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void run(async () => { await openFile(f); paint(); }); };

  return (
    <div className="relative min-h-0 flex-1">
      <h1 className="sr-only" tabIndex={-1} data-fas-page-heading="">Gallery</h1>
      <div className="absolute inset-0 flex flex-col gap-2.5 p-3">
        <div ref={grid} className="min-h-0 flex-1">
          {cards.length === 0 ? (
            <div className="grid h-full place-content-center justify-items-center gap-2 text-center"><p className="font-display text-xl font-bold">{status === 'opening' ? 'Opening your gallery…' : 'Your paintings will hang here'}</p><p className="max-w-xs text-sm text-muted">{storage === 'off' ? 'This browser is not keeping paintings, so save yours as pictures.' : 'Each one is kept on this device as you paint.'}</p></div>
          ) : (
            <ul className="grid h-full gap-2.5" // The number of rows and columns is worked out from the space there is.
              style={{ gridTemplateColumns: `repeat(${fits.cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${fits.rows}, minmax(0, 1fr))` }}>
              {cards.slice(at * per, at * per + per).map((c) => (
                <li key={c.id} className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-panel">
                  <button type="button" aria-label={`Open ${c.name}`} disabled={busy} onClick={() => void open(c)} className="min-h-0 flex-1 cursor-pointer bg-stage p-1.5 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent">
                    <img src={c.thumb} alt="" className="size-full object-contain" />
                  </button>
                  <div className="flex items-center pl-2.5"><p className="min-w-0 flex-1 truncate text-sm font-semibold">{c.name}<span className="block truncate text-xs font-normal text-muted">{c.id === current ? 'On the easel' : when(c.at)}</span></p><IconButton icon="more" label={`More for ${c.name}`} onClick={() => setChosen(c.id)} /></div>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="mx-auto flex w-full max-w-lg items-center gap-2">
          {pages > 1 && <IconButton icon="left" label="Previous paintings" disabled={at === 0} onClick={() => setPage(at - 1)} />}
          <div className="flex min-w-0 flex-1 gap-2 [&>*]:flex-1"><Button icon="plus" main onClick={() => setMaking(true)}>New</Button><Button icon="open" disabled={busy} onClick={() => pick.current?.click()}>Open a file</Button></div>
          {pages > 1 && <IconButton icon="right" label="More paintings" disabled={at === pages - 1} onClick={() => setPage(at + 1)} />}
        </div>
        <input ref={pick} type="file" accept=".easel,application/octet-stream" aria-label="Open a painting file" className="hidden" onChange={file} />
      </div>
      <Modal open={making} onClose={() => setMaking(false)} title="New painting" maxWidth={384}>
        <New busy={busy} make={(shape, large, medium) => void run(async () => {
          if (medium !== brushOf(tools.brush).medium) pickBrush(tools.last[medium] ?? BRUSHES.find((b) => b.medium === medium)!.id);
          await blank(pageSize(shape, large), paperFor(medium)); setTools({ erasing: false }); setMaking(false); paint();
        })} />
      </Modal>
      <Modal open={!!card} onClose={() => setChosen(null)} title={card?.name} maxWidth={352}>
        {card && <Details key={card.id} card={card} busy={busy}
          rename={(n) => run(async () => { if (!(await rename(card.id, n))) throw new Error('Type a name first.'); setChosen(null); })}
          copy={() => run(async () => { if (!(await duplicate(card.id))) throw new Error('The copy could not be made.'); setChosen(null); setPage(0); })}
          keep={() => run(async () => { const b = await backup(card.id); if (!b) throw new Error('This painting could not be read.'); download(b, fileName(card.name, 'easel')); toast.show('Painting file saved. Open it here on any device.', { variant: 'success' }); setChosen(null); })}
          remove={() => { setDoomed(card.id); setChosen(null); }} />}
      </Modal>
      <ConfirmDialog open={doomed !== null} variant="danger" title="Delete this painting?" message={`${cards.find((c) => c.id === doomed)?.name ?? 'It'} will be gone from this device for good.`} confirmLabel="Delete" onCancel={() => setDoomed(null)} onConfirm={() => { const d = doomed!; setDoomed(null); void run(async () => { if (!(await remove(d))) throw new Error('It could not be deleted.'); }); }} />
    </div>
  );
}
function New({ make, busy }: { make: (s: Shape, large: boolean, m: (typeof MEDIA)[number]['id']) => void; busy: boolean }) {
  const { tools } = useStore(), [shape, setShape] = useState<Shape>('screen'), [large, setLarge] = useState(false), [medium, setMedium] = useState(brushOf(tools.brush).medium), s = pageSize(shape, large), screen = pageSize('screen');
  const tile = (on: boolean) => `min-h-11 cursor-pointer rounded-xl border-2 p-1 text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-accent ${on ? 'border-accent bg-accent-soft' : 'border-line hover:bg-paper-deep'}`;
  return (
    <div className="grid gap-2.5">
      <div role="group" aria-label="Shape" className="grid grid-cols-4 gap-1.5">{SHAPES.map((p) => <button key={p.id} type="button" aria-pressed={p.id === shape} onClick={() => setShape(p.id)} className={`${tile(p.id === shape)} grid content-between justify-items-center gap-1 text-xs`}><span className="grid h-9 place-items-center"><span className={`rounded-sm border border-line-strong bg-paper ${p.id === 'screen' && screen.w > screen.h ? 'h-6 w-9' : p.box}`} /></span>{p.name}</button>)}</div>
      <div role="group" aria-label="Style" className="grid grid-cols-2 gap-1.5">{MEDIA.map((m) => <button key={m.id} type="button" aria-pressed={m.id === medium} onClick={() => setMedium(m.id)} className={tile(m.id === medium)}>{m.name}</button>)}</div>
      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-semibold"><input type="checkbox" className="size-5 accent-accent" checked={large} onChange={(e) => setLarge(e.target.checked)} />Large, for printing<span className="ml-auto text-xs font-normal tabular-nums text-muted">{s.w} × {s.h}</span></label>
      <Button main disabled={busy} onClick={() => make(shape, large, medium)}>Start painting</Button>
    </div>
  );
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
