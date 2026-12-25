/**
 * How to show one item: a whole unit from standing height and a little from the side, or a device
 * with a part of its neighbours. Pure.
 *
 * Every direction, lens and height that a person could choose gets a price: how far off square it is,
 * how wide the lens is, how many walls have to be cut away and how many units have to step aside.
 * The cheapest one wins. A unit that stands in the way is drawn as an outline: the camera does not
 * go round to a blank side panel because of it. The distance always follows from the lens, so the
 * item fills the same share of the pane whatever its size and the shape of the pane.
 */
import type { V3 } from '@openline3d/core';
import { blocked, type Space } from '../space/space';
import { wallHit } from '../space/sight';
import { rayBox, type Target } from '../space/targets';
import { wallBetween, type Wall } from '../space/walls';
import { FOV, type Pose } from './poses';
import { EYE, isFree } from './walk';

export interface Framing {
  pose: Pose;
  fov: number;
  /** what must stay in sight: walls between the eye and this are cut away */
  focus: Focus;
  /** units in the way, by key: they are drawn as outlines while the camera stands here */
  away: readonly string[];
}
/** Footprint of what is shown, as points on the floor plan. */
export type Focus = readonly (readonly [number, number])[];
export interface Subject {
  center: V3;
  size: V3;
  rotY: number;
  normal: V3;
  host: string;
  body: boolean;
  /** the board of a bus, see `sectionsOf` */
  bus?: true;
}
type Place = Pick<Space, 'blockers' | 'roomAt' | 'floorAt' | 'walls' | 'fences' | 'bollards' | 'risers' | 'roofs'>;

const rad = (d: number) => (d * Math.PI) / 180;
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));

/** Share of the pane a whole unit takes on its longer side; the rest is air, about 14 % on each side. */
export const FILL = 0.72;
/** The widest lens that still draws a cabinet as a cabinet. */
export const WIDEST = 66;

/**
 * The part of the front that a bus stands for. Its own box is the strip above the doors, where the mimic is;
 * who asks for the bus wants the board: from floor to top, as wide as the bus runs.
 */
function sectionsOf(t: Target, targets: readonly Target[]): Subject | null {
  const unit = t.part === 'bus' && targets.find((q) => q.host === t.host && q.body);
  if (!unit) return null;
  const [w, h, d] = unit.size;
  const c = Math.cos(unit.rotY);
  const s = Math.sin(unit.rotY);
  const [dx, dz] = [t.center[0] - unit.center[0], t.center[2] - unit.center[2]];
  const wide = Math.min(w, Math.max(t.size[0], Math.min(w, h * 0.45)));
  const room = Math.max(0, (w - wide) / 2);
  const x = clamp(dx * c - dz * s, -room, room);
  return { center: [unit.center[0] + x * c, unit.center[1], unit.center[2] - x * s], size: [wide, h, d], rotY: unit.rotY, normal: t.normal, host: t.host, body: true, bus: true };
}
/** The whole unit with everything that belongs to it, the sections of a bus, or the box of a device. */
export function subjectOf(t: Target, targets: readonly Target[]): Subject {
  const { host, body, rotY, normal } = t;
  if (!body) return sectionsOf(t, targets) ?? { center: t.center, size: t.size, rotY, normal, host, body };
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const q of targets) {
    if (q.host !== host || q.id !== t.id) continue;
    const [dx, dy, dz] = [q.center[0] - t.center[0], q.center[1] - t.center[1], q.center[2] - t.center[2]];
    const p = [dx * c - dz * s, dy, dx * s + dz * c];
    for (let i = 0; i < 3; i++) {
      lo[i] = Math.min(lo[i]!, p[i]! - q.size[i]! / 2);
      hi[i] = Math.max(hi[i]!, p[i]! + q.size[i]! / 2);
    }
  }
  const m = [0, 1, 2].map((i) => (lo[i]! + hi[i]!) / 2);
  return {
    center: [t.center[0] + m[0]! * c + m[2]! * s, t.center[1] + m[1]!, t.center[2] - m[0]! * s + m[2]! * c],
    size: [hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!],
    rotY,
    normal,
    host,
    body,
  };
}
/** What has to fit in the pane: the unit itself, or the device with a part of its section and of the ones beside it. */
function around(s: Subject): V3 {
  if (s.body) return s.size;
  // of small breakers in a panel the ones beside it, not the whole panel: 38 cm is six rows of poles
  // a bar that runs through a whole lineup has its section around it already
  return [Math.max(0.38, Math.min(s.size[0] * 1.75, s.size[0] + 0.9)), Math.max(0.38, s.size[1] * 1.6), s.size[2]];
}
/** nearer than this a person does not read a face, so for a small one the lens gets longer instead */
const ARM = 0.78;
const isPole = (s: Subject) => s.body && s.size[1] > 6;
export function cornersOf(s: Pick<Subject, 'center' | 'size' | 'rotY'>): V3[] {
  const c = Math.cos(s.rotY);
  const n = Math.sin(s.rotY);
  const out: V3[] = [];
  for (const x of [-0.5, 0.5])
    for (const y of [-0.5, 0.5])
      for (const z of [-0.5, 0.5]) {
        const [px, pz] = [x * s.size[0], z * s.size[2]];
        out.push([s.center[0] + px * c + pz * n, s.center[1] + y * s.size[1], s.center[2] - px * n + pz * c]);
      }
  return out;
}

