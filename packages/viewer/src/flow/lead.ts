/**
 * Many cables share a tray, and from a distance their lines run together into one thick band.
 * There one line per state speaks for all that lie side by side. Which one depends on the state of
 * the plant, so the neighbours are worked out once and the choice is made again on every change.
 * Pure.
 */
import type { V3 } from '@openline3d/core';

export interface Spot {
  p: V3;
  t: V3;
  edge: number;
}
/** cables this close side by side are one bundle, in metres */
const BUNDLE = 0.5;
/** Neighbours that are enough. In a tray with hundreds of cables a few lines more change nothing in the picture, and looking at every pair takes half a minute. */
const ENOUGH = 48;

/** For each spot the other edges that pass beside it, running the same way or against it. */
export function besides(spots: readonly Spot[]): number[][] {
  const cell = BUNDLE;
  const key = (x: number, y: number, z: number) => `${x},${y},${z}`;
  const grid = new Map<string, Spot[]>();
  const at = (v: number) => Math.floor(v / cell);
  for (const s of spots) {
    const k = key(at(s.p[0]), at(s.p[1]), at(s.p[2]));
    const l = grid.get(k);
    if (l) l.push(s);
    else grid.set(k, [s]);
  }
  return spots.map((s) => {
    const out = new Set<number>();
    const [cx, cy, cz] = [at(s.p[0]), at(s.p[1]), at(s.p[2])];
    // the lowest edges come first in every cell, so spots of one tray keep mostly the same neighbours
    search: for (let x = cx - 1; x <= cx + 1; x++)
      for (let y = cy - 1; y <= cy + 1; y++)
        for (let z = cz - 1; z <= cz + 1; z++)
          for (const q of grid.get(key(x, y, z)) ?? []) {
            if (q.edge === s.edge || out.has(q.edge)) continue;
            const d: V3 = [q.p[0] - s.p[0], q.p[1] - s.p[1], q.p[2] - s.p[2]];
            if (Math.abs(q.t[0] * s.t[0] + q.t[1] * s.t[1] + q.t[2] * s.t[2]) > 0.92 && Math.hypot(...d) < BUNDLE && out.add(q.edge).size >= ENOUGH) break search;
          }
    return [...out];
  });
}

export interface Rank {
  /** edges with the same key look the same, so one can stand for another */
  key: string;
  /** the higher one speaks for the others */
  rank: number;
}
/** 1 where this edge draws its line at any distance, 0 where a neighbour does it. */
export function leads(spots: readonly Spot[], beside: readonly (readonly number[])[], ranks: readonly Rank[]): number[] {
  return spots.map((s, i) => {
    const me = ranks[s.edge]!;
    return beside[i]!.some((e) => {
      const o = ranks[e]!;
      return o.key === me.key && (o.rank > me.rank || (o.rank === me.rank && e < s.edge));
    })
      ? 0
      : 1;
  });
}
