import type { Condition } from './rules';
import { median, toWorld, type Item } from './items';

export interface Spot {
  item: Item;
  /** middle of the footprint, from the north-west corner of the room (x east, z south) */
  x: number;
  z: number;
  /** quarter turns about +y; 0 faces south */
  quarter: number;
  front: Condition;
  /** set when the unit has working space behind it */
  rear?: Condition;
}
/** A straight overhead pathway in the room: `x` runs along x at z = c, from a to b. */
export interface Line {
  o: 'x' | 'z';
  c: number;
  a: number;
  b: number;
  /** units that drop from this line */
  for?: Item[];
}
export interface Laid {
  spots: Spot[];
  lines: Line[];
  /** where doors in the north and south walls are wanted, nearest to the source first */
  doorsAt: number[];
}
/** One way to arrange a room, with the smallest size it needs. */
export interface Shape {
  w: number;
  d: number;
  lay(w: number, d: number, mirror: boolean): Laid;
}

/** Where a pathway over these units runs: along the middle one of their top ports. */
export const portLine = (spots: Spot[], axis: 0 | 2) =>
  median(
    spots.flatMap((s) => s.item.res.ports.filter((p) => p.entry === 'top').map((p) => toWorld(p.at, s.x, s.z, s.quarter)[axis])).concat(spots.map((s) => (axis === 0 ? s.x : s.z))),
  );

export function mirrored(l: Laid, w: number): Laid {
  return {
    spots: l.spots.map((s) => ({ ...s, x: w - s.x, quarter: s.quarter % 2 ? (s.quarter + 2) % 4 : s.quarter })),
    lines: l.lines.map((n) => (n.o === 'z' ? { ...n, c: w - n.c } : { ...n, a: w - n.b, b: w - n.a })),
    doorsAt: l.doorsAt.map((x) => w - x),
  };
}

/** Keep the shapes that are not both wider and deeper than another one. */
export function pareto(shapes: Shape[]): Shape[] {
  const s = [...shapes].sort((a, b) => a.w - b.w || a.d - b.d);
  const out: Shape[] = [];
  for (const x of s) if (!out.length || x.d < out[out.length - 1]!.d - 1e-6) out.push(x);
  return out;
}