/** Where points land in the picture, -1 to 1 on both axes, as x0, y0, x1, y1. Null when one is behind the eye. */
export function extent(points: readonly V3[], pose: Pose, fov: number, aspect: number): [number, number, number, number] | null {
  const f: V3 = [pose.at[0] - pose.eye[0], pose.at[1] - pose.eye[1], pose.at[2] - pose.eye[2]];
  const flat = Math.hypot(f[0], f[2]) || 1e-9;
  const l = Math.hypot(flat, f[1]);
  const [sp, cp] = [f[1] / l, flat / l];
  const [fx, fz] = [f[0] / flat, f[2] / flat];
  const ty = Math.tan(rad(fov) / 2);
  const tx = ty * aspect;
  const out: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of points) {
    const d: V3 = [p[0] - pose.eye[0], p[1] - pose.eye[1], p[2] - pose.eye[2]];
    const ahead = d[0] * fx + d[2] * fz;
    const depth = ahead * cp + d[1] * sp;
    if (depth < 0.05) return null;
    const x = (-d[0] * fz + d[2] * fx) / depth / tx;
    const y = (d[1] * cp - ahead * sp) / depth / ty;
    out[0] = Math.min(out[0], x);
    out[1] = Math.min(out[1], y);
    out[2] = Math.max(out[2], x);
    out[3] = Math.max(out[3], y);
  }
  return out;
}

/** Turn the view until the points sit in the middle of the picture. */
function centred(points: readonly V3[], eye: V3, at: V3, fov: number, aspect: number): { at: V3; box: [number, number, number, number] } | null {
  const ty = Math.tan(rad(fov) / 2);
  let yaw = Math.atan2(at[0] - eye[0], at[2] - eye[2]);
  const reach = Math.hypot(at[0] - eye[0], at[2] - eye[2]);
  let pitch = Math.atan2(at[1] - eye[1], reach);
  const aim = (): V3 => [eye[0] + Math.sin(yaw) * reach, eye[1] + Math.tan(pitch) * reach, eye[2] + Math.cos(yaw) * reach];
  for (let i = 0; i < 5; i++) {
    const b = extent(points, { eye, at: aim() }, fov, aspect);
    if (!b) return null;
    if (i === 4) return { at: aim(), box: b };
    yaw -= Math.atan(((b[0] + b[2]) / 2) * ty * aspect) / Math.max(0.3, Math.cos(pitch));
    pitch = clamp(pitch + Math.atan(((b[1] + b[3]) / 2) * ty), -1.2, 1.2);
  }
  return null;
}

/** Points on the faces that look at the eye: the face people read counts more than a side. */
function skin(s: Subject): { p: V3; n: V3; w: number }[] {
  const c = Math.cos(s.rotY);
  const k = Math.sin(s.rotY);
  const at = (x: number, y: number, z: number): V3 => [s.center[0] + x * c + z * k, s.center[1] + y, s.center[2] - x * k + z * c];
  const [w, h, d] = s.size;
  const out: { p: V3; n: V3; w: number }[] = [];
  const front = s.normal[0] * k + s.normal[2] * c < -0.5 ? -1 : 1;
  for (const y of [-0.4, 0, 0.4]) {
    for (const x of [-0.45, -0.15, 0.15, 0.45]) for (const z of [1, -1]) out.push({ p: at(x * w, y * h, (z * d) / 2), n: [k * z, 0, c * z], w: z === front ? 1 : 0.3 });
    for (const z of [-0.3, 0.3]) for (const x of [1, -1]) out.push({ p: at((x * w) / 2, y * h, z * d), n: [c * x, 0, -k * x], w: 0.3 });
  }
  return out;
}

