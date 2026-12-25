/**
 * Light for rooms and yards from one small set: an environment made of strip lights and pale walls,
 * a soft fill, and a steep key light with a still shadow map. The baked plan map adds the pools.
 * The mix changes when the camera goes out of doors, the way an eye adapts.
 */
import { memo, useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';
import { useView, type Place } from '../view';
import type { Tier } from '../quality';

const Env = memo(function Env() {
  return (
    <Environment resolution={256} frames={1}>
      <mesh scale={30}>
        <sphereGeometry args={[1, 32, 16]} />
        <meshBasicMaterial color="#7d8488" side={THREE.BackSide} />
      </mesh>
      {[-3.4, 0, 3.4].map((z) =>
        [-4, 0, 4].map((x) => (
          <Lightformer key={`${x},${z}`} form="rect" position={[x, 3.9, z]} rotation={[Math.PI / 2, 0, 0]} scale={[2.8, 0.2, 1]} color="#f7f9ff" intensity={9} />
        )),
      )}
      {/* ceiling, floor bounce, then the walls: one brighter, so a flat steel door still has a gradient */}
      <Lightformer form="rect" position={[0, 5, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[18, 14, 1]} color="#dfe4e6" intensity={0.75} />
      <Lightformer form="rect" position={[0, -1.4, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[18, 14, 1]} color="#b7bdc0" intensity={0.5} />
      {[
        [0, 1.9, 7, Math.PI, 1.25],
        [0, 1.9, -7, 0, 0.95],
        [-8, 1.9, 0, Math.PI / 2, 0.8],
        [8, 1.9, 0, -Math.PI / 2, 1.05],
      ].map(([x, y, z, r, i]) => (
        <Lightformer key={`${x},${z}`} form="rect" position={[x!, y!, z!]} rotation={[0, r!, 0]} scale={[14, 3.4, 1]} color="#e8ecee" intensity={i!} />
      ))}
    </Environment>
  );
});

/** key, fill, environment */
const INDOOR = [1.35, 0.62, 0.86] as const;
// from outside the sun has to draw the shape of pale cabinets on a pale floor, so there is less fill
const OUTDOOR = [3.7, 0.42, 0.56] as const;

export function Lighting({ place, tier }: { place: Place; tier: Tier }) {
  const view = useView();
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const key = useRef<THREE.DirectionalLight>(null);
  const back = useRef<THREE.DirectionalLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const target = useMemo(() => new THREE.Object3D(), []);
  const mix = useRef(-1);

  useEffect(() => {
    const l = key.current;
    if (!l) return;
    const b = place.space.bounds;
    const [cx, cz] = [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2];
    const half = Math.max(b.x1 - b.x0, b.z1 - b.z0) / 2 + 3;
    target.position.set(cx, 0, cz);
    target.updateMatrixWorld();
    // steep, as from the lamps overhead: short shadows that stay at the foot of the gear
    l.position.set(cx + half * 0.32, half * 1.5 + 10, cz + half * 0.55);
    back.current?.position.set(cx - half * 0.7, half * 0.9, cz - half);
    // the map covers the site as the lamp sees it and nothing more, so its dots are as small as they can be
    const look = new THREE.Matrix4()
      .lookAt(l.position, target.position, new THREE.Vector3(0, 1, 0))
      .setPosition(l.position)
      .invert();
    const box = new THREE.Box3();
    for (const x of [b.x0 - 1, b.x1 + 1])
      for (const z of [b.z0 - 1, b.z1 + 1]) for (const y of [place.space.ground - 0.5, place.space.ground + 5]) box.expandByPoint(new THREE.Vector3(x, y, z).applyMatrix4(look));
    const cam = l.shadow.camera;
    Object.assign(cam, { left: box.min.x, right: box.max.x, top: box.max.y, bottom: box.min.y, near: 1, far: half * 4 + 30 });
    cam.updateProjectionMatrix();
    const size = tier === 'high' ? 4096 : 2048;
    l.shadow.mapSize.set(size, size);
    l.shadow.map?.dispose();
    l.shadow.map = null;
    // wide enough that a texel of a large site does not show as a stripe
    l.shadow.normalBias = Math.max(0.012, Math.max(box.max.x - box.min.x, box.max.y - box.min.y) / size) * 1.5;
    view.shadows = true;
    view.wake();
  }, [place, target, tier, view]);

  useEffect(() => {
    const was = gl.shadowMap.autoUpdate;
    gl.shadowMap.autoUpdate = false;
    return () => {
      gl.shadowMap.autoUpdate = was;
    };
  }, [gl]);

  useFrame((_, dt) => {
    if (view.shadows) {
      view.shadows = false;
      gl.shadowMap.needsUpdate = true;
    }
    const want = view.rig.outside ? 1 : 0;
    const m = mix.current < 0 ? want : THREE.MathUtils.damp(mix.current, want, 3.5, Math.min(dt, 0.1));
    if (Math.abs(m - want) > 0.004) view.wake(100);
    mix.current = m;
    const at = (i: 0 | 1 | 2) => INDOOR[i] + (OUTDOOR[i] - INDOOR[i]) * m;
    // without ambient occlusion the fill can be higher, nothing in the corners needs saving
    const more = tier === 'high' ? 1 : 1.08;
    if (key.current) key.current.intensity = at(0);
    if (back.current) back.current.intensity = 0.32 * at(0);
    if (hemi.current) hemi.current.intensity = at(1) * more;
    scene.environmentIntensity = at(2) * more;
  });

  return (
    <>
      <Env />
      <hemisphereLight ref={hemi} args={['#f3f6fa', '#9a9e9e', INDOOR[1]]} />
      <primitive object={target} />
      <directionalLight ref={key} target={target} color="#fffaf2" castShadow shadow-bias={-0.0003} shadow-radius={3} />
      <directionalLight ref={back} target={target} color="#eaf1ff" />
    </>
  );
}
