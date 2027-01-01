/** The few controls every screen shares. */
import { type ButtonHTMLAttributes, type ReactNode, useSyncExternalStore } from 'react';
import { desktopPointer, layoutKind, type LayoutKind } from './lib/view';

const PATHS = {
  brush: 'M20.5 3.5c-1.2-1-8.3 5-10.8 8.7l2.1 2.1c3.7-2.5 9.7-9.6 8.7-10.8ZM9 13.2c-2.7-.4-4 1.3-4.2 3.3-.1 1.3-.8 2.2-1.8 2.7 3.7 1.7 8.4.7 8.2-3.7',
  palette: 'M12 3a9 9 0 1 0 0 18c1.5 0 2-1 1.7-2-.5-1.6.4-3 2-3H18a3 3 0 0 0 3-3c0-5.5-4-10-9-10ZM7.5 12h.01M9.5 7.8h.01M14.5 7.8h.01',
  frame: 'M4 5h16v14H4zM4 15l4.5-4.5 4 4L15 12l5 5',
  undo: 'M8 5 4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3', redo: 'm16 5 4 4-4 4M20 9H10a6 6 0 0 0 0 12h3',
  eraser: 'm7 20-4-4 10-11 7 6.5L12 20H7Zm5 0h9M8.5 10l6.5 6.5',
  drop: 'm13 6 5 5M15 4l1.5-1a2.5 2.5 0 0 1 4 4L19 8.5M14 7l-9 9-1 4 4-1 9-9',
  layers: 'm12 3 9 5-9 5-9-5 9-5ZM3 12.5l9 5 9-5M3 17l9 5 9-5',
  more: 'M5 12h.01M12 12h.01M19 12h.01', plus: 'M12 5v14M5 12h14', copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  trash: 'M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13', up: 'm6 14 6-6 6 6', down: 'm6 10 6 6 6-6', left: 'm15 6-6 6 6 6', right: 'm9 6 6 6-6 6',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12ZM12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6Z',
  hidden: 'M4 4l16 16M9.5 5.8A9 9 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-3 3.6M6 7.5A16 16 0 0 0 2.5 12S6 18.5 12 18.5a9 9 0 0 0 4-1',
  merge: 'M12 3v11M8 10l4 4 4-4M4 19h16', clear: 'M5 5l14 14M19 5 5 19', check: 'm5 12.5 4.5 4.5L19 7',
  save: 'M12 4v11M7.5 11l4.5 4.5L16.5 11M5 20h14', share: 'M12 15V4M8 7.5 12 3.5l4 4M6 11H5v9h14v-9h-1', open: 'M3 19V6h6l2 2h8v3M3 19l3-8h16l-3 8H3Z',
  fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', mirror: 'M12 3v18M9 7 3 17h6zM15 7l6 10h-6z', photo: 'M4 6h16v13H4zM8 10.5h.01M5 17l5-5 3.5 3.5L16 13l4 4', lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3', unlock: 'M6 11h12v9H6zM8.5 11V7.5a3.5 3.5 0 0 1 6.8-1.2', play: 'M7 4.5v15l12-7.5z',
  tools: 'M4 20 14.5 9.5M17 3v5M14.5 5.5h5M6.5 4v3M5 5.5h3M19 13v3M17.5 14.5h3', fill: 'm10.5 3 8.5 8.5-7.5 7.5L3 10.5 10.5 3ZM3.5 11h15M21 15.5s1.5 2 1.5 3.2a1.5 1.5 0 0 1-3 0c0-1.2 1.5-3.2 1.5-3.2',
  push: 'M4 8c5 0 5 8 10 8M4 14c3 0 4 4 8 4M11 12h9M16.5 8.5 20 12l-3.5 3.5', twirl: 'M12 12c0-1.5 2.5-1.5 2.5.8 0 3-5.5 3.2-5.5-.8 0-5 9-5.5 9 .8 0 7-12.5 7.5-12.5-.8C5.5 6.5 9 4 12.5 4',
  swell: 'M12 9V3M9.5 5.5 12 3l2.5 2.5M12 15v6M9.5 18.5 12 21l2.5-2.5M9 12H3M5.5 9.5 3 12l2.5 2.5M15 12h6M18.5 9.5 21 12l-2.5 2.5', pinch: 'M12 3v6M9.5 6.5 12 9l2.5-2.5M12 21v-6M9.5 17.5 12 15l2.5 2.5M3 12h6M6.5 9.5 9 12l-2.5 2.5M21 12h-6M17.5 9.5 15 12l2.5 2.5',
  shapes: 'M3 14h8v7H3zM17 13.5a3.7 3.7 0 1 0 0 7.5 3.7 3.7 0 0 0 0-7.5ZM12 3l4.5 7.5h-9L12 3Z', dry: 'M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11Z',
} as const;
export type IconName = keyof typeof PATHS;
export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name === 'more' ? 3 : 1.8} strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><path d={PATHS[name]} /></svg>;
}

