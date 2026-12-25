/** What the camera and the walker need to know about a plan: rooms, floors, walls, obstacles. */
import type { PlacedUnit, PlanRoom, PlanRoute, RoomPlan, V3 } from '@openline3d/core';
import { isLot, isRoof } from '@openline3d/layout';
import { wallsOf, type Wall } from './walls';

export interface Box2 {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** key of the unit that stands here, for a fly-to that may touch its own subject */
  unit?: string;
}
export interface Gate {
  x: number;
  z: number;
  w: number;
}
export interface Fence {
  a: [number, number];
  b: [number, number];
  gate?: Gate;
}
/** A strip of the roof: its edge, and what stands on it. */
export interface Roof {
  room: PlanRoom;
  bounds: Box2;
  blockers: Box2[];
}
export interface Space {
  plan: RoomPlan;
  walls: Wall[];
  /** what a walker cannot pass */
  blockers: Box2[];
  fences: Fence[];
  /** steel posts that keep a truck off the yard equipment */
  bollards: { x: number; z: number }[];
  /** conduit and busway that come down to a unit, with the height they end at */
  risers: { x: number; z: number; y: number }[];
  bounds: Box2;
  /** strips of the roof with something on them; a person can stand there too */
  roofs: Roof[];
  /** `y` is the height of a person's feet or of what stands there; without it the ground floor is meant */
  roomAt(x: number, z: number, y?: number): PlanRoom | null;
  room(id: string | null | undefined): PlanRoom | null;
  /** height of the floor; `y` tells which storey is meant in a building with more than one */
  floorAt(x: number, z: number, y?: number): number;
  /** underside of what is over a point at height `y`; Infinity under the sky */
  roofAt(x: number, z: number, y: number): number;
  /** floor of the storey the overview looks at */
  ground: number;
}

/** Footprint of a unit on the floor plan, grown by `pad`. */
export function footprint(u: Pick<PlacedUnit, 'size' | 'pos' | 'rotY' | 'key'>, pad = 0): Box2 {
  const c = Math.abs(Math.cos(u.rotY));
  const s = Math.abs(Math.sin(u.rotY));
  const hx = (u.size[0] * c + u.size[2] * s) / 2 + pad;
  const hz = (u.size[0] * s + u.size[2] * c) / 2 + pad;
  return { x0: u.pos[0] - hx, z0: u.pos[2] - hz, x1: u.pos[0] + hx, z1: u.pos[2] + hz, unit: u.key };
}
/** What of a unit stands on the floor: a pole, not the arms at its top. */
export function standing(u: PlacedUnit, pad = 0): Box2 {
  const b = u.parts.find((p) => p.part === 'body' && p.center[1] - p.size[1] / 2 < 0.3);
  if (!b) return footprint(u, pad);
  return footprint({ key: u.key, rotY: u.rotY, pos: toWorld(u, b.center), size: b.size }, pad);
}
export function toWorld(u: Pick<PlacedUnit, 'pos' | 'rotY'>, p: V3): V3 {
  const c = Math.cos(u.rotY);
  const s = Math.sin(u.rotY);
  return [u.pos[0] + p[0] * c + p[2] * s, u.pos[1] + p[1], u.pos[2] - p[0] * s + p[2] * c];
}
export function turn(rotY: number, n: V3): V3 {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  return [n[0] * c + n[2] * s, n[1], -n[0] * s + n[2] * c];
}

export function wallBlockers(walls: readonly Wall[]): Box2[] {
  const out: Box2[] = [];
  for (const w of walls) {
    let from = w.a0;
    const add = (a0: number, a1: number) => {
      if (a1 - a0 < 1e-3) return;
      const h = w.t / 2;
      out.push(w.axis === 'x' ? { x0: a0, x1: a1, z0: w.c - h, z1: w.c + h } : { x0: w.c - h, x1: w.c + h, z0: a0, z1: a1 });
    };
    for (const o of w.openings) {
      add(from, o.at - o.w / 2);
      from = o.at + o.w / 2;
    }
    add(from, w.a1);
  }
  return out;
}

