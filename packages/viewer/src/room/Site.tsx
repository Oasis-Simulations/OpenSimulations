/** Out of doors: a daylight sky, ground, the yards with their pads, fences, gates and bollards. */
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useView, type Place, type Rig } from '../view';
import { standing, type Fence, type Space } from '../space/space';
import { isLot, isRoof } from '@openline3d/layout';
import { RoomBatch } from './batch';
import type { PlacedUnit } from '@openline3d/core';
import { onRoof, wallUnder } from '../space/holds';
import { toWorld } from '../space/space';
import { goesWith, type Gone } from './gone';
import { cutWithWall, intoHaze, litByPlan, sameLook, type PlanLight } from './patch';
import * as M from './materials';
import { Gates } from './Gates';
import { asVeil, meshPanel } from './mesh';
import { bays, roofStrip, type RoofSkin } from './open';
import { SignSheet, serviceSign } from './signs';

export const SKY = { zenith: '#6f9cc4', mid: '#a9c6dc', horizon: '#dfe8ec', ground: '#a3aa97' };
export const HAZE = '#d3dcdf';

const vert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
  gl_Position.z = gl_Position.w;
}`;
const frag = /* glsl */ `
uniform vec3 uZenith; uniform vec3 uMid; uniform vec3 uHorizon; uniform vec3 uGround;
varying vec3 vDir;
// whole numbers only: a hash on floats differs between neighbours on some cards and shows as edges
float hash(vec2 p) {
  uvec2 q = uvec2(ivec2(p) + 4096) * uvec2(1597334673U, 3812015801U);
  return float((q.x ^ q.y) * 1597334673U) * (1.0 / 4294967295.0);
}
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float s = 0.0; float a = 0.5; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 c = mix(uHorizon, uMid, smoothstep(0.0, 0.2, h));
  c = mix(c, uZenith, smoothstep(0.15, 0.85, h));
  // thin high cloud
  if (h > 0.01) {
    vec2 p = d.xz / (h + 0.18);
    float k = smoothstep(0.46, 0.85, fbm(p * vec2(0.9, 1.7))) * smoothstep(0.02, 0.22, h);
    c = mix(c, vec3(0.97, 0.98, 0.99), k * 0.6);
  }
  // a far line of trees in the haze
  float a = atan(d.z, d.x);
  float line = 0.006 + 0.012 * fbm(vec2(a * 9.0, 3.0)) + 0.006 * noise(vec2(a * 70.0, 1.0));
  c = mix(c, mix(uGround, uHorizon, 0.42), 1.0 - smoothstep(line - 0.0015, line + 0.0015, h));
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

export function Sky() {
  const mesh = useMemo(() => {
    const u = (c: string) => ({ value: new THREE.Color(c) });
    const m = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      toneMapped: false,
      uniforms: { uZenith: u(SKY.zenith), uMid: u(SKY.mid), uHorizon: u(SKY.horizon), uGround: u(SKY.ground) },
    });
    const s = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), m);
    s.frustumCulled = false;
    s.renderOrder = -10;
    s.name = 'sky';
    s.raycast = () => undefined;
    return s;
  }, []);
  useEffect(
    () => () => {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    },
    [mesh],
  );
  return <primitive object={mesh} dispose={null} />;
}