export interface Wish {
  aspect: number;
  /** the person walks: the eye stays in the room, on a free spot, with the lens of the walk */
  walking?: boolean;
  /** walls stay where they are, as in a loaded building: the way to the item must be open */
  solid?: boolean;
}

/** The most a view turns off the front, in degrees. Further round, the side panel takes the picture. */
export const MOST_TURN = 40;
/** Side steps from square in front, in degrees. */
const TURNS = [28, 22, 34, 16, MOST_TURN, 10, 0];
/** the side of a cabinet that is deeper than it is wide takes over the picture sooner */
const TURNS_DEEP = [18, 14, 22, 10, 26, 30, 0];
/** round a pole one can go further: it has no blank side, and it stands close to the building */
const TURNS_POLE = [40, 34, 46, 28, 52, 22, 58, 64];
/** a walker cannot see through a cabinet and takes what the room gives. Past 90 the eye is behind the unit. */
const TURNS_WALK = [28, 22, 34, 16, 40, 46, 10, 52, 58, 64, 70, 78, 0, 100, 118, 132, 146, 158];
const TURNS_NEAR = [15, 10, 20, 26, 5, 32, MOST_TURN, 0];

const onStrip = ({ room: { rect } }: Space['roofs'][number], x: number, z: number) => x > rect[0] && x < rect[2] && z > rect[1] && z < rect[3];
/**
 * The best place to see an item from.
 */
