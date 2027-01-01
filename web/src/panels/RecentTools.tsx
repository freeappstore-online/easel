import { BRUSHES, MEDIA, brushOf } from '../engine/brushes';
import { useSample } from '../lib/samples';
import { active, useStore } from '../lib/store';
import { Icon } from '../ui';
import { TOOL_ICONS } from './ToolPanel';

function RecentTool({ id, on, choose }: { id: string; on: boolean; choose: () => void }) {
  const brush = brushOf(id), icon = TOOL_ICONS[id], sample = useSample(id);
  const medium = MEDIA.find((m) => m.id === brush.medium)?.name;
  const ambiguous = !icon && BRUSHES.some((b) => b.id !== id && b.name === brush.name);
  const name = id === 'pick' ? 'Pick colour' : ambiguous ? `${medium} ${brush.name.toLowerCase()}` : brush.name;
  return (
    <button type="button" aria-pressed={on} title={name} onClick={choose}
      className={`flex min-h-9 min-w-0 cursor-pointer items-center gap-1.5 rounded-lg border px-1.5 py-1 text-left text-xs font-semibold leading-tight outline-none focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:min-h-11 ${on ? 'border-accent bg-accent-soft' : 'border-line hover:bg-paper-deep'}`}>
      {sample ? <img src={sample} alt="" className="size-5 shrink-0 rounded object-cover" /> : <Icon name={icon ?? 'brush'} size={18} />}
      <span className="min-w-0 wrap-break-word">{name}</span>
    </button>
  );
}

export function RecentTools({ picking, choose }: { picking: boolean; choose: (id: string) => void }) {
  const { tools } = useStore();
  if (!tools.recentTools.length) return null;
  const selected = picking ? 'pick' : active(tools);
  return (
    <div role="group" aria-label="Recent tools" className="shrink-0">
      <p className="mb-1 text-xs font-semibold text-muted">Recent tools</p>
      <div className="grid grid-cols-2 gap-1">
        {tools.recentTools.map((id) => <RecentTool key={id} id={id} on={id === selected} choose={() => choose(id)} />)}
      </div>
    </div>
  );
}
