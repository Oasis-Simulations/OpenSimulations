/**
 * The conductors. The cable is a dark jacket in its tray; on it lies a fine line that says what the
 * session says about that connection:
 *
 * - live: a solid line, with small arrowheads that travel only while power flows
 * - de-energized: a broken line, close by two thin rails with nothing between them
 * - backfed: a line with slanted bars, arrows against the normal direction
 * - unknown: grey dots
 * - under ground: any of these in long dashes
 *
 * The line keeps its width in pixels at any distance. From far off one line per state speaks for
 * all cables in a tray, and the trays stay metal. The way to the selected item is drawn heavier.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { traceUpstream, type ElectricalState, type Model, type PlanRoute, type V3 } from '@openline3d/core';
import { cableBundleTextures, galvanized } from '@openline3d/scene-kit';
import { TONES, useSessionStore, type EdgeView } from '@openline3d/session';
import { BUSWAY, RUNG } from '../room/Overhead';
import { GONE_HEAD, goesWith, type Gone } from '../room/gone';
import { CODE, nodesOf } from '../overlay/tones';
import { endsOf, liftIn, runsOf, type Belongs } from '../space/holds';
import { toRoof } from '../space/space';
import { reducedMotion, useView, type Place } from '../view';
import { inLane, lanesOf } from './lanes';
import { besides, leads } from './lead';
import { bend, densify, Ribbons, Tubes } from './tube';

const vert = /* glsl */ `
uniform sampler2D uState;
uniform float uEdges;
uniform float uPx;
uniform float uStep;
uniform float uTop;
${GONE_HEAD}
attribute vec3 aTan;
attribute vec3 aAlong;
attribute vec3 aKind;
attribute float aLead;
varying vec4 vState;
varying float vDist;
varying float vSide;
varying float vCore;
varying float vHalf;
varying float vBuried;
varying float vFade;
void main() {
  vState = texture2D(uState, vec2((aAlong.z + 0.5) / uEdges, 0.5));
  // what differs from a plain live line is drawn after it, so that it is never covered
  float top = vState.x != 1.0 || vState.w > 0.5 ? 1.0 : 0.0;
  if (top != uTop || isGone()) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vDist = aAlong.y;
  vSide = aAlong.x;
  vBuried = aKind.z;
  vec3 eye = cameraPosition - position;
  float d = max(length(eye), 1e-3);
  vec3 v = eye / d;
  // a buried line is painted on the ground; the others turn to the viewer
  vec3 s = cross(aTan, aKind.z > 0.5 ? vec3(0.0, 1.0, 0.0) : v);
  float sl = length(s);
  s = sl > 1e-4 ? s / sl : vec3(1.0, 0.0, 0.0);
  float px = d * uPx;
  float path = max(vState.w, 0.0);
  float odd = vState.x == 1.0 ? 0.0 : 1.0;
  float core = max(mix(0.0022, 0.005, aKind.x) * (1.0 + 0.5 * path), px * (0.62 + 0.18 * aKind.x + 0.75 * path + 0.5 * odd));
  float head = max(core * 2.4, px * (2.2 + 0.9 * path));
  vCore = core / head;
  vHalf = head;
  // side by side in a tray: one line stays when they would run together
  // seen from the side, or from below at a slant, the lanes close up as well
  vec3 lane = abs(aTan.y) > 0.9 ? s : normalize(cross(aTan, vec3(0.0, 1.0, 0.0)));
  float apart = smoothstep(4.0, 7.0, uStep * length(cross(lane, v)) / px) * smoothstep(0.25, 0.55, length(cross(lane, v)));
  // close to the eye the marks step back and leave the cable itself to look at
  vFade = mix(0.55, 1.0, smoothstep(2.0, 9.0, d)) * mix(aLead, 1.0, apart) * (vState.w < -0.5 ? 0.5 : 1.0);
  vec3 p = position + v * min(aKind.y, d * 0.4) + s * aAlong.x * head;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const frag = /* glsl */ `