export function frameOf(subject: Subject, site: Place, bodies: readonly Target[], wish: Wish): Framing {
  let s = subject;
  const up = site.roofs.find((r) => s.center[1] > r.room.floorY && onStrip(r, s.center[0], s.center[2]));
  if (up && s.body) {
    // with a part of its stand, so that the picture says where the box hangs
    const hi = s.center[1] + s.size[1] / 2;
    const lo = Math.max(up.room.floorY, hi - s.size[1] * 1.7);
    s = { ...s, center: [s.center[0], (lo + hi) / 2, s.center[2]], size: [s.size[0], hi - lo, s.size[2]] };
  }
  // over the building nothing of it stands in the way, only what is on the roof as well and the pipes that come up
  const space: Place = up ? { ...site, walls: [], fences: [], bollards: [], risers: site.risers.filter((r) => onStrip(up, r.x, r.z)), blockers: up.blockers } : site;
  const { aspect, walking = false, solid = false } = wish;
  const box = around(s);
  const corners = cornersOf({ ...s, size: box });
  const [nx, nz] = Math.hypot(s.normal[0], s.normal[2]) > 0.2 ? [s.normal[0], s.normal[2]] : [Math.sin(s.rotY), Math.cos(s.rotY)];
  const square = Math.atan2(nx, nz);
  const depth = s.size[2] / 2;
  const others = bodies.filter((b) => b.host !== s.host && b.body);
  const points = skin(s);
  const floor = space.floorAt(s.center[0], s.center[2], s.center[1]);
  const inRoom = space.roomAt(s.center[0] + Math.sin(square) * (depth + 0.3), s.center[2] + Math.cos(square) * (depth + 0.3), floor);
  const plan = cornersOf({ ...s, size: [Math.max(0.1, s.size[0] - 0.1), 0, Math.max(0.1, s.size[2] - 0.1)] });
  const focus: Focus = [[s.center[0], s.center[2]], ...plan.filter((_, i) => i % 4 < 2).map((p) => [p[0], p[2]] as const)];
  const free = !walking && !solid;
  const pole = isPole(s);
  const fill = pole ? 0.76 : s.body ? FILL : 0.92;

  // the lens with which a small thing fills its share from arm's length
  const need = Math.max(box[1], box[0] / aspect) / fill;
  const long = clamp((2 * Math.atan(need / 2 / ARM)) / rad(1), 24, FOV.orbit);
  const lenses = walking ? [FOV.walk] : s.body ? [FOV.orbit, 52, 58, WIDEST] : long < FOV.orbit - 1 ? [long] : box[0] < 2 ? [FOV.orbit, 54] : [FOV.orbit, 54, 60];
  const roof = inRoom && !inRoom.outdoor ? inRoom.ceilingY : Infinity;
  // a device over the head is seen straight, not from below: the camera may go a little higher than a person
  const stand = s.body ? floor + EYE : clamp(s.center[1] + 0.25, floor + 1.15, Math.max(floor + EYE, Math.min(s.center[1], floor + 2.05, roof - 0.35)));
  // over a neighbour's top when nothing else shows the unit
  const heights = walking ? [floor + EYE] : pole ? [floor + 2.4, floor + 3.6] : s.body ? [stand, floor + 2.25].filter((y) => y < roof - 0.35) : [stand, floor + EYE, floor + 1.25];
  const deep = free && s.body && !pole && s.size[2] > s.size[0] * 0.95;
  const all = !s.body ? TURNS_NEAR : pole ? TURNS_POLE : deep ? [...TURNS_DEEP, 34, MOST_TURN] : free ? TURNS : TURNS_WALK;
  // the bus is at the front of its board, and from there the same eye stands further round
  const turns = s.bus && free ? all.filter((t) => t <= MOST_TURN - 10) : all;
  const ideal = turns[0]!;

  interface Way {
    turn: number;
    fov: number;
    y: number;
    price: number;
  }
  const ways: Way[] = [];
  for (const t of turns)
    for (const side of t ? [1, -1] : [1])
      for (const fov of lenses)
        heights.forEach((y, i) => {
          const off = Math.abs(t - ideal);
          const price =
            // rather take the unit opposite out of the picture than show the blank side of a deep one
            off * (deep ? 0.017 : 0.006) +
            (t < 8 && s.body ? 0.12 : 0) +
            (pole ? 0 : Math.max(0, t - 46) * 0.022) +
            (t > 70 ? 0.7 : 0) +
            (t > 90 ? 0.4 : 0) +
            ((fov - lenses[0]!) / 20) * 0.35 +
            (i ? 0.25 + i * 0.12 : 0);
          ways.push({ turn: rad(t) * side, fov, y, price });
        });
  ways.sort((a, b) => a.price - b.price);

  // a wall unit in a corner, or gear at a wall that stays: then further round after all
  const wider = free && !pole;
  let best = search(ways);
  if (!best && wider)
    best = search(
      TURNS_WALK.filter((t) => t > MOST_TURN).flatMap((t) =>
        [1, -1].map((side) => ({ turn: rad(t) * side, fov: s.body ? WIDEST : lenses[lenses.length - 1]!, y: stand, price: t / 90 })),
      ),
    );
  if (best) return best;
  // nowhere to stand: look at it from in front, whatever is there
  const d = reachOf(s, square) + 1.6;
  return { pose: { eye: [s.center[0] + Math.sin(square) * d, stand, s.center[2] + Math.cos(square) * d], at: s.center }, fov: lenses[lenses.length - 1]!, focus, away: [] };

  function search(ways: readonly Way[]): Framing | null {
    let best: Framing | null = null;
    let least = Infinity;
    for (const w of ways) {
      if (w.price >= least) break;
      const a = square + w.turn;
      const [sx, sz] = [Math.sin(a), Math.cos(a)];
      const eyeAt = (d: number): V3 => [s.center[0] + sx * d, w.y, s.center[2] + sz * d];
      const size = (d: number) => {
        const r = centred(corners, eyeAt(d), s.center, w.fov, aspect);
        return r ? { ...r, share: Math.max(r.box[2] - r.box[0], r.box[3] - r.box[1]) / 2 } : null;
      };
      // the nearest place where the item has its share of the pane
      let near = 0.3;
      let far = 90;
      for (let i = 0; i < 22; i++) {
        const mid = Math.sqrt(near * far);
        const r = size(mid);
        if (!r || r.share > fill) near = mid;
        else far = mid;
      }
      // a person stands an arm's length away at the least
      let d = Math.max(far, reachOf(s, a) + (s.body && Math.max(...s.size) > 0.8 ? 0.95 : 0.75));
      let price = w.price;
      if (walking || solid) {
        const want = d;
        const ok = (q: number) => {
          const e = eyeAt(q);
          return (
            isFree(e[0], e[2], space.blockers, 0.22) &&
            (space.roomAt(e[0], e[2], floor)?.id ?? null) === (inRoom?.id ?? null) &&
            !blocked(space.blockers, e[0], e[2], s.center[0], s.center[2], 0, s.host)
          );
        };
        const least = reachOf(s, a) + 0.55;
        while (d > least && !ok(d)) d -= 0.08;
        if (!ok(d)) continue;
        price += clamp((want - d) / want, 0, 1) * 1.6;
      }
      const eye = eyeAt(d);
      // looking down on a cabinet shows its lid
      price += Math.max(0, Math.atan2(w.y - s.center[1], d) / rad(1) - 18) * 0.022;
      const view = size(d);
      if (!view || price >= least) continue;
      if (!walking) {
        if (!clearAt(eye, space, solid ? others : [], focus)) continue;
        const cut = space.walls.filter((q) => crosses(q, eye, focus));
        price += cut.length * (inRoom && !inRoom.outdoor ? 0.22 : 1) + inFrontOf(s, eye, space);
        price += 0.45 * leftHanging(cut, eye, view.at, w.fov, aspect, others, floor);
        if (price >= least) continue;
      }
      const away = free ? inTheWay(points, eye, view.at, w.fov, aspect, others, d) : [];
      price += away.length * ASIDE;
      // from within an outline its edges run across the whole pane
      if (away.length && others.some((o) => holds(o, eye, 0))) price += WITHIN;
      if (price >= least) continue;
      const rest = away.length ? others.filter((o) => !away.includes(o.host)) : others;
      price += hidden(points, eye, rest) * 3.2;
      if (price >= least) continue;
      price += foreground(eye, view.at, w.fov, aspect, rest, d) * 2;
      // a pole is taller than the building, so what matters is how much of the picture that takes
      if (pole) {
        const wall = wallShare(eye, view.at, w.fov, aspect, space.walls, focus);
        price += wall * 8 + Math.max(0, wall - 0.07) * 40;
      }
      // out of doors a wall in the picture is the blank back of the building
      else if (free) price += walled(eye, view.at, w.fov, aspect, space.walls, focus, d) * (!inRoom || inRoom.outdoor ? 2 : 1);
      if (price >= least) continue;
      least = price;
      best = { pose: { eye, at: view.at }, fov: w.fov, focus, away };
    }
    return best;
  }
}

