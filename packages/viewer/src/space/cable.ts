/** Where a connection runs, for its tag and for the camera that shows its way. Pure. */
import type { RoomPlan, V3 } from '@openline3d/core';

export interface Cable {
  /** its corners, with the buried part lifted to the ground that is painted over it */
  pts: V3[];
  /** half way along */
  mid: V3;
}
/** Null for a connection that runs inside a lineup, or that the plan does not know. */
export function cableOf(plan: Pick<RoomPlan, 'routes'>, edge: string): Cable | null {
  const r = plan.routes.find((q) => q.edge === edge && q.kind !== 'internal' && q.pts.length > 1);
  if (!r) return null;
  const pts = r.pts.map(([x, y, z]): V3 => [x, Math.max(0.05, y), z]);
  const step = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i]![0], p[1] - pts[i]![1], p[2] - pts[i]![2]));
  let left = step.reduce((a, b) => a + b, 0) / 2;
  for (let i = 0; i < step.length; i++) {
    if (left > step[i]!) {
      left -= step[i]!;
      continue;
    }
    const k = step[i]! ? left / step[i]! : 0;
    const [a, b] = [pts[i]!, pts[i + 1]!];
    return { pts, mid: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k] };
  }
  return { pts, mid: pts[0]! };
}
