/** The equipment. Units come in a few at a time, so that the page stays alive while a big plant loads. */
import { Component, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { PlacedUnit } from '@openline3d/core';
import { ansi61, type Registry } from '@openline3d/scene-kit';
import { toWorld } from '../space/space';
import { useView, type Place } from '../view';
import { MergedUnits } from './MergedUnits';

const PER_STEP = 3;

export function Units({ place, registry, onDone }: { place: Place; registry: Registry; onDone: () => void }) {
  const view = useView();
  const { units } = place.plan;
  const [shown, setShown] = useState(PER_STEP);
  const arrived = useRef(new Set<string>());
  const groups = useRef(new Map<string, THREE.Group>());
  const root = useRef<THREE.Group>(null);
  const [all, setAll] = useState(false);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    if (shown >= units.length) return;
    const id = setTimeout(() => setShown((n) => n + PER_STEP), 0);
    return () => clearTimeout(id);
  }, [shown, units.length]);
  useEffect(() => {
    if (!units.length) done.current();
  }, [units.length]);
  const arrive = useMemo(
    () => (key: string) => {
      arrived.current.add(key);
      const n = arrived.current.size;
      if (n % 12 === 0 || n >= units.length) view.shadows = true;
      view.wake(600);
      if (n < units.length) return;
      done.current();
      setAll(true);
    },
    [units.length, view],
  );
  useFrame(() => {
    // a light map drawn while rooms are hidden would miss their equipment
    for (const u of units) {
      const g = groups.current.get(u.key);
      if (g) g.visible = view.shadows || ((!view.sight || view.sight.has(u.room)) && !view.gone.has(u.key));
    }
  }, -3);
  return (
    <>
      {all && <MergedUnits root={root} />}
      <Outlines units={units} />
      <group name="units" ref={root}>
        {units.slice(0, shown).map((u) => (
          <group
            key={u.key}
            name={u.tag}
            position={u.pos}
            rotation-y={u.rotY}
            ref={(g) => {
              if (g) groups.current.set(u.key, g);
              else groups.current.delete(u.key);
            }}
          >
            <Guard unit={u} model={registry.unit(u.kind)?.Model} fallback={<Plain unit={u} onArrive={arrive} />} onFail={(e) => view.fail(e, { part: 'unit', unit: u.key })}>
              <Suspense fallback={null}>
                <One unit={u} registry={registry} onArrive={arrive} />
              </Suspense>
            </Guard>
          </group>
        ))}
      </group>
    </>
  );
}
function One({ unit, registry, onArrive }: { unit: PlacedUnit; registry: Registry; onArrive: (key: string) => void }) {
  useEffect(() => onArrive(unit.key), [onArrive, unit.key]);
  const Model = registry.unit(unit.kind)?.Model;
  return Model ? <Model unit={unit} /> : <Plain unit={unit} />;
}
/**
 * What is left of a unit that stands in the way of the camera: its outline on the floor, so that nobody
 * takes the place for empty. The edges of its box would cross the item that the picture is about.
 */
function Outlines({ units }: { units: readonly PlacedUnit[] }) {
  const view = useView();
  const lines = useMemo(() => {
    const m = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#3b464c', transparent: true, opacity: 0.3, depthWrite: false }));
    m.frustumCulled = false;
    m.raycast = () => undefined;
    m.name = 'marks';
    m.visible = false;
    return m;
  }, []);
  useEffect(
    () => () => {
      lines.geometry.dispose();
      (lines.material as THREE.Material).dispose();
    },
    [lines],
  );
  const drawn = useRef<ReadonlySet<string> | null>(null);
  useFrame(() => {
    if (view.away === drawn.current) return;
    drawn.current = view.away;
    const pts = units.filter((u) => view.away.has(u.key)).flatMap(edgesOf);
    lines.geometry.dispose();
    lines.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    lines.visible = pts.length > 0;
    view.wake(100);
  });
  return <primitive object={lines} dispose={null} />;
}
function edgesOf(u: PlacedUnit): number[] {
  const p = (x: number, z: number) => toWorld(u, [(x * u.size[0]) / 2, 0.012, (z * u.size[2]) / 2]);
  const ring = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const;
  return ring.flatMap(([x, z], i) => {
    const [x1, z1] = ring[(i + 1) % 4]!;
    return [p(x, z), p(x1, z1)].flat();
  });
}
/** A plain cabinet for a kind that has no model, or whose model failed. */
function Plain({ unit, onArrive }: { unit: PlacedUnit; onArrive?: (key: string) => void }) {
  // the room waits for every unit, also for one whose model failed
  useEffect(() => onArrive?.(unit.key), [onArrive, unit.key]);
  const [w, h, d] = unit.size;
  return (
    <mesh position={[0, h / 2, 0]} castShadow receiveShadow material={ansi61()}>
      <boxGeometry args={[w, h, d]} />
    </mesh>
  );
}
interface Judged {
  unit: PlacedUnit;
  model: unknown;
}
/** One broken model must not take the room down. Another model, or the unit as it is laid out anew, gets another try. */
class Guard extends Component<Judged & { fallback: ReactNode; onFail: (e: unknown) => void; children: ReactNode }, Partial<Judged> & { failed: boolean }> {
  state: Partial<Judged> & { failed: boolean } = { failed: false };
  static getDerivedStateFromProps({ unit, model }: Judged, was: Partial<Judged>) {
    return unit === was.unit && model === was.model ? null : { failed: false, unit, model };
  }
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: unknown) {
    console.error('A 3D model failed and is shown as a plain box.', e);
    this.props.onFail(e);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
