/**
 * The smallest page with a live 3D room: one document, one session, one component.
 *
 * ?sample=data-hall-2n   a file in /samples
 * &select=52-M-A         stand in front of a node or a lineup
 * &mode=walk             walk instead of orbit
 * &view=home|overview    where to start
 * &eye=x,y,z&at=x,y,z    an exact place
 * &do=switch.set:52-M-A:open;utility.set:UTIL-A:false   commands, then
 * &t=12                  seconds to run after them
 * &hold=1                stop the clock
 * &quality=low  &labels=0  &clear=1  &hud=0  &building=1
 */
import { StrictMode, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { parseOneLine, type Command, type V3 } from '@openline3d/core';
import { openPack } from '@openline3d/equipment';
import { compileRoom } from '@openline3d/layout';
import { createRegistry } from '@openline3d/scene-kit';
import { createSession, SessionProvider, startClock } from '@openline3d/session';
import { RoomView, type CameraMode, type Quality, type RoomViewHandle } from '@openline3d/viewer';
import { blockBuilding } from './building';

const files = import.meta.glob<{ default: unknown }>('../../../samples/*.json', { eager: true });
const q = new URLSearchParams(location.search);
const want = q.get('sample') ?? 'data-hall-2n';
const point = (k: string) => q.get(k)?.split(',').map(Number) as V3 | undefined;
const file = Object.entries(files).find(([k]) => k.endsWith(`/${want}.json`)) ?? Object.entries(files)[0]!;
const parsed = parseOneLine(file[1].default);

function App() {
  if (!parsed.ok) return <p style={{ padding: 40 }}>The sample {want} is not a valid one-line.</p>;
  return <Plant doc={parsed.doc} />;
}

function Plant({ doc }: { doc: Extract<typeof parsed, { ok: true }>['doc'] }) {
  const session = useMemo(() => createSession(doc), [doc]);
  const room = useRef<RoomViewHandle>(null);
  const told = useRef(false);
  const [mode, setMode] = useState<CameraMode>(q.get('mode') === 'walk' ? 'walk' : 'orbit');
  const [clear, setClear] = useState(q.get('clear') === '1');
  const building = useMemo(() => (q.get('building') ? blockBuilding(session.getState().model) : null), [session]);

  // `RoomView` compiles the plan by itself; this only moves the place where a visitor starts
  const plan = useMemo(() => {
    const [eye, at] = [point('eye'), point('at')];
    return eye && at ? { ...compileRoom(session.getState().model, createRegistry(openPack).catalog), start: { eye, at } } : undefined;
  }, [session]);

  useEffect(() => {
    const st = session.getState();
    // strict mode runs an effect twice; the commands belong to the page, not to the effect
    const first = !told.current;
    told.current = true;
    for (const c of ((first && q.get('do')) || '').split(';').filter(Boolean)) {
      const [cmd, id, value] = c.split(':') as [string, string, string?];
      const arg = cmd === 'utility.set' ? { on: value !== 'false' } : cmd === 'load.set' ? { kw: Number(value) } : value === undefined ? {} : { to: value };
      const r = st.apply({ cmd, id, ...arg } as Command);
      if (!r.ok) console.error(`${c}: ${r.reason}`);
    }
    if (first && q.get('t')) st.advance(Number(q.get('t')));
    if (first && q.get('feed')) st.feed(JSON.parse(q.get('feed')!));
    Object.assign(window, { __session: session, __room: room.current });
    if (q.get('hold') === '1') return;
    return startClock(session);
  }, [session]);

  const ready = () => {
    // the pane also reports ready when it starts again after a lost graphics card; the view stays then
    if ('__ready' in window) return;
    if (q.get('select')) session.getState().select(q.get('select'));
    else if (q.get('view') === 'home' || plan) room.current?.home();
    // a picture is taken after the flight, not during it
    setTimeout(() => Object.assign(window, { __ready: true }), q.get('select') || q.get('view') === 'home' || plan ? 3200 : 700);
  };
  return (
    <SessionProvider session={session}>
      {q.get('hud') !== '0' && (
        <nav className="bar">
          <button onClick={() => room.current?.overview()}>Overview</button>
          <button onClick={() => room.current?.home()}>Start</button>
          <button aria-pressed={mode === 'walk'} onClick={() => setMode(mode === 'walk' ? 'orbit' : 'walk')}>
            Walk
          </button>
          <button aria-pressed={clear} onClick={() => setClear(!clear)}>
            Working space
          </button>
        </nav>
      )}
      <RoomView
        ref={room}
        plan={plan}
        mode={mode}
        onMode={setMode}
        clearances={clear}
        labels={q.get('labels') !== '0'}
        quality={(q.get('quality') as Quality | null) ?? 'auto'}
        building={building}
        onOperate={(id) => {
          // the plant refuses what an interlock forbids, and says why in `refused`
          const { apply, views } = session.getState();
          apply({ cmd: 'switch.set', id, to: views[id]?.position === 'closed' ? 'open' : 'closed' });
        }}
        onReady={ready}
      />
    </SessionProvider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
