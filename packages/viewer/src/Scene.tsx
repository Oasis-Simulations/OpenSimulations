/** Everything inside the canvas. */
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { BuildingElement } from '@openline3d/bim';
import type { Registry } from '@openline3d/scene-kit';
import { useSessionStore } from '@openline3d/session';
import { BuildingView } from './building/BuildingView';
import { Picker } from './camera/Picker';
import { Rig } from './camera/Rig';
import { Conductors } from './flow/Conductors';
import type { CameraMode } from './index';
import { Loop } from './Loop';
import { Brackets } from './overlay/Brackets';
import { FloorMarks } from './overlay/FloorMarks';
import { Labels, type Tag } from './overlay/Labels';
import { Status } from './overlay/Status';
import { tagOf } from './overlay/tones';
import { Post, Probe } from './Post';
import { DPR, useTier, type Tiers } from './quality';
import { Gone } from './room/gone';
import { Lighting } from './room/Lighting';
import { Overhead } from './room/Overhead';
import { Pipes } from './room/Pipes';
import { planLight } from './room/patch';
import { Shell } from './room/Shell';
import { Struts } from './room/Struts';
import { Haze, Site, Sky } from './room/Site';
import { bakePlan } from './space/planmap';
import { Units } from './units/Units';
import { useView, type Place } from './view';
import type { Studio } from './export/studio';

export interface SceneProps {
  place: Place;
  registry: Registry;
  mode: CameraMode;
  onMode?: (m: CameraMode) => void;
  labels: boolean;
  clearances: boolean;
  tiers: Tiers;
  root: HTMLElement;
  studio: { current: Studio | null };
  onReady: () => void;
  onElement: (e: BuildingElement | null) => boolean;
  /** null when the page does not let people work the devices here */
  onOperate: ((id: string) => void) | null;
  debug: boolean;
}

export function Scene(p: SceneProps) {
  const { place, tiers } = p;
  const tier = useTier(tiers);
  const tags = useRef<Tag[]>([]);
  const [loaded, done] = useLoaded(!!place.building);
  return (
    <>
      <Loop tier={tier} debug={p.debug} />
      <Probe tiers={tiers} />
      <Resolution tiers={tiers} />
      <Rig place={place} mode={p.mode} onMode={p.onMode} root={p.root} />
      <Picker place={place} root={p.root} tags={tags} onElement={p.onElement} onOperate={p.onOperate} />
      <Haze />
      <Suspense fallback={null}>
        <Sky />
        <Lighting place={place} tier={tier} />
        {place.building ? <BuildingView place={place} /> : <Room place={place} rich={tier !== 'low'} />}
        {!place.building && <Units place={place} registry={p.registry} onDone={done} />}
        <group name="marks">
          <Status place={place} />
          <Brackets place={place} />
          <FloorMarks place={place} clearances={p.clearances} />
        </group>
        {loaded && <Settled onReady={p.onReady} />}
      </Suspense>
      <Labels place={place} on={p.labels} tags={tags} operable={!!p.onOperate} />
      <Post tier={tier} />
      <StudioLink {...p} tags={tags} />
    </>
  );
}

/** Whether everything has arrived. A building has nothing to wait for, also when it comes while the units of the room before it still load. */
export function useLoaded(building: boolean): [boolean, () => void] {
  const [loaded, setLoaded] = useState(building);
  if (building && !loaded) setLoaded(true);
  return [loaded, useCallback(() => setLoaded(true), [])];
}

function Room({ place, rich }: { place: Place; rich: boolean }) {
  const view = useView();
  const light = useMemo(() => planLight(bakePlan(place.space, place.fixtures), { value: view.rig.lid }), [place, view]);
  const cut = useMemo(() => ({ value: place.space.walls.map((w) => w.y1) }), [place]);
  // the pointer has to read the very heights that are drawn. Not inside the memo: strict mode runs
  // that twice, and the pointer would keep the copy in which no wall is ever cut away.
  useLayoutEffect(() => {
    view.cut = cut.value;
  }, [view, cut]);
  useEffect(() => () => light.uPlan.value.dispose(), [light]);
  const gone = useMemo(() => new Gone(place.plan.units), [place]);
  useEffect(() => () => gone.dispose(), [gone]);
  const drawn = useRef<{ gone: Gone; set: ReadonlySet<string> } | null>(null);
  // after the camera and the roof said what is not drawn
  useFrame(() => {
    if (drawn.current?.set === view.gone && drawn.current.gone === gone) return;
    drawn.current = { gone, set: view.gone };
    gone.write(view.gone);
    view.wake(100);
  }, -2);
  return (
    <>
      <Shell place={place} light={light} cut={cut} rich={rich} />
      <Overhead place={place} light={light} cut={cut} gone={gone} />
      <Pipes place={place} cut={cut} gone={gone} />
      <Struts place={place} cut={cut} />
      <Site place={place} light={light} gone={gone} />
      <Conductors place={place} gone={gone} />
    </>
  );
}

/** Ready means: everything is mounted and a few frames with it have been drawn. */
function Settled({ onReady }: { onReady: () => void }) {
  const view = useView();
  const n = useRef(0);
  useEffect(() => {
    view.shadows = true;
    view.wake(1500);
  }, [view]);
  useFrame(() => {
    if (n.current > 14) return;
    view.wake(200);
    if (++n.current === 14) onReady();
  });
  return null;
}

function Resolution({ tiers }: { tiers: Tiers }) {
  const tier = useTier(tiers);
  const setDpr = useThree((s) => s.setDpr);
  const view = useView();
  useEffect(() => {
    const [lo, hi] = DPR[tier];
    setDpr(Math.min(hi, Math.max(lo, window.devicePixelRatio || 1)));
    view.wake();
  }, [tier, setDpr, view]);
  return null;
}

/** Hands the parts that take pictures and write files to the pane outside the canvas. */
function StudioLink({ studio, place, tags }: SceneProps & { tags: { current: Tag[] } }) {
  const get = useThree((s) => s.get);
  const view = useView();
  const session = useSessionStore();
  useEffect(() => {
    studio.current = { get, view, place, tags, tagText: (id) => tagOf(session.getState().model, id), model: () => session.getState().model };
    return () => {
      studio.current = null;
    };
  }, [studio, get, view, place, tags, session]);
  return null;
}
