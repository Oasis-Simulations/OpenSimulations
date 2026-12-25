import { lazy, Suspense, useEffect } from 'react';
import { SessionProvider, startClock } from '@openline3d/session';
import { embedKeys, onShortcut } from '../app/shortcuts';
import { StudioProvider, useStudio, useUi, type Studio } from '../app/studio';
import type { Tab } from '../app/ui';
import { Dock, useDockHeight } from '../dock/Dock';
import { Clock } from '../dock/StatusBar';
import { NarrowSwitch, Panes } from '../panes/Panes';
import { useNarrow } from '../ui/useMedia';
import { startBridge } from './bridge';
import type { EmbedParams } from './params';

// only the menu of the room opens one here
const Dialogs = lazy(() => import('../app/dialogs').then((m) => ({ default: m.Dialogs })));

function Screen({ params }: { params: EmbedParams }) {
  const studio = useStudio();
  const small = useNarrow();
  const height = useDockHeight(small, true);
  const { controls, panes } = params;
  const dock = useUi((s) => s.dock);
  const dialog = useUi((s) => s.dialog !== null);
  useEffect(() => {
    const keys = embedKeys(controls, panes);
    const down = (e: KeyboardEvent) => onShortcut(studio, e, keys);
    addEventListener('keydown', down);
    return () => removeEventListener('keydown', down);
  }, [studio, controls, panes]);
  const only = panes === 'both' ? undefined : panes;
  const tabs: Tab[] = controls.has('procedure') ? ['procedure', 'events'] : [];
  const withDock = controls.has('item') || tabs.length > 0;
  return (
    <div className="app embed" data-narrow={small || undefined}>
      <div className="stage">
        <main className="work" data-dock={withDock && dock} style={{ '--dock': `${height}px` } as React.CSSProperties}>
          {small && !only && <NarrowSwitch />}
          <Panes narrow={small} only={only} roomTools={controls.has('room')} />
          {withDock && <Dock tabbed={small} tabs={tabs} />}
        </main>
      </div>
      {controls.has('clock') && (
        <footer className="status">
          <Clock />
        </footer>
      )}
      {dialog && (
        <Suspense fallback={null}>
          <Dialogs />
        </Suspense>
      )}
    </div>
  );
}

/** `listed`: pages of other origins that the host of this studio lets listen. */
export function EmbedApp({ studio, params, listed }: { studio: Studio; params: EmbedParams; listed: readonly string[] }) {
  useEffect(() => startClock(studio.session), [studio]);
  useEffect(() => startBridge(studio, params, listed), [studio, params, listed]);
  useEffect(() => {
    if (params.select) studio.session.getState().select(params.select);
    if (params.procedure) studio.session.getState().startProcedure(params.procedure);
  }, [studio, params]);
  return (
    <StudioProvider value={studio}>
      <SessionProvider session={studio.session}>
        <Screen params={params} />
      </SessionProvider>
    </StudioProvider>
  );
}
