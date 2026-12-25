/**
 * Inspect one unit at a time under fixed lighting.
 *
 * ?unit=ats            a unit kind, or the key of one unit in the sample
 * &sample=data-hall-2n sample to take it from (the first sample that has one when omitted)
 * &view=front|quarter|rear|side|top|close|label   or  &eye=x,y,z&at=x,y,z in the unit's frame
 * &do=switch.set:52-M-A:open;utility.set:UTIL-A:false   commands, then
 * &t=12                seconds to run after them
 * &hud=0               picture only
 * &hold=1              stop the clock (still pictures)
 */
import { StrictMode, Suspense, useEffect, useMemo, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import * as THREE from 'three';
import { Canvas, useThree } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer, OrbitControls, useTexture } from '@react-three/drei';
import { parseOneLine, pickUnit, type Command, type OneLine, type PlacedUnit, type V3 } from '@openline3d/core';
import { openPack } from '@openline3d/equipment';
import { listUnits } from '@openline3d/layout';
import { assetUrl, createRegistry, setAssetBase } from '@openline3d/scene-kit';
import { createSession, SessionProvider, startClock } from '@openline3d/session';

const files = import.meta.glob<{ default: unknown }>('../../../samples/*.json', { eager: true });
const samples = new Map<string, OneLine>();
for (const f of Object.values(files)) {
  const r = parseOneLine(f.default);
  if (r.ok) samples.set(r.doc.id, r.doc);
}
const q = new URLSearchParams(location.search);
setAssetBase(import.meta.env.BASE_URL);
const registry = createRegistry(openPack);
const want = q.get('unit') ?? 'lv-switchgear';

function open() {
  const order = q.get('sample') ? [samples.get(q.get('sample')!)!] : [...samples.values()];
  for (const doc of order) {
    const session = createSession(doc);
    const { model } = session.getState();
    const req = listUnits(model).find((u) => u.key === want || pickUnit(registry.catalog, u.base, u.ctx).kind === want);
    if (!req) continue;
    const spec = pickUnit(registry.catalog, req.base, req.ctx);
    const r = spec.resolve(req.ctx);
    const unit: PlacedUnit = {
      ...r,
      key: req.key,
      kind: spec.kind,
      ids: req.ctx.ids,
      assembly: req.ctx.assembly?.id,
      tag: req.tag,
      pos: [0, 0, 0],
      rotY: 0,
      room: 'gallery',
      siting: r.siting ?? spec.siting,
    };
    return { session, unit };
  }
  return null;
}

const num = (s: string | null): V3 | null => (s ? (s.split(',').map(Number) as V3) : null);

/**
 * Where a person who comes close looks: the middle of the front at this height. A box high on a wall
 * has nothing there, and neither has an open machine, whose name plate hangs off to the side.
 */
function face({ size, parts }: PlacedUnit, height: number): V3 {
  const front = size[2] / 2;
  const plate = parts.find((p) => p.part === 'nameplate' && !p.normal && Math.abs(p.center[0]) > size[0] / 4);
  if (plate) return [plate.center[0], plate.center[1], plate.center[2] + plate.size[2] / 2];
  const body = parts.find((p) => p.part === 'body');
  if (!body) return [0, height, front];
  // a box that fits into the picture is looked at in its middle
  const reach = Math.min(body.size[1] * 0.3, Math.max(0, body.size[1] / 2 - 0.3));
  return [body.center[0], Math.min(body.center[1] + reach, Math.max(body.center[1] - reach, height)), front];
}

/**
 * The box that the camera frames, as bottom, width, height and depth. The size of a unit on a wall counts from
 * the floor, so a small box at eye height would fill a tenth of the picture: there it is the box round its parts.
 */
function framed({ size: [w, h, d], siting, parts }: PlacedUnit): [number, number, number, number] {
  if (siting !== 'wall' || !parts.length) return [0, w, h, d];
  const low = (i: 0 | 1) => Math.min(...parts.map((p) => p.center[i] - p.size[i] / 2));
  const high = (i: 0 | 1) => Math.max(...parts.map((p) => p.center[i] + p.size[i] / 2));
  const bottom = Math.max(0, low(1));
  return [bottom, 2 * Math.max(-low(0), high(0)), h - bottom, d];
}

/** Camera positions come from the unit's own size, so every unit fills the frame the same way. */
function viewOf(name: string, unit: PlacedUnit, aspect: number): { eye: V3; at: V3 } {
  const [bottom, w, h, d] = framed(unit);
  const top = bottom + h;
  const fov = (34 * Math.PI) / 180;
  const fit = (ww: number, hh: number) => Math.max(hh / 2 / Math.tan(fov / 2), ww / 2 / (Math.tan(fov / 2) * aspect)) * 1.12;
  const c: V3 = [0, bottom + h / 2, 0];
  const F = fit(w, h) + d / 2;
  const S = fit(d, h) + w / 2;
  const Q = fit(Math.hypot(w, d), h * 1.1) + Math.min(w, d) / 2;
  switch (name) {
    case 'front':
      return { eye: [0, c[1], F], at: c };
    case 'rear':
      return { eye: [-Q * 0.45, bottom + h * 0.85, -Q * 0.9], at: c };
    case 'side':
      return { eye: [S, c[1], 0], at: c };
    case 'top':
      return { eye: [0, top + fit(w, d), 0.01], at: c };
    case 'close': {
      const at = face(unit, Math.min(1.4, top * 0.62));
      return { eye: [at[0] + Math.min(w * 0.18, 0.4), at[1] + 0.2, at[2] + 1], at };
    }
    case 'label': {
      const at = face(unit, Math.min(1.7, top * 0.85));
      return { eye: [at[0], at[1] + 0.05, at[2] + 0.6], at };
    }
    default:
      return { eye: [Q * 0.55, bottom ? bottom + h * 0.9 : Math.max(1.6, h * 0.8), Q * 0.84], at: c };
  }
}