uniform vec3 uLive; uniform vec3 uDead; uniform vec3 uBack; uniform vec3 uUnknown;
uniform float uTime;
varying vec4 vState;
varying float vDist;
varying float vSide;
varying float vCore;
varying float vHalf;
varying float vBuried;
varying float vFade;
float band(float x, float edge, float aa) { return 1.0 - smoothstep(edge - aa, edge + aa, x); }
void main() {
  // state: tone, direction, pace, and 1 on the way to the selected item or -1 beside it
  float tone = vState.x;
  float a = abs(vSide);
  float aa = fwidth(vSide) * 0.8 + 1e-4;
  float ad = fwidth(vDist) + 1e-4;
  vec3 col;
  float alpha;
  if (tone < 0.5) {
    float rail = band(a, vCore * 1.35, aa) * (1.0 - band(a, vCore * 0.42, aa));
    // far away the two rails would blur into one, so the gaps carry the message there
    rail = mix(rail, band(a, vCore, aa), smoothstep(0.35, 0.7, fwidth(vSide) / vCore));
    float run = max(0.34, vHalf * 5.0);
    float f = fract(vDist / run);
    alpha = rail * smoothstep(0.0, ad / run, f) * (1.0 - smoothstep(0.6 - ad / run, 0.6, f));
    col = uDead;
  } else if (tone > 2.5) {
    float run = max(0.2, vHalf * 3.2);
    float f = fract(vDist / run);
    alpha = band(a, vCore, aa) * smoothstep(0.0, ad / run, f) * (1.0 - smoothstep(0.4 - ad / run, 0.4, f));
    col = uUnknown;
  } else {
    bool back = tone > 1.5;
    col = back ? uBack : uLive;
    float line = band(a, vCore, aa);
    if (back) {
      float b = fract((vDist + vSide * vHalf * 0.9) / max(0.16, vHalf * 2.4));
      col = mix(col, vec3(0.16, 0.09, 0.0), step(0.62, b) * 0.85);
      line = band(a, vCore * 1.35, aa);
    }
    alpha = line;
    if (vState.y != 0.0) {
      float gap = max(2.6, vHalf * 34.0);
      float pos = vDist * vState.y - uTime * vState.z;
      // the arrow: a filled head, its tip in the direction of the power, in a short break of the line
      float along = (1.0 - fract(pos / gap)) * gap / vHalf;
      float w = along * 0.55;
      float e = fwidth(pos) / vHalf + aa;
      float head = (1.0 - smoothstep(w - e, w + e, a)) * (1.0 - smoothstep(1.7 - e, 1.7 + e, along));
      float rest = 1.0 - smoothstep(2.6 - e, 2.6 + e, along);
      alpha = max(alpha * (1.0 - rest), head * band(a, 1.0 - aa, aa));
    }
  }
  if (vBuried > 0.5) {
    float f = fract(vDist / 1.5);
    alpha *= 0.85 * smoothstep(0.0, ad / 1.5, f) * (1.0 - smoothstep(0.66 - ad / 1.5, 0.66, f));
  }
  alpha *= vFade;
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}`;

/** heavier load, quicker arrows; never hectic */
const pace = (e: EdgeView) => 0.3 + 0.5 * Math.sqrt(Math.min(1, Math.abs(e.kw) / 900));

/** 0 for a branch circuit, 1 for a main feeder */
function weightOf(model: Model, edge: string): number {
  const e = model.edges.get(edge);
  if (!e) return 0.4;
  const amps = Math.max(...[e.from, e.to].map((id) => model.nodes.get(id)?.node.rating?.a ?? 0));
  const mv = (model.nodes.get(e.from)?.vLoad ?? 0) > 1000;
  return mv ? 0.8 : Math.min(1, Math.max(0.1, Math.log10(Math.max(amps, 100) / 60) / 1.8));
}
/** centre to centre of two cables in a tray, in metres */
const LANE = 0.1;
const jacketOf = (w: number) => 0.013 + 0.02 * w;

/** Connections on the way from the sources to this item, and the ones that leave it. A connection means itself. */
export function pathOf(model: Model, state: ElectricalState, id: string): Set<string> {
  if (model.edges.has(id)) return new Set([id]);
  const out = new Set<string>();
  for (const node of nodesOf(model, id)) {
    for (const e of traceUpstream(model, state, node).edges) out.add(e);
    for (const e of model.edges.values()) if (e.from === node || e.to === node) out.add(e.id);
  }
  return out;
}

export interface Laid {
  route: PlanRoute;
  pts: V3[];
  weight: number;
  jacket: number;
  how: 'tray' | 'busway' | 'buried' | 'conduit';
  by: Belongs;
}
export function layRoutes(
  routes: readonly PlanRoute[],
  model: Model,
  trays: Place['plan']['trays'],
  floorAt: (x: number, z: number) => number,
  inPipe: (r: PlanRoute) => boolean = () => false,
): Laid[] {
  const seen = routes.filter((r) => r.kind !== 'internal' && r.pts.length > 1);
  const lane = lanesOf(seen);
  const wide = trays.length ? Math.min(...trays.map((t) => t.width)) : 0.6;
  const most = Math.max(1, ...lane.map(Math.abs));
  const step = Math.min(LANE, (wide / 2 - 0.05) / most);
  return seen.flatMap((route, i): Laid[] => {
    const weight = weightOf(model, route.edge);
    const shift = route.kind === 'busway' ? 0 : lane[i]! * step;
    const pts = inLane(route.pts, shift);
    if (inPipe(route)) return [{ route, pts: bend([...route.pts], 0.14), weight, jacket: BRANCH, how: 'conduit', by: 'both' }];
    if (route.kind === 'busway') return [{ route, pts: bend(pts, 0.02), weight, jacket: 0, how: 'busway', by: 'both' }];
    if (route.kind === 'tray') {
      const jacket = jacketOf(weight);
      const low = pts.map((p, k): V3 => (k > 0 && k < pts.length - 1 ? [p[0], p[1] - RUNG + jacket, p[2]] : p));
      return [{ route, pts: bend(low, 0.2), weight, jacket, how: 'tray', by: 'tray' }];
    }
    return buriedAndRisen(pts, floorAt).map(({ up, pts: part }, k, all) => ({
      route,
      pts: bend(part, 0.2),
      weight,
      jacket: up ? CONDUIT : 0,
      how: up ? 'conduit' : 'buried',
      by: !up ? 'ground' : all.length === 1 ? 'both' : k === 0 ? 'from' : k === all.length - 1 ? 'to' : 'both',
    }));
  });
}
const CONDUIT = 0.052;
/** pipe of a feed to the roof */
const BRANCH = 0.024;
/**
 * An underground run that comes up at a building goes on in conduit. The buried part is drawn on
 * the surface over the place where it runs, the rest where it is.
 */
export function buriedAndRisen(pts: readonly V3[], floorAt: (x: number, z: number) => number): { up: boolean; pts: V3[] }[] {
  const out: { up: boolean; pts: V3[] }[] = [];
  const surface = (p: V3): V3 => [p[0], floorAt(p[0], p[2]) + 0.03, p[2]];
  let run: { up: boolean; pts: V3[] } | null = null;
  for (let i = 1; i < pts.length; i++) {
    const [p, q] = [pts[i - 1]!, pts[i]!];
    const up = Math.max(p[1], q[1]) > floorAt(q[0], q[2]) + 0.25;
    const [a, b] = up ? [p[1] < 0 ? ([p[0], -0.1, p[2]] as V3) : p, q[1] < 0 ? ([q[0], -0.1, q[2]] as V3) : q] : [surface(p), surface(q)];
    if (!run || run.up !== up) out.push((run = { up, pts: [a] }));
    const last = run.pts[run.pts.length - 1]!;
    if (Math.hypot(b[0] - last[0], b[1] - last[1], b[2] - last[2]) > 0.01) run.pts.push(b);
  }
  return out.filter((r) => r.pts.length > 1);
}

export function Conductors({ place, gone }: { place: Place; gone: Gone }) {
  const view = useView();
  const session = useSessionStore();
  const model = session.getState().model;
  const size = useThree((s) => s.size);
  const { ribbon, jackets, pipes, edges, data, texture, spots, beside } = useMemo(() => {
    const laid = layRoutes(place.plan.routes, model, place.plan.trays, place.space.floorAt, (r) => toRoof(r, place.space));
    const line = new Ribbons();
    const tube = new Tubes();
    const pipe = new Tubes();
    const OFF = { busway: BUSWAY.w / 2 + 0.03, buried: 0.01, tray: 0.075, conduit: CONDUIT + 0.02 };
    const ends = endsOf(place.plan, model.edges);
    laid.forEach((l, i) => {
      let far = 0;
      const lift = l.how === 'tray' ? (p: V3) => liftIn(p, place.plan.trays, OFF.tray, l.jacket) : OFF[l.how];
      for (const { pts, of } of runsOf(l.pts, l.by, ends(l.route.edge), place.plan.trays)) {
        const code = gone.code(of);
        far = line.add(densify(pts, 0.4), i, l.weight, lift, l.how === 'buried', far, code);
        if (l.how === 'tray') tube.add(pts, l.jacket, code);
        if (l.how === 'conduit') pipe.add(pts, l.jacket, code);
      }
    });
    const n = Math.max(1, laid.length);
    const data = new Float32Array(n * 4);
    // in doubt until the first state is written: 0 would mean de-energized
    for (let i = 0; i < n; i++) data.set([CODE.unknown, 0, 0, 1], i * 4);
    const texture = new THREE.DataTexture(data, n, 1, THREE.RGBAFormat, THREE.FloatType);
    texture.minFilter = texture.magFilter = THREE.NearestFilter;
    return {
      ribbon: line.build(),
      jackets: tube.build(),
      pipes: pipe.build(),
      edges: laid.map((l) => ({ id: l.route.edge, weight: l.weight })),
      data,
      texture,
      spots: line.spots,
      beside: besides(line.spots),
    };
  }, [place, model, gone]);
  const { material, over, jacketMat, pipeMat } = useMemo(() => {
    const tone = (t: keyof typeof TONES) => ({ value: new THREE.Color(TONES[t].hex) });
    const material = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: {
        uState: { value: texture },
        uEdges: { value: Math.max(1, edges.length) },
        uPx: { value: 0.001 },
        uStep: { value: LANE * 0.7 },
        uTop: { value: 0 },
        uGone: gone.map,
        uTime: { value: 0 },
        uLive: tone('live'),
        uDead: tone('dead'),
        uBack: tone('backfeed'),
        uUnknown: tone('unknown'),
      },
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const over = material.clone();
    // both share the numbers that change
    over.uniforms = { ...material.uniforms, uTop: { value: 1 } };
    const src = cableBundleTextures();
    const [map, normalMap] = [src.map.clone(), src.normalMap.clone()];
    for (const t of [map, normalMap]) {
      t.repeat.set(0.3, 2);
      t.needsUpdate = true;
    }
    const jacketMat = goesWith(
      new THREE.MeshStandardMaterial({ color: '#34383c', map, normalMap, normalScale: new THREE.Vector2(0.7, 0.7), roughness: 0.62, envMapIntensity: 0.55 }),
      gone,
    );
    const pipeMat = goesWith(galvanized().clone(), gone);
    return { material, over, jacketMat, pipeMat };
  }, [texture, edges, gone]);
  useEffect(
    () => () => {
      ribbon?.dispose();
      jackets?.dispose();
      pipes?.dispose();
      texture.dispose();
    },
    [ribbon, jackets, pipes, texture],
  );
  useEffect(
    () => () => {
      material.dispose();
      over.dispose();
      jacketMat.map?.dispose();
      jacketMat.normalMap?.dispose();
      jacketMat.dispose();
      pipeMat.dispose();
    },
    [material, over, jacketMat, pipeMat],
  );
  useEffect(() => {
    const write = () => {
      const { edges: views, selected, plant } = session.getState();
      const path = selected ? pathOf(model, plant.electrical(), selected) : null;
      const ranks = edges.map((e, i) => {
        const v = views[e.id];
        const way = path?.size ? (path.has(e.id) ? 1 : -1) : 0;
        data.set(v ? [CODE[v.tone], v.flow, pace(v), way] : [CODE.unknown, 0, 0, way], i * 4);
        return { key: `${v?.tone ?? 'unknown'} ${way}`, rank: (v?.flow ? 10 : 0) + e.weight };
      });
      texture.needsUpdate = true;
      const lead = ribbon?.getAttribute('aLead');
      if (lead) {
        leads(spots, beside, ranks).forEach((on, i) => {
          lead.setX(i * 2, on);
          lead.setX(i * 2 + 1, on);
        });
        lead.needsUpdate = true;
      }
      view.wake();
    };
    write();
    return session.subscribe((s, p) => {
      if (s.edges !== p.edges || s.selected !== p.selected) write();
    });
  }, [session, model, edges, data, texture, ribbon, spots, beside, view]);

  const still = useRef(false);
  useEffect(() => {
    still.current = reducedMotion();
  }, []);
  useFrame(({ camera }) => {
    const u = material.uniforms;
    u.uTime!.value = still.current ? 0 : view.rig.time;
    u.uPx!.value = (2 * Math.tan((((camera as THREE.PerspectiveCamera).fov ?? 45) * Math.PI) / 360)) / Math.max(1, size.height);
  });
  return (
    <group name="conductors">
      {jackets && <mesh geometry={jackets} material={jacketMat} receiveShadow />}
      {pipes && <mesh geometry={pipes} material={pipeMat} castShadow receiveShadow />}
      {ribbon && <mesh name="marks" geometry={ribbon} material={material} frustumCulled={false} renderOrder={9} />}
      {ribbon && <mesh name="marks" geometry={ribbon} material={over} frustumCulled={false} renderOrder={10} />}
    </group>
  );
}
