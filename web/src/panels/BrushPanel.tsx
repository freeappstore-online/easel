import { BRUSHES, type BrushDef, GROUPS, MEDIA, type MediumId, brushOf } from '../engine/brushes';
import { useRef } from 'react';
import { useSample } from '../lib/samples';
import { pickBrush, useStore } from '../lib/store';

function Row({ b, on, pick }: { b: BrushDef; on: boolean; pick: () => void }) {
  const src = useSample(b.id);
  return (
    <button type="button" aria-pressed={on} onClick={pick} title={b.hint} className={`flex h-11 w-full cursor-pointer items-center gap-2.5 rounded-xl border-2 p-1 pr-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent ${on ? 'border-accent bg-accent-soft' : 'border-transparent hover:bg-paper-deep'}`}>
      {src ? <img src={src} alt="" className="h-full w-24 shrink-0 rounded-md object-cover" /> : <span className="h-full w-24 shrink-0 rounded-md bg-paper-deep" />}
      <span className="min-w-0 text-sm leading-tight font-semibold">{b.name}</span>
    </button>
  );
}
/** Three families, then the styles in the one showing. Another family opens on the style last used there. */
export function StylePicker({ medium, choose }: { medium: MediumId; choose: (m: MediumId) => void }) {
  const group = MEDIA.find((m) => m.id === medium)!.group, been = useRef(new Map<string, MediumId>());
  been.current.set(group, medium);
  return (
    <div className="grid grid-cols-1 content-start gap-1.5">
      <div role="group" aria-label="Kind of style" className="grid grid-cols-3 rounded-xl bg-paper-deep p-0.5">
        {GROUPS.map((g) => <button key={g.id} type="button" aria-pressed={g.id === group} onClick={() => { if (g.id !== group) choose(been.current.get(g.id) ?? MEDIA.find((m) => m.group === g.id)!.id); }} className={`min-h-9 cursor-pointer rounded-lg text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:min-h-10 ${g.id === group ? 'bg-paper text-ink shadow-sm' : 'text-muted hover:text-ink'}`}>{g.name}</button>)}
      </div>
      <div role="group" aria-label="Style" className="grid grid-cols-2 gap-1.5">
        {MEDIA.filter((m) => m.group === group).map((m) => (
          <button key={m.id} type="button" aria-pressed={m.id === medium} title={m.blurb} onClick={() => choose(m.id)} className={`min-h-9 cursor-pointer rounded-lg px-1.5 text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:min-h-10 ${m.id === medium ? 'bg-accent text-paper' : 'bg-paper-deep text-ink hover:bg-accent-soft'}`}>{m.name}</button>
        ))}
      </div>
    </div>
  );
}
/** The styles, then the brushes for the chosen one. */
export function BrushPanel({ side, done }: { side?: boolean; done?: () => void }) {
  const { tools } = useStore(), { medium } = brushOf(tools.brush);
  const choose = (m: MediumId) => { pickBrush(tools.last[m] ?? BRUSHES.find((b) => b.medium === m)!.id); };
  return (
    <div className={side ? 'grid grid-cols-2 gap-3' : 'grid grid-cols-1 gap-2'}>
      <StylePicker medium={medium} choose={choose} />
      <div role="group" aria-label={`${MEDIA.find((m) => m.id === medium)!.name} brushes`} className="grid grid-cols-1 content-start">
        {BRUSHES.filter((b) => b.medium === medium).map((b) => <Row key={b.id} b={b} on={!tools.tool && b.id === tools.brush} pick={() => { pickBrush(b.id); done?.(); }} />)}
      </div>
    </div>
  );
}