function Aim({ unit }: { unit: PlacedUnit }) {
  const { camera, size: px } = useThree();
  const v = useMemo(() => {
    const eye = num(q.get('eye'));
    const at = num(q.get('at'));
    return eye && at ? { eye, at } : viewOf(q.get('view') ?? 'quarter', unit, px.width / px.height);
  }, [unit, px.width, px.height]);
  useEffect(() => {
    camera.position.set(...v.eye);
    camera.lookAt(...v.at);
  }, [camera, v]);
  return <OrbitControls makeDefault target={v.at} />;
}

function Floor() {
  const [normalMap, roughnessMap] = useTexture(['normal', 'roughness'].map((n) => assetUrl(`textures/sealedconcrete/${n}.jpg`))) as [THREE.Texture, THREE.Texture];
  useMemo(() => {
    for (const t of [normalMap, roughnessMap]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(16, 16);
      t.anisotropy = 8;
    }
  }, [normalMap, roughnessMap]);
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
      <planeGeometry args={[60, 60]} />
      <meshStandardMaterial normalMap={normalMap} normalScale={[0.25, 0.25]} roughnessMap={roughnessMap} color="#a9aeb1" />
    </mesh>
  );
}

/** Set once the scene has drawn enough frames for textures and the environment to be in. */
function Ready() {
  const { gl, scene, camera } = useThree();
  useEffect(() => {
    let n = 0;
    let id = requestAnimationFrame(function tick() {
      if (++n < 12) id = requestAnimationFrame(tick);
      else Object.assign(window, { __ready: true, __gl: { info: gl.info.render, scene, camera, THREE } });
    });
    return () => cancelAnimationFrame(id);
  }, [gl, scene, camera]);
  return null;
}

function App() {
  const s = useMemo(open, []);
  const told = useRef(false);
  useEffect(() => {
    if (!s) return;
    const st = s.session.getState();
    const first = !told.current; // strict mode runs an effect twice; the commands belong to the page
    told.current = true;
    for (const c of ((first && q.get('do')) || '').split(';').filter(Boolean)) {
      const [cmd, id, value] = c.split(':') as [string, string, string?];
      const arg = cmd === 'utility.set' ? { on: value !== 'false' } : cmd === 'load.set' ? { kw: Number(value) } : value === undefined ? {} : { to: value };
      const r = st.apply({ cmd, id, ...arg } as Command);
      if (!r.ok) console.error(`${c}: ${r.reason}`);
    }
    if (first && q.get('t')) st.advance(Number(q.get('t')));
    Object.assign(window, { __session: s.session });
    if (q.get('hold') === '1') return;
    return startClock(s.session);
  }, [s]);
  if (!s) return <p style={{ padding: 60 }}>No sample has a unit called {want}.</p>;
  const Unit = registry.unit(s.unit.kind)!.Model;
  const reach = Math.max(...s.unit.size, 3);
  return (
    <SessionProvider session={s.session}>
      {q.get('hud') !== '0' && (
        <nav className="bar">
          {Object.values(registry.catalog).map((u) => (
            <a key={u.kind} href={`?unit=${u.kind}`} aria-current={u.kind === s.unit.kind ? 'page' : undefined}>
              {u.kind}
            </a>
          ))}
        </nav>
      )}
      <Canvas
        shadows={{ type: THREE.PCFShadowMap }}
        dpr={[1, 2]}
        camera={{ fov: 34, near: 0.05, far: 300 }}
        gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 0.95 }}
      >
        <color attach="background" args={['#c3c8cb']} />
        <fog attach="fog" args={['#c3c8cb', reach * 5, reach * 14]} />
        <Suspense fallback={null}>
          <hemisphereLight args={['#eef3f7', '#8a8d8c', 0.9]} />
          <directionalLight
            position={[reach * 0.7, reach * 1.6, reach * 1.1]}
            intensity={3.1}
            castShadow
            shadow-mapSize={[2048, 2048]}
            shadow-bias={-0.0002}
            shadow-normalBias={0.02}
            shadow-camera-left={-reach}
            shadow-camera-right={reach}
            shadow-camera-top={reach}
            shadow-camera-bottom={-reach}
            shadow-camera-far={reach * 5}
          />
          <directionalLight position={[-reach, reach, -reach]} intensity={1.1} />
          <Environment resolution={256} frames={1}>
            <Lightformer form="rect" intensity={2.4} position={[0, 6, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[12, 2, 1]} />
            <Lightformer form="rect" intensity={1.6} position={[0, 6, 5]} rotation={[Math.PI / 2.4, 0, 0]} scale={[12, 1, 1]} />
            <Lightformer form="rect" intensity={0.8} position={[-8, 2, 2]} rotation={[0, Math.PI / 2, 0]} scale={[8, 4, 1]} />
            <Lightformer form="rect" intensity={0.8} position={[8, 2, 2]} rotation={[0, -Math.PI / 2, 0]} scale={[8, 4, 1]} />
          </Environment>
          <Floor />
          <ContactShadows position={[0, 0.002, 0]} opacity={0.5} scale={reach * 2.4} blur={1.6} far={1.2} resolution={1024} frames={1} />
          <Unit unit={s.unit} />
          <Aim unit={s.unit} />
          <Ready />
        </Suspense>
      </Canvas>
    </SessionProvider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
