/**
 * Building models on their own, for builders of `packages/bim`. Open /bim.html with:
 *
 * ?file=data-hall-2n.ifc   a file in samples/files, or a URL the dev server can reach
 * &sample=data-hall-2n     one-line to match against; draws a box and a front arrow per match
 * &view=iso|top|low|walk   or  &eye=x,y,z&at=x,y,z
 * &cut=2.2                 leave out everything above this height, to look inside
 * &pick=x,y                click at this point of the page (0..1) and show the element
 * &hide=ID,ID              hide elements by tag of the sample
 * &hud=0                   picture only
 * You can also drop a file on the page.
 */
import { StrictMode, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import * as THREE from 'three';
import { Canvas, useThree } from '@react-three/fiber';
import { Environment, Lightformer, OrbitControls } from '@react-three/drei';
import { buildModel, type AnchorMap, type V3 } from '@openline3d/core';
import { anchorsOf, loadBuilding, matchTags, type Building, type BuildingElement, type MatchResult } from '../../../packages/bim/src/index';
import { firstSeen } from './pick';
import { sampleNamed } from './samples';

const q = new URLSearchParams(location.search);
const urls = import.meta.glob<string>('../../../samples/files/*.{ifc,glb}', { query: '?url', import: 'default', eager: true });
const fileUrl = (f: string) => Object.entries(urls).find(([k]) => k.endsWith(`/${f}`))?.[1] ?? f;

const num = (s: string | null): V3 | null => (s ? (s.split(',').map(Number) as V3) : null);

/** The planes that cut the building open: nothing behind one is drawn. */
function cutsOf(b: Building): THREE.Plane[] {
  const cut = Number(q.get('cut'));
  return cut ? [new THREE.Plane(new THREE.Vector3(0, -1, 0), b.bounds.min[1] + cut)] : [];
}

function viewOf(b: Building, aspect: number): { eye: V3; at: V3 } {
  const eye = num(q.get('eye'));
  const at = num(q.get('at'));
  if (eye && at) return { eye, at };
  const { min, max } = b.bounds;
  const c: V3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const r = (Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2) * Math.max(1, 1.2 / aspect);
  const d = r / Math.tan((20 * Math.PI) / 180);
  switch (q.get('view')) {
    case 'top':
      return { eye: [c[0], max[1] + d, c[2] + 0.01], at: c };
    case 'low':
      return { eye: [c[0], min[1] + (max[1] - min[1]) * 0.3, max[2] + d * 0.7], at: c };
    case 'walk':
      return { eye: [c[0], min[1] + 1.7, c[2]], at: [c[0] + 5, min[1] + 1.5, c[2] - 5] };
    default:
      return { eye: [c[0] + d * 0.5, c[1] + d * 0.55, c[2] + d * 0.68], at: c };
  }
}

function Aim({ b }: { b: Building }) {
  const { camera, size } = useThree();
  const v = useMemo(() => viewOf(b, size.width / size.height), [b, size.width, size.height]);
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    const reach = Math.hypot(...b.bounds.max.map((x, i) => x - b.bounds.min[i]!));
    cam.near = Math.max(0.05, reach / 5000);
    cam.far = reach * 10 + 100;
    cam.position.set(...v.eye);
    cam.lookAt(...v.at);
    cam.updateProjectionMatrix();
  }, [camera, v, b]);
  return <OrbitControls makeDefault target={v.at} />;
}

function Scene({ b, onReady }: { b: Building; onReady: () => void }) {
  const { gl, scene, camera } = useThree();
  useEffect(() => {
    gl.clippingPlanes = cutsOf(b);
    let n = 0;
    let id = requestAnimationFrame(function tick() {
      if (++n < 12) id = requestAnimationFrame(tick);
      else {
        Object.assign(window, { __gl: { info: gl.info.render, scene, camera, THREE }, __building: b });
        onReady();
      }
    });
    return () => cancelAnimationFrame(id);
  }, [gl, scene, camera, b, onReady]);
  return <primitive object={b.object} />;
}

function Boxes({ anchors }: { anchors: AnchorMap }) {
  const hosts = new Set<string>();
  return Object.values(anchors).map((a) => {
    const first = !hosts.has(a.host);
    hosts.add(a.host);
    const reach = Math.abs(a.normal[0]) * a.size[0] + Math.abs(a.normal[2]) * a.size[2];
    return (
      <group key={a.id} position={a.center}>
        <lineSegments>
          <edgesGeometry args={[new THREE.BoxGeometry(...(a.size.map((x) => x + (first ? 0.06 : 0.02)) as V3))]} />
          <lineBasicMaterial color={first ? '#d23a1e' : '#1c62b8'} depthTest={false} />
        </lineSegments>
        {first && <arrowHelper args={[new THREE.Vector3(...a.normal), new THREE.Vector3(...a.normal).multiplyScalar(reach / 2), 0.8, 0xd23a1e, 0.3, 0.18]} />}
      </group>
    );
  });
}

