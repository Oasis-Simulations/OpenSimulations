/** Where a visitor starts: on the floor of the main room, with the main lineup in view. */
import type { PlacedUnit, RoomPlan, V3 } from '@openline3d/core';
import { ROOF, type Building, type Site } from './building';
import { footprint, isLarge } from './doors';
import { HALF_WALL, r3 } from './rules';

export const EYE = 1.65;
/** Half of the angle a visitor sees across, and how finely it is looked at. */
const VIEW = 0.5;
const RAYS = 13;

export function placeStart(b: Building, units: PlacedUnit[], doors: RoomPlan['doors']): RoomPlan['start'] {
  const amps = new Map(b.sites.flatMap((s) => s.draft.items.map((it) => [it.key, it] as const)));
  const rank = (s: Site) => {
    const jobs = ['elec', 'mv', 'ups', 'hall', 'mech', 'battery', 'general', 'utility', 'generator', 'parking', 'roof'];
    return jobs.indexOf(s.draft.job) * 10 - (isLarge(s) ? 5 : 0) + s.draft.order / 1000;
  };
  const site = [...b.sites].sort((p, q) => rank(p) - rank(q))[0]!;
  const inRoom = units.filter((u) => u.room === site.draft.id);
  const main = [...inRoom].sort(
    (p, q) =>
      Number(q.siting !== 'wall') - Number(p.siting !== 'wall') ||
      amps.get(q.key)!.amps - amps.get(p.key)!.amps ||
      q.size[0] * q.size[1] - p.size[0] * p.size[1] ||
      (p.key < q.key ? -1 : 1),
  )[0]!;
  const n: [number, number] = [Math.sin(main.rotY), Math.cos(main.rotY)];
  const at: V3 = [main.pos[0] + (n[0] * main.size[2]) / 2, Math.min(1.35, main.size[1] * 0.6), main.pos[2] + (n[1] * main.size[2]) / 2];
  const roof = new Set(b.sites.filter((s) => s.band === ROOF).map((s) => s.draft.id));
  const boxes = units.filter((u) => !roof.has(u.room)).map(footprint);
  const free = (x: number, z: number, r: number) => !boxes.some((q) => x > q[0] - r && x < q[2] + r && z > q[1] - r && z < q[3] + r);
  const clearLine = (x: number, z: number, tx: number, tz: number) => {
    for (let i = 0; i < 40; i++) if (!free(x + ((tx - x) * i) / 40, z + ((tz - z) * i) / 40, 0)) return false;
    return true;
  };
  /** what is tall enough to stand in the way of the picture */
  const tall = inRoom.filter((u) => u !== main && u.size[1] > 1.2).map(footprint);
  /** how much of the view towards the main unit is taken up by something nearer than it */
  const covered = (x: number, z: number, dist: number) => {
    const mid = Math.atan2(at[2] - z, at[0] - x);
    let n = 0;
    for (let i = 0; i < RAYS; i++) {
      const a = mid + VIEW * ((2 * i) / (RAYS - 1) - 1);
      const near = Math.min(Infinity, ...tall.map((q) => enter(q, x, z, Math.cos(a), Math.sin(a))));
      if (near < dist * 0.8) n += near < 1.5 ? 1.6 : 1;
    }
    return n / RAYS;
  };
  const [x0, z0, x1, z1] = site.rect;
  const m = HALF_WALL + 0.45;
  const want = Math.max(3.6, main.size[0] * 1.1 + 1.5);
  let win: { p: [number, number]; score: number } | null = null;
  for (let x = x0 + m; x <= x1 - m + 1e-6; x += 0.2)
    for (let z = z0 + m; z <= z1 - m + 1e-6; z += 0.2) {
      if (!free(x, z, 0.4)) continue;
      const dx = x - at[0];
      const dz = z - at[2];
      const dist = Math.hypot(dx, dz);
      const front = dx * n[0] + dz * n[1];
      if (front < 0.6 || dist < 1.2) continue;
      if (!clearLine(x, z, at[0] + n[0] * 0.05, at[2] + n[1] * 0.05)) continue;
      const angle = Math.acos(Math.min(1, front / dist));
      // how much of the room lies ahead
      const ahead = inRoom.filter((u) => u !== main && (u.pos[0] - x) * -dx + (u.pos[2] - z) * -dz > 0.75 * dist * Math.hypot(u.pos[0] - x, u.pos[2] - z)).length;
      const door = Math.min(9, ...doors.filter((d) => d.between.includes(site.draft.id)).map((d) => Math.hypot(d.at[0] - x, d.at[1] - z)));
      let score = Math.abs(dist - want) + Math.max(0, Math.abs(angle - 0.75) - 0.2) * 2.5 + 0.12 * door - 1.6 * (ahead / Math.max(1, inRoom.length - 1));
      if (win && score >= win.score) continue;
      score += 4 * covered(x, z, dist);
      if (!win || score < win.score - 1e-9) win = { p: [x, z], score };
    }
  if (!win) {
    // nothing faces the main unit from the right distance: any free floor in the room
    for (let x = x0 + m; x <= x1 - m + 1e-6 && !win; x += 0.1) for (let z = z1 - m; z >= z0 + m - 1e-6 && !win; z -= 0.1) if (free(x, z, 0.32)) win = { p: [x, z], score: 0 };
  }
  const p = win?.p ?? [(x0 + x1) / 2, (z0 + z1) / 2];
  return { eye: [r3(p[0]), EYE, r3(p[1])], at: [r3(at[0]), r3(at[1]), r3(at[2])] };
}

/** Distance along a level ray to a rectangle, or Infinity when it misses. */
function enter(q: [number, number, number, number], x: number, z: number, dx: number, dz: number): number {
  let lo = 0;
  let hi = Infinity;
  for (const [p, d, a, b] of [
    [x, dx, q[0], q[2]],
    [z, dz, q[1], q[3]],
  ] as const) {
    if (Math.abs(d) < 1e-9) {
      if (p < a || p > b) return Infinity;
      continue;
    }
    lo = Math.max(lo, Math.min((a - p) / d, (b - p) / d));
    hi = Math.min(hi, Math.max((a - p) / d, (b - p) / d));
  }
  return lo <= hi ? lo : Infinity;
}