const GATE = 4;
/** Fences along the open sides of the yards, with one gate in the longest of them. */
export function fencesOf(plan: RoomPlan, walls: readonly Wall[]): Fence[] {
  const out: Fence[] = [];
  const yards = plan.rooms.filter((r) => r.outdoor && !isRoof(r) && !isLot(r));
  const nearWall = (x: number, z: number) =>
    walls.some((w) => {
      const [a, c] = w.axis === 'x' ? [x, z] : [z, x];
      return Math.abs(c - w.c) < 1.2 && a > w.a0 - 0.4 && a < w.a1 + 0.4;
    });
  for (const r of yards) {
    const [x0, z0, x1, z1] = r.rect;
    const mine: Fence[] = [];
    for (const [a, b] of [
      [
        [x0, z0],
        [x1, z0],
      ],
      [
        [x1, z0],
        [x1, z1],
      ],
      [
        [x1, z1],
        [x0, z1],
      ],
      [
        [x0, z1],
        [x0, z0],
      ],
    ] as [[number, number], [number, number]][]) {
      // keep the stretches that neither a wall nor another yard's fence already closes
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(1, Math.round(L / 0.5));
      let from: number | null = null;
      const at = (k: number): [number, number] => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
      for (let k = 0; k <= n; k++) {
        const m = k < n ? at(k + 0.5) : null;
        const closed = !m || nearWall(m[0], m[1]) || out.some((f) => onFence(f, m[0], m[1]));
        if (!closed && from === null) from = k;
        if (closed && from !== null) {
          if (k - from > 1) mine.push({ a: at(from), b: at(k) });
          from = null;
        }
      }
    }
    const len = (f: Fence) => Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]);
    const longest = [...mine].sort((p, q) => len(q) - len(p))[0];
    // the plan's own gates come first; a yard without one gets it in its longest side
    let given = false;
    for (const d of plan.doors) {
      if (!d.between.includes(r.id)) continue;
      const f = mine.find((q) => !q.gate && onFence(q, d.at[0], d.at[1]));
      if (f) f.gate = { x: d.along === 'x' ? d.at[0] : f.a[0], z: d.along === 'x' ? f.a[1] : d.at[1], w: d.width };
      given ||= !!f;
    }
    if (!given && longest && len(longest) > GATE + 2) longest.gate = { x: (longest.a[0] + longest.b[0]) / 2, z: (longest.a[1] + longest.b[1]) / 2, w: GATE };
    out.push(...mine);
  }
  return out;
}
function onFence(f: Fence, x: number, z: number): boolean {
  const e = 0.7;
  return x > Math.min(f.a[0], f.b[0]) - e && x < Math.max(f.a[0], f.b[0]) + e && z > Math.min(f.a[1], f.b[1]) - e && z < Math.max(f.a[1], f.b[1]) + e;
}
/** Does this fence stand between the eye and a point? */
export function fenceBetween(f: Pick<Fence, 'a' | 'b'>, ex: number, ez: number, x: number, z: number): boolean {
  const side = (px: number, pz: number, ax: number, az: number, bx: number, bz: number) => (px - ax) * (bz - az) - (pz - az) * (bx - ax);
  return side(ex, ez, ...f.a, ...f.b) * side(x, z, ...f.a, ...f.b) < 0 && side(...f.a, ex, ez, x, z) * side(...f.b, ex, ez, x, z) < 0;
}
function fenceBlockers(fences: readonly Fence[]): Box2[] {
  const h = 0.05;
  return fences.flatMap((f) => {
    const alongX = Math.abs(f.b[0] - f.a[0]) > Math.abs(f.b[1] - f.a[1]);
    const lo = alongX ? Math.min(f.a[0], f.b[0]) : Math.min(f.a[1], f.b[1]);
    const hi = alongX ? Math.max(f.a[0], f.b[0]) : Math.max(f.a[1], f.b[1]);
    const c = alongX ? f.a[1] : f.a[0];
    const spans: [number, number][] = [];
    if (f.gate) {
      const g = alongX ? f.gate.x : f.gate.z;
      spans.push([lo, g - f.gate.w / 2], [g + f.gate.w / 2, hi]);
    } else spans.push([lo, hi]);
    return spans.map(([a, b]) => (alongX ? { x0: a, x1: b, z0: c - h, z1: c + h } : { x0: c - h, x1: c + h, z0: a, z1: b }));
  });
}

/** What a truck in a yard could run into. */
const GUARDED = new Set(['generator', 'padmount-transformer', 'utility-service']);
/** Posts at the corners of yard equipment, where they stand in nobody's way. */
function bollardsOf(plan: RoomPlan, blockers: readonly Box2[]): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  for (const u of plan.units) {
    if (!GUARDED.has(u.kind) || !plan.rooms.find((r) => r.id === u.room)?.outdoor) continue;
    const g = standing(u, 0.85);
    for (const x of [g.x0, g.x1])
      for (const z of [g.z0, g.z1]) if (!blockers.some((q) => q.unit !== u.key && x > q.x0 - 0.5 && x < q.x1 + 0.5 && z > q.z0 - 0.5 && z < q.z1 + 0.5)) out.push({ x, z });
  }
  return out;
}

