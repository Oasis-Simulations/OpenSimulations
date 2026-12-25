/**
 * What carries what. A cable that leaves its tray for a unit belongs to that unit, and so does the
 * conduit around it: when the unit is not drawn, they would hang in the air. The tray and what lies
 * on it stay. Pure.
 */
import type { PlacedUnit, PlanRoute, RoomPlan, V3 } from '@openline3d/core';
import { toWorld, type Space } from './space';

/** Keys of the units without which a part is not drawn: none, one, or the two ends of a run without a tray. */
export type Of = readonly [string | null, string | null];
export const NOBODY: Of = [null, null];

/** Conductors lie in lanes and turn in curves: this close to the tray is on it. */
const NEAR = { side: 0.12, up: 0.2 };
const within = (v: number, a: number, b: number, more: number) => v > Math.min(a, b) - more && v < Math.max(a, b) + more;
export function onTray(p: V3, trays: RoomPlan['trays']): boolean {
  return trays.some(({ a, b, width }) => {
    const alongX = Math.abs(a[0] - b[0]) >= Math.abs(a[2] - b[2]);
    const [x, z] = alongX ? [0.02, width / 2 + NEAR.side] : [width / 2 + NEAR.side, 0.02];
    return within(p[0], a[0], b[0], x) && within(p[2], a[2], b[2], z) && within(p[1], a[1], b[1], NEAR.up);
  });
}

/** From the middle of a side rail to its face, in metres. */
export const RAIL_HALF = 0.012;
/**
 * How far a mark on a cable may stand out from it towards the viewer. In a narrow tray the usual step would
 * end inside the side rail: the line then shows through the rail on one leg, is gone on the next, and
 * reads as a cable that was cut off. It stays inside of the rail, and still clear of the jacket.
 */
export function liftIn(p: V3, trays: RoomPlan['trays'], want: number, jacket: number): number {
  let room = want;
  for (const t of trays) {
    if (!onTray(p, [t])) continue;
    const alongX = Math.abs(t.a[0] - t.b[0]) >= Math.abs(t.a[2] - t.b[2]);
    room = Math.min(room, t.width / 2 - RAIL_HALF - 0.008 - Math.abs(alongX ? p[2] - t.a[2] : p[0] - t.a[0]));
  }
  return Math.max(room, jacket + 0.004);
}

/** How a drawn piece of a route is held: in trays between its drops, by one of its units, by both, or by the ground. */
export type Belongs = 'tray' | 'from' | 'to' | 'both' | 'ground';
export interface Run {
  pts: V3[];
  of: Of;
}
const between = (a: V3, b: V3, k: number): V3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const steep = (a: V3, b: V3) => Math.abs(a[1] - b[1]) > 0.7 * Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** The line with a point more wherever it leaves a tray in the middle of a straight piece. */
function atEdges(pts: readonly V3[], trays: RoomPlan['trays']): V3[] {
  const out: V3[] = pts.length ? [pts[0]!] : [];
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1]!, pts[i]!];
    const from = onTray(a, trays);
    if (!steep(a, b) && from !== onTray(b, trays)) {
      let [lo, hi] = [0, 1];
      for (let k = 0; k < 8; k++) {
        const m = (lo + hi) / 2;
        if (onTray(between(a, b, m), trays) === from) lo = m;
        else hi = m;
      }
      if (lo > 0.05 && lo < 0.95) out.push(between(a, b, lo));
    }
    out.push(b);
  }
  return out;
}
/**
 * Cuts the drawn line of a route into the part that belongs to the unit it starts at, the part that the
 * trays carry, and the part that belongs to the unit it ends at. A busway or a pipe that no tray carries
 * hangs between its two units and needs both.
 */
export function runsOf(pts: readonly V3[], by: Belongs, ends: Of, trays: RoomPlan['trays']): Run[] {
  const whole = (of: Of): Run[] => [{ pts: [...pts], of }];
  if (by !== 'tray') return whole(by === 'both' ? ends : by === 'ground' ? NOBODY : [ends[by === 'from' ? 0 : 1], null]);
  const line = atEdges(pts, trays);
  const mid = (i: number): V3 => between(line[i]!, line[i + 1]!, 0.5);
  const on = line.slice(1).map((_, i) => !steep(line[i]!, line[i + 1]!) && onTray(mid(i), trays));
  const [first, last] = [on.indexOf(true), on.lastIndexOf(true)];
  if (first < 0) return whole(ends);
  return [
    { pts: line.slice(0, first + 1), of: [ends[0], null] as Of },
    { pts: line.slice(first, last + 2), of: NOBODY },
    { pts: line.slice(last + 1), of: [ends[1], null] as Of },
  ].filter((r) => r.pts.length > 1);
}