type Press = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className'>;
const ring = 'cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-paper disabled:cursor-default disabled:opacity-35';
/** A 44px button with only a picture on it, so it always needs a label. `fit` lets a row of them share a narrow panel. */
export function IconButton({ icon, label, on, fit, children, ...rest }: Press & { icon?: IconName; label: string; on?: boolean; fit?: boolean; children?: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={on} className={`grid h-11 ${fit ? 'w-full min-w-0' : 'w-11 shrink-0'} place-items-center rounded-xl transition-colors ${ring} ${on ? 'bg-accent text-paper' : 'text-ink enabled:hover:bg-paper-deep'}`} {...rest}>
      {icon ? <Icon name={icon} /> : children}
    </button>
  );
}
export function Button({ icon, children, main, bad, on, ...rest }: Press & { icon?: IconName; main?: boolean; bad?: boolean; on?: boolean }) {
  const look = main || on ? 'border-accent bg-accent text-paper' : bad ? 'border-line bg-paper text-danger enabled:hover:bg-danger-soft' : 'border-line bg-paper text-ink enabled:hover:bg-paper-deep';
  return (
    <button type="button" aria-pressed={on} className={`flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-xl border px-2.5 text-sm font-semibold leading-tight transition-colors ${ring} ${look}`} {...rest}>
      {icon && <Icon name={icon} size={18} />}<span className="min-w-0 truncate">{children}</span>
    </button>
  );
}
export function Slider({ label, value, min = 0, max = 1, step = 0.01, show, onChange, wide }: { label: string; value: number; min?: number; max?: number; step?: number; show: string; onChange: (v: number) => void; wide?: boolean }) {
  return (
    <label className={wide ? 'block min-w-0' : 'flex min-w-0 flex-1 items-center gap-2'}>
      <span className={`flex shrink-0 justify-between text-xs font-semibold text-muted ${wide ? '' : 'min-w-9'}`}>{label}{wide && <span className="tabular-nums">{show}</span>}</span>
      <input type="range" className={`h-9 w-full min-w-0 cursor-pointer touch-none accent-accent ${wide ? 'block' : ''}`} min={min} max={max} step={step} value={value} aria-valuetext={show} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}
export const pct = (v: number) => `${Math.round(v * 100)}%`;

/** wide: panels at both sides. dock: tools along the bottom. side: tools at the right, for a phone on its side. */
export type Layout = { kind: LayoutKind; tall: boolean };
const read = () => layoutKind(innerWidth, innerHeight, desktopPointer().matches) + (innerHeight >= 760 ? '+' : '-');
function watchLayout(refresh: () => void) {
  const pointer = desktopPointer();
  pointer.addEventListener('change', refresh);
  addEventListener('resize', refresh);
  return () => { pointer.removeEventListener('change', refresh); removeEventListener('resize', refresh); };
}
export function useLayout(): Layout {
  const now = useSyncExternalStore(watchLayout, read);
  return { kind: now.slice(0, -1) as Layout['kind'], tall: now.endsWith('+') };
}
