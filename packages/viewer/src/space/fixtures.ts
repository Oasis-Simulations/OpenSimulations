/** Rows of LED strip lights for each indoor room, and where the sprinkler heads hang between them. */
import type { PlanRoom, RoomPlan } from '@openline3d/core';

export interface Fixture {
  room: string;
  x: number;
  y: number;
  z: number;
  len: number;
  axis: 'x' | 'z';
}
export interface Head {
  room: string;
  x: number;
  y: number;
  z: number;
}
/** height of the lens under the structure */
export const DROP = 0.55;
const LEN = 2.4;

export function fixturesOf(plan: Pick<RoomPlan, 'rooms' | 'trays'>): Fixture[] {
  const out: Fixture[] = [];
  for (const r of plan.rooms) {
    if (r.outdoor) continue;
    const [x0, z0, x1, z1] = r.rect;
    const w = x1 - x0;
    const d = z1 - z0;
    const axis = w >= d ? 'x' : 'z';
    const [L, S] = axis === 'x' ? [w, d] : [d, w];
    const rows = Math.max(1, Math.round(S / 2.7));
    const n = Math.max(1, Math.floor((L - 0.6) / (LEN + 0.7)));
    const len = Math.min(LEN, L - 0.8);
    const y = lampY(r, plan);
    for (let i = 0; i < rows; i++)
      for (let k = 0; k < n; k++) {
        const s = (S * (i + 0.5)) / rows;
        const a = (L * (k + 0.5)) / n;
        const f: Fixture = { room: r.id, x: axis === 'x' ? x0 + a : x0 + s, y, z: axis === 'x' ? z0 + s : z0 + a, len, axis };
        if (!hitsTray(f, plan)) out.push(f);
      }
  }
  return out;
}
/** Strips hang under the trays' level when there is height for it, else close to the structure. */
function lampY(r: PlanRoom, _plan: Pick<RoomPlan, 'trays'>): number {
  return Math.max(r.floorY + 2.55, r.ceilingY - DROP);
}
function hitsTray(f: Fixture, plan: Pick<RoomPlan, 'trays'>): boolean {
  const h = f.len / 2;
  const [fx, fz] = f.axis === 'x' ? [h, 0.08] : [0.08, h];
  return plan.trays.some((t) => {
    if (Math.abs(t.a[1] - f.y) > 0.24 && Math.abs(t.b[1] - f.y) > 0.24) return false;
    const w = t.width / 2 + 0.05;
    return f.x + fx > Math.min(t.a[0], t.b[0]) - w && f.x - fx < Math.max(t.a[0], t.b[0]) + w && f.z + fz > Math.min(t.a[2], t.b[2]) - w && f.z - fz < Math.max(t.a[2], t.b[2]) + w;
  });
}

export function headsOf(rooms: readonly PlanRoom[]): Head[] {
  const out: Head[] = [];
  for (const r of rooms) {
    if (r.outdoor) continue;
    const [x0, z0, x1, z1] = r.rect;
    const nx = Math.max(1, Math.round((x1 - x0) / 3.6));
    const nz = Math.max(1, Math.round((z1 - z0) / 3.6));
    for (let i = 0; i < nx; i++)
      for (let k = 0; k < nz; k++) out.push({ room: r.id, x: x0 + ((x1 - x0) * (i + 0.5)) / nx + 0.42, y: r.ceilingY - 0.16, z: z0 + ((z1 - z0) * (k + 0.5)) / nz + 0.36 });
  }
  return out;
}
