import { useEffect } from 'react';
import { SessionProvider, startClock, useSession } from '@openline3d/session';
import { Dock, useDockHeight } from '../dock/Dock';
import { StatusBar } from '../dock/StatusBar';
import { cancelImport } from '../importer/flow';
import { ImportScreen } from '../importer/ImportScreen';
import { NarrowSwitch, Panes } from '../panes/Panes';
import { Button, IconButton } from '../ui/Button';
import { Guard } from '../ui/Guard';
import { Splitter } from '../ui/Splitter';
import { useNarrow, useSnug, useWindowHeight } from '../ui/useMedia';
import { Dialogs } from './dialogs';
import { DropTarget } from './DropTarget';
import { LICENCE_LINE } from './product';
import { onShortcut } from './shortcuts';
import { StudioProvider, useStudio, useUi, type Studio } from './studio';
import { TopBar } from './TopBar';

function NoticeBar() {
  const { ui } = useStudio();
  const n = useUi((s) => s.notice);
  if (!n) return null;
  const close = () => ui.setState({ notice: null });
  return (
    <div className="notice" role="status">
      <span>{n.text}</span>
      {n.action && (
        <Button kind="link" onClick={() => (close(), n.action!.run())}>
          {n.action.text}
        </Button>
      )}
      <IconButton icon="close" name="Dismiss" className="push" onClick={close} />
    </div>
  );
}

/** What this is and what to do with it, in one line, until somebody closes it or has a one-line of their own. */
function Welcome() {
  const { ui } = useStudio();
  const show = useUi((s) => !s.welcomed && !s.own.length && !s.notice && !s.importing);
  const sample = useSession((s) => s.doc.origin?.kind === 'sample');
  if (!show || !sample) return null;
  return (
    <section className="notice welcome" aria-label="What this page is">
      <p>
        <b>Turn an electrical one-line into a live drawing and a 3D room.</b> {LICENCE_LINE} This is a sample: select a breaker and open it.
      </p>
      <Button kind="line" icon="open" onClick={() => ui.setState({ dialog: 'open' })}>
        Open your own drawing
      </Button>
      <small>PDF, DXF, CSV or JSON. It is read in this browser and not uploaded.</small>
      <IconButton icon="close" name="Close this line" className="push" onClick={() => ui.setState({ welcomed: true })} />
    </section>
  );
}

function Screen() {
  const studio = useStudio();
  const narrow = useNarrow();
  const snug = useSnug();
  const height = useDockHeight(snug, snug);
  const windowHeight = useWindowHeight();
  const dock = useUi((s) => s.dock);
  const importing = useUi((s) => s.importing !== null);
  const name = useSession((s) => s.doc.name);
  useEffect(() => void (document.title = `${name}, one-line and 3D room`), [name]);
  useEffect(() => {
    const down = (e: KeyboardEvent) => onShortcut(studio, e);
    addEventListener('keydown', down);
    return () => removeEventListener('keydown', down);
  }, [studio]);
  return (
    <div className="app" data-narrow={narrow || undefined}>
      {/* a drawing under review has its own bar, and the plant behind it is not the one being read */}
      {!importing && <TopBar narrow={narrow} />}
      <NoticeBar />
      <Welcome />
      <div className="stage">
        <main className="work" data-dock={dock} inert={importing} data-hidden={importing || undefined} style={{ '--dock': `${height}px` } as React.CSSProperties}>
          {narrow && <NarrowSwitch />}
          <Panes narrow={narrow} />
          {!narrow && dock && (
            <Splitter label="Height of the panels" axis="y" value={height} min={96} max={windowHeight * 0.6} onChange={(v) => studio.ui.setState({ height: v })} />
          )}
          <Dock tabbed={snug} />
        </main>
        {importing && (
          <Guard
            what="The drawing editor"
            fallback={(reason) => (
              <div className="import">
                <div className="import-step">
                  <h2>The drawing cannot be shown</h2>
                  <p role="alert">The reason: {reason}. The one-line that was open before is untouched.</p>
                  <Button kind="solid" onClick={() => cancelImport(studio)}>
                    Back to the room
                  </Button>
                </div>
              </div>
            )}
          >
            <ImportScreen />
          </Guard>
        )}
      </div>
      {!importing && <StatusBar />}
      <Dialogs />
      <DropTarget />
    </div>
  );
}

export function StudioApp({ studio }: { studio: Studio }) {
  useEffect(() => startClock(studio.session), [studio]);
  return (
    <StudioProvider value={studio}>
      <SessionProvider session={studio.session}>
        <Screen />
      </SessionProvider>
    </StudioProvider>
  );
}
