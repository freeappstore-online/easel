import { useToast } from '@freeappstore/sdk/ui';
import { type ChangeEvent, useRef, useState } from 'react';
import { PAPERS } from '../engine/paper';
import type { StudioState } from '../engine/studio';
import { session } from '../lib/session';
import { canShare, download, fileName, share, toBlob } from '../lib/share';
import { loadPhoto, picture, setPhoto, setTools, tunePhoto, useStore } from '../lib/store';
import { Button, Slider, pct } from '../ui';

export function PagePanel({ state, side, fit, done }: { state: StudioState; side?: boolean; fit: () => void; done: () => void }) {
  const { photo, tools, name } = useStore(), toast = useToast(), pick = useRef<HTMLInputElement>(null), [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<unknown>) => { setBusy(true); try { await f(); } catch (e) { toast.show(e instanceof Error ? e.message : 'That did not work. Try again.', { variant: 'error' }); } finally { setBusy(false); } };
  const out = (how: 'save' | 'share') => run(async () => {
    const png = await toBlob(await picture()), file = fileName(name, 'png');
    if (how === 'save') { download(png, file); toast.show('Picture saved to your downloads.', { variant: 'success' }); } else if (await share(png, file)) done();
  });
  const chosen = (e: ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void run(() => loadPhoto(f)); };
  return (
    <div className={side ? 'grid grid-cols-2 gap-3' : 'grid grid-cols-1 gap-2.5'}>
      <div className="grid grid-cols-1 content-start gap-2">
        <p className="text-xs font-semibold text-muted">Surface: {PAPERS.find((p) => p.id === state.paper)!.name}</p>
        <div role="group" aria-label="Surface" className="grid grid-cols-6 gap-1.5">
          {PAPERS.map((p) => (
            <button key={p.id} type="button" aria-label={p.name} title={p.name} aria-pressed={p.id === state.paper} onClick={() => session().tell({ t: 'paper', id: p.id })} className={`h-9 cursor-pointer rounded-lg border outline-none focus-visible:ring-2 focus-visible:ring-accent ${p.id === state.paper ? 'border-paper ring-2 ring-ink' : 'border-line-strong'}`}
              // Each button is the paper's own colour.
              style={{ background: `rgb(${p.color.join(' ')})` }} />
          ))}
        </div>
        <Slider wide label="Light on thick paint" value={state.relief} max={2} step={0.05} show={pct(state.relief)} onChange={(v) => session().tell({ t: 'relief', v })} />
        <div className="grid grid-cols-2 gap-1.5">
          <Button icon="mirror" on={tools.mirror} onClick={() => setTools({ mirror: !tools.mirror })}>Mirror</Button>
          <Button icon="fit" onClick={() => { fit(); done(); }}>Fit page</Button>
        </div>
      </div>
      <div className="grid grid-cols-1 content-start gap-2">
        <div className="grid grid-cols-2 gap-1.5">
          <Button icon="photo" disabled={busy} onClick={() => (photo ? setPhoto(null) : pick.current?.click())}>{photo ? 'Remove photo' : 'Trace photo'}</Button>
          <Button icon="dry" disabled={!state.wet} onClick={() => void session().ask<'settle'>({ t: 'settle' })}>Dry paint</Button>
        </div>
        {photo && <>
          <Slider label="Photo" value={photo.opacity} show={pct(photo.opacity)} onChange={(opacity) => tunePhoto({ opacity })} />
          <Button icon={photo.use ? 'check' : undefined} on={photo.use} onClick={() => tunePhoto({ use: !photo.use })}>Paint with its colours</Button>
        </>}
        <div className={canShare() ? 'grid grid-cols-2 gap-1.5' : 'grid grid-cols-1'}>
          <Button icon="save" main disabled={busy} onClick={() => void out('save')}>Save picture</Button>
          {canShare() && <Button icon="share" disabled={busy} onClick={() => void out('share')}>Share</Button>}
        </div>
        <input ref={pick} type="file" accept="image/*" className="hidden" aria-label="Choose a photo" onChange={chosen} />
      </div>
    </div>
  );
}
