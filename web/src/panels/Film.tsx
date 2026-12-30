/** Watching a drawing being painted, and keeping that as a video. */
import { Modal, useToast } from '@freeappstore/sdk/ui';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { film, filmLength, onFilm, play, record, videoKind } from '../lib/film';
import { canShare, download, fileName, share } from '../lib/share';
import { useStore } from '../lib/store';
import { Button } from '../ui';

export function FilmDialog({ open, close }: { open: boolean; close: () => void }) {
  return <Modal open={open} onClose={close} title="Watch it painted" maxWidth={400}>{open && <Film />}</Modal>;
}
function Film() {
  const { name } = useStore(), toast = useToast(), n = useSyncExternalStore(onFilm, filmLength), canvas = useRef<HTMLCanvasElement>(null), job = useRef(new AbortController());
  const [shots, setShots] = useState<Blob[]>([]), [state, setState] = useState<'idle' | 'play' | 'record'>('idle'), [at, setAt] = useState(0), [video, setVideo] = useState<Blob | null>(null), kind = videoKind();
  const enough = n > 2;
  const run = async (list: Blob[], how: 'play' | 'record') => {
    job.current.abort();
    const mine = (job.current = new AbortController()), c = canvas.current;
    if (!c || !list.length) return;
    setState(how); setAt(0);
    try {
      if (how === 'play') await play(list, c, mine.signal, setAt);
      else { const v = await record(list, c, kind!, mine.signal, setAt); if (!mine.signal.aborted) { setVideo(v); if (!v) toast.show('The video could not be made on this device.', { variant: 'error' }); } }
    } catch { if (!mine.signal.aborted) toast.show('This could not be played.', { variant: 'error' }); }
    if (!mine.signal.aborted) setState('idle');
  };
  const latest = useRef(run); latest.current = run;
  useEffect(() => {
    let live = true;
    void film().then(async (list) => {
      const c = canvas.current;
      if (!live || !c || list.length < 3) return;
      // Every picture is drawn at the size of the last one.
      const pic = await createImageBitmap(list[list.length - 1]!);
      c.width = pic.width; c.height = pic.height; pic.close();
      if (live) { setShots(list); void latest.current(list, 'play'); }
    }, () => undefined);
    return () => { live = false; job.current.abort(); };
  }, []);
  const file = fileName(`${name} time-lapse`, video?.type.includes('mp4') ? 'mp4' : 'webm');
  const far = Math.min(1, at / Math.max(1, shots.length - 1));
  if (!enough) return <p className="text-sm text-muted">Paint a few strokes first. Easel takes a small picture after each one, and plays them here.</p>;
  return (
    <div className="grid gap-2.5">
      <canvas ref={canvas} role="img" aria-label={`${name} being painted`} className="mx-auto max-h-[50vh] max-w-full rounded-xl border border-line bg-stage" />
      <div role="progressbar" aria-label="How far through" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(far * 100)} className="h-1.5 w-full overflow-hidden rounded-full bg-paper-deep"><div className="h-full rounded-full bg-accent" style={{ width: `${far * 100}%` }} /></div>
      <div className={kind ? 'grid grid-cols-2 gap-1.5' : 'grid grid-cols-1'}>
        <Button icon="play" disabled={state === 'record' || !shots.length} onClick={() => void run(shots, 'play')}>{state === 'play' ? 'Start again' : 'Play'}</Button>
        {kind && !video && <Button icon="save" main disabled={state === 'record' || !shots.length} onClick={() => void run(shots, 'record')}>{state === 'record' ? 'Making video…' : 'Make a video'}</Button>}
        {video && <Button icon="save" main onClick={() => { download(video, file); toast.show('Video saved to your downloads.', { variant: 'success' }); }}>Save video</Button>}
        {video && canShare() && <Button icon="share" onClick={() => void share(video, file).catch(() => toast.show('This could not be shared. Save it instead.', { variant: 'error' }))}>Share video</Button>}
      </div>
    </div>
  );
}
