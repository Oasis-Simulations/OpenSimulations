import type { Door, PlanRoom, RoomPlan } from '@openline3d/core';

/** Walls stand on the edges of the rooms, half on each side. */
export const WALL = 0.2;
/** Room edges closer than this share a wall. */
const SHARE = 0.3;

export interface PlanWall {
  /** the wall runs along x at z = c, or along z at x = c */
  along: 'x' | 'z';
  c: number;
  a0: number;
  a1: number;
  y0: number;
  y1: number;
  rooms: string[];
  doors: Door[];
}

/** One wall between two rooms, and one on each outer edge of the indoor rooms. */
export function planWalls(plan: Pick<RoomPlan, 'rooms' | 'doors'>): PlanWall[] {
  const indoor = plan.rooms.filter((r) => !r.outdoor && r.ceilingY > r.floorY);
  const out: PlanWall[] = [];
  for (const along of ['x', 'z'] as const) {
    const edges = indoor.flatMap((room) => {
      const [x0, z0, x1, z1] = room.rect;
      return along === 'x' ? [z0, z1].map((c) => ({ c, a0: x0, a1: x1, room })) : [x0, x1].map((c) => ({ c, a0: z0, a1: z1, room }));
    });
    edges.sort((a, b) => a.c - b.c || a.a0 - b.a0);
    const lines: (typeof edges)[] = [];
    for (const e of edges) {
      const l = lines[lines.length - 1];
      if (l && e.c - l[0]!.c <= SHARE) l.push(e);
      else lines.push([e]);
    }
    for (const line of lines) {
      const cuts = [...new Set(line.flatMap((e) => [e.a0, e.a1]))].sort((a, b) => a - b);
      let last: PlanWall | null = null;
      for (let i = 0; i + 1 < cuts.length; i++) {
        const [a0, a1] = [cuts[i]!, cuts[i + 1]!];
        const at = line.filter((e) => e.a0 < (a0 + a1) / 2 && e.a1 > (a0 + a1) / 2);
        if (a1 - a0 < 0.01 || !at.length) {
          if (!at.length) last = null;
          continue;
        }
        const rooms = [...new Set(at.map((e) => e.room.id))].sort();
        const c = at.reduce((s, e) => s + e.c, 0) / at.length;
        const [y0, y1] = heights(at.map((e) => e.room));
        if (last && last.rooms.join() === rooms.join() && Math.abs(last.c - c) < 1e-6) last.a1 = a1;
        else out.push((last = { along, c, a0, a1, y0, y1, rooms, doors: [] }));
      }
    }
  }
  for (const d of plan.doors) {
    const [a, c] = d.along === 'x' ? d.at : [d.at[1], d.at[0]];
    const w = out
      .filter((k) => k.along === d.along && a - d.width / 2 >= k.a0 - 0.01 && a + d.width / 2 <= k.a1 + 0.01 && Math.abs(k.c - c) < 0.5)
      .sort((p, q) => Math.abs(p.c - c) - Math.abs(q.c - c))[0];
    w?.doors.push(d);
  }
  // walls along x run through the corners, and walls along z stop at their faces
  const crossing = out.filter((w) => w.along === 'x').map((w) => ({ ...w }));
  /** the end of a wall that goes on where this one starts: there is no corner to fill */
  const before = (w: PlanWall) => crossing.find((k) => Math.abs(k.a1 - w.a0) < 0.011 && Math.abs(k.c - w.c) < WALL)?.a1;
  const goesOn = (w: PlanWall) => crossing.some((k) => Math.abs(k.a0 - w.a1) < 0.011 && Math.abs(k.c - w.c) < WALL);
  for (const w of out) {
    if (w.along === 'x') {
      w.a0 = before(w) ?? w.a0 - WALL / 2;
      if (!goesOn(w)) w.a1 += WALL / 2;
    } else {
      const meets = (a: number) => crossing.some((k) => Math.abs(k.c - a) < SHARE && k.a0 <= w.c + WALL && k.a1 >= w.c - WALL);
      if (meets(w.a0)) w.a0 += WALL / 2;
      if (meets(w.a1)) w.a1 -= WALL / 2;
    }
  }
  return out;
}

function heights(rooms: PlanRoom[]): [number, number] {
  return [Math.min(...rooms.map((r) => r.floorY)), Math.max(...rooms.map((r) => r.ceilingY))];
}
