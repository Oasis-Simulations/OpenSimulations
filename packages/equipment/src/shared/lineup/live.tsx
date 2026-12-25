/**
 * The parts of a lineup that move, light up or show a number. They follow `NodeView` and nothing
 * else. All of one lineup is one merged batch that is built again when a device changes, so ten
 * breakers cost as many draw calls as one.
 */
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { Batch, Damped, settleOmega, Pick, HitBox, type UnitModelProps } from '@openline3d/scene-kit';
import { useSession, useSessionStore, type NodeView, type Side } from '@openline3d/session';
import { figuresOf, supplyOf } from './readings';
import type { Model, PlacedUnit, SwitchPos } from '@openline3d/core';
import type { Draw, Sheet } from './sheet';

export interface Live {
  id: string;
  view: NodeView;
  pos: SwitchPos;
  /** whether either side of the device has a source: its control power and its meter depend on it */
  supply: Side;
  /** false when `pos` is only the last position that a feed knew */
  known: boolean;
  /** 1 closed, 0 open, 0.5 tripped; eased */
  on: number;
  /** 1 fully withdrawn; eased */
  out: number;
}
/** Position as a handle shows it. */
const handleOf = (p: SwitchPos) => (p === 'closed' ? 1 : p === 'tripped' ? 0.5 : 0);

export interface Display {
  /** tile on the live sheet */
  key: string;
  id: string;
  draw: (v: NodeView) => Draw;
}

export function LiveLayer({
  ids,
  build,
  screens,
  displays,
}: {
  ids: readonly string[];
  build: (b: Batch, live: ReadonlyMap<string, Live>) => void;
  screens: Sheet;
  displays: readonly Display[];
}) {
  const store = useSessionStore();
  const invalidate = useThree((s) => s.invalidate);
  const group = useRef<THREE.Group>(null);
  const poses = useRef(new Map<string, { on: Damped; out: Damped }>());
  const moving = useRef(false);

  const stateKey = useSession((s) =>
    ids
      .map((id) => {
        const v = s.views[id];
        return v ? `${v.position}${v.positionKnown ? '' : '?'},${supplyOf(v)}` : '-';
      })
      .join('|'),
  );
  const valueKey = useSession((s) =>
    displays
      .map((d) => {
        const v = s.views[d.id];
        return v ? `${supplyOf(v)},${v.position},${v.positionKnown},${figuresOf(v)}` : '-';
      })
      .join('|'),
  );

  const draw = () => {
    const g = group.current;
    if (!g) return;
    const views = store.getState().views;
    const live = new Map<string, Live>();
    for (const id of ids) {
      const view = views[id];
      const p = poses.current.get(id);
      if (!view || !p) continue;
      live.set(id, { id, view, pos: view.position ?? 'closed', supply: supplyOf(view), known: view.positionKnown, on: p.on.value, out: p.out.value });
    }
    const b = new Batch();
    build(b, live);
    const parts = b.build();
    clear(g);
    for (const p of parts) {
      const m = new THREE.Mesh(p.geometry, p.material);
      m.receiveShadow = true;
      m.castShadow = p.shadow;
      // the hit boxes answer the pointer; these small parts must not get in their way
      m.raycast = () => undefined;
      g.add(m);
    }
  };

  useLayoutEffect(() => {
    const views = store.getState().views;
    for (const id of ids) {
      const pos = views[id]?.position ?? 'closed';
      const on = handleOf(pos);
      const out = pos === 'racked-out' ? 1 : 0;
      const p = poses.current.get(id);
      if (p) {
        p.on.target = on;
        p.out.target = out;
      } else poses.current.set(id, { on: new Damped(on), out: new Damped(out) });
    }
    moving.current = true;
    draw();
    invalidate();
    // `build` closes over the unit; it changes only when the unit does
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stateKey, build, store]);

  useFrame((_, dt) => {
    if (!moving.current) return;
    let any = false;
    for (const p of poses.current.values()) {
      if (p.on.step(dt, settleOmega(0.28))) any = true;
      if (p.out.step(dt, settleOmega(1.4))) any = true;
    }
    moving.current = any;
    if (any) {
      draw();
      invalidate();
    }
  });

  useLayoutEffect(() => {
    const views = store.getState().views;
    for (const d of displays) {
      const v = views[d.id];
      if (v) screens.redraw(d.key, d.draw(v));
    }
    invalidate();
  }, [valueKey, displays, screens, store, invalidate]);

  useEffect(() => {
    const g = group.current;
    return () => {
      if (g) clear(g);
    };
  }, []);
  return <group ref={group} />;
}
function clear(g: THREE.Group) {
  for (const c of [...g.children]) {
    g.remove(c);
    (c as THREE.Mesh).geometry.dispose();
  }
}

/** Static parts of one unit: built once for the unit, freed with it. */
export interface Built {
  parts: { geometry: THREE.BufferGeometry; material: THREE.Material; shadow: boolean }[];
  tags: Sheet;
  screens: Sheet;
  displays: Display[];
  build: (b: Batch, live: ReadonlyMap<string, Live>) => void;
}

/** What the static parts are made from, besides the document: when it changes, they are built again. */
export const unitDeps = (u: PlacedUnit) => JSON.stringify([u.key, u.size, u.sections, u.tag, u.props]);

/** Draws a lineup and makes it answer the pointer: the shell selects the assembly, a cell its device, the bus band its bus. */
export function LineupView({ unit, make, deps }: { unit: PlacedUnit; make: () => Built; deps: string }) {
  const model = useSession((s) => s.model);
  // tags, ratings and interlocks come from the document. A new one can be here before the room is laid
  // out from it; a unit that the new one does not have in full keeps its parts until then
  const source = useRef(model);
  if (unit.ids.every((id) => model.nodes.has(id))) source.current = model;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const built = useMemo(make, [deps, source.current]);
  useEffect(
    () => () => {
      built.parts.forEach((p) => p.geometry.dispose());
      built.tags.dispose();
      built.screens.dispose();
    },
    [built],
  );
  const body = unit.assembly ?? unit.ids[0]!;
  return (
    <>
      <Pick id={body}>
        {built.parts.map((p, i) => (
          <mesh key={i} geometry={p.geometry} material={p.material} castShadow={p.shadow} receiveShadow />
        ))}
      </Pick>
      <LiveLayer ids={unit.ids} build={built.build} screens={built.screens} displays={built.displays} />
      {unit.parts
        .filter((p) => p.id !== body)
        .map((p) => (
          <HitBox key={`${p.id}|${p.part}`} id={p.id} position={[p.center[0], p.center[1], p.center[2] + 0.05]} size={[p.size[0], p.size[1], p.size[2] + 0.12]} />
        ))}
    </>
  );
}

/** The component of a lineup, from the function that builds its parts out of the unit and the document. */
export const lineupModel = (make: (unit: PlacedUnit, model: Model) => Built) =>
  function Lineup({ unit }: UnitModelProps) {
    const model = useSession((s) => s.model);
    const deps = useMemo(() => unitDeps(unit), [unit]);
    return <LineupView unit={unit} make={() => make(unit, model)} deps={deps} />;
  };
