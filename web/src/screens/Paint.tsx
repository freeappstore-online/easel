import { useToast } from '@freeappstore/sdk/ui';
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { MEDIA, brushOf } from '../engine/brushes';
import { SYMMETRIES } from '../engine/tools';
import { nameOf, toHex } from '../lib/palettes';
import { useSample } from '../lib/samples';
import { session } from '../lib/session';
import { Stage } from '../lib/stage';
import { active, adjust, handling, pickBrush, pickColor, setTools, start, useStore, usedTool } from '../lib/store';
import { BrushPanel } from '../panels/BrushPanel';
import { ColorPanel } from '../panels/ColorPanel';
import { DrawingRow } from '../panels/Drawings';
import { FilmDialog } from '../panels/Film';
import { LayerPanel } from '../panels/LayerPanel';
import { PagePanel } from '../panels/PagePanel';
import { RecentTools } from '../panels/RecentTools';
import { TOOL_ICONS, ToolPanel } from '../panels/ToolPanel';
import { Button, Icon, IconButton, Slider, pct, useLayout } from '../ui';

type Panel = 'brush' | 'color' | 'tools' | 'layers' | 'page';
const TITLES: Record<Panel, string> = { brush: 'Styles and brushes', color: 'Colour', tools: 'Tools', layers: 'Layers', page: 'Page and picture' };
export const useEngine = () => useSyncExternalStore(session().subscribe, () => session().state);