/** From the middle of the box to its face in the direction `a`. */
function reachOf(s: Subject, a: number): number {
  const x = Math.abs(Math.sin(a - s.rotY));
  const z = Math.abs(Math.cos(a - s.rotY));
  return Math.min(x > 1e-6 ? s.size[0] / 2 / x : Infinity, z > 1e-6 ? s.size[2] / 2 / z : Infinity);
}
export function crosses(w: Wall, eye: V3, focus: Focus): boolean {
  return focus.some(([x, z]) => wallBetween(w, eye[0], eye[2], x, z));
}
/** The eye is not in a cabinet, and not in or right at a wall that stays. */
function clearAt(eye: V3, space: Place, others: readonly Target[], focus: Focus): boolean {
  for (const o of others) if (holds(o, eye, 0.25)) return false;
  for (const w of space.walls) {
    const [a, c] = w.axis === 'x' ? [eye[0], eye[2]] : [eye[2], eye[0]];
    if (a < w.a0 - 0.2 || a > w.a1 + 0.2 || Math.abs(c - w.c) > w.t / 2 + 0.25) continue;
    if (!crosses(w, eye, focus) || Math.abs(c - w.c) < w.t / 2 + 0.05) return false;
  }
  return true;
}
/** A fence in the way is left out of the picture; a view that needs no such cut is still a little better. */
const FENCE = 0.12;
/** A post between the eye and the item can stay, but a view without one is better. */
function inFrontOf(s: Subject, eye: V3, space: Place): number {
  const [vx, vz] = [s.center[0] - eye[0], s.center[2] - eye[2]];
  const l = Math.hypot(vx, vz);
  const half = Math.hypot(s.size[0], s.size[2]) / 2;
  let price = 0;
  const top = s.center[1] + s.size[1] / 2;
  const posts = [...space.bollards.map((b) => ({ ...b, k: 0.25 })), ...space.risers.filter((r) => r.y < Math.min(top, eye[1]) - 0.1).map((r) => ({ ...r, k: 1 }))];
  for (const { x, z, k } of posts) {
    const ahead = ((x - eye[0]) * vx + (z - eye[2]) * vz) / l;
    const side = Math.abs(((x - eye[0]) * vz - (z - eye[2]) * vx) / l);
    // a pipe at arm's length covers a good part of the pane even when it stands beside the item
    if (ahead > 0 && ahead < l && side < ahead * (ahead < 1.2 ? 0.95 : half / l)) price += 0.05 + (k * (l - ahead)) / l;
  }
  for (const f of space.fences) {
    const d = (p: readonly [number, number]) => (p[0] - eye[0]) * vz - (p[1] - eye[2]) * vx;
    const e = (x: number, z: number) => (x - f.a[0]) * (f.b[1] - f.a[1]) - (z - f.a[1]) * (f.b[0] - f.a[0]);
    if (d(f.a) * d(f.b) < 0 && e(eye[0], eye[2]) * e(s.center[0], s.center[2]) < 0) price += FENCE;
  }
  return price;
}
/** Boxes on a wall that is cut away would hang in the air in the middle of the picture. */
function leftHanging(cut: readonly Wall[], eye: V3, at: V3, fov: number, aspect: number, others: readonly Target[], floor: number): number {
  if (!cut.length) return 0;
  const half = Math.atan(Math.tan(rad(fov) / 2) * aspect);
  const ahead = Math.atan2(at[0] - eye[0], at[2] - eye[2]);
  return others.filter((o) => {
    if (o.center[1] - o.size[1] / 2 < floor + 0.3) return false;
    const off = Math.atan2(o.center[0] - eye[0], o.center[2] - eye[2]) - ahead;
    if (Math.cos(off) < Math.cos(half)) return false;
    const deep = Math.min(o.size[0], o.size[2]) / 2;
    return cut.some((w) => {
      const [a, c] = w.axis === 'x' ? [o.center[0], o.center[2]] : [o.center[2], o.center[0]];
      return a > w.a0 && a < w.a1 && Math.abs(c - w.c) < w.t / 2 + deep + 0.12;
    });
  }).length;
}
/** What it costs to turn a unit into an outline. */
const ASIDE = 0.3;
const WITHIN = 0.6;
const holds = (o: Target, eye: V3, over: number) => eye[1] < o.center[1] + o.size[1] / 2 + over && rayBox(o, eye, [0, -1, 0], 0.3) === 0;
/** Directions through the pane, as an even raster. */
const COARSE_V = [-0.8, -0.27, 0.27, 0.8];
const COARSE_U = [-0.9, -0.6, -0.3, 0, 0.3, 0.6, 0.9];
function rays(eye: V3, at: V3, fov: number, aspect: number, vs = COARSE_V, us = COARSE_U): V3[] {
  const f: V3 = [at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]];
  const l = Math.hypot(...f);
  const flat = Math.hypot(f[0], f[2]);
  const ty = Math.tan(rad(fov) / 2);
  const right: V3 = [-f[2] / flat, 0, f[0] / flat];
  const up: V3 = [(-f[0] * f[1]) / flat / l, flat / l, (-f[2] * f[1]) / flat / l];
  return vs.flatMap((v) => us.map((u) => [0, 1, 2].map((i) => f[i]! / l + right[i]! * u * ty * aspect + up[i]! * v * ty) as V3));
}
/** Units that hold the eye, cover a part of the item, or fill the foreground: the picture is better without them. */
function inTheWay(points: readonly { p: V3; n: V3; w: number }[], eye: V3, at: V3, fov: number, aspect: number, others: readonly Target[], d: number): string[] {
  const out: string[] = [];
  const near = others.filter((o) => Math.hypot(o.center[0] - eye[0], o.center[2] - eye[2]) < d + Math.hypot(o.size[0], o.size[2]) / 2);
  if (!near.length) return out;
  const pane = rays(eye, at, fov, aspect);
  for (const o of near) {
    const inside = holds(o, eye, 0.25);
    if (inside || hidden(points, eye, [o]) > 0.04 || pane.filter((r) => (rayBox(o, eye, r) ?? Infinity) < d * 0.8).length > 3) out.push(o.host);
  }
  return [...new Set(out)];
}
/** Walls that stay and take a part of the pane before the item. */
function walled(eye: V3, at: V3, fov: number, aspect: number, walls: readonly Wall[], focus: Focus, d: number): number {
  const stay = walls.filter((w) => !crosses(w, eye, focus));
  if (!stay.length) return 0;
  return (rays(eye, at, fov, aspect).filter((r) => wallHit(stay, [], [], eye, r) < d * 0.8).length / 28) * 1.5;
}
/** Share of the pane that standing walls take, near or far. */
export function wallShare(eye: V3, at: V3, fov: number, aspect: number, walls: readonly Wall[], focus: Focus): number {
  const stay = walls.filter((w) => !crosses(w, eye, focus));
  if (!stay.length) return 0;
  const all = rays(eye, at, fov, aspect, FINE_V, FINE_U);
  return all.filter((r) => wallHit(stay, [], [], eye, r) < Infinity).length / all.length;
}
const raster = (n: number) => Array.from({ length: n }, (_, i) => (2 * i + 1) / n - 1);
const [FINE_V, FINE_U] = [raster(12), raster(18)];
/**
 * The same picture of an item that came back at another place, turned another way or a little bigger:
 * the eye goes with it, so angle and framing stay as the person had them. Null when that is no picture
 * any more, because the item has quite another size now, or because other equipment stands before it or
 * came to fill the foreground. `lens` says how much of the pane that is; `before` what was there already.
 */
