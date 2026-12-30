import { initApp } from '@freeappstore/sdk';
import { type NavItem, Shell } from '@freeappstore/sdk/ui';
import { useEffect, useState } from 'react';
import { pwa } from './fas-capabilities/pwa';
import { session } from './lib/session';
import { store } from './lib/store';
import { Gallery } from './screens/Gallery';
import { Paint, useEngine } from './screens/Paint';
import { Icon, IconButton } from './ui';

export const fas = initApp({ appId: 'easel' });
const NAV: NavItem[] = [
  { label: 'Paint', href: '/', title: 'Easel', icon: <Icon name="brush" size={20} /> },
  { label: 'Gallery', href: '/gallery', title: 'Gallery · Easel', icon: <Icon name="frame" size={20} /> },
];
// An update waits until the painting on the easel is saved.
pwa.addBusyGuard(() => store().dirty || store().saving);

export default function App() {
  const [path, setPath] = useState(() => window.location.pathname);
  useEffect(() => {
    const sync = () => setPath(window.location.pathname);
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  const go = (href: string) => { window.history.pushState(null, '', href); setPath(window.location.pathname); };
  const gallery = path.startsWith('/gallery');
  return (
    <Shell app={fas} appName="Easel" nav={NAV} onNavigate={go} headerActions={gallery ? undefined : <Undo />} about={ABOUT}>
      {gallery ? <Gallery paint={() => go('/')} /> : <Paint />}
    </Shell>
  );
}
function Undo() {
  const s = useEngine();
  return <><IconButton icon="undo" label="Undo" disabled={!s?.canUndo} onClick={() => session().tell({ t: 'undo' })} /><IconButton icon="redo" label="Redo" disabled={!s?.canRedo} onClick={() => session().tell({ t: 'redo' })} /></>;
}
const ABOUT = <>Easel is a free painting app where every style behaves like the real thing: Van Gogh, oil, watercolour, impressionist, spray paint, neon, pencil, charcoal, pastel, ink, engraving, pop art, mosaic, woodblock, gold leaf and embroidery. Paintings stay on your device. Keys: B brush, E eraser, I pick a colour, [ and ] size, 0 fit the page, hold Space to move it. More free apps at <a className="underline" href="https://freeappstore.online">freeappstore.online</a>.</>;