function App() {
  const [file, setFile] = useState<{ name: string; data: () => Promise<ArrayBuffer> }>(() => {
    const f = q.get('file') ?? 'data-hall-2n.ifc';
    return {
      name: f,
      data: async () => {
        const r = await fetch(fileUrl(f));
        if (!r.ok) throw new Error(`${f} was not found.`);
        return r.arrayBuffer();
      },
    };
  });
  const [step, setStep] = useState<{ done: number; text: string }>({ done: 0, text: 'Fetching the file' });
  const [error, setError] = useState('');
  const [b, setB] = useState<Building | null>(null);
  const [picked, setPicked] = useState<BuildingElement | null>(null);
  const [found, setFound] = useState<{ result: MatchResult; anchors: AnchorMap } | null>(null);

  useEffect(() => {
    const stop = new AbortController();
    let mine: Building | null = null;
    setB(null);
    setError('');
    setPicked(null);
    Object.assign(window, { __ready: false });
    file
      .data()
      .then((data) => loadBuilding(data, file.name, { signal: stop.signal, onProgress: (done, text) => setStep({ done, text }) }))
      .then(async (x) => {
        mine = x;
        if (stop.signal.aborted) return x.dispose();
        const doc = q.get('sample') ? sampleNamed(q.get('sample')!) : null;
        if (doc) {
          const model = buildModel(doc);
          const [{ compileRoom }, { openCatalog }] = await Promise.all([import('@openline3d/layout'), import('../../../packages/equipment/src/catalog')]);
          // another file was dropped meanwhile, and this building is gone
          if (stop.signal.aborted) return;
          const result = matchTags(model, x.elements);
          setFound({ result, anchors: anchorsOf(x, result.matches, compileRoom(model, openCatalog)) });
          const hide = (q.get('hide') ?? '').split(',').filter(Boolean);
          x.setVisible(
            result.matches.filter((m) => hide.includes(m.id)).map((m) => m.element),
            false,
          );
        }
        setB(x);
      })
      .catch((e: unknown) => {
        if (stop.signal.aborted) return;
        const why = e instanceof Error ? e.message : String(e);
        setError(why);
        // a picture without the panel would show an empty page and say nothing
        console.error(`${file.name}: ${why}`);
        Object.assign(window, { __ready: true });
      });
    return () => {
      stop.abort();
      mine?.dispose();
    };
  }, [file]);

  const pick = (from: Building, ray: THREE.Raycaster) => {
    const hit = firstSeen(ray, from.object, cutsOf(from));
    setPicked(hit ? from.elementAt(hit) : null);
  };
  const ready = useMemo(
    () => () => {
      const at = q.get('pick')?.split(',').map(Number);
      const g = (window as unknown as { __gl: { camera: THREE.Camera } }).__gl;
      if (at && b) {
        const ray = new THREE.Raycaster();
        ray.setFromCamera(new THREE.Vector2(at[0]! * 2 - 1, 1 - at[1]! * 2), g.camera);
        pick(b, ray);
      }
      Object.assign(window, { __ready: true });
    },
    [b],
  );

  return (
    <div
      style={{ height: '100%' }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const f = e.dataTransfer.files[0];
        if (f) setFile({ name: f.name, data: () => f.arrayBuffer() });
      }}
    >
      {q.get('hud') !== '0' && (
        <div className="panel">
          <h1>{b?.name || file.name}</h1>
          {error ? (
            <p className="error">{error}</p>
          ) : !b ? (
            <>
              <progress max={1} value={step.done} />
              <div>{step.text}</div>
            </>
          ) : (
            <>
              <div>
                {b.elements.length} elements, {b.stats.triangles.toLocaleString('en-US')} triangles, {b.stats.drawCalls} draw calls, {(b.stats.ms / 1000).toFixed(1)} s
              </div>
              <div>
                Size {b.bounds.max.map((x, i) => (x - b.bounds.min[i]!).toFixed(1)).join(' x ')} m. Levels:{' '}
                {b.levels.map((l) => `${l.name} (${l.y.toFixed(1)})`).join(', ') || 'none'}
              </div>
              {b.notes.length > 0 && (
                <ul>
                  {b.notes.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              )}
              {found && (
                <div>
                  {found.result.matches.filter((m) => !m.via).length} matched, {found.result.missing.length} missing {found.result.missing.join(', ')}
                </div>
              )}
              {picked && (
                <div>
                  <b>{picked.name}</b> {picked.type}, {picked.level ?? 'no level'}, {picked.size.map((x) => x.toFixed(2)).join(' x ')} m
                  <ul>
                    {picked.texts.map((t, i) => (
                      <li key={t}>
                        {picked.sources?.[i]}: {t}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>
      )}
      {b && (
        <Canvas dpr={[1, 2]} camera={{ fov: 40 }} gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping }}>
          <color attach="background" args={['#d3d7d9']} />
          <hemisphereLight args={['#f2f6f9', '#8d8f8c', 1.5]} />
          <directionalLight position={[60, 100, 40]} intensity={2.2} />
          <directionalLight position={[-50, 40, -60]} intensity={0.7} />
          <Environment resolution={128} frames={1}>
            <Lightformer form="rect" intensity={1.4} position={[0, 6, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[14, 14, 1]} />
          </Environment>
          <group
            onClick={(e) => {
              e.stopPropagation();
              pick(b, new THREE.Raycaster(e.ray.origin, e.ray.direction));
            }}
          >
            <Scene b={b} onReady={ready} />
          </group>
          {found && q.get('boxes') !== '0' && <Boxes anchors={found.anchors} />}
          <Aim b={b} />
        </Canvas>
      )}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
