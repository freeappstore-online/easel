/** Pictures of each brush's own stroke, painted once by the engine and kept. */
import { useEffect, useState } from 'react';
import { BRUSHES, type BrushDef } from '../engine/brushes';
import { PREVIEW_H, PREVIEW_W } from '../engine/preview';
import { SAMPLE, toRgb } from './palettes';
import { session } from './session';
import { paperFor } from './store';

const made = new Map<string, Promise<string>>();
const ready = new Map<string, string>();
function sample(b: BrushDef): Promise<string> {
  let p = made.get(b.id);
  if (!p) {
    const [a, o] = SAMPLE[b.medium];
    p = session().ask<'preview'>({ t: 'preview', id: b.id, color: toRgb(a), other: toRgb(o), paper: paperFor(b.medium) }).then((px) => {
      const c = document.createElement('canvas');
      c.width = PREVIEW_W; c.height = PREVIEW_H;
      c.getContext('2d')!.putImageData(new ImageData(px, PREVIEW_W, PREVIEW_H), 0, 0);
      const url = c.toDataURL('image/jpeg', 0.86);
      ready.set(b.id, url);
      return url;
    });
    p.catch(() => made.delete(b.id));
    made.set(b.id, p);
  }
  return p;
}
export function useSample(id: string): string | undefined {
  const [, set] = useState(0);
  useEffect(() => {
    if (ready.has(id)) return;
    let live = true;
    const b = BRUSHES.find((x) => x.id === id);
    if (b) sample(b).then(() => { if (live) set((n) => n + 1); }, () => undefined);
    return () => { live = false; };
  }, [id]);
  return ready.get(id);
}
