/** Doors: a way out for every room, a second one where the gear asks for it, and gates in the yards. */
import type { Door, PlacedUnit } from '@openline3d/core';
import { ROOF, YARD, type Building, type Site } from './building';
import type { Item } from './items';
import type { PlanNote } from './notes';
import { DOOR, HALF_WALL, LARGE_AMPS, LARGE_WIDTH, r3, WAY } from './rules';

type Rect = [number, number, number, number];
/** IBC 1006.2.2.2 asks for two ways out of refrigeration machinery rooms above this area. */
const TWO_EXITS_AREA = 93;
/** Clear floor on each side of a door, the least that is ever accepted. */
const LANDING = 1;

export const footprint = (u: Pick<PlacedUnit, 'pos' | 'size' | 'rotY'>): Rect => {
  const turned = Math.abs(Math.sin(u.rotY)) > 0.5;
  const w = turned ? u.size[2] : u.size[0];
  const d = turned ? u.size[0] : u.size[2];
  return [u.pos[0] - w / 2, u.pos[2] - d / 2, u.pos[0] + w / 2, u.pos[2] + d / 2];
};
export const overlaps = (a: Rect, b: Rect, by = 0) => a[0] < b[2] - by && b[0] < a[2] - by && a[1] < b[3] - by && b[1] < a[3] - by;
/** The smallest rectangle around all of them. */
export const extent = (rs: Rect[]): Rect => [
  Math.min(...rs.map((r) => r[0])),
  Math.min(...rs.map((r) => r[1])),
  Math.max(...rs.map((r) => r[2])),
  Math.max(...rs.map((r) => r[3])),
];

/** Has an enclosure wide enough and a rating high enough for an entrance at each end. */
export const wideGear = (it: Item) => it.live && it.w > LARGE_WIDTH && (it.amps >= LARGE_AMPS || it.volts > 1000);
export const isLarge = (s: Site) => s.draft.items.some(wideGear);
/** Floor gear that does not go through a single door. The end of its room is as wide as a double door then. */
export const wantsDouble = (items: readonly Item[]) => items.some((it) => !it.wall && Math.min(it.w, it.d) > 1.1);

