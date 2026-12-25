/**
 * State on the equipment itself. Each cell carries a slim bar on its hinge edge: the upper half is
 * the supply side, the lower half the load side, and an open device has a break between them, so a
 * bar reads like the symbol on the drawing. Where only the last position is known the middle is dotted.
 * Each cabinet has a strip at its foot, and from far away
 * a painted outline on the floor.
 *
 * Live is solid, de-energized hollow, backfed barred, unknown dotted. A lineup that is only partly
 * live has long solid runs with hollow ones between them. Colour only repeats that.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { V3 } from '@openline3d/core';
import { TONES, useSessionStore } from '@openline3d/session';
import { MINOR, type Target } from '../space/targets';
import { useView, type Place } from '../view';
import { breakOf, CODE, sidesOf, stripOf, viewOf } from './tones';

const vert = /* glsl */ `
uniform sampler2D uState;
uniform float uRows;
uniform float uPx;
uniform float uFar;
attribute vec3 iCenter; attribute vec3 iU; attribute vec3 iV; attribute vec2 iSize; attribute vec2 iMeta;
varying vec2 vAt; varying vec2 vSize; varying vec4 vState; varying vec4 vColor; varying float vShape;
void main() {
  float row = (iMeta.x + 0.5) / uRows;
  vState = texture2D(uState, vec2(0.25, row));
  vColor = texture2D(uState, vec2(0.75, row));
  vShape = iMeta.y;
  float d = length(cameraPosition - iCenter);
  float px = d * uPx;
  vec2 size = iSize;
  // bars and strips keep two pixels, whatever the distance
  if (vShape < 2.5) size.y = max(size.y, px * (vShape > 1.5 ? 2.4 : 2.6));
  vSize = size;
  vAt = position.xy * size;
  // w: the unit stands aside as an outline, so nothing on it may hang in the air
  bool off = vState.w > 0.5 || (vShape > 1.5 && vShape < 2.5 && uFar < 0.01) || (vShape > 2.5 && vColor.a < 0.5);
  vec3 p = iCenter + iU * vAt.x + iV * vAt.y;
  // a touch towards the viewer: a mark on a face never sinks into it
  p += normalize(cameraPosition - iCenter) * min(0.004 + px * 0.6, 0.05);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  if (vShape < 0.5) {
    // leaves stand a little proud of their cell: in depth alone the bar lies before them, so it does not shift
    vec4 near = projectionMatrix * viewMatrix * vec4(p + normalize(cameraPosition - p) * 0.022, 1.0);
    gl_Position.z = near.z / near.w * gl_Position.w;
  }
  if (off) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
const frag = /* glsl */ `
uniform vec3 uTone[4];
uniform float uFar;
varying vec2 vAt; varying vec2 vSize; varying vec4 vState; varying vec4 vColor; varying float vShape;
void main() {
  vec2 px = fwidth(vAt) + 1e-6;
  vec2 half_ = vSize * 0.5;
  if (vShape > 2.5) {
    // the colour another system gave this item, as a frame
    vec2 q = half_ - abs(vAt);
    float w = max(0.014, px.x * 2.0);
    if (min(q.x, q.y) > w) discard;
    gl_FragColor = vec4(vColor.rgb, 1.0);
    #include <colorspace_fragment>
    return;
  }
  bool bar = vShape < 0.5;
  bool open = vState.z > 0.5 && vState.z < 1.5;
  // a bar has a supply half and a load half; strips show the supply side of what they stand for
  float code = bar ? (vAt.x > 0.0 ? vState.x : vState.y) : vState.x;
  if (bar && open && abs(vAt.x) < max(vSize.x * 0.09, px.x * 1.5)) discard;
  // nobody knows whether there is a break: dots of the tone for unknown, and one of them right in the middle
  bool doubt = bar && vState.z > 1.5 && abs(vAt.x) < max(vSize.x * 0.12, px.x * 3.5);
  if (doubt) code = 3.0;
  float t = vSize.y;
  if (code > 3.5) {
    // partly live: two parts live, one part not, and never all of it in the colour of dead
    float run = max(t * 14.0, px.x * 26.0);
    code = fract(vAt.x / run + 0.33) < 0.66 ? 1.0 : 0.0;
  }
  vec3 c = uTone[int(code + 0.5)];
  float a = 1.0;
  vec2 q = half_ - abs(vAt);
  if (bar && open) q.x = min(q.x, abs(vAt.x) - vSize.x * 0.09);
  if (code < 0.5) {
    // hollow: only the outline
    float w = max(t * 0.2, px.y * 0.9);
    bool rim = min(q.x, q.y) < w;
    // when the bar is too thin for an outline, broken dashes say the same
    bool fine = t < px.y * 4.0;
    float run = max(t * 4.0, px.x * 9.0);
    if (fine ? fract(vAt.x / run) > 0.5 : !rim) discard;
  } else if (code > 1.5 && code < 2.5) {
    float run = max(t * 1.6, px.x * 6.0);
    if (fract((vAt.x + vAt.y) / run) > 0.68) c = vec3(0.10, 0.06, 0.0);
  } else if (code > 2.5) {
    float run = max(t * 1.4, px.x * 5.0);
    if (fract(vAt.x / run + (doubt ? 0.225 : 0.0)) > 0.45) discard;
  }
  if (vShape > 1.5) a = uFar * 0.9;
  gl_FragColor = vec4(c, a);
  #include <colorspace_fragment>
}`;

/** The state table before the first state: every item in doubt. */
export function unwritten(rows: number): Float32Array {
  const data = new Float32Array(rows * 8);
  for (let i = 0; i < rows; i++) data.set([CODE.unknown, CODE.unknown], i * 8);
  return data;
}

const BAR = 0;
const STRIP = 1;
const FLOOR = 2;
const FRAME = 3;

export interface Mark {
  center: V3;
  u: V3;
  v: V3;
  size: [number, number];
  target: number;
  shape: number;
}
/** `hung` says that a unit hangs on a wall: its line then runs along its lower edge and not on the floor under it. */
export function marksOf(targets: readonly Target[], floorAt: (x: number, z: number, y?: number) => number, hung: (host: string) => boolean = () => false): Mark[] {
  const out: Mark[] = [];
  const whole = new Set(targets.filter((t) => t.body).map((t) => `${t.host}|${t.id}`));
  targets.forEach((t, i) => {
    // a part of a machine that is one node has nothing to add to the strip at its foot
    if (MINOR.has(t.part) || (!t.body && whole.has(`${t.host}|${t.id}`))) return;
    const c = Math.cos(t.rotY);
    const s = Math.sin(t.rotY);
    const X: V3 = [c, 0, -s];
    const Z: V3 = [s, 0, c];
    const [w, h, d] = t.size;
    const at = (x: number, y: number, z: number): V3 => [t.center[0] + X[0] * x + Z[0] * z, t.center[1] + y, t.center[2] + X[2] * x + Z[2] * z];
    if (t.body) {
      // a strip that suits a switchgear lineup is a stripe across a small box on the wall
      const strip = Math.min(0.018, h * 0.018);
      const foot = -h / 2 + strip;
      const e = 0.004;
      const sides: [V3, V3, number][] = [
        [at(0, foot, d / 2 + e), X, w],
        [at(0, foot, -d / 2 - e), X, w],
        [at(w / 2 + e, foot, 0), Z, d],
        [at(-w / 2 - e, foot, 0), Z, d],
      ];
      for (const [center, u, len] of sides) out.push({ center, u, v: [0, 1, 0], size: [len, strip], target: i, shape: STRIP });
      const wall = hung(t.host);
      const y = wall ? -h / 2 : floorAt(t.center[0], t.center[2], t.center[1]) - t.center[1] + 0.012;
      const g = wall ? 0.03 : 0.1;
      const wide = wall ? 0.05 : 0.04;
      if (wall || t.center[1] - h / 2 < y + t.center[1] + 1.5)
        for (const [center, u, v, len] of [
          [at(0, y, d / 2 + g), X, Z, w + 2 * g],
          ...(wall ? [] : [[at(0, y, -d / 2 - g), X, Z, w + 2 * g]]),
          [at(w / 2 + g, y, 0), Z, X, d + 2 * g],
          [at(-w / 2 - g, y, 0), Z, X, d + 2 * g],
        ] as [V3, V3, V3, number][])
          out.push({ center, u, v, size: [len, wide], target: i, shape: FLOOR });
    } else {
      // the face people read; a rear part turns its bar to the rear
      const back = t.normal[0] * Z[0] + t.normal[2] * Z[2] < -0.5;
      const side = back ? -1 : 1;
      const thick = Math.min(0.008, w * 0.05, h * 0.2);
      const long = Math.min(h * 0.8, 1.2);
      out.push({ center: at(side * (-w / 2 + thick), 0, side * (d / 2 + 0.003)), u: [0, 1, 0], v: X, size: [long, thick], target: i, shape: BAR });
    }
    const f = d / 2 + 0.005;
    out.push({ center: at(0, 0, f), u: X, v: [0, 1, 0], size: [w, h], target: i, shape: FRAME });
  });
  return out;
}

export function Status({ place }: { place: Place }) {
  const view = useView();
  const session = useSessionStore();
  const size = useThree((s) => s.size);
  const { mesh, data, texture, material } = useMemo(() => {
    const { floorAt } = place.space;
    // a building file may have a machine on a roof that it leaves out: a line far below it would belong to nothing
    const aloft = ({ center: [x, y, z], size: [, h], body }: Target) => body && y - h / 2 > floorAt(x, z, y) + 0.5;
    const hung = new Set(place.building ? place.targets.filter(aloft).map((t) => t.host) : place.plan.units.filter((u) => u.siting === 'wall').map((u) => u.key));
    const marks = marksOf(place.targets, floorAt, (host) => hung.has(host));
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const attr = (name: string, n: number, get: (m: Mark) => readonly number[]) =>
      g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(marks.flatMap(get)), n));
    attr('iCenter', 3, (m) => m.center);
    attr('iU', 3, (m) => m.u);
    attr('iV', 3, (m) => m.v);
    attr('iSize', 2, (m) => m.size);
    attr('iMeta', 2, (m) => [m.target, m.shape]);
    g.instanceCount = marks.length;
    const rows = Math.max(1, place.targets.length);
    // nothing is known until the first state is written, and 0 would mean de-energized
    const data = unwritten(rows);
    const texture = new THREE.DataTexture(data, 2, rows, THREE.RGBAFormat, THREE.FloatType);
    texture.minFilter = texture.magFilter = THREE.NearestFilter;
    const tone = (hex: string) => new THREE.Color(hex).multiplyScalar(1.2);
    const material = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: {
        uState: { value: texture },
        uRows: { value: rows },
        uPx: { value: 0.001 },
        uFar: { value: 0 },
        uTone: { value: [tone(TONES.dead.hex), tone(TONES.live.hex), tone(TONES.backfeed.hex), tone(TONES.unknown.hex)] },
      },
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(g, material);
    mesh.name = 'marks';
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    mesh.raycast = () => undefined;
    return { mesh, data, texture, material };
  }, [place]);
  useEffect(
    () => () => {
      mesh.geometry.dispose();
      material.dispose();
      texture.dispose();
    },
    [mesh, material, texture],
  );
  useEffect(() => {
    const color = new THREE.Color();
    const write = () => {
      const s = session.getState();
      place.targets.forEach((t, i) => {
        const v = viewOf(s, t.id);
        if (!v) {
          data.set([CODE.unknown, CODE.unknown, 0, 0, 0, 0, 0, 0], i * 8);
          return;
        }
        const [line, load] = sidesOf(v);
        const own = !!v.color && CSS.supports('color', v.color);
        if (own) color.set(v.color!);
        data.set([t.body ? stripOf(v) : line, load, breakOf(v), view.gone.has(t.host) ? 1 : 0, color.r, color.g, color.b, own ? 1 : 0], i * 8);
      });
      texture.needsUpdate = true;
      view.wake();
    };
    write();
    return session.subscribe((s, p) => {
      if (s.views !== p.views || s.groups !== p.groups) write();
    });
  }, [session, place, data, texture, view]);
  const gone = useRef(view.gone);
  useFrame(({ camera }) => {
    if (gone.current !== view.gone) {
      gone.current = view.gone;
      place.targets.forEach((t, i) => (data[i * 8 + 3] = view.gone.has(t.host) ? 1 : 0));
      texture.needsUpdate = true;
    }
    const u = material.uniforms;
    u.uPx!.value = (2 * Math.tan((((camera as THREE.PerspectiveCamera).fov ?? 45) * Math.PI) / 360)) / Math.max(1, size.height);
    u.uFar!.value = view.rig.high ? THREE.MathUtils.smoothstep(view.rig.dist, 5, 14) : 0;
  });
  return <primitive object={mesh} dispose={null} />;
}
