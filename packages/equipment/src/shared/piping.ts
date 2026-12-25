/**
 * Pipe, flanges, couplings, valves, gauges and the squirrel cage motor: what the mechanical units
 * have in common. Each function draws into a Batch in the caller's frame.
 */
import * as THREE from 'three';
import { blackPlastic, brushedSteel, coatedMaterial, darkSteel, once, rubber, type Batch, type V3 } from '@openline3d/scene-kit';
import { conduit } from './steelwork';
import type { MotorFrame, SwitchBox } from './nema';

export type Axis = 'x' | 'y' | 'z';
/** Rotation that turns a cylinder (along y) onto an axis. */
export const along = (a: Axis): V3 => (a === 'x' ? [0, 0, Math.PI / 2] : a === 'z' ? [Math.PI / 2, 0, 0] : [0, 0, 0]);
const shift = (p: V3, a: Axis, d: number): V3 => [p[0] + (a === 'x' ? d : 0), p[1] + (a === 'y' ? d : 0), p[2] + (a === 'z' ? d : 0)];

/** Closed-cell elastomeric foam, black, for cold surfaces. */
export const foam = () => once('foam', () => new THREE.MeshStandardMaterial({ color: '#2b2e30', roughness: 0.86, metalness: 0, envMapIntensity: 0.45 }));
/** Smooth white PVC jacket over pipe insulation. */
export const jacket = () => once('pipe-jacket', () => new THREE.MeshStandardMaterial({ color: '#dadcd9', roughness: 0.46, metalness: 0, envMapIntensity: 0.6 }));
export const grout = () => once('grout', () => new THREE.MeshStandardMaterial({ color: '#8d8b84', roughness: 0.96, metalness: 0, envMapIntensity: 0.3 }));
/** Enamel on castings: rougher than powder coat. */
export const enamel = (color: string) => coatedMaterial(color, 0.46, 0.12, 0.7);

