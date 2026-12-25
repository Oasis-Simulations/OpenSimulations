/** Where the camera goes: pure functions from the plan and a target to an eye and a point to look at. */
import type { V3 } from '@openline3d/core';
import { blocked, walkable, type Space } from '../space/space';
import { rayBox, type Target } from '../space/targets';
import { LOW, type Wall } from '../space/walls';
import { cornersOf, extent } from './frame';
import { EYE, isFree } from './walk';

export interface Pose {
  eye: V3;
  at: V3;
}
export const FOV = { overview: 36, orbit: 46, walk: 62 } as const;

const rad = (d: number) => (d * Math.PI) / 180;
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
/** steepest look up or down when standing in front of something */
const TILT = Math.tan(rad(41));

/** How far away a person stands to read this: near for a breaker, further for a whole lineup. */
export function standOff(t: Pick<Target, 'size' | 'body'>, fov: number, aspect: number): number {
  const half = Math.tan(rad(fov) / 2);
  const fit = Math.max(t.size[1] / 2 / half / 0.5, t.size[0] / 2 / (half * aspect) / 0.7);
  return t.body ? clamp(fit, 1.6, 6) : clamp(fit, 1.35, 2.2);
}

/**
 * Stand in front of a target, at eye height, facing it. The place must be free, in the same room
 * and in sight of the target. When the room is too narrow the person stands closer, then a step
 * to the side.
 */
export function standAt(t: Target, space: Pick<Space, 'blockers' | 'roomAt' | 'floorAt' | 'roofs' | 'bounds'>, fov: number = FOV.walk, aspect = 1.6): Pose {
  const flat = Math.hypot(t.normal[0], t.normal[2]);
  const n: V3 = flat > 0.2 ? [t.normal[0] / flat, 0, t.normal[2] / flat] : [0, 0, 1];
  const depth = Math.abs(n[0] * Math.sin(t.rotY) + n[2] * Math.cos(t.rotY)) > 0.7 ? t.size[2] / 2 : t.size[0] / 2;
  const face: V3 = [t.center[0] + n[0] * depth, t.center[1], t.center[2] + n[2] * depth];
  const home = space.roomAt(face[0] + n[0] * 0.35, face[2] + n[2] * 0.35, t.center[1])?.id ?? null;
  const { blockers } = walkable(space, t.center[0], t.center[2], t.center[1]);
  const want = standOff(t, fov, aspect);
  const side: [number, number] = [n[2], -n[0]];
  const poseAt = (d: number, s: number): Pose => {
    const x = face[0] + n[0] * d + side[0] * s;
    const z = face[2] + n[2] * d + side[1] * s;
    const y = space.floorAt(x, z, t.center[1]) + EYE;
    const reach = Math.hypot(d, s) * TILT;
    return { eye: [x, y, z], at: [face[0], clamp(face[1], y - reach, y + reach), face[2]] };
  };
  const ok = (d: number, s: number) => {
    const { eye } = poseAt(d, s);
    return (
      isFree(eye[0], eye[2], blockers, 0.2) && (space.roomAt(eye[0], eye[2], eye[1] - EYE)?.id ?? null) === home && !blocked(blockers, eye[0], eye[2], face[0], face[2], 0, t.host)
    );
  };
  for (const s of [0, 0.35, -0.35, 0.8, -0.8, 1.3, -1.3]) {
    for (let d = want; d >= 0.7; d -= 0.1) if (ok(d, s)) return poseAt(d, s);
    for (let d = want; d <= want + 1.2; d += 0.1) if (ok(d, s)) return poseAt(d, s);
  }
  return poseAt(want, 0);
}

/** How high something is still worth a place in the overview: the head of a power pole is not. */
const TALL = 4.2;
/**
 * See everything from above, a little from the side, the way a section model is photographed. All
 * directions around the site are tried. The best one fills the pane, looks at the fronts of the
 * equipment, and keeps yards with their tall gear at the back.
 */
