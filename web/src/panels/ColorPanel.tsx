import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from 'react';
import { brushOf } from '../engine/brushes';
import { type Hsv, PALETTES, fromHsv, isHex, nameOf, toHsv } from '../lib/palettes';
import { pickColor, useStore } from '../lib/store';

const clamp = (v: number) => Math.min(1, Math.max(0, v));
function Swatch({ hex, on }: { hex: string; on: boolean }) {
  return (
    <button type="button" aria-label={`${nameOf(hex)}, ${hex}`} title={nameOf(hex)} aria-pressed={on} onClick={() => pickColor(hex)} className={`h-9 min-w-0 cursor-pointer rounded-lg border outline-none focus-visible:ring-2 focus-visible:ring-accent ${on ? 'border-paper ring-2 ring-ink' : 'border-line'}`}
      // The colour is data, chosen by the person.
      style={{ background: hex }} />
  );
}
export function ColorPanel({ side }: { side?: boolean }) {
  const { tools } = useStore(), palette = PALETTES[brushOf(tools.brush).medium];
  // Hue is kept apart from the colour, or it would be lost whenever the colour is grey.
  const [hsv, setHsv] = useState<Hsv>(() => toHsv(tools.color)), sent = useRef(tools.color);
  const [text, setText] = useState(tools.color);
  useEffect(() => {
    setText(tools.color);
    if (tools.color !== sent.current) { sent.current = tools.color; setHsv((o) => { const n = toHsv(tools.color); return n.s === 0 ? { ...n, h: o.h } : n; }); }
  }, [tools.color]);
  const set = (p: Partial<Hsv>) => { const n = { ...hsv, ...p }; setHsv(n); sent.current = fromHsv(n); pickColor(sent.current); };
  const drag = (e: PointerEvent<HTMLDivElement>) => {
    if (e.type === 'pointerdown') e.currentTarget.setPointerCapture(e.pointerId);
    else if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const r = e.currentTarget.getBoundingClientRect();
    set({ s: clamp((e.clientX - r.left) / r.width), v: 1 - clamp((e.clientY - r.top) / r.height) });
  };
  const keys = (e: KeyboardEvent) => {
    const d = { ArrowLeft: [-0.04, 0], ArrowRight: [0.04, 0], ArrowUp: [0, 0.04], ArrowDown: [0, -0.04] }[e.key];
    if (d) { e.preventDefault(); set({ s: clamp(hsv.s + d[0]!), v: clamp(hsv.v + d[1]!) }); }
  };
  return (
    <div className={side ? 'grid grid-cols-2 gap-3' : 'grid grid-cols-1 gap-2.5'}>
      <div className="grid grid-cols-1 content-start gap-2">
        <div role="slider" tabIndex={0} aria-label="Shade" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(hsv.v * 100)} aria-valuetext={`${nameOf(tools.color)}, strength ${Math.round(hsv.s * 100)}%, brightness ${Math.round(hsv.v * 100)}%`} onPointerDown={drag} onPointerMove={drag} onKeyDown={keys}
          className="relative h-32 w-full cursor-crosshair touch-none rounded-xl border border-line outline-none focus-visible:ring-2 focus-visible:ring-accent"
          // A live colour field: its hue follows the slider.
          style={{ background: `linear-gradient(to top, black, transparent), linear-gradient(to right, white, hsl(${hsv.h} 100% 50%))` }}>
          <span className="pointer-events-none absolute size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-sm ring-1 ring-black/50" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: tools.color }} />
        </div>
        <input type="range" aria-label="Hue" min={0} max={359} step={1} value={Math.round(hsv.h)} aria-valuetext={nameOf(fromHsv({ h: hsv.h, s: 1, v: 1 }))} onChange={(e) => set({ h: Number(e.target.value) })} className="hue h-9 w-full cursor-pointer touch-none rounded-full" />
        <label className="flex items-center gap-2 text-xs font-semibold text-muted">
          <span className="size-9 shrink-0 rounded-lg border border-line" style={{ background: tools.color }} />
          <span className="sr-only">Colour code</span>
          <input type="text" value={text} maxLength={7} spellCheck={false} autoCapitalize="off" autoComplete="off" onChange={(e) => { const v = e.target.value.trim(), h = v.startsWith('#') ? v : `#${v}`; setText(v); if (isHex(h)) pickColor(h.toLowerCase()); }} onBlur={() => setText(tools.color)} className="h-9 w-full min-w-0 rounded-lg border border-line bg-paper px-2 font-mono text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent" />
        </label>
      </div>
      <div className="grid grid-cols-1 content-start gap-2">
        <div role="group" aria-label="Palette for this style" className="grid grid-cols-6 gap-1.5">{palette.map((c) => <Swatch key={c} hex={c} on={c === tools.color} />)}</div>
        {tools.recent.length > 0 && <><p className="text-xs font-semibold text-muted">Recent</p><div role="group" aria-label="Recent colours" className="grid grid-cols-6 gap-1.5">{tools.recent.map((c) => <Swatch key={c} hex={c} on={c === tools.color} />)}</div></>}
      </div>
    </div>
  );
}