export function Paint() {
  const s = useStore(), { tools } = s, engine = useEngine(), layout = useLayout(), toast = useToast();
  const [panel, setPanel] = useState<Panel | null>(null), [picking, setPicking] = useState(false), [film, setFilm] = useState(false), [side, setSide] = useState<'color' | 'layers'>('color');
  const el = useRef<HTMLDivElement>(null), page = useRef<HTMLDivElement>(null), ring = useRef<HTMLDivElement>(null), stage = useRef<Stage | null>(null), pop = useRef<HTMLDivElement>(null);
  const live = useRef({ picking, toast }); live.current = { picking, toast };
  const ready = s.status === 'ready' && engine !== null, wide = layout.kind === 'wide', onSide = layout.kind === 'side';

  useEffect(() => { void start(); }, []);
  useEffect(() => {
    if (!ready || !el.current || !page.current || !ring.current) return;
    page.current.prepend(session().canvas);
    const st = new Stage(el.current, {
      page: page.current, ring: ring.current,
      picking: () => live.current.picking,
      picked: (x, y) => { void session().ask<'color'>({ t: 'color', x, y }).then((c) => { pickColor(toHex(c)); usedTool('pick'); }, () => undefined); setPicking(false); },
      blocked: () => live.current.toast.show('This layer is hidden. Show it to paint on it.', { variant: 'info' }),
      started: () => setPanel(null),
    });
    st.sync();
    stage.current = st;
    return () => { st.stop(); stage.current = null; };
  }, [ready]);
  useEffect(() => { stage.current?.sync(); }, [engine]);
  // Another drawing on the easel is shown whole.
  useEffect(() => { stage.current?.fit(); setPanel(null); setPicking(false); }, [s.id]);
  useEffect(() => {
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && (e.target as HTMLInputElement).type !== 'range';
    const down = (e: KeyboardEvent) => {
      if (typing(e) || document.querySelector('[role=dialog][aria-modal=true]')) return;
      const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
      if (mod && k === 'z') { e.preventDefault(); session().tell({ t: e.shiftKey ? 'redo' : 'undo' }); return; }
      if (mod && k === 'y') { e.preventDefault(); session().tell({ t: 'redo' }); return; }
      if (mod || e.altKey) return;
      if (k === 'escape') { setPanel(null); setPicking(false); } else if (k === '[' || k === ']') resize(k === ']' ? 1.15 : 1 / 1.15);
      else if (k === 'e') setTools({ tool: 'eraser' }); else if (k === 'b') setTools({ tool: '' }); else if (k === 'i') setPicking(true);
      else if (k === '0') stage.current?.fit();
      else if (k === ' ' && !(e.target instanceof HTMLElement && e.target.closest('button,a,input'))) { e.preventDefault(); stage.current?.hold(true); }
    };
    const up = (e: KeyboardEvent) => { if (e.key === ' ') stage.current?.hold(false); };
    addEventListener('keydown', down); addEventListener('keyup', up);
    return () => { removeEventListener('keydown', down); removeEventListener('keyup', up); };
  }, []);
  // A panel opens over the tools, so move focus into it for keyboards and screen readers.
  useEffect(() => { if (panel) pop.current?.focus({ preventScroll: true }); }, [panel]);

  const brush = brushOf(active(tools)), hand = handling(tools), sample = useSample(tools.brush);
  const resize = (by: number) => { const t = latest.current; const b = brushOf(active(t)); adjust({ size: Math.min(b.max, Math.max(b.min, handling(t).size * by)) }); stage.current?.flash(); };
  const latest = useRef(tools); latest.current = tools;
  if (s.status === 'broken') return <Notice title="The easel could not start" text="Reload the page to try again. Paintings already saved are still in your gallery." action={<Button main onClick={() => location.reload()}>Reload</Button>} />;

  // Size runs on a curve, so small brushes get as much room on the slider as big ones.
  const span = Math.log(brush.max / brush.min);
  const sliders = <>
    <Slider wide={wide || onSide} label={brush.sizeName ?? 'Size'} value={Math.log(hand.size / brush.min) / span} step={0.005} show={`${Math.round(hand.size)}`} onChange={(v) => { adjust({ size: brush.min * Math.exp(v * span) }); stage.current?.flash(); }} />
    <Slider wide={wide || onSide} label={brush.flowName} value={hand.flow} show={pct(hand.flow)} onChange={(flow) => adjust({ flow })} />
  </>;
  const open = (p: Panel) => setPanel((o) => (o === p ? null : p));
  const chooseRecent = (id: string) => {
    setPanel(null);
    setPicking(id === 'pick');
    if (id === 'pick') return;
    if (TOOL_ICONS[id]) setTools({ tool: id });
    else pickBrush(id);
  };
  const recentTools = <RecentTools picking={picking} choose={chooseRecent} />;
  const swatch = <span className="size-7 rounded-full border-2 border-paper shadow-sm ring-1 ring-line-strong" style={{ background: tools.color }} />;
  const helper = tools.tool.startsWith('tl-') ? brush.name : '';
  const small = <>
    <IconButton icon="eraser" label={tools.tool === 'eraser' ? 'Back to the brush' : 'Eraser'} on={tools.tool === 'eraser'} onClick={() => setTools({ tool: tools.tool === 'eraser' ? '' : 'eraser' })} />
    <span className="contents max-[379px]:hidden"><IconButton icon="drop" label="Pick a colour from the painting" on={picking} onClick={() => setPicking(!picking)} /></span>
    <IconButton icon={wide ? 'tools' : undefined} label={wide ? (helper ? `Tools: ${helper}` : 'Tools') : 'Recent tools'} aria-expanded={panel === 'tools'} on={panel === 'tools' || !!helper} onClick={() => open('tools')}>
      {!wide && <span className="grid justify-items-center gap-0.5 text-[0.625rem] font-semibold leading-none"><Icon name="tools" size={17} />Recent</span>}
    </IconButton>
  </>;
  const content = engine && panel && (
    panel === 'brush' ? <BrushPanel side={onSide} done={() => setPanel(null)} /> : panel === 'color' ? <ColorPanel side={onSide} />
      : panel === 'tools' ? <div className="grid gap-2.5">
          {!wide && recentTools}
          <ToolPanel side={onSide} pick={() => { setPanel(null); setPicking(true); }} done={() => setPanel(null)} />
        </div>
      : panel === 'layers' ? <LayerPanel side={onSide} state={engine} /> : <PagePanel side={onSide} state={engine} fit={() => stage.current?.fit()} watch={() => { setPanel(null); setFilm(true); }} done={() => setPanel(null)} />);
  const popover = content && (
    <div ref={pop} tabIndex={-1} role="dialog" aria-label={TITLES[panel!]} className={`absolute z-20 select-none rounded-2xl border border-line bg-popover p-2.5 shadow-lg outline-none ${wide ? 'bottom-2 left-2 w-72' : onSide ? 'right-1 top-1 w-[min(27rem,calc(100%-0.5rem))]' : 'inset-x-1.5 bottom-1.5 mx-auto max-w-md'} ${panel === 'tools' && !wide ? 'max-h-[calc(100%-1rem)] overflow-y-auto overscroll-contain' : ''}`}>{content}</div>
  );

  return (
    <div className="relative min-h-0 flex-1">
      <h1 className="sr-only" tabIndex={-1} data-fas-page-heading="">Paint</h1>
      <div className={`absolute inset-0 flex ${layout.kind === 'dock' ? 'flex-col' : ''}`}>
        {wide && (
          <aside aria-label="Brushes" className="flex w-60 shrink-0 flex-col gap-2 border-r border-line bg-panel p-2.5">
            {recentTools}
            <div className="min-h-0 flex-1 overflow-y-auto"><BrushPanel /></div>
            <div className="grid shrink-0 grid-cols-1 gap-1 border-t border-line pt-2">{sliders}
              <div className="flex justify-between">{small}<IconButton icon="more" label={TITLES.page} on={panel === 'page'} onClick={() => open('page')} /></div>
            </div>
          </aside>
        )}
        <div className={`flex min-h-0 min-w-0 flex-1 ${onSide ? '' : 'flex-col'}`}>
          {ready && <DrawingRow />}
          <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden bg-stage">
            <div ref={el} data-stage="" className={`absolute inset-0 touch-none select-none overflow-hidden ${picking ? 'cursor-crosshair' : 'cursor-none'}`}>
              <div ref={page} className="absolute left-0 top-0 origin-top-left shadow-lg [&>canvas]:block [&>canvas]:max-w-none">
                {s.photo && <img src={s.photo.url} alt="" draggable={false} className="pointer-events-none absolute inset-0 size-full max-w-none" style={{ opacity: s.photo.opacity }} />}
                {engine && tools.symmetry !== 'off' && <Guides w={engine.w} h={engine.h} id={tools.symmetry} />}
              </div>
              <div ref={ring} className={`pointer-events-none absolute left-0 top-0 rounded-full border border-white opacity-0 mix-blend-difference ${picking ? 'hidden' : ''}`} />
            </div>
            {!ready && <p role="status" className="absolute inset-0 grid place-items-center text-sm font-semibold text-muted">Setting up your easel…</p>}
            {picking && <Pill>Tap the painting to pick a colour</Pill>}
            {!picking && ready && !panel && engine.change === 0 && s.cards.length === 0 && <Pill>Paint anywhere. Pinch to zoom, two fingers tap to undo.</Pill>}
            {s.storage !== 'ok' && <Pill bad>{s.storage === 'full' ? 'This device is full, so this painting is not being kept. Save it as a picture.' : 'This browser is not keeping paintings. Save yours as a picture before you leave.'}</Pill>}
            {!picking && helper && engine && !panel && <Pill>{brush.hint}</Pill>}
            {popover}
            <FilmDialog open={film} close={() => setFilm(false)} />
          </div>
        </div>
        {wide && engine && (
          <aside aria-label="Colour and layers" className="flex w-64 shrink-0 flex-col gap-3 overflow-y-auto border-l border-line bg-panel p-2.5">
            {!layout.tall && <div className="grid grid-cols-2 gap-1.5"><Button on={side === 'color'} onClick={() => setSide('color')}>Colour</Button><Button on={side === 'layers'} onClick={() => setSide('layers')}>Layers</Button></div>}
            {(layout.tall || side === 'color') && <ColorPanel />}
            {(layout.tall || side === 'layers') && <div className={layout.tall ? 'border-t border-line pt-2' : ''}><LayerPanel state={engine} /></div>}
          </aside>
        )}
        {!wide && (
          <div role="toolbar" aria-label="Painting tools" className={`shrink-0 bg-panel ${onSide ? 'flex w-28 flex-col justify-center gap-1 border-l border-line px-2.5' : 'border-t border-line px-2 pb-1'}`}>
            <div className={onSide ? 'order-2 grid grid-cols-1' : 'mx-auto flex max-w-2xl gap-3'}>{sliders}</div>
            <div className={onSide ? 'grid grid-cols-2 gap-1' : 'mx-auto flex max-w-2xl items-center justify-between gap-1'}>
              <button type="button" aria-label={`Style and brush: ${MEDIA.find((m) => m.id === brushOf(tools.brush).medium)!.name}, ${brushOf(tools.brush).name}`} aria-expanded={panel === 'brush'} onClick={() => open('brush')} className={`flex h-11 min-w-0 cursor-pointer items-center gap-2 rounded-xl border-2 p-0.5 outline-none focus-visible:ring-2 focus-visible:ring-accent ${onSide ? 'col-span-2' : 'max-w-56 flex-1'} ${panel === 'brush' ? 'border-accent' : tools.tool ? 'border-line' : 'border-line-strong'}`}>
                {sample ? <img src={sample} alt="" className={`h-full min-w-0 rounded-lg object-cover ${onSide ? 'w-full' : 'w-full sm:w-24'}`} /> : <Icon name="brush" />}
                {!onSide && <span className="hidden truncate pr-1 text-sm font-semibold sm:block">{brushOf(tools.brush).name}</span>}
              </button>
              <IconButton label={`Colour: ${nameOf(tools.color)}`} aria-expanded={panel === 'color'} onClick={() => open('color')}>{swatch}</IconButton>
              {small}
              <IconButton icon="layers" label="Layers" aria-expanded={panel === 'layers'} on={panel === 'layers'} onClick={() => open('layers')} />
              <IconButton icon="more" label={TITLES.page} aria-expanded={panel === 'page'} on={panel === 'page'} onClick={() => open('page')} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
/** Where the page is folded while the hand is drawing in several places. */
function Guides({ w, h, id }: { w: number; h: number; id: string }) {
  const { turns, mirror } = SYMMETRIES.find((s) => s.id === id)!, r = Math.hypot(w, h), n = mirror ? turns * 2 : turns;
  return (
    <svg aria-hidden="true" viewBox={`0 0 ${w} ${h}`} className="pointer-events-none absolute inset-0 size-full opacity-50 mix-blend-difference">
      {Array.from({ length: n }, (_, i) => { const a = -Math.PI / 2 + (i / n) * Math.PI * 2; return <line key={i} x1={w / 2} y1={h / 2} x2={w / 2 + Math.cos(a) * r} y2={h / 2 + Math.sin(a) * r} stroke="white" strokeWidth={1} strokeDasharray="5 6" vectorEffect="non-scaling-stroke" />; })}
      </svg>
  );
}
const Pill = ({ children, bad }: { children: ReactNode; bad?: boolean }) => <p role="status" className={`pointer-events-none absolute inset-x-3 top-3 z-10 mx-auto w-fit max-w-md rounded-2xl px-3.5 py-2 text-center text-sm font-semibold shadow-lg ${bad ? 'bg-danger text-paper' : 'bg-popover text-ink'}`}>{children}</p>;
export function Notice({ title, text, action }: { title: string; text: string; action: ReactNode }) {
  return <div className="grid flex-1 place-content-center justify-items-center gap-3 p-6 text-center"><h1 className="text-xl font-bold">{title}</h1><p className="max-w-sm text-muted">{text}</p>{action}</div>;
}