const H = 2.3;
/** below the ground and above the top rail: a fence is either there or away */
const DOWN = -0.2;
const UP = 3;
function fence(b: RoomBatch, f: Fence, post: THREE.Material, mesh: THREE.Material) {
  const L = Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]);
  const [dx, dz] = [(f.b[0] - f.a[0]) / L, (f.b[1] - f.a[1]) / L];
  const spans: [number, number][] = [];
  if (f.gate) {
    const g = Math.hypot(f.gate.x - f.a[0], f.gate.z - f.a[1]);
    spans.push([0, g - f.gate.w / 2], [g + f.gate.w / 2, L]);
  } else spans.push([0, L]);
  for (const [s, e] of spans) {
    const n = Math.max(1, Math.round((e - s) / 3));
    for (let i = 0; i <= n; i++) {
      const k = s + ((e - s) * i) / n;
      const [x, z] = [f.a[0] + dx * k, f.a[1] + dz * k];
      b.rod(post, [x, -0.05, z], [x, H + 0.06, z], i === 0 || i === n ? 0.045 : 0.03, 10);
    }
    const p = (k: number): [number, number] => [f.a[0] + dx * k, f.a[1] + dz * k];
    const [a, c] = [p(s), p(e)];
    b.rod(post, [a[0], H, a[1]], [c[0], H, c[1]], 0.021, 8);
    b.rod(post, [a[0], 0.08, a[1]], [c[0], 0.08, c[1]], 0.006, 5);
    // under the rail: at a corner its end would lie in the plane of the other mesh
    panel(b, mesh, a[0], a[1], c[0], c[1], 0.05, H - 0.03);
  }
}
function panel(b: RoomBatch, mat: THREE.Material, ax: number, az: number, bx: number, bz: number, y0: number, y1: number) {
  const g = meshPanel(Math.hypot(bx - ax, bz - az), y1 - y0);
  b.push(g, mat, new THREE.Matrix4().makeRotationY(Math.atan2(-(bz - az), bx - ax)).setPosition((ax + bx) / 2, (y0 + y1) / 2, (az + bz) / 2));
  g.dispose();
}

/** paved ground around the buildings and yards, and the road that leads to it */
const LOT = 3.5;
const NONE: ReadonlySet<string> = new Set();
const ROAD = 6;
export interface Drive {
  axis: 'x' | 'z';
  c: number;
  from: number;
  to: number;
}
/** The road comes in straight at a yard gate, where the trucks go; without a yard, at the long side. */
export function driveOf(space: Pick<Space, 'fences' | 'bounds'>): Drive {
  const B = space.bounds;
  const FAR = 260;
  for (const { a, b, gate } of space.fences) {
    if (!gate) continue;
    const alongX = Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]);
    const [at, lo, hi] = alongX ? [gate.z, B.z0, B.z1] : [gate.x, B.x0, B.x1];
    const c = alongX ? gate.x : gate.z;
    if (at - lo < 1.5) return { axis: alongX ? 'z' : 'x', c, from: lo - LOT - FAR, to: lo - LOT };
    if (hi - at < 1.5) return { axis: alongX ? 'z' : 'x', c, from: hi + LOT, to: hi + LOT + FAR };
  }
  return { axis: 'z', c: (B.x0 + B.x1) / 2, from: B.z1 + LOT, to: B.z1 + LOT + FAR };
}
/** Kerbs around the lot, open where the road comes in, and along both sides of the road. */
function kerbs(b: RoomBatch, [x0, z0, x1, z1]: readonly [number, number, number, number], d: Drive, mat: THREE.Material) {
  const W = 0.15;
  const run = (axis: 'x' | 'z', c: number, lo: number, hi: number) => {
    const open = d.axis !== axis && Math.min(Math.abs(d.from - c), Math.abs(d.to - c)) < W * 2;
    for (const [s, e] of open
      ? [
          [lo, d.c - ROAD / 2],
          [d.c + ROAD / 2, hi],
        ]
      : [[lo, hi]])
      if (e! > s!) b.span(mat, axis === 'x' ? [s!, -0.3, c - W / 2] : [c - W / 2, -0.3, s!], axis === 'x' ? [e!, 0.01, c + W / 2] : [c + W / 2, 0.01, e!]);
  };
  run('x', z0 - W / 2, x0 - W, x1 + W);
  run('x', z1 + W / 2, x0 - W, x1 + W);
  run('z', x0 - W / 2, z0, z1);
  run('z', x1 + W / 2, z0, z1);
}
/** A concrete walk along every outer wall that does not stand in a yard. */
function walks(b: RoomBatch, space: Space, mat: THREE.Material) {
  const W = 1.3;
  for (const w of space.walls) {
    for (const side of [-1, 1] as const) {
      if ((side < 0 ? w.neg : w.pos) !== null) continue;
      const near = w.c + (side * w.t) / 2;
      const [c0, c1] = side < 0 ? [near - W, near] : [near, near + W];
      const mine = [c0, c1] as const;
      // corners belong to the walls along x, so that no two slabs lie in one plane
      const more = w.axis === 'x' ? W : 0;
      const free = (a: number) => !space.roomAt(...((w.axis === 'x' ? [a, (mine[0] + mine[1]) / 2] : [(mine[0] + mine[1]) / 2, a]) as [number, number]));
      const lo = w.a0 - (free(w.a0 - W / 2) ? more : 0);
      const hi = w.a1 + (free(w.a1 + W / 2) ? more : 0);
      if (w.axis === 'x') b.span(mat, [lo, -0.3, c0], [hi, -0.03, c1]);
      else b.span(mat, [c0, -0.3, lo], [c1, -0.03, hi]);
    }
  }
}

