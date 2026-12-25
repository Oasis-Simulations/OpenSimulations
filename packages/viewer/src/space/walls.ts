/**
 * Walls worked out from the rooms and doors of a plan. Pure: the shell draws them, the walker
 * bumps into them and the camera decides which of them to cut away.
 */
import type { Door, PlanRoom, RoomPlan } from '@openline3d/core';
import { WALL } from '@openline3d/layout';

/** two rooms closer than this share one wall */
const SHARE = 0.62;
/** what is left standing of a wall that is cut away */
export const LOW = 1.0;

export interface Opening {
  /** centre along the wall */
  at: number;
  w: number;
  /** top of the opening, world height */
  top: number;
  /** index in `plan.doors` */
  door: number;
}
export interface Wall {
  index: number;
  /** `x`: runs along x at z = c. `z`: runs along z at x = c. */
  axis: 'x' | 'z';
  c: number;
  a0: number;
  a1: number;
  t: number;
  y0: number;
  y1: number;
  /** rooms on the low and the high side of `c`; null is outdoors */
  neg: string | null;
  pos: string | null;
  openings: Opening[];
}
export interface WallPiece {
  wall: number;
  a0: number;
  a1: number;
  y0: number;
  y1: number;
}

interface Edge {
  c: number;
  a0: number;
  a1: number;
  room: PlanRoom;
  /** the room lies on the high side of the line */
  high: boolean;
}

export function wallsOf(plan: Pick<RoomPlan, 'rooms' | 'doors'>): Wall[] {
  const indoor = plan.rooms.filter((r) => !r.outdoor);
  const walls: Wall[] = [];
  for (const axis of ['x', 'z'] as const) {
    const edges: Edge[] = indoor.flatMap((room) => {
      const [x0, z0, x1, z1] = room.rect;
      return axis === 'x'
        ? [
            { c: z0, a0: x0, a1: x1, room, high: true },
            { c: z1, a0: x0, a1: x1, room, high: false },
          ]
        : [
            { c: x0, a0: z0, a1: z1, room, high: true },
            { c: x1, a0: z0, a1: z1, room, high: false },
          ];
    });
    edges.sort((a, b) => a.c - b.c);
    const lines: Edge[][] = [];
    for (const e of edges) {
      const last = lines[lines.length - 1];
      if (last && e.c - last[0]!.c <= SHARE) last.push(e);
      else lines.push([e]);
    }
    for (const line of lines) {
      const cuts = [...new Set(line.flatMap((e) => [e.a0, e.a1]))].sort((a, b) => a - b);
      let open: Wall | null = null;
      for (let i = 0; i + 1 < cuts.length; i++) {
        const s = cuts[i]!;
        const t = cuts[i + 1]!;
        const mid = (s + t) / 2;
        const at = line.filter((e) => e.a0 < mid && e.a1 > mid);
        const pos = at.find((e) => e.high);
        const neg = at.find((e) => !e.high);
        if (t - s < 0.02 || (!pos && !neg)) {
          open = null;
          continue;
        }
        const both = pos && neg;
        // the plan's walls stand on the edges of the rooms, half on each side; units keep off that half
        const thick = both ? Math.max(WALL, pos.c - neg.c) : WALL;
        const c = both ? (pos.c + neg.c) / 2 : pos ? pos.c : neg!.c;
        const rooms = [pos?.room, neg?.room].filter((r): r is PlanRoom => !!r);
        const y1 = Math.max(...rooms.map((r) => r.ceilingY)) + 0.3;
        const same: boolean = !!open && open.neg === (neg?.room.id ?? null) && open.pos === (pos?.room.id ?? null) && Math.abs(open.c - c) < 1e-6 && Math.abs(open.y1 - y1) < 1e-6;
        if (same) open!.a1 = t;
        else {
          open = {
            index: walls.length,
            axis,
            c,
            a0: s,
            a1: t,
            t: thick,
            y0: Math.min(0, ...rooms.map((r) => r.floorY)),
            y1,
            neg: neg?.room.id ?? null,
            pos: pos?.room.id ?? null,
            openings: [],
          };
          walls.push(open);
        }
      }
    }
  }
  plan.doors.forEach((d, i) => {
    const w = wallOfDoor(walls, d);
    if (!w) return;
    const floor = Math.max(0, ...d.between.map((id) => plan.rooms.find((r) => r.id === id)?.floorY ?? 0));
    w.openings.push({ at: d.along === 'x' ? d.at[0] : d.at[1], w: d.width, top: floor + d.height, door: i });
  });
  for (const w of walls) w.openings.sort((a, b) => a.at - b.at);
  closeCorners(walls);
  return walls;
}