export function carried(
  pose: Pose,
  from: Subject,
  to: Subject,
  bodies: readonly Target[],
  away: readonly string[],
  lens?: { fov: number; aspect: number; before: readonly Target[] },
): Pose | null {
  const k = Math.hypot(...to.size) / Math.max(0.01, Math.hypot(...from.size));
  if (k < 0.65 || k > 1.55) return null;
  const turn = to.rotY - from.rotY;
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const move = (p: V3): V3 => {
    const [x, y, z] = [(p[0] - from.center[0]) * k, (p[1] - from.center[1]) * k, (p[2] - from.center[2]) * k];
    return [to.center[0] + x * c + z * s, to.center[1] + y, to.center[2] - x * s + z * c];
  };
  const next = { eye: move(pose.eye), at: move(pose.at) };
  // the height of the eye is that of a person and does not grow with the item
  next.eye[1] = to.center[1] + pose.eye[1] - from.center[1];
  const around = (all: readonly Target[], self: Subject) => all.filter((b) => b.body && b.host !== self.host && !away.includes(b.host));
  const others = around(bodies, to);
  if (hidden(skin(to), next.eye, others) > 0.25) return null;
  if (lens) {
    const filled = (at: Pose, all: readonly Target[], s: Subject) => foreground(at.eye, at.at, lens.fov, lens.aspect, all, Math.hypot(...s.center.map((v, i) => v - at.eye[i]!)));
    const now = filled(next, others, to);
    if (now > MOST_BEFORE && now > filled(pose, around(lens.before, from), from) + 0.02) return null;
  }
  return next;
}
/** Share of the pane that things before the item may take in a picture that is kept: two of the 28 rays. */
const MOST_BEFORE = 0.08;
/** Share of the unit that other equipment covers, 0 to 1. */
function hidden(points: readonly { p: V3; n: V3; w: number }[], eye: V3, others: readonly Target[]): number {
  let all = 0;
  let lost = 0;
  for (const { p, n, w } of points) {
    const d: V3 = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]];
    if (n[0] * d[0] + n[2] * d[2] >= 0) continue;
    all += w;
    if (others.some((o) => (rayBox(o, eye, d) ?? 9) < 0.985)) lost += w;
  }
  return all ? lost / all : 1;
}
/** Share of the pane with something standing well before the item. */
function foreground(eye: V3, at: V3, fov: number, aspect: number, others: readonly Target[], d: number): number {
  return rays(eye, at, fov, aspect).filter((ray) => others.some((o) => (rayBox(o, eye, ray) ?? Infinity) < d * 0.62)).length / 28;
}