/** over the fence, the bollards and the cable guards, which end at 3.05 m */
const SIGN = { y: 3.4, w: 1.15, h: 0.36, off: 0.42, turn: 0.88 };
/**
 * The tag of a power pole on two boards that meet before it, one for each side a person comes from. Its
 * own plate has the size of a hand and cannot be read from where the whole pole is in sight.
 */
function poleSign(b: RoomBatch, u: Pick<PlacedUnit, 'pos' | 'rotY' | 'tag'>, sheet: SignSheet, steel: THREE.Material) {
  for (const side of [-1, 1]) {
    const a = side * SIGN.turn;
    const mid = (k: number, out: number): [number, number] => [side * Math.cos(a) * k + Math.sin(a) * out, SIGN.off - Math.abs(Math.sin(a)) * k + Math.cos(a) * out];
    const [x, z] = mid(SIGN.w / 2, 0);
    b.box(steel, toWorld(u, [x, SIGN.y, z]), [SIGN.w, SIGN.h, 0.012], [0, u.rotY + a, 0]);
    const [fx, fz] = mid(SIGN.w / 2, 0.008);
    sheet.add(b, `service ${u.tag}`, toWorld(u, [fx, SIGN.y, fz]), SIGN.w, SIGN.h, u.rotY + a, serviceSign(u.tag));
  }
  for (const y of [SIGN.y - 0.1, SIGN.y + 0.1]) b.rod(steel, toWorld(u, [0, y, 0]), toWorld(u, [0, y, SIGN.off]), 0.014, 8);
}

/** Does this fence stand between the eye and a point? */
export function fenceBetween(f: Pick<Fence, 'a' | 'b'>, ex: number, ez: number, x: number, z: number): boolean {
  const side = (px: number, pz: number, ax: number, az: number, bx: number, bz: number) => (px - ax) * (bz - az) - (pz - az) * (bx - ax);
  return side(ex, ez, ...f.a, ...f.b) * side(x, z, ...f.a, ...f.b) < 0 && side(...f.a, ex, ez, x, z) * side(...f.b, ex, ez, x, z) < 0;
}
/** Taller than any fence: a power pole, which is looked at over the fence and through its mesh. */
const POLE = 6;
/** A fence in front of the item the camera went to is left out, the way a wall is. A walker sees them all, and before a pole they stay. */
function useFenceCut({ space, plan }: Pick<Place, 'space' | 'plan'>, cut: { value: number[] }) {
  const view = useView();
  const camera = useThree((s) => s.camera);
  useFrame(() => {
    const { rig } = view;
    const f = rig.focus;
    const pole = f && plan.units.some((u) => u.size[1] > POLE && Math.hypot(u.pos[0] - f[0]![0], u.pos[2] - f[0]![1]) < 0.8);
    const near = f && !pole && !rig.high && !rig.walking && Math.hypot(f[0]![0] - rig.target.x, f[0]![1] - rig.target.z) < 6;
    space.fences.forEach((w, i) => {
      const want = near && f.some(([x, z]) => fenceBetween(w, camera.position.x, camera.position.z, x, z)) ? DOWN : UP;
      if (cut.value[i] === want) return;
      cut.value[i] = want;
      view.wake(100);
    });
  });
}

