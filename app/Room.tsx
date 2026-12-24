import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Cable, Focus, Footprints, Minus, Plus, Tags } from 'lucide-react';
import { TONES, useSession, useSessionStore } from '@openline3d/session';
import { floorPlan, type Unit } from './room/plan';
import { makeViewer } from './room/viewer';
import './room/room.css';

function Label({unit}: {unit: Unit}) {
  const store = useSessionStore();
  const selected = useSession(s => s.selected);
  const hovered = useSession(s => s.hovered);
  const belongs = (id: string|null) => id && (id === unit.id || unit.ids.includes(id));
  const id = belongs(hovered) ? hovered! : belongs(selected) ? selected! : unit.id;
  const state = useSession(s => s.views[id] ?? s.groups[id]);
  const tone = TONES[state?.tone ?? 'unknown'];
  const tag = state?.tag ?? unit.tag;
  const active = Boolean(belongs(selected));
  const hot = Boolean(belongs(hovered));
  const status = state && 'position' in state && state.position && state.positionKnown ? state.position + ' · ' + tone.word : tone.word;
  return (
    <button type="button" className="floor-tag" aria-pressed={active} title={tag+' · '+status} aria-label={tag+' · '+status}
      onClick={() => store.getState().select(id)}>
      <i style={{borderColor:tone.hex, backgroundColor:state?.tone === 'live' || state?.tone === 'backfeed' ? tone.hex : 'transparent'}} />
      <span>{tag}</span>
      {(active || hot) && <small>{status}</small>}
    </button>
  );
}

export default function Room() {
  const host = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const controller = useRef<ReturnType<typeof makeViewer> | null>(null);
  const model = useSession(s => s.model);
  const store = useSessionStore();
  const plan = useMemo(() => floorPlan(model), [model]);
  const [walk,setWalk] = useState(false);
  const [tags,setTags] = useState(true);
  const [cables,setCables] = useState(true);

  useLayoutEffect(() => {
    const view = makeViewer(host.current!,labels.current!,store,plan,setWalk);
    controller.current = view;
    return () => {
      controller.current = null;
      view.dispose();
    };
  }, [store,plan]);
  useLayoutEffect(() => controller.current?.tags(tags), [tags,plan]);
  useLayoutEffect(() => controller.current?.cables(cables), [cables,plan]);

  return (
    <div className="electrical-floor">
      <div className="floor-canvas" ref={host} />
      <div className="floor-labels" ref={labels}>
        {plan.units.map(unit => <Label unit={unit} key={unit.id} />)}
      </div>
      {walk && <div className="floor-guide">WASD or arrows to move · Drag to look</div>}
      <div className="floor-tools" role="group" aria-label="Room controls">
        <button onClick={() => controller.current?.home()} title="Room overview" aria-label="Room overview"><Focus /><span>Overview</span></button>
        <button onClick={() => controller.current?.walk()} aria-pressed={walk} aria-label="Walk" title="Walk"><Footprints /><span>Walk</span></button>
        <i />
        <button onClick={() => setTags(!tags)} aria-pressed={tags} aria-label="Equipment tags" title="Equipment tags"><Tags /></button>
        <button onClick={() => setCables(!cables)} aria-pressed={cables} aria-label="Connections" title="Connections"><Cable /></button>
        <i />
        <button onClick={() => controller.current?.zoom(.77)} disabled={walk} aria-label="Zoom in room" title="Zoom in"><Plus /></button>
        <button onClick={() => controller.current?.zoom(1.3)} disabled={walk} aria-label="Zoom out room" title="Zoom out"><Minus /></button>
      </div>
    </div>
  );
}
