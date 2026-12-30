import { useToast } from '@freeappstore/sdk/ui';
import { MAX_LAYERS } from '../engine/limits';
import type { LayerAct, StudioState } from '../engine/studio';
import { session } from '../lib/session';
import { IconButton, Slider, pct } from '../ui';

const act = (a: LayerAct) => session().tell({ t: 'act', act: a });
export function LayerPanel({ state, side }: { state: StudioState; side?: boolean }) {
  const toast = useToast(), { layers, active } = state, now = layers[active]!, full = layers.length >= MAX_LAYERS;
  // Merging keeps only what can be seen, so a hidden layer would be lost.
  const hidden = active > 0 && !(now.visible && layers[active - 1]!.visible);
  const top = layers.map((l, i) => ({ l, i })).reverse();
  return (
    <div className="grid grid-cols-1 gap-2">
      <ul aria-label="Layers, top one first" className={side ? 'grid grid-cols-2 gap-1' : 'grid grid-cols-1'}>
        {top.map(({ l, i }) => (
          <li key={l.id} className={`flex min-w-0 items-center rounded-xl ${i === active ? 'bg-accent-soft' : ''}`}>
            <IconButton icon={l.visible ? 'eye' : 'hidden'} label={`${l.visible ? 'Hide' : 'Show'} ${l.name}`} onClick={() => act({ do: 'set', index: i, props: { visible: !l.visible } })} />
            <button type="button" aria-pressed={i === active} onClick={() => act({ do: 'pick', index: i })} className={`h-11 min-w-0 flex-1 cursor-pointer truncate rounded-xl pr-2 text-left text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-accent ${l.visible ? '' : 'text-muted'}`}>{l.name}</button>
            {i === active && <IconButton icon={l.locked ? 'lock' : 'unlock'} on={l.locked} label={l.locked ? 'Let paint go anywhere on this layer' : 'Keep new paint inside what is already painted'} onClick={() => { act({ do: 'set', index: i, props: { locked: !l.locked } }); if (!l.locked) toast.show('New paint now stays inside what is on this layer.', { variant: 'info' }); }} />}
          </li>
        ))}
      </ul>
      <div className="grid grid-cols-6">
        <IconButton fit icon="plus" label={full ? `${MAX_LAYERS} layers is the most` : 'Add a layer'} disabled={full} onClick={() => act({ do: 'add' })} />
        <IconButton fit icon="copy" label="Copy this layer" disabled={full} onClick={() => act({ do: 'copy' })} />
        <IconButton fit icon="up" label="Move layer up" disabled={active === layers.length - 1} onClick={() => act({ do: 'move', to: active + 1 })} />
        <IconButton fit icon="down" label="Move layer down" disabled={active === 0} onClick={() => act({ do: 'move', to: active - 1 })} />
        <IconButton fit icon="merge" label={hidden ? 'Show both layers to merge them' : 'Merge with the layer below'} disabled={active === 0 || hidden} onClick={() => act({ do: 'merge' })} />
        <IconButton fit icon="trash" label={layers.length > 1 ? 'Delete this layer' : 'Clear this layer'} onClick={() => act({ do: layers.length > 1 ? 'delete' : 'clear' })} />
      </div>
      <div className="flex items-center gap-2">
        <Slider label="Opacity" value={now.opacity} show={pct(now.opacity)} onChange={(v) => act({ do: 'set', index: active, props: { opacity: v } })} />
        <button type="button" aria-pressed={now.blend === 'multiply'} title="Darkens what is underneath, like glazing" onClick={() => act({ do: 'set', index: active, props: { blend: now.blend === 'multiply' ? 'normal' : 'multiply' } })} className={`h-9 shrink-0 cursor-pointer rounded-lg px-2.5 text-xs font-semibold outline-none focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:h-11 ${now.blend === 'multiply' ? 'bg-accent text-paper' : 'bg-paper-deep'}`}>Glaze</button>
      </div>
    </div>
  );
}
