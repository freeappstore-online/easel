import { type ChangeEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { type Card, openCard, openFile, save, start, useStore } from '../lib/store';
import { DrawingDialog, NewDialog, useRun } from '../panels/Drawings';
import { Button, IconButton } from '../ui';

const when = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

export function Gallery({ paint }: { paint: () => void }) {
  const { cards, id: current, status, storage } = useStore(), { busy, run, ask } = useRun();
  const [making, setMaking] = useState(false), [chosen, setChosen] = useState<string | null>(null), [page, setPage] = useState(0);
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
  const open = (c: Card) => run(async (lose) => { if (await openCard(c.id, lose)) paint(); else throw new Error('This painting could not be opened.'); });
  const file = (e: ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void run(async (lose) => { await openFile(f, lose); paint(); }); };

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
      <NewDialog open={making} close={() => setMaking(false)} done={paint} />
      <DrawingDialog card={card ?? null} close={() => setChosen(null)} copied={() => setPage(0)} />
      {ask}
    </div>
  );
}