export function overviewPose(space: Pick<Space, 'bounds' | 'plan' | 'ground' | 'walls'>, targets: readonly Target[], fov: number = FOV.overview, aspect = 1.6): Pose {
  const b = space.bounds;
  const g = space.ground;
  const mid: V3 = [(b.x0 + b.x1) / 2, g + 0.6, (b.z0 + b.z1) / 2];
  const reach = Math.hypot(b.x1 - b.x0, b.z1 - b.z0) / 2;
  const yards = new Set<string | null>(space.plan.rooms.filter((r) => r.outdoor).map((r) => r.id));
  const units = targets.filter((t) => t.body);
  const inside = space.plan.rooms.filter((r) => !r.outdoor);
  const rects = inside.length ? inside.map((r) => r.rect) : [[b.x0, b.z0, b.x1, b.z1] as const];
  const floor: V3[] = rects.flatMap(([x0, z0, x1, z1]) => [x0, x1].flatMap((x) => [z0, z1].map((z): V3 => [x, g, z])));
  const boxes: V3[] = units.flatMap((t) => {
    const foot = t.center[1] - t.size[1] / 2;
    // what stands on the roof counts whole
    const top = foot > g + 3 ? t.center[1] + t.size[1] / 2 : Math.min(g + TALL, t.center[1] + t.size[1] / 2);
    // of a pole only its foot counts, not the arms at its top
    const wide = t.center[1] + t.size[1] / 2 > g + TALL * 1.5 ? 0.6 : 1;
    const flat = cornersOf({ center: [t.center[0], 0, t.center[2]], size: [t.size[0] * wide, 0, t.size[2] * wide], rotY: t.rotY });
    return flat
      .filter((_, i) => i % 4 < 2)
      .flatMap((p): V3[] => [
        [p[0], Math.max(g, t.center[1] - t.size[1] / 2), p[2]],
        [p[0], top, p[2]],
      ]);
  });
  const all = units.filter((t) => !yards.has(t.room)).reduce((n, t) => n + t.size[0], 0) || 1;
  const big = units.filter((t) => t.size[1] > 1.9 && Math.min(t.size[0], t.size[2]) > 0.5);
  // a loaded building keeps all its walls to one height, so one has to look over them more steeply
  const lean = space.walls.length ? 42 : 54;
  const yardUnits = units.filter((t) => yards.has(t.room)).length;

  let best: Pose = { eye: [mid[0], g + reach * 3, mid[2] + reach * 3], at: mid };
  let most = -Infinity;
  for (let a = 0; a < 360; a += 7.5)
    for (const e of [36, 40, 44, 49, 54]) {
      const el = rad(e);
      const v: [number, number] = [Math.sin(rad(a)), Math.cos(rad(a))];
      const dir: V3 = [v[0] * Math.cos(el), Math.sin(el), v[1] * Math.cos(el)];
      const points = [...floor, ...boxes];
      // walls at the back stand at full height, the ones in front are cut down
      for (const w of space.walls) {
        const from = w.axis === 'x' ? v[1] : v[0];
        const y = (from < 0 ? w.pos : w.neg) === null && Math.abs(from) > 1e-6 ? w.y1 : w.y0 + LOW;
        for (const q of [w.a0, w.a1]) points.push(w.axis === 'x' ? [q, y, w.c] : [w.c, y, q]);
      }
      const at: V3 = [...mid];
      let d = 1;
      for (let i = 0; i < 6; i++) {
        d = fitDistance(points, at, dir, fov, aspect, 0.94);
        // what is near takes more of the picture than what is far: move the aim until both margins agree
        const off = offCentre(points, at, dir, d);
        at[0] += off[0] * d * 0.8;
        at[2] += off[1] * d * 0.8;
      }
      d = fitDistance(points, at, dir, fov, aspect, 0.94);
      const eye: V3 = [at[0] + dir[0] * d, at[1] + dir[1] * d, at[2] + dir[2] * d];
      let fronts = 0;
      let front = 0;
      let lost = 0;
      // one tall unit before many low ones, such as a generator before the switchboards
      const covers = units.filter((t) => {
        const p: V3 = [t.center[0], Math.min(g + TALL, t.center[1] + t.size[1] * 0.4), t.center[2]];
        const ray: V3 = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]];
        return big.some((o) => o !== t && (rayBox(o, eye, ray) ?? 9) < 0.97);
      }).length;
      for (const t of units) {
        if (yards.has(t.room)) lost += behindWall(t, eye, space.walls, v) / yardUnits;
        if (yards.has(t.room)) front = Math.max(front, ((t.center[0] - mid[0]) * v[0] + (t.center[2] - mid[2]) * v[1]) / reach);
        else fronts += Math.max(0, t.normal[0] * v[0] + t.normal[2] * v[1]) * t.size[0];
      }
      // square to a wall it is a plan, not a view
      const askew = Math.min(Math.abs(v[0]), Math.abs(v[1]));
      const score =
        1.6 * covered(rects, eye, at, fov, aspect, g) +
        0.5 * (fronts / all) -
        0.5 * front -
        0.4 * lost -
        (1.2 * covers) / Math.max(1, units.length) -
        Math.max(0, 0.32 - askew) * 1.5 -
        Math.abs(e - lean) * 0.008;
      if (score > most) {
        most = score;
        best = { eye, at };
      }
    }
  return best;
}
/** The whole way of a cable from above, seen from the side on which it spreads widest. */
export function wayPose(points: readonly V3[], space: Pick<Space, 'ground' | 'plan'>, fov: number, aspect: number): Pose {
  const at = [0, 1, 2].map((i) => (Math.min(...points.map((p) => p[i]!)) + Math.max(...points.map((p) => p[i]!))) / 2) as V3;
  // over the ceilings, which are taken away then
  const over = space.ground + Math.max(4, ...space.plan.rooms.map((r) => r.ceilingY)) + 1.2;
  let best: Pose | null = null;
  let least = Infinity;
  for (let a = 0; a < 360; a += 15) {
    const [el, az] = [rad(48), rad(a + 7.5)];
    const dir: V3 = [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
    const d = Math.max(fitDistance(points, at, dir, fov, aspect, 0.7), (over - at[1]) / dir[1]);
    // a little rather from the south, where the yards do not stand in front
    const price = d * (1 - 0.06 * Math.cos(az));
    if (price >= least) continue;
    least = price;
    best = { eye: [at[0] + dir[0] * d, at[1] + dir[1] * d, at[2] + dir[2] * d], at };
  }
  return best!;
}
/** How much of a unit in the yard the standing walls cover, 0 to 1. */
function behindWall(t: Target, eye: V3, walls: readonly Wall[], v: readonly [number, number]): number {
  const top = t.center[1] + t.size[1] / 2;
  let n = 0;
  for (const y of [0.3, 0.6, 0.9]) {
    const p: V3 = [t.center[0], top - t.size[1] * (1 - y), t.center[2]];
    for (const w of walls) {
      const [a0, c0, a1, c1, from] = w.axis === 'x' ? [eye[0], eye[2], p[0], p[2], v[1]] : [eye[2], eye[0], p[2], p[0], v[0]];
      const k = (w.c - c0) / (c1 - c0);
      if (!(k > 0 && k < 1) || (from < 0 ? w.pos : w.neg) !== null) continue;
      const a = a0 + (a1 - a0) * k;
      if (a > w.a0 && a < w.a1 && eye[1] + (p[1] - eye[1]) * k < w.y1) {
        n++;
        break;
      }
    }
  }
  return n / 3;
}
/** Share of the pane that the floors of the rooms take. */
function covered(rects: readonly (readonly [number, number, number, number])[], eye: V3, at: V3, fov: number, aspect: number, g: number): number {
  let sum = 0;
  for (const [x0, z0, x1, z1] of rects) {
    const p = (
      [
        [x0, z0],
        [x1, z0],
        [x1, z1],
        [x0, z1],
      ] as const
    ).map(([x, z]) => extent([[x, g, z]], { eye, at }, fov, aspect));
    if (p.some((q) => !q)) continue;
    let area = 0;
    p.forEach((q, i) => {
      const r = p[(i + 1) % 4]!;
      area += q![0] * r[1] - r[0] * q![1];
    });
    sum += Math.abs(area) / 8;
  }
  return sum;
}

/** How far the points sit off the middle of the picture, as a step on the floor per metre of distance. */
function offCentre(points: readonly V3[], at: V3, dir: V3, d: number): [number, number] {
  const l = Math.hypot(dir[0], dir[2]) || 1;
  const right: [number, number] = [dir[2] / l, -dir[0] / l];
  const [xs, ys]: [number[], number[]] = [[], []];
  for (const p of points) {
    const q: V3 = [p[0] - at[0], p[1] - at[1], p[2] - at[2]];
    const depth = d - (q[0] * dir[0] + q[1] * dir[1] + q[2] * dir[2]);
    xs.push((q[0] * right[0] + q[2] * right[1]) / depth);
    ys.push((-q[0] * (dir[0] / l) * dir[1] - q[2] * (dir[2] / l) * dir[1] + q[1] * l) / depth);
  }
  const mid = (v: number[]) => (Math.min(...v) + Math.max(...v)) / 2;
  const [x, y] = [mid(xs), mid(ys) / Math.max(0.3, dir[1])];
  return [right[0] * x - (dir[0] / l) * y, right[1] * x - (dir[2] / l) * y];
}

/** Smallest distance along `dir` from `at` at which every point is inside the picture. */
export function fitDistance(points: readonly V3[], at: V3, dir: V3, fov: number, aspect: number, fill = 0.92): number {
  const f: V3 = [-dir[0], -dir[1], -dir[2]];
  const rl = Math.hypot(f[2], f[0]) || 1;
  const right: V3 = [-f[2] / rl, 0, f[0] / rl];
  const up: V3 = [right[1] * f[2] - right[2] * f[1], right[2] * f[0] - right[0] * f[2], right[0] * f[1] - right[1] * f[0]];
  const ty = Math.tan(rad(fov) / 2) * fill;
  const tx = ty * aspect;
  let d = 1;
  for (const p of points) {
    const q: V3 = [p[0] - at[0], p[1] - at[1], p[2] - at[2]];
    const dot = (v: V3) => q[0] * v[0] + q[1] * v[1] + q[2] * v[2];
    d = Math.max(d, Math.abs(dot(right)) / tx - dot(f), Math.abs(dot(up)) / ty - dot(f));
  }
  return d;
}

// ------------------------------------------------------------------ flights

export interface Flight {
  from: Pose;
  to: Pose;
  seconds: number;
  /** height added in the middle, so a move between rooms goes over the walls */
  lift: number;
  yaw: [number, number];
  pitch: [number, number];
}
export function yawPitch(p: Pose): [number, number] {
  const d: V3 = [p.at[0] - p.eye[0], p.at[1] - p.eye[1], p.at[2] - p.eye[2]];
  return [Math.atan2(-d[0], -d[2]), Math.atan2(d[1], Math.hypot(d[0], d[2]))];
}
/** The short way round from angle a to angle b. */
export function nearAngle(a: number, b: number): number {
  const d = (((b - a) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI);
  return a + d - Math.PI;
}

/**
 * Plan a move. A clear way at eye level is walked straight; otherwise the camera rises over the
 * walls and comes down in front of the subject. The view turns once, evenly, the short way round.
 */
export function flightOf(from: Pose, to: Pose, space: Pick<Space, 'blockers' | 'plan' | 'ground'>): Flight {
  const flat = Math.hypot(to.eye[0] - from.eye[0], to.eye[2] - from.eye[2]);
  const top = space.ground + Math.max(0, ...space.plan.rooms.map((r) => r.ceilingY));
  const low = (y: number) => y < Math.max(space.ground + 2.6, top - 0.5);
  const straight = low(from.eye[1]) && low(to.eye[1]) && !blocked(space.blockers, from.eye[0], from.eye[2], to.eye[0], to.eye[2], 0.12);
  const lift = low(from.eye[1]) && low(to.eye[1]) && !straight ? top + 2 + Math.min(10, flat * 0.22) - (from.eye[1] + to.eye[1]) / 2 : 0;
  const dist = Math.hypot(flat, to.eye[1] - from.eye[1]) + lift * 1.2;
  const a = yawPitch(from);
  const b = yawPitch(to);
  const turned = Math.abs(nearAngle(a[0], b[0]) - a[0]);
  return { from, to, seconds: clamp(0.55 + Math.sqrt(dist) * 0.27 + turned * 0.14, 0.6, 2.6), lift, yaw: [a[0], nearAngle(a[0], b[0])], pitch: [a[1], b[1]] };
}
const smooth = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Where the camera is after the share `t` (0..1) of a flight. */
export function flightAt(f: Flight, t: number): { eye: V3; yaw: number; pitch: number } {
  const k = smooth(clamp(t, 0, 1));
  // going down: arrive over the place first, then settle; going up: rise first, then travel
  const drop = f.from.eye[1] - f.to.eye[1];
  const travel = drop > 3 ? smooth(clamp(t * 1.22, 0, 1)) : drop < -3 ? smooth(clamp(t * 1.22 - 0.22, 0, 1)) : k;
  const hump = Math.sin(Math.PI * k);
  return {
    eye: [
      f.from.eye[0] + (f.to.eye[0] - f.from.eye[0]) * travel,
      f.from.eye[1] + (f.to.eye[1] - f.from.eye[1]) * k + f.lift * Math.pow(hump, 0.8),
      f.from.eye[2] + (f.to.eye[2] - f.from.eye[2]) * travel,
    ],
    yaw: f.yaw[0] + (f.yaw[1] - f.yaw[0]) * k,
    pitch: f.pitch[0] + (f.pitch[1] - f.pitch[0]) * k - (f.lift > 0 ? 0.5 * hump : 0),
  };
}
