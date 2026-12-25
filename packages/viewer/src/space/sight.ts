/** What a ray meets on its way, and which rooms a walker can see. Pure. */
import type { RoomPlan, V3 } from '@openline3d/core';
import type { Wall } from './walls';

/** Distance to the first standing wall along a ray, or Infinity. `cut` holds the height each wall stands at now. */
export function wallHit(walls: readonly Wall[], cut: readonly number[], doors: readonly number[], o: V3, d: V3): number {
  let near = Infinity;
  for (const w of walls) {
    const [oc, dc, oa, da] = w.axis === 'x' ? [o[2], d[2], o[0], d[0]] : [o[0], d[0], o[2], d[2]];
    if (Math.abs(dc) < 1e-9) continue;
    const face = oc < w.c ? w.c - w.t / 2 : w.c + w.t / 2;
    const k = (face - oc) / dc;
    if (k <= 0 || k >= near) continue;
    const a = oa + da * k;
    const y = o[1] + d[1] * k;
    if (a < w.a0 || a > w.a1 || y < w.y0 || y > Math.min(w.y1, cut[w.index] ?? w.y1)) continue;
    if (w.openings.some((q) => Math.abs(a - q.at) < q.w / 2 && y < q.top && (doors[q.door] ?? 0) > 0.8)) continue;
    near = k;
  }
  return near;
}

/** The room itself and every room behind a door that stands open. Yards all see each other. */
export function roomsInSight(plan: Pick<RoomPlan, 'rooms' | 'doors'>, doors: readonly number[], from: string | null): Set<string> {
  const out = new Set<string>();
  const outdoor = (id: string | null) => id === null || !!plan.rooms.find((r) => r.id === id)?.outdoor;
  const queue: (string | null)[] = [from];
  let yards = false;
  while (queue.length) {
    const id = queue.pop()!;
    if (outdoor(id)) {
      if (yards) continue;
      yards = true;
      for (const r of plan.rooms) if (r.outdoor) out.add(r.id);
    } else {
      if (out.has(id!)) continue;
      out.add(id!);
    }
    plan.doors.forEach((d, i) => {
      if ((doors[i] ?? 0) < 0.01) return;
      const [a, b] = d.between;
      const here = (q: string | null) => (outdoor(id) ? outdoor(q) : q === id);
      if (here(a)) queue.push(b);
      else if (here(b)) queue.push(a);
    });
  }
  return out;
}