export function placeDoors(b: Building, units: PlacedUnit[], doorsAt: Map<string, number[]>, notes: PlanNote[]): Door[] {
  const doors: Door[] = [];
  const roof = new Set(b.sites.filter((s) => s.band === ROOF).map((s) => s.draft.id));
  const boxes = units.filter((u) => !roof.has(u.room)).map(footprint);
  const yards = b.sites.filter((s) => s.band === YARD);
  const inside = b.sites.filter((s) => s.band >= 0);

  /** Put a door in the wall at `at`, as near as possible to `want`, with the floor free for `deep` metres before and behind it. */
  const put = (
    along: 'x' | 'z',
    at: number,
    from: number,
    to: number,
    want: number,
    sizes: readonly number[],
    sides: (lo: number, hi: number) => [string | null, string | null] | null,
    exit: boolean,
    deep: number,
    height: number = DOOR.height,
  ): boolean => {
    for (const width of sizes) {
      const half = width / 2;
      const lo = from + HALF_WALL + 0.12 + half;
      const hi = to - HALF_WALL - 0.12 - half;
      if (hi < lo - 1e-6) continue;
      const steps = Math.max(1, Math.round((hi - lo) / 0.05));
      let win: { c: number; off: number; sides: [string | null, string | null] } | null = null;
      for (let i = 0; i <= steps; i++) {
        const c = lo + ((hi - lo) * i) / steps;
        const off = Math.abs(c - want);
        if (win && off >= win.off - 1e-9) continue;
        const box: Rect = along === 'x' ? [c - half, at - deep, c + half, at + deep] : [at - deep, c - half, at + deep, c + half];
        if (boxes.some((u) => overlaps(box, u))) continue;
        if (
          doors.some(
            (d) => d.along === along && Math.abs((along === 'x' ? d.at[1] : d.at[0]) - at) < 0.01 && Math.abs((along === 'x' ? d.at[0] : d.at[1]) - c) < half + d.width / 2 + 0.3,
          )
        )
          continue;
        const s = sides(c - half - 0.15, c + half + 0.15);
        if (s) win = { c, off, sides: s };
      }
      if (win) {
        doors.push({ at: along === 'x' ? [r3(win.c), r3(at)] : [r3(at), r3(win.c)], width, height, along, between: win.sides, exit: exit && win.sides.includes(null) });
        return true;
      }
    }
    return false;
  };
  /** The first place with a free way straight on, and only when there is none in any of them, one with a landing. A free way matters more than a wide door. */
  const first = (...places: ((deep: number) => boolean)[]) => [WAY, LANDING].some((deep) => places.some((place) => place(deep)));
  /** what is north of the building between lo and hi: one yard, open ground, or null when a fence is in the way */
  const northOf =
    (room: string) =>
    (lo: number, hi: number): [string | null, string | null] | null => {
      const hit = yards.filter((y) => y.rect[0] < hi && y.rect[2] > lo);
      if (!hit.length) return [null, room];
      return hit.length === 1 && hit[0]!.rect[0] <= lo && hit[0]!.rect[2] >= hi ? [hit[0]!.draft.id, room] : null;
    };

  /** what is behind the wall of a room across from its corridor: open ground, another corridor, or the one room that stands against it */
  const beyond =
    (s: Site, wall: number, rooms: boolean) =>
    (lo: number, hi: number): [string | null, string | null] | null => {
      const others = [
        ...inside.filter((r) => r !== s).map((r) => ({ id: r.draft.id, rect: r.rect, corridor: false })),
        ...b.corridors.map((c) => ({ id: c.id, rect: c.rect, corridor: true })),
      ];
      const hit = others.filter((r) => r.rect[0] < hi && r.rect[2] > lo && r.rect[1] < wall + LANDING && r.rect[3] > wall - LANDING);
      if (!hit.length) return [s.draft.id, null];
      const r = hit[0]!.rect;
      const touches = Math.abs(r[1] - wall) < 0.01 || Math.abs(r[3] - wall) < 0.01;
      return (rooms || hit[0]!.corridor) && hit.length === 1 && touches && r[0] <= lo && r[2] >= hi ? [s.draft.id, hit[0]!.id] : null;
    };

  /** The end wall of a room that is nearest to `near`, when there is open ground behind it. */
  const endWall = (s: Site, near: number, sizes: readonly number[]) => (deep: number) => {
    const [x0, z0, x1, z1] = s.rect;
    const west = near < (x0 + x1) / 2;
    const at = west ? x0 : x1;
    const out: Rect = [west ? at - WAY : at + 0.01, z0, west ? at - 0.01 : at + WAY, z1];
    if ([...b.sites.filter((q) => q !== s && q.band !== ROOF).map((q) => q.rect), ...b.corridors.map((c) => c.rect)].some((q) => overlaps(q, out, 0.02))) return false;
    return put('z', at, z0, z1, (z0 + z1) / 2, sizes, () => (west ? [null, s.draft.id] : [s.draft.id, null]), true, deep);
  };

  for (const s of inside) {
    const [x0, z0, x1, z1] = s.rect;
    const id = s.draft.id;
    const want = doorsAt.get(id)!;
    const near = want[0]!;
    const far = want[want.length - 1]!;
    const area = (x1 - x0) * (z1 - z0);
    const job = s.draft.job;
    const sizes = wantsDouble(s.draft.items) || job === 'hall' ? [DOOR.double, DOOR.width] : [DOOR.width];
    const large = isLarge(s);
    const two = large || area > TWO_EXITS_AREA || job === 'elec' || job === 'mv' || job === 'ups' || job === 'battery' || job === 'hall';
    const corridor = b.corridors.find((c) => c.bands.includes(s.band));
    const last = b.shell![3];
    const before = doors.length;
    if (corridor) {
      const north = corridor.bands[0] === s.band;
      const wall = north ? z1 : z0;
      const between: [string | null, string | null] = north ? [id, corridor.id] : [corridor.id, id];
      // the hall takes racks in from the corridor, other rooms move their gear in from outdoors
      first((deep) => put('x', wall, x0, x1, far, job === 'hall' ? sizes : [DOOR.width], () => between, false, deep));
      if (two || job === 'mech') {
        const across = north ? z0 : z1;
        // so the way out of a hall is a door for people
        const outer = job === 'hall' ? [DOOR.width] : sizes;
        const end = endWall(s, near, outer);
        const out =
          s.band === 0
            ? first((deep) => put('x', z0, x0, x1, near, outer, northOf(id), true, deep), end)
            : Math.abs(z1 - last) < 1e-6
              ? first((deep) => put('x', z1, x0, x1, near, outer, () => [id, null], true, deep), end)
              : two &&
                first(
                  (deep) => put('x', across, x0, x1, near, outer, beyond(s, across, false), true, deep),
                  (deep) => job === 'hall' && put('x', across, x0, x1, near, [DOOR.width], beyond(s, across, true), false, deep),
                );
        if (!out && two) first((deep) => put('x', wall, x0, x1, near, [DOOR.width], () => between, false, deep));
      }
    } else {
      first((deep) => put('x', z1, x0, x1, far, sizes, () => [id, null], true, deep));
      if (two || yards.length) first((deep) => put('x', z0, x0, x1, near, [DOOR.width], northOf(id), true, deep));
    }
    const made = doors.length - before;
    if (!made) notes.push({ id: 'no-door', severity: 'warning', text: `${s.draft.name} has no free wall for a door.`, units: s.draft.items.map((it) => it.key) });
    else if (large && made < 2)
      notes.push({
        id: 'one-entrance',
        severity: 'warning',
        text: `${s.draft.name} has one entrance. NEC 110.26(C)(2) and 110.33(A) ask for one at each end of gear over 1.83 m wide that is rated 1200 A or more, or above 1000 V.`,
        units: s.draft.items.filter(wideGear).map((it) => it.key),
      });
  }
  if (!b.corridors.length && inside.length === 2) {
    const [a, c] = [...inside].sort((p, q) => p.rect[0] - q.rect[0]) as [Site, Site];
    const z = (Math.max(a.rect[1], c.rect[1]) + Math.min(a.rect[3], c.rect[3])) / 2;
    // both rooms have a way out of their own, so this door is only there when nothing stands before it,
    // and never between two sides, which the wall keeps apart
    const apart = a.draft.side && c.draft.side && a.draft.side !== c.draft.side;
    if (!apart) put('z', a.rect[2], a.rect[1], a.rect[3], z, [DOOR.width], () => [a.draft.id, c.draft.id], false, WAY);
  }
  for (const c of b.corridors) {
    const mid = (c.rect[1] + c.rect[3]) / 2;
    put('z', c.rect[0], c.rect[1], c.rect[3], mid, [DOOR.width], () => [null, c.id], true, LANDING);
    put('z', c.rect[2], c.rect[1], c.rect[3], mid, [DOOR.width], () => [c.id, null], true, LANDING);
  }
  for (const y of yards) {
    const [x0, z0, x1] = y.rect;
    if (!first((deep) => put('x', z0, x0, x1, (x0 + x1) / 2, [DOOR.gate, DOOR.width], () => [null, y.draft.id], true, deep, DOOR.gateHeight)))
      notes.push({ id: 'no-gate', severity: 'warning', text: `${y.draft.name} has no free place for a gate.`, units: y.draft.items.map((it) => it.key) });
  }
  return doors;
}