/**
 * How much of the roof is there. All of it for who walks, stands under it or looks at what is on it. From above
 * only the piece that the machines stand on, because the rest would hide the switchgear they are fed
 * from. Nothing when the wall that carries it is cut away: a roof on air convinces nobody, and the machines
 * go and come back with it.
 */
export function roofShown(rig: Pick<Rig, 'high' | 'walking' | 'target'>, roofs: Space['roofs'], wallStands: boolean): 'all' | 'back' | 'none' {
  if (rig.walking || onRoof(rig.target, roofs)) return 'all';
  if (!wallStands) return 'none';
  return rig.high ? 'back' : 'all';
}
function useRoof({ space, plan }: Place, back: RoofSkin, front: RoofSkin) {
  const view = useView();
  const now = useRef(-1);
  const up = useMemo(() => {
    const rooms = new Set(space.roofs.map((r) => r.room.id));
    return new Set(plan.units.filter((u) => rooms.has(u.room)).map((u) => u.key));
  }, [space, plan]);
  const carries = useMemo(() => space.roofs.map((r) => wallUnder(r, space.walls)).filter((i) => i >= 0), [space]);
  useFrame((_, dt) => {
    if (!space.roofs.length) {
      if (view.aloft.size) view.aloft = up;
      return;
    }
    const level = space.roofs[0]!.room.floorY;
    const what = roofShown(
      view.rig,
      space.roofs,
      carries.every((i) => (view.cut[i] ?? level) > Math.min(level, space.walls[i]!.y1) - 0.4),
    );
    const none = what === 'none';
    if (none !== view.aloft.size > 0 || (none && view.aloft !== up)) {
      view.aloft = none ? up : NONE;
      view.wake(100);
    }
    for (const m of Object.values(back)) m.visible = !none;
    const want = what === 'all' ? 1 : 0;
    if (now.current === want) return;
    const next = now.current < 0 || none ? want : THREE.MathUtils.damp(now.current, want, 8, Math.min(dt, 0.1));
    now.current = Math.abs(next - want) < 0.02 ? want : next;
    const solid = now.current === 1;
    // layers seen through each other would add up, so only the topmost fades
    for (const m of Object.values(front)) {
      m.opacity = now.current;
      m.depthWrite = solid;
      m.visible = solid || (m === front.top && now.current > 0);
    }
    view.wake(100);
  }, -4);
}

