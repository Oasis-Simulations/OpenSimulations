/** The 3D pane. Loaded after the drawing, because three.js and the models are the big part. */
import { useEffect, useMemo, useRef } from 'react';
import { useSession } from '@openline3d/session';
import { useProgress } from '@react-three/drei';
import { anchorsOf } from '@openline3d/bim';
import { setAssetBase } from '@openline3d/scene-kit';
import { RoomView, type RoomErrorPlace, type RoomViewHandle } from '@openline3d/viewer';
import { operate, select } from '../app/actions';
import { expose } from '../app/probes';
import { useStudio, useUi } from '../app/studio';
import { choose } from '../building/flow';
import { useRoomPlan } from './plan';
import { registryFor } from './registry';

setAssetBase(import.meta.env.BASE_URL);

/** The units of a pack can wait for files of their own: until they are here the room is only tags in the air. */
function whenLoaded(done: () => void): void {
  if (!useProgress.getState().active) return done();
  const stop = useProgress.subscribe((s) => {
    if (s.active) return;
    stop();
    // the parts that waited are in the scene one frame later
    requestAnimationFrame(() => requestAnimationFrame(done));
  });
}

export default function RoomStage() {
  const studio = useStudio();
  const { ui } = studio;
  const job = useUi((s) => s.building);
  const show = useUi((s) => s.show);
  const mode = useUi((s) => s.mode);
  const quality = useUi((s) => s.quality);
  const equipment = useUi((s) => s.equipment);
  const labels = useUi((s) => s.labels);
  const clearances = useUi((s) => s.clearances);
  const model = useSession((s) => s.model);
  // a layout that fails is caught by the guard around this pane, which shows the reason
  const plan = useRoomPlan();
  const handle = useRef<RoomViewHandle>(null);
  const matches = job?.matches;
  const building = job?.building;
  // a confirmation moves nothing, so the room must not be set up again for it
  const placed = matches?.map((m) => `${m.id} ${m.element}`).join();
  const real = useMemo(() => (building ? { building, anchors: anchorsOf(building, ui.getState().building?.matches ?? []) } : null), [building, placed, ui]);
  useEffect(() => () => ui.setState({ room: null }), [ui]);
  useEffect(() => ui.setState({ roomFaults: [] }), [ui, plan]);
  /** The room goes on without the part, but a person who misses it finds out why. */
  const onError = (error: unknown, { part, unit, file }: RoomErrorPlace) => {
    console.warn(`room, ${part} ${unit ?? file ?? ''}:`, error);
    // the viewer says so in its own place, with a way to try again, and nothing may cover that
    if (part === 'room') return ui.setState({ roomState: 'failed', room: null });
    if (part !== 'unit' && part !== 'surface') return;
    const tag = unit && (model.nodes.get(unit)?.tag ?? model.assemblies.get(unit)?.tag ?? unit);
    const text =
      part === 'unit'
        ? `The model of ${tag ?? 'one unit'} could not be drawn. A plain cabinet stands in its place.`
        : 'A surface could not be loaded. A plain colour stands in its place.';
    ui.setState((s) => (s.roomFaults.some((f) => f.text === text) ? s : { roomFaults: [...s.roomFaults, { text, units: unit ? [unit] : [] }] }));
  };
  const picking = job?.picking ?? null;
  const ready = () => {
    const { selected } = studio.session.getState();
    // chosen before there was a camera, by the address or while the room was loading
    if (selected) handle.current?.flyTo(selected);
    ui.setState({ room: handle.current, roomState: 'ready' });
    expose({ __room: handle.current });
    requestAnimationFrame(() => expose({ __ready: true }));
  };
  return (
    <div className="room-view" data-picking={picking ? '' : undefined}>
      <RoomView
        ref={handle}
        registry={registryFor(equipment)}
        plan={plan}
        onOperate={(id) => operate(studio, id)}
        building={show === 'building' ? real : null}
        mode={mode}
        onMode={(m) => ui.setState({ mode: m })}
        quality={quality}
        labels={labels}
        clearances={clearances}
        onPickElement={(element) => {
          if (!picking) return false;
          if (element) {
            choose(studio, picking, element.id, 'You chose this element.', true);
            // the room needs a moment to place the unit before it can go there
            setTimeout(() => select(studio, picking), 150);
          }
          return true;
        }}
        onError={onError}
        onReady={() => whenLoaded(ready)}
        className="room-3d"
      />
    </div>
  );
}

/** Files that the room still waits for, as the browser counts them. */
export function LoadingText() {
  const { loaded, total } = useProgress();
  return <>{total > 0 && loaded < total ? `Loading surfaces, ${loaded} of ${total}` : 'Building the equipment'}</>;
}