function risersOf(plan: RoomPlan): { x: number; z: number; y: number }[] {
  return plan.routes.flatMap((r) =>
    r.pts.slice(1).flatMap((q, i) => {
      const p = r.pts[i]!;
      return Math.hypot(p[0] - q[0], p[2] - q[2]) < 0.03 && Math.abs(p[1] - q[1]) > 0.4 ? [{ x: p[0], z: p[2], y: Math.min(p[1], q[1]) }] : [];
    }),
  );
}

export function spaceOf(plan: RoomPlan): Space {
  const walls = wallsOf(plan);
  const fences = fencesOf(plan, walls);
  const byId = new Map(plan.rooms.map((r) => [r.id, r]));
  // indoor rooms win where a yard laps over the building
  const order = [...plan.rooms].sort((a, b) => Number(a.outdoor) - Number(b.outdoor));
  const within = (r: PlanRoom, x: number, z: number) => x >= r.rect[0] && x <= r.rect[2] && z >= r.rect[1] && z <= r.rect[3];
  const up = plan.rooms.filter(isRoof);
  const down = order.filter((r) => !up.includes(r));
  const roomAt = (x: number, z: number, y = 0) => up.find((r) => y > r.floorY - 0.4 && within(r, x, z)) ?? down.find((r) => within(r, x, z)) ?? null;
  const above = new Set(up.map((r) => r.id));
  const roofs = up.map((room): Roof => {
    const [x0, z0, x1, z1] = room.rect;
    return { room, bounds: { x0: x0 + 0.3, z0: z0 + 0.3, x1: x1 - 0.3, z1: z1 - 0.3 }, blockers: plan.units.filter((u) => u.room === room.id).map((u) => footprint(u, 0.02)) };
  });
  const all = [...plan.rooms.map((r) => r.rect), plan.bounds];
  const blockers = [...wallBlockers(walls), ...fenceBlockers(fences), ...plan.units.filter((u) => !above.has(u.room)).map((u) => standing(u, 0.02))];
  const bollards = bollardsOf(plan, blockers);
  return {
    plan,
    walls,
    fences,
    bollards,
    risers: risersOf(plan),
    blockers: [...blockers, ...bollards.map(({ x, z }) => ({ x0: x - 0.08, x1: x + 0.08, z0: z - 0.08, z1: z + 0.08 }))],
    bounds: { x0: Math.min(...all.map((r) => r[0])), z0: Math.min(...all.map((r) => r[1])), x1: Math.max(...all.map((r) => r[2])), z1: Math.max(...all.map((r) => r[3])) },
    roofs,
    roomAt,
    room: (id) => (id ? (byId.get(id) ?? null) : null),
    floorAt: (x, z, y) => roomAt(x, z, y)?.floorY ?? 0,
    roofAt: (x, z, y) => {
      const r = roomAt(x, z, y);
      return r && !r.outdoor ? r.ceilingY : Infinity;
    },
    ground: 0,
  };
}

/** A feed that goes up to the roof lies in pipe all the way, above the trays. */
export const toRoof = (r: Pick<PlanRoute, 'pts'>, space: Pick<Space, 'roofs'>) => space.roofs.some((q) => r.pts.some((p) => p[1] > q.room.floorY));
/** Where a person whose feet are at height `y` can walk: over the ground, or on a strip of the roof. */
export function walkable(space: Pick<Space, 'roofs' | 'bounds' | 'blockers'>, x: number, z: number, y: number, reach = 6): { bounds: Box2; blockers: readonly Box2[] } {
  const on = space.roofs.find((r) => y > r.room.floorY - 0.4 && x > r.bounds.x0 - 0.3 && x < r.bounds.x1 + 0.3 && z > r.bounds.z0 - 0.3 && z < r.bounds.z1 + 0.3);
  if (on) return on;
  const b = space.bounds;
  return { bounds: { x0: b.x0 - reach, z0: b.z0 - reach, x1: b.x1 + reach, z1: b.z1 + reach }, blockers: space.blockers };
}
/** Does the straight line on the floor from a to b hit something? */
export function blocked(blockers: readonly Box2[], ax: number, az: number, bx: number, bz: number, pad = 0, skip?: string): boolean {
  for (const b of blockers) {
    if (skip && b.unit === skip) continue;
    if (segmentHits(b, ax, az, bx, bz, pad)) return true;
  }
  return false;
}
function segmentHits(b: Box2, ax: number, az: number, bx: number, bz: number, pad: number): boolean {
  let t0 = 0;
  let t1 = 1;
  for (const [o, d, lo, hi] of [
    [ax, bx - ax, b.x0 - pad, b.x1 + pad],
    [az, bz - az, b.z0 - pad, b.z1 + pad],
  ] as const) {
    if (Math.abs(d) < 1e-9) {
      if (o <= lo || o >= hi) return false;
      continue;
    }
    const u = (lo - o) / d;
    const v = (hi - o) / d;
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
    if (t0 >= t1) return false;
  }
  return true;
}
