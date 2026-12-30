import type { ReactNode } from 'react';
import { SYMMETRIES, type Symmetry } from '../engine/tools';
import { setTools, useStore } from '../lib/store';
import { Icon, type IconName, Slider, pct } from '../ui';

const TILES: { id: string; name: string; icon: IconName }[] = [
  { id: 'tl-fill', name: 'Fill', icon: 'fill' }, { id: 'tl-push', name: 'Push', icon: 'push' }, { id: 'tl-twirl', name: 'Twirl', icon: 'twirl' }, { id: 'tl-swell', name: 'Swell', icon: 'swell' }, { id: 'tl-pinch', name: 'Pinch', icon: 'pinch' }, { id: 'pick', name: 'Pick colour', icon: 'drop' },
];
const look = (on: boolean) => `cursor-pointer rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-accent ${on ? 'bg-accent text-paper' : 'bg-paper-deep text-ink hover:bg-accent-soft'}`;
/** The folds each choice draws across. */
const FOLDS: Record<Symmetry, ReactNode> = {
  off: <path d="M7 16c2-7 8-8 10-8" />, mirror: <><path d="M12 3v18" strokeDasharray="2 2.5" /><path d="M9 8c-5 1-5 7-1 8M15 8c5 1 5 7 1 8" /></>,
  quarters: <><path d="M12 3v18M3 12h18" strokeDasharray="2 2.5" /><path d="M9 5c-3 0-4 1-4 4M15 5c3 0 4 1 4 4M9 19c-3 0-4-1-4-4M15 19c3 0 4-1 4-4" /></>,
  wheel: <path d="M12 12c0-4 1-7 5-8M12 12c3.5-2 6.5-2.5 9.3.5M12 12c3.5 2 5.5 4.5 4.3 8.500M12 12c0 4-1 7-5 8M12 12c-3.5 2-6.5 2.5-9.3-.5M12 12c-3.5-2-5.5-4.5-4.3-8.5" />,
  kaleido: <path d="M12 3v18M4.2 7.500l15.6 9M19.8 7.500l-15.6 9M12 7l4.3 2.500v5L12 17l-4.3-2.500v-5z" />,
};
/** What the hand can do besides brushing, and how it is helped. */
export function ToolPanel({ side, pick, done }: { side?: boolean; pick: () => void; done: () => void }) {
  const { tools } = useStore();
  return (
    <div className={side ? 'grid grid-cols-2 gap-3' : 'grid grid-cols-1 gap-2.5'}>
      <div role="group" aria-label="Tools" className="grid grid-cols-3 content-start gap-1.5">
        {TILES.map(({ id, name, icon }) => (
          <button key={id} type="button" aria-pressed={id === tools.tool} onClick={() => { if (id === 'pick') pick(); else { setTools({ tool: id === tools.tool ? '' : id }); done(); } }} className={`grid min-h-14 content-center justify-items-center gap-0.5 text-xs font-semibold ${look(id === tools.tool)}`}><Icon name={icon} />{name}</button>
        ))}
      </div>
      <div className="grid grid-cols-1 content-start gap-2">
        <div role="group" aria-label="Symmetry" className="grid grid-cols-5 gap-1">
          {SYMMETRIES.map((s) => (
            <button key={s.id} type="button" aria-pressed={s.id === tools.symmetry} aria-label={s.id === 'off' ? 'No symmetry' : s.name} onClick={() => setTools({ symmetry: s.id })} className={`grid min-h-12 min-w-0 content-center justify-items-center gap-0.5 text-[0.6875rem] font-semibold leading-tight ${look(s.id === tools.symmetry)}`}>
              <svg aria-hidden="true" width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">{FOLDS[s.id]}</svg>{s.name}
            </button>
          ))}
        </div>
        <Slider label="Steady hand" value={tools.steady} show={pct(tools.steady)} onChange={(steady) => setTools({ steady })} />
        <button type="button" aria-pressed={tools.shapes} onClick={() => setTools({ shapes: !tools.shapes })} className={`flex min-h-11 items-center gap-2.5 px-2.5 py-1 text-left text-sm font-semibold ${look(tools.shapes)}`}>
          <Icon name="shapes" /><span className="leading-tight">Perfect shapes<span className="block text-xs font-normal">Hold still at the end of a line</span></span>
        </button>
      </div>
    </div>
  );
}