/** The wall a door stands in, or undefined when the plan puts it nowhere near one. */
export function wallOfDoor(walls: readonly Wall[], d: Door): Wall | undefined {
  const [a, c] = d.along === 'x' ? d.at : [d.at[1], d.at[0]];
  let best: Wall | undefined;
  let score = Infinity;
  for (const w of walls) {
    if (w.axis !== d.along || a < w.a0 || a > w.a1) continue;
    const off = Math.abs(w.c - c);
    if (off > w.t / 2 + 0.45) continue;
    const named = [w.neg, w.pos].filter((r) => d.between.includes(r)).length;
    const s = off - named;
    if (s < score) {
      score = s;
      best = w;
    }
  }
  return best;
}

/**
 * Where walls meet, one of them runs through and the others stop at its face, so the corner is solid
 * and no two walls fill the same space. At a corner of the building the wall along x runs through.
 */
function closeCorners(walls: Wall[]) {
  const NEAR = 0.3;
  const before = walls.map((w) => ({ w, c: w.c, a0: w.a0, a1: w.a1 }));
  type Was = (typeof before)[number];
  /** walls across the line of `w` that touch it at the place `a` along it */
  const across = (w: Wall, a: number) => before.filter((q) => q.w.axis !== w.axis && Math.abs(q.c - a) < NEAR && w.c > q.a0 - NEAR && w.c < q.a1 + NEAR);
  const goesOn = (list: readonly Was[], c: number) => list.some((q) => q.a0 < c - NEAR) && list.some((q) => q.a1 > c + NEAR);
  const unbroken = (list: readonly Was[], c: number) => list.some((q) => q.a0 < c - NEAR && q.a1 > c + NEAR);
  for (const w of walls)
    for (const end of ['a0', 'a1'] as const) {
      const a = w[end];
      const s = end === 'a0' ? -1 : 1;
      const others = across(w, a);
      if (!others.length) continue;
      const t = Math.max(...others.map((q) => q.w.t)) / 2;
      const c = others[0]!.c;
      const on = before.some((q) => q.w !== w && q.w.axis === w.axis && Math.abs(q.c - w.c) < NEAR && (s > 0 ? Math.abs(q.a0 - a) : Math.abs(q.a1 - a)) < NEAR);
      if (w.axis === 'x') {
        if (goesOn(others, w.c)) w[end] = c - s * t;
        else if (!on) w[end] = c + s * t;
      } else if (unbroken(others, w.c) || !on) {
        // it ends on a wall along x, unless that one stopped at this one's face
        if (
          unbroken(others, w.c) ||
          !goesOn(
            before.filter((q) => q.w.axis === 'z' && Math.abs(q.c - w.c) < NEAR),
            a,
          )
        )
          w[end] = c - s * t;
      }
    }
}

/** Solid parts of the walls: the spans between openings, and the lintels over them. */
export function wallPieces(walls: readonly Wall[]): WallPiece[] {
  const out: WallPiece[] = [];
  for (const w of walls) {
    let from = w.a0;
    for (const o of w.openings) {
      const s = Math.max(w.a0, o.at - o.w / 2);
      const e = Math.min(w.a1, o.at + o.w / 2);
      if (s - from > 1e-3) out.push({ wall: w.index, a0: from, a1: s, y0: w.y0, y1: w.y1 });
      if (w.y1 > o.top) out.push({ wall: w.index, a0: s, a1: e, y0: o.top, y1: w.y1 });
      from = e;
    }
    if (w.a1 - from > 1e-3) out.push({ wall: w.index, a0: from, a1: w.a1, y0: w.y0, y1: w.y1 });
  }
  return out;
}

/** True when the line from the camera to what it looks at crosses this wall, seen from above. */
export function wallBetween(w: Wall, camX: number, camZ: number, atX: number, atZ: number): boolean {
  const c0 = w.axis === 'x' ? camZ : camX;
  const c1 = w.axis === 'x' ? atZ : atX;
  if ((c0 - w.c) * (c1 - w.c) >= 0) return false;
  const k = (w.c - c0) / (c1 - c0);
  const along = w.axis === 'x' ? camX + (atX - camX) * k : camZ + (atZ - camZ) * k;
  return along > w.a0 - 0.6 && along < w.a1 + 0.6;
}

/**
 * Height a wall should stand at for this camera.
 *
 * From above, a wall in front of a room drops to a low sill and the ones behind it stay, like a
 * doll's house. At eye level only a wall between the camera and its subject goes away. `now` is
 * the height it is moving to already: near the line of the wall it stays as it is, so a slow orbit
 * does not make it jump up and down.
 */
export function wallHeight(w: Wall, high: boolean, camX: number, camZ: number, atX: number, atZ: number, now: number): number {
  const cam = w.axis === 'x' ? camZ : camX;
  if (Math.abs(cam - w.c) < (high ? 0.6 : 0.05)) return now;
  if (high) {
    const far = cam < w.c ? w.pos : w.neg;
    return far !== null || wallBetween(w, camX, camZ, atX, atZ) ? w.y0 + LOW : w.y1;
  }
  return wallBetween(w, camX, camZ, atX, atZ) ? w.y0 : w.y1;
}
