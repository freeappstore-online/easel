import { useState } from 'react';
import { BRUSHES, type BrushDef, MEDIA, type MediumId, brushOf } from '../engine/brushes';
import { useSample } from '../lib/samples';
import { pickBrush, useStore } from '../lib/store';

function Row({ b, on, pick }: { b: BrushDef; on: boolean; pick: () => void }) {
  const src = useSample(b.id);
  return (
    <button type="button" aria-pressed={on} onClick={pick} title={b.hint} className={`flex h-11 w-full cursor-pointer items-center gap-2.5 rounded-xl border-2 p-1 pr-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent ${on ? 'border-accent bg-accent-soft' : 'border-transparent hover:bg-paper-deep'}`}>
      {src ? <img src={src} alt="" className="h-full w-24 shrink-0 rounded-md object-cover" /> : <span className="h-full w-24 shrink-0 rounded-md bg-paper-deep" />}
      <span className="min-w-0 truncate text-sm font-semibold">{b.name}</span>
    </button>
  );
}
/** Eight kinds of paint, then the brushes for the chosen one. */
export function BrushPanel({ side, done }: { side?: boolean; done?: () => void }) {
  const { tools } = useStore(), now = brushOf(tools.brush);
  const [medium, setMedium] = useState<MediumId>(now.medium);
  const choose = (m: MediumId) => { setMedium(m); pickBrush(tools.last[m] ?? BRUSHES.find((b) => b.medium === m)!.id); };
  return (
    <div className={side ? 'grid grid-cols-2 gap-3' : 'grid grid-cols-1 gap-2'}>
      <div role="group" aria-label="Style" className="grid grid-cols-2 content-start gap-1.5">
        {MEDIA.map((m) => (
          <button key={m.id} type="button" aria-pressed={m.id === medium} title={m.blurb} onClick={() => choose(m.id)} className={`min-h-9 cursor-pointer rounded-lg px-1.5 text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:min-h-10 ${m.id === medium ? 'bg-accent text-paper' : 'bg-paper-deep text-ink hover:bg-accent-soft'}`}>{m.name}</button>
        ))}
      </div>
      <div role="group" aria-label={`${MEDIA.find((m) => m.id === medium)!.name} brushes`} className="grid grid-cols-1 content-start">
        {BRUSHES.filter((b) => b.medium === medium).map((b) => <Row key={b.id} b={b} on={!tools.erasing && b.id === tools.brush} pick={() => { pickBrush(b.id); done?.(); }} />)}
      </div>
    </div>
  );
}
