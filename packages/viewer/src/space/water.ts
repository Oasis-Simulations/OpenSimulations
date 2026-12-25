/**
 * The water pipes between a machine and the wall. The drawing says nothing about them, so the room
 * takes the shortest free way: up or straight out of the unit, one turn, and through the nearest
 * wall. An end without a free way gets a blind flange. Pure.
 */
import type { Model, PlacedUnit, V3 } from '@openline3d/core';
import { openEnds, type OpenEnd } from '@openline3d/equipment/shared/openEnds';
import { footprint, toWorld, type Box2, type Space } from './space';

export interface WaterPipe {
  unit: string;
  /** from the flange of the unit to the middle of the wall; the flange alone when nothing is free */
  pts: V3[];
  r: number;
  skin: OpenEnd['skin'];
  /** index of the wall it goes through */
  wall: number | null;
}
/** Thickness of what lies round the pipe. */
export const COVER: Readonly<Record<OpenEnd['skin'], number>> = { bare: 0, foam: 0.019, jacket: 0.027 };
/** the longest run that still reads as part of this machine */
const REACH = 6;
const SIDES: readonly (readonly [number, number])[] = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
];
/** Long radius elbow: one and a half times the pipe. */
export const bendOf = (r: number) => r * 3;

interface Box {
  key: string;
  lo: V3;
  hi: V3;
}
const price = (w: { far: number; pts: V3[] }) => w.far + (w.pts.length === 2 ? 2 : 0);
const meets = (a: V3, b: V3, r: number, o: Box) => [0, 1, 2].every((i) => Math.min(a[i]!, b[i]!) - r < o.hi[i]! && Math.max(a[i]!, b[i]!) + r > o.lo[i]!);

/** Pipes that a person walks round and not under. */
export function inTheWay(pipes: readonly WaterPipe[]): Box2[] {
  return pipes.flatMap((p) =>
    p.pts.slice(1).flatMap((b, i) => {
      const a = p.pts[i]!;
      const r = p.r + COVER[p.skin];
      if (Math.min(a[1], b[1]) > 1.9 || Math.abs(a[1] - b[1]) > 0.1) return [];
      return [{ x0: Math.min(a[0], b[0]) - r, z0: Math.min(a[2], b[2]) - r, x1: Math.max(a[0], b[0]) + r, z1: Math.max(a[2], b[2]) + r, unit: p.unit }];
    }),
  );
}

export function waterPipes(space: Space, model: Model): WaterPipe[] {
  const { plan } = space;
  const boxes: Box[] = plan.units.map((u) => {
    const f = footprint(u);
    return { key: u.key, lo: [f.x0, u.pos[1], f.z0], hi: [f.x1, u.pos[1] + u.size[1], f.z1] };
  });
  // conduit, tray and busway on their way
  for (const q of plan.routes)
    for (let i = 1; i < q.pts.length; i++) {
      const [a, b] = [q.pts[i - 1]!, q.pts[i]!];
      boxes.push({ key: '', lo: [0, 1, 2].map((k) => Math.min(a[k]!, b[k]!) - 0.07) as V3, hi: [0, 1, 2].map((k) => Math.max(a[k]!, b[k]!) + 0.07) as V3 });
    }
  const out: WaterPipe[] = [];
  for (const u of plan.units) out.push(...ofUnit(u));
  return out;

  function ofUnit(u: PlacedUnit): WaterPipe[] {
    const mine: WaterPipe[] = [];
    for (const e of openEnds(model, u)) {
      const from = toWorld(u, e.at);
      const tip = toWorld(u, [e.at[0] + e.dir[0], e.at[1] + e.dir[1], e.at[2] + e.dir[2]]);
      const d: V3 = [tip[0] - from[0], tip[1] - from[1], tip[2] - from[2]];
      const over = e.r + COVER[e.skin];
      const step = bendOf(over) + 0.08;
      const turn: V3 = [from[0] + d[0] * step, from[1] + d[1] * step, from[2] + d[2] * step];
      const ways = SIDES.flatMap(([x, z]) => {
        // not back into the unit
        if (x * d[0] + z * d[2] < -0.5) return [];
        const hit = wallAt(turn, x, z);
        return hit ? [{ ...hit, pts: Math.abs(x * d[0] + z * d[2]) > 0.5 ? [from, hit.end] : [from, turn, hit.end] }] : [];
      })
        .filter((w) => w.far < REACH && w.far > (w.pts.length > 2 ? bendOf(over) : 0.05) && free(w.pts, over + 0.02, u.key))
        // low and straight ahead it would lie across the way round the unit
        .sort((a, b) => price(a) - price(b));
      const way = ways[0];
      mine.push({ unit: u.key, r: e.r, skin: e.skin, pts: way?.pts ?? [from], wall: way?.wall ?? null });
      if (way) for (let i = 1; i < way.pts.length; i++) boxes.push(boxOf(u.key, way.pts[i - 1]!, way.pts[i]!, over));
    }
    return mine;
  }
  function boxOf(key: string, a: V3, b: V3, r: number): Box {
    return { key: `pipe ${key}`, lo: [0, 1, 2].map((k) => Math.min(a[k]!, b[k]!) - r) as V3, hi: [0, 1, 2].map((k) => Math.max(a[k]!, b[k]!) + r) as V3 };
  }
  function free(pts: readonly V3[], r: number, key: string): boolean {
    return pts.slice(1).every((b, i) => !boxes.some((o) => o.key !== key && meets(pts[i]!, b, r, o)));
  }
  /** The first wall in a direction, unless the pipe would go through a door or over the wall. */
  function wallAt(p: V3, x: number, z: number): { wall: number; far: number; end: V3 } | null {
    let best: { wall: number; far: number; end: V3 } | null = null;
    let open = false;
    for (const w of space.walls) {
      const [along, off, dir] = w.axis === 'x' ? [p[0], w.c - p[2], z] : [p[2], w.c - p[0], x];
      if (!dir || off * dir <= 0 || along < w.a0 + 0.2 || along > w.a1 - 0.2) continue;
      const far = Math.abs(off) - w.t / 2;
      if (best && far >= best.far) continue;
      open = p[1] > w.y1 - 0.2 || w.openings.some((o) => Math.abs(o.at - along) < o.w / 2 + 0.3 && p[1] < o.top + 0.3);
      best = { wall: w.index, far, end: w.axis === 'x' ? [p[0], p[1], w.c] : [w.c, p[1], p[2]] };
    }
    return open ? null : best;
  }
}
