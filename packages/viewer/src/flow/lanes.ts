/** Conductors that share a tray lie side by side in it. Pure. */
import type { PlanRoute, V3 } from '@openline3d/core';

interface Run {
  axis: 'x' | 'z';
  c: number;
  y: number;
  lo: number;
  hi: number;
}
const EPS = 0.03;

function runs(pts: readonly V3[]): Run[] {
  const out: Run[] = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    if (Math.abs(a[1] - b[1]) > EPS) continue;
    const dx = Math.abs(a[0] - b[0]);
    const dz = Math.abs(a[2] - b[2]);
    if (dx > EPS && dz <= EPS) out.push({ axis: 'x', c: a[2], y: a[1], lo: Math.min(a[0], b[0]), hi: Math.max(a[0], b[0]) });
    else if (dz > EPS && dx <= EPS) out.push({ axis: 'z', c: a[0], y: a[1], lo: Math.min(a[2], b[2]), hi: Math.max(a[2], b[2]) });
  }
  return out;
}
const clash = (p: Run, q: Run, gap: number) => p.axis === q.axis && Math.abs(p.c - q.c) < gap && Math.abs(p.y - q.y) < 0.08 && Math.min(p.hi, q.hi) - Math.max(p.lo, q.lo) > 0.05;

/** Lane of every route: 0 is the middle, then one step to each side. */
export function lanesOf(routes: readonly PlanRoute[], gap = 0.05): number[] {
  const all = routes.map((r) => runs(r.pts));
  const lane: number[] = [];
  all.forEach((mine, i) => {
    const taken = new Set<number>();
    for (let k = 0; k < i; k++) if (mine.some((p) => all[k]!.some((q) => clash(p, q, gap)))) taken.add(lane[k]!);
    let n = 0;
    while (taken.has(n)) n++;
    lane.push(n);
  });
  return lane.map((n) => (n % 2 ? (n + 1) / 2 : -n / 2));
}

/**
 * Shift a route sideways into its lane. A leg along x moves in z and the other way round, whatever
 * the direction of the route, so two routes in one tray never swap sides. The last step to a unit
 * jogs back onto the port.
 */
export function inLane(pts: readonly V3[], shift: number): V3[] {
  if (Math.abs(shift) < 1e-6 || pts.length < 2) return pts.map((p) => [...p] as V3);
  const kind = (i: number): 'x' | 'z' | 'v' | null => {
    const a = pts[i];
    const b = pts[i + 1];
    if (!a || !b) return null;
    const d = [Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2])] as const;
    return d[1] > d[0] && d[1] > d[2] ? 'v' : d[0] >= d[2] ? 'x' : 'z';
  };
  const out: V3[] = [];
  pts.forEach((p, i) => {
    const before = kind(i - 1);
    const after = kind(i);
    const flat = [before, after].filter((k) => k === 'x' || k === 'z');
    if (!flat.length) {
      out.push([...p] as V3);
      return;
    }
    const q: V3 = [p[0] + (flat.includes('z') ? shift : 0), p[1], p[2] + (flat.includes('x') ? shift : 0)];
    if (before === null || before === 'v') out.push([...p] as V3, q);
    else if (after === null || after === 'v') out.push(q, [...p] as V3);
    else out.push(q);
  });
  return out;
}