export function Site({ place, light, gone }: { place: Place; light: PlanLight; gone: Gone }) {
  const { parts, own, back, front, cut, steel, link, paint, signs, casts } = useMemo(() => {
    const { space, plan } = place;
    const b = new RoomBatch(gone);
    const B = space.bounds;
    const lit = (m: THREE.MeshStandardMaterial) => litByPlan(sameLook(m), light, 'floor');
    const land = { x: (B.x0 + B.x1) / 2, z: (B.z0 + B.z1) / 2, r: Math.hypot(B.x1 - B.x0, B.z1 - B.z0) / 2 + LOT };
    const own = {
      grass: intoHaze(sameLook(M.grass()), land, HAZE, light.uLid),
      road: intoHaze(sameLook(M.asphalt()), land, HAZE, light.uLid),
      asphalt: lit(M.asphalt()),
      gravel: lit(M.gravel()),
      paving: lit(M.paving()),
      pad: lit(M.plinth()),
    };
    // layers a few centimetres apart: the ground never fights with a slab in the depth buffer
    b.floor(own.grass, -700, -700, 700, 700, -0.24);
    const lot = [B.x0 - LOT, B.z0 - LOT, B.x1 + LOT, B.z1 + LOT] as const;
    b.floor(own.asphalt, ...lot, -0.1);
    const drive = driveOf(space);
    if (drive.axis === 'x') b.floor(own.road, drive.from, drive.c - ROAD / 2, drive.to, drive.c + ROAD / 2, -0.16);
    else b.floor(own.road, drive.c - ROAD / 2, drive.from, drive.c + ROAD / 2, drive.to, -0.16);
    kerbs(b, lot, drive, own.pad);
    walks(b, space, own.paving);
    const skin = (fades: boolean): RoofSkin => {
      const layer = (m: THREE.MeshStandardMaterial) => {
        const c = goesWith(sameLook(m), gone);
        c.transparent = fades;
        return c;
      };
      return { deck: layer(M.roofSteel()), core: layer(M.insulation()), top: layer(M.membrane()), steel: layer(M.roofSteel()) };
    };
    const [back, front] = [skin(false), skin(true)];
    const paint = new SignSheet(false, true);
    for (const r of plan.rooms) {
      if (!r.outdoor) continue;
      const mine = plan.units.filter((u) => u.room === r.id);
      if (isRoof(r)) roofStrip(b, r, mine, back, front);
      else if (isLot(r)) bays(b, r, mine, paint);
      else b.floor(own.gravel, ...r.rect, r.floorY - 0.045);
    }
    paint.finish();
    const signs = new SignSheet();
    const pole = goesWith(sameLook(M.post()), gone);
    goesWith(signs.material, gone);
    const poles = plan.units.filter((u) => u.kind === 'utility-service' && u.size[1] > POLE);
    for (const u of poles) b.of([u.key, null], () => poleSign(b, u, signs, pole));
    // two boards on each pole
    signs.finish((put, i) => b.of([poles[i >> 1]!.key, null], put));
    for (const u of plan.units) {
      const r = space.room(u.room);
      if (!r?.outdoor || isRoof(r)) continue;
      const top = Math.max(0, u.pos[1]) - 0.002;
      const f = standing(u, 0.45);
      b.span(own.pad, [f.x0, -0.3, f.z0], [f.x1, top, f.z1]);
    }
    for (const { x, z } of space.bollards) {
      b.rod(M.bollard(), [x, -0.1, z], [x, 1.05, z], 0.07, 14);
      b.rod(M.bollard(), [x, 1.05, z], [x, 1.08, z], 0.052, 14);
    }
    // a slab at every door that leads into a yard; along the other walls there is a walk
    for (const d of plan.doors) {
      if (!d.between.some((id) => space.room(id)?.outdoor)) continue;
      const w = d.width / 2 + 0.6;
      const [x, z] = d.at;
      if (d.along === 'x') b.span(own.pad, [x - w, -0.3, z - 1.7], [x + w, -0.004, z + 1.7]);
      else b.span(own.pad, [x - 1.7, -0.3, z - w], [x + 1.7, -0.004, z + w]);
    }
    const cut = { value: space.fences.map(() => UP) };
    const steel = cutWithWall(sameLook(M.post()), cut);
    const link = cutWithWall(asVeil(sameLook(M.chainLink())), cut);
    space.fences.forEach((f, i) => b.wall({ wall: i, base: 0, top: H }, () => fence(b, f, steel, link)));
    return {
      parts: b.build(),
      own: [...Object.values(own), ...Object.values(back), ...Object.values(front), pole, steel, link],
      steel,
      link,
      back,
      front,
      cut,
      paint,
      signs,
      casts: new Set<THREE.Material>([steel, pole, M.bollard(), M.post(), back.steel]),
    };
  }, [place, light, gone]);
  useFenceCut(place, cut);
  useRoof(place, back, front);
  useEffect(
    () => () => {
      parts.forEach((p) => p.geometry.dispose());
      own.forEach((m) => m.dispose());
      paint.dispose();
      signs.dispose();
    },
    [parts, own, paint, signs],
  );
  return (
    <group name="site">
      {parts.map((p, i) => (
        <mesh key={i} geometry={p.geometry} material={p.material} receiveShadow castShadow={casts.has(p.material)} />
      ))}
      <Gates place={place} cut={cut} steel={steel} link={link} />
    </group>
  );
}

/** Haze that starts beyond the site, so the ground meets the sky without an edge. */
export function Haze() {
  const view = useView();
  useFrame(({ scene }) => {
    const f = scene.fog as THREE.Fog | null;
    if (!f || !('near' in f)) return;
    f.near = Math.max(90, view.rig.dist * 1.25);
    f.far = f.near + 380;
  });
  return <fog attach="fog" args={[HAZE, 120, 500]} />;
}