/** A pipe through `pts` with rounded corners of radius `bend`, open at both ends. */
export function sweep(pts: readonly V3[], r: number, bend: number, seg = 16, arc = 5): THREE.BufferGeometry {
  const P = pts.map((p) => new THREE.Vector3(...p));
  const path: THREE.Vector3[] = [P[0]!];
  for (let i = 1; i < P.length - 1; i++) {
    const a = P[i]!.clone().sub(P[i - 1]!);
    const b = P[i + 1]!.clone().sub(P[i]!);
    const la = a.length();
    const lb = b.length();
    a.normalize();
    b.normalize();
    const turn = a.angleTo(b);
    if (turn < 0.01) continue;
    const cut = Math.min(bend * Math.tan(turn / 2), la * 0.499, lb * 0.499);
    const from = P[i]!.clone().addScaledVector(a, -cut);
    const R = cut / Math.tan(turn / 2);
    const n = b.clone().addScaledVector(a, -a.dot(b)).normalize();
    const c = from.clone().addScaledVector(n, R);
    for (let k = 0; k <= arc; k++) {
      const t = (turn * k) / arc;
      path.push(
        c
          .clone()
          .addScaledVector(n, -R * Math.cos(t))
          .addScaledVector(a, R * Math.sin(t)),
      );
    }
  }
  path.push(P[P.length - 1]!);
  return tube(path, () => r, seg);
}
/** A tube along a fine path whose radius may change from point to point. */
export function tube(path: readonly THREE.Vector3[], radius: (i: number) => number, seg = 16): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const t0 = path[1]!.clone().sub(path[0]!).normalize();
  let u = Math.abs(t0.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  path.forEach((p, i) => {
    const r = radius(i);
    const t = path[Math.min(i + 1, path.length - 1)]!.clone()
      .sub(path[Math.max(i - 1, 0)]!)
      .normalize();
    u = u.clone().addScaledVector(t, -u.dot(t)).normalize();
    const v = t.clone().cross(u);
    for (let k = 0; k <= seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      const n = u.clone().multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a));
      nor.push(n.x, n.y, n.z);
      pos.push(p.x + n.x * r, p.y + n.y * r, p.z + n.z * r);
      uv.push(k / seg, i);
      if (i < path.length - 1 && k < seg) {
        const q = i * (seg + 1) + k;
        idx.push(q, q + 1, q + seg + 1, q + 1, q + seg + 2, q + seg + 1);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
export function pipe(b: Batch, mat: THREE.Material, pts: readonly V3[], r: number, bend = r * 3, seg = 16, arc = 5) {
  const g = sweep(pts, r, bend, seg, arc);
  b.add(g, mat);
  g.dispose();
}

/** A surface of revolution about `axis` through `at`: [distance along the axis, radius] pairs. */
export function lathe(b: Batch, mat: THREE.Material, at: V3, axis: Axis, profile: readonly [number, number][], seg = 32) {
  const g = new THREE.LatheGeometry(
    profile.map(([d, r]) => new THREE.Vector2(Math.max(r, 0.00001), d)),
    seg,
  );
  // the lathe turns about +y; send +y onto the axis
  b.add(g, mat, at, axis === 'x' ? [0, 0, -Math.PI / 2] : axis === 'z' ? [Math.PI / 2, 0, 0] : undefined);
  g.dispose();
}

/** Points of a bolt circle about an axis. */
export function boltCircle(at: V3, axis: Axis, r: number, n: number, phase = Math.PI / n): V3[] {
  return Array.from({ length: n }, (_, i) => {
    const a = phase + (i / n) * Math.PI * 2;
    const c = Math.cos(a) * r;
    const s = Math.sin(a) * r;
    return axis === 'x' ? [at[0], at[1] + c, at[2] + s] : axis === 'y' ? [at[0] + c, at[1], at[2] + s] : [at[0] + c, at[1] + s, at[2]];
  });
}
/** Hex heads on a bolt circle; `len` runs through the joint so both sides show. */
export function studs(b: Batch, mat: THREE.Material, at: V3, axis: Axis, r: number, n: number, bolt: number, len: number) {
  for (const p of boltCircle(at, axis, r, n)) b.cyl(mat, bolt, bolt, len, 6, p, along(axis));
}

/** Two flanges bolted face to face, `t` thick each, centred on `at`. */
export function flangePair(b: Batch, mat: THREE.Material, at: V3, axis: Axis, od: number, t: number, bolts = 8) {
  const seg = 28;
  for (const s of [-1, 1]) b.cyl(mat, od / 2, od / 2, t, seg, shift(at, axis, s * (t / 2 + 0.0015)), along(axis));
  b.cyl(rubber(), od * 0.36, od * 0.36, 0.003, seg, at, along(axis));
  studs(b, conduit(), at, axis, od * 0.42, bolts, Math.max(0.006, od * 0.026), t * 2 + od * 0.12);
}
export function flange(b: Batch, mat: THREE.Material, at: V3, axis: Axis, od: number, t: number, bolts = 8) {
  b.cyl(mat, od / 2, od / 2, t, 28, at, along(axis));
  if (bolts) studs(b, conduit(), at, axis, od * 0.42, bolts, Math.max(0.006, od * 0.026), t + od * 0.07);
}

/** Two-piece coupling over grooved pipe ends: a ribbed ring with two bolted lugs. */
export function groovedCoupling(b: Batch, mat: THREE.Material, at: V3, axis: Axis, r: number) {
  const w = Math.max(0.045, r * 0.5);
  b.cyl(mat, r * 1.16, r * 1.16, w, 28, at, along(axis));
  b.cyl(mat, r * 1.22, r * 1.22, w * 0.45, 28, at, along(axis));
  for (const s of [-1, 1]) {
    const off = r * 1.34 * s;
    const p: V3 = axis === 'z' ? [at[0] + off, at[1], at[2]] : axis === 'x' ? [at[0], at[1], at[2] + off] : [at[0] + off, at[1], at[2]];
    const size: V3 = axis === 'z' ? [r * 0.36, r * 0.34, w * 0.7] : axis === 'x' ? [w * 0.7, r * 0.34, r * 0.36] : [r * 0.36, w * 0.7, r * 0.34];
    b.box(mat, ...size, p);
    b.cyl(conduit(), r * 0.075, r * 0.075, r * 0.62, 6, p, axis === 'y' ? along('z') : along('y'));
  }
}

/** Thermometer-style pressure gauge body on a stem, dial toward `facing`. The needle is drawn by the unit, because it moves. */
export function gaugeBody(b: Batch, face: THREE.Material, at: V3, r: number, rot?: V3) {
  b.push(at, rot);
  b.disc(blackPlastic(), r, 0.028, 26, [0, 0, 0]);
  b.torus(brushedSteel(), r * 0.97, r * 0.09, [0, 0, 0.014]);
  b.circle(face, r * 0.9, 26, [0, 0, 0.0146]);
  b.pop();
}

/**
 * Totally enclosed, fan cooled motor. Origin: on the shaft at the shaft end; the shaft points to
 * +x and the machine runs back toward -x. The terminal box is on the +z side.
 */
export function tefcMotor(b: Batch, body: THREE.Material, f: MotorFrame, u = 0.0254) {
  const N = f.N * u;
  const C = f.C * u;
  const P = f.P * u;
  const R = P / 2;
  const L = C - N;
  b.cyl(brushedSteel(), (f.U * u) / 2, (f.U * u) / 2, N + 0.02, 18, [-N / 2 - 0.01, 0, 0], along('x'));
  const x0 = -N;
  // drive end bell, frame, cowl
  const bell = L * 0.1;
  const cowl = L * 0.17;
  lathe(
    b,
    body,
    [x0, 0, 0],
    'x',
    [
      [0, R * 0.16],
      [0, R * 0.3],
      [-0.012, R * 0.34],
      [-bell * 0.35, R * 0.42],
      [-bell * 0.6, R * 0.8],
      [-bell, R * 0.86],
    ]
      .map(([d, r]) => [d!, r!] as [number, number])
      .reverse(),
    32,
  );
  const y0 = x0 - bell;
  const y1 = x0 - L + cowl;
  b.cyl(body, R * 0.84, R * 0.84, y0 - y1, 36, [(y0 + y1) / 2, 0, 0], along('x'), true);
  const fins = 40;
  for (let i = 0; i < fins; i++) {
    const a = ((i + 0.5) / fins) * Math.PI * 2;
    // no fins where the feet and the terminal box land
    const down = Math.cos(a) < -0.72;
    const boxed = Math.sin(a) > 0.86;
    if (down || boxed) continue;
    b.box(body, y0 - y1 - 0.01, R * 0.17, 0.005 + R * 0.008, [(y0 + y1) / 2, Math.cos(a) * R * 0.915, Math.sin(a) * R * 0.915], [a, 0, 0]);
  }
  // fan cowl: a pressed cover with a radius and a round grille at its end
  lathe(
    b,
    darkSteel(),
    [y1 + 0.004, 0, 0],
    'x',
    [
      [-cowl - 0.004, R * 0.74],
      [-cowl + R * 0.08, R * 0.93],
      [-cowl + R * 0.16, R * 0.97],
      [0, R * 0.97],
    ],
    36,
  );
  for (const k of [0.2, 0.4, 0.6]) b.torus(darkSteel(), R * k, 0.0025, [y1 - cowl, 0, 0], [0, Math.PI / 2, 0]);
  for (let i = 0; i < 4; i++) b.box(darkSteel(), 0.004, R * 1.5, 0.007, [y1 - cowl, 0, 0], [(i / 4) * Math.PI, 0, 0]);
  // feet
  const D = f.D * u;
  const E = f.E * u;
  const F2 = f.F2 * u;
  const front = x0 - f.BA * u;
  const mid = front - F2 / 2;
  const foot = Math.max(0.018, D * 0.1);
  for (const s of [-1, 1]) {
    b.box(body, F2 + D * 0.36, foot, D * 0.42, [mid, -D + foot / 2, s * E * 0.98]);
    for (const x of [front, front - F2]) {
      b.box(body, D * 0.2, D * 0.55, D * 0.1, [x, -D + foot + D * 0.26, s * E * 0.86], [s * 0.18, 0, 0]);
      b.cyl(conduit(), D * 0.06, D * 0.06, 0.022, 6, [x, -D + foot + 0.011, s * E]);
    }
  }
  b.box(body, F2 * 0.92, D * 0.5, E * 1.5, [mid, -R * 0.7 - (D - R * 0.7 - foot) / 2 + 0.01, 0]);
  // terminal box
  const AB = f.AB * u;
  const bw = Math.min(L * 0.36, Math.max(0.1, D * 1.05));
  const bh = bw * 0.86;
  const inner = R * 0.78;
  b.bevel(body, bw, bh, AB - inner - 0.012, 0.008, [mid + bw * 0.1, 0.02, inner + (AB - inner - 0.012) / 2]);
  b.bevel(body, bw * 1.05, bh * 1.05, 0.012, 0.004, [mid + bw * 0.1, 0.02, AB - 0.006]);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.disc(conduit(), 0.006, 0.006, 6, [mid + bw * 0.1 + sx * bw * 0.45, 0.02 + sy * bh * 0.45, AB + 0.002]);
  // lifting eye
  b.torus(darkSteel(), D * 0.11, D * 0.03, [mid, R * 0.93 + D * 0.1, 0]);
  return {
    /** x of the middle of the feet */
    footX: mid,
    footLength: F2 + D * 0.36,
    footDepth: 2 * E * 0.98 + D * 0.42,
    /** underside of the terminal box, where the conduit enters */
    box: [mid + bw * 0.1, 0.02 - bh / 2, inner + (AB - inner) * 0.55] as V3,
    boxFace: [mid + bw * 0.1, 0.02, AB] as V3,
    boxSize: [bw, bh] as [number, number],
    /** behind the grille */
    fan: { x: y1 - cowl * 0.62, r: R * 0.72 },
  };
}

/**
 * Local disconnect on a two-post strut stand, facing +z, origin on the floor in the middle of the
 * posts. Returns where conduits enter. `lever: false` leaves the handle away: a document without a
 * switch here gives no position that a handle could show.
 */
export function disconnectStand(b: Batch, s: SwitchBox, topY: number, paint: THREE.Material, lever = true) {
  const post = 0.041;
  const span = Math.max(0.28, s.w * 0.78);
  const cy = Math.min(1.35, topY - 0.16 - s.h / 2);
  const hi = cy + s.h / 2 + 0.05;
  for (const x of [-span / 2, span / 2]) {
    b.box(conduit(), post, hi, post, [x, hi / 2, -0.03]);
    // the open slot of the channel
    b.box(darkSteel(), post * 0.5, hi - 0.02, 0.002, [x, hi / 2, -0.03 + post / 2 + 0.0006]);
    b.box(conduit(), 0.12, 0.008, 0.12, [x, 0.004, -0.03]);
    for (const [dx, dz] of [
      [-0.04, 0.04],
      [0.04, -0.04],
    ] as const)
      b.cyl(conduit(), 0.008, 0.008, 0.016, 6, [x + dx, 0.016, -0.03 + dz]);
  }
  for (const y of [cy - s.h * 0.33, cy + s.h * 0.33]) b.box(conduit(), span + post + 0.04, post, post, [0, y, -0.03 + post]);
  const bodyW = s.w - 0.05;
  const bodyD = s.d - 0.065;
  const back = -0.03 + post * 1.5 + 0.001;
  b.bevel(paint, bodyW, s.h, bodyD, 0.004, [-0.025, cy, back + bodyD / 2], undefined, true);
  const front = back + bodyD;
  // door, set on the box with a visible seam
  b.bevel(paint, bodyW - 0.012, s.h - 0.05, 0.008, 0.003, [-0.025, cy - 0.012, front + 0.005]);
  for (const y of [-0.3, 0.3]) b.cyl(darkSteel(), 0.005, 0.005, 0.05, 8, [-0.025 - bodyW / 2 + 0.004, cy + y * s.h, front + 0.006]);
  b.bevel(brushedSteel(), 0.03, 0.045, 0.012, 0.003, [-0.025 + bodyW * 0.12, cy - s.h / 2 + 0.05, front + 0.013]);
  // operating handle on the right side
  const hx = -0.025 + bodyW / 2;
  b.bevel(darkSteel(), 0.016, 0.13, 0.05, 0.003, [hx + 0.009, cy + s.h * 0.14, front - 0.045]);
  b.cyl(darkSteel(), 0.014, 0.014, 0.022, 12, [hx + 0.022, cy + s.h * 0.14, front - 0.045], along('x'));
  if (lever) {
    b.box(darkSteel(), 0.009, 0.15, 0.024, [hx + 0.03, cy + s.h * 0.14 + 0.055, front - 0.02], [0.5, 0, 0]);
    b.cyl(enamel('#b3261e'), 0.013, 0.013, 0.07, 12, [hx + 0.03, cy + s.h * 0.14 + 0.142, front + 0.028], [0.5, 0, 0]);
  }
  return { cy, front: front + 0.009, top: cy + s.h / 2, bottom: cy - s.h / 2, x: -0.025, z: back + bodyD / 2, w: bodyW, right: hx + 0.045 };
}
