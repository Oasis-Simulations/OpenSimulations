/** Moving and lit parts that several of these cabinets share. Each follows the state it is given and nothing else. */
import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { lampMaterial, once, useDamped, type V3 } from '@openline3d/scene-kit';
import { unknownLens } from '../known';

let blades: THREE.BufferGeometry | null = null;
function impeller() {
  if (blades) return blades;
  const parts: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.3, 0.3, 0.16, 16)];
  for (let k = 0; k < 6; k++) {
    const g = new THREE.BoxGeometry(0.66, 0.02, 0.42);
    g.rotateX(0.5);
    g.translate(0.6, 0, 0);
    g.rotateY((k * Math.PI) / 3);
    parts.push(g);
  }
  blades = mergeGeometries(parts, false);
  return blades;
}
const bladeMaterial = () => once('critical-fan', () => new THREE.MeshStandardMaterial({ color: '#596066', roughness: 0.5, metalness: 0.2 }));

/** Roof fans, axis up. One draw call for all of them. They coast down when the power goes. */
export function RoofFans({ at, r, on }: { at: readonly V3[]; r: number; on: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const run = useRef({ speed: on ? 14 : 0, angle: 0 });
  const o = useMemo(() => new THREE.Object3D(), []);
  const pose = () => {
    const m = ref.current;
    if (!m) return;
    at.forEach((p, i) => {
      o.position.set(...p);
      o.rotation.set(0, run.current.angle + i, 0);
      o.scale.setScalar(r * 0.94);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  };
  useLayoutEffect(() => {
    pose();
    ref.current?.computeBoundingSphere();
  });
  useFrame((state, dt) => {
    const s = run.current;
    const want = on ? 14 : 0;
    if (s.speed === 0 && want === 0) return;
    s.speed += (want - s.speed) * Math.min(1, dt * 0.9);
    if (want === 0 && s.speed < 0.05) s.speed = 0;
    s.angle += s.speed * Math.min(dt, 0.1);
    pose();
    // with nothing else in motion no frame would follow, and the fans would stop half way
    if (s.speed > 0 || on) state.invalidate();
  });
  return <instancedMesh ref={ref} args={[impeller(), bladeMaterial(), at.length]} />;
}

const lens = new THREE.SphereGeometry(1, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2);
/** Pilot lamp facing +z. `unknown`: a gray lens, neither lit nor dark. */
export function Lamp({ at, color, lit, r = 0.006 }: { at: V3; color: string; lit: boolean | 'unknown'; r?: number }) {
  return <mesh geometry={lens} material={lit === 'unknown' ? unknownLens() : lampMaterial(color, lit, 1.15)} position={at} scale={[r, r, r * 0.7]} />;
}

/** Something that turns about local z or x between two angles, such as a breaker handle. */
export function Turn({ at, axis, angle, seconds = 0.18, children }: { at: V3; axis: 'x' | 'z'; angle: number; seconds?: number; children: ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  useDamped(angle, seconds, (v) => {
    if (ref.current) ref.current.rotation[axis] = v;
  });
  return (
    <group ref={ref} position={at}>
      {children}
    </group>
  );
}