export interface Drop {
  x: number;
  z: number;
  lo: number;
  hi: number;
  of: Of;
}
/** The upright pieces of tray routes. Cables that share one get it once, and it belongs to the unit under it. */
export function dropsOf(routes: readonly Pick<PlanRoute, 'edge' | 'pts'>[], ends: (edge: string) => Of, trays: RoomPlan['trays']): Drop[] {
  const out = new Map<string, Drop>();
  for (const r of routes)
    for (const { pts, of } of runsOf(r.pts, 'tray', ends(r.edge), trays))
      for (let i = 1; i < pts.length; i++) {
        const [p, q] = [pts[i - 1]!, pts[i]!];
        const [lo, hi] = [Math.min(p[1], q[1]), Math.max(p[1], q[1])];
        if (Math.abs(p[0] - q[0]) > 0.03 || Math.abs(p[2] - q[2]) > 0.03 || hi - lo < 0.2) continue;
        const key = `${p[0].toFixed(2)},${p[2].toFixed(2)},${lo.toFixed(1)}`;
        if (!out.has(key)) out.set(key, { x: p[0], z: p[2], lo, hi, of });
      }
  return [...out.values()];
}

/** The two units a route joins. */
export function endsOf(plan: Pick<RoomPlan, 'units'>, edges: ReadonlyMap<string, { from: string; to: string }>): (edge: string) => Of {
  const host = new Map(plan.units.flatMap((u) => u.ids.map((id) => [id, u.key] as const)));
  return (edge) => {
    const e = edges.get(edge);
    return e ? [host.get(e.from) ?? null, host.get(e.to) ?? null] : NOBODY;
  };
}

/** Is this point, which the camera looks at, on the roof or on something that stands there? */
export function onRoof(p: { x: number; y: number; z: number }, roofs: Space['roofs']): boolean {
  const E = 0.5;
  return roofs.some(({ room: { rect, floorY } }) => p.y > floorY - 0.2 && p.x > rect[0] - E && p.x < rect[2] + E && p.z > rect[1] - E && p.z < rect[3] + E);
}
/** The outer wall that a strip of roof rests on, or -1. */
export function wallUnder(roof: Space['roofs'][number], walls: Space['walls']): number {
  const [x0, z0, x1] = roof.room.rect;
  return walls.find((w) => w.axis === 'x' && Math.abs(w.c - z0) < 0.3 && w.a0 < (x0 + x1) / 2 && w.a1 > (x0 + x1) / 2)?.index ?? -1;
}

export interface Hung {
  unit: PlacedUnit;
  /** the wall it hangs on */
  wall: number;
  /** its box, from the middle of its back: width, lowest and highest point */
  back: readonly [x: number, z: number];
  width: number;
  lo: number;
  hi: number;
}
/** Units that hang on a wall of the building, clear of the floor. */
export function hungOn({ plan, walls }: Pick<Space, 'plan' | 'walls'>): Hung[] {
  const outside = new Set(plan.rooms.filter((r) => r.outdoor).map((r) => r.id));
  return plan.units.flatMap((unit): Hung[] => {
    const body = unit.parts.find((p) => p.part === 'body');
    if (unit.siting !== 'wall' || !body || outside.has(unit.room)) return [];
    const [x, y, z] = toWorld(unit, [body.center[0], body.center[1], body.center[2] - body.size[2] / 2]);
    const lo = y - body.size[1] / 2;
    if (lo < 0.2) return [];
    const wall = walls.find((w) => {
      const [a, c] = w.axis === 'x' ? [x, z] : [z, x];
      return a > w.a0 && a < w.a1 && Math.abs(c - w.c) < w.t / 2 + 0.12;
    });
    return wall ? [{ unit, wall: wall.index, back: [x, z], width: body.size[0], lo, hi: y + body.size[1] / 2 }] : [];
  });
}
