/**
 * Conductors. Indoors they rise from the port to a tray, follow the trays and drop to the next
 * port. Trays run over each row of gear, over the end aisles and along the corridor, above every
 * unit, so a tray never meets one. Each side has its own trays at its own height. Outdoors the
 * conductors run in the ground and come up at the unit, or on the outside of the wall beside it.
 */
import { type Model, type PlacedUnit, type PlanRoom, type PlanRoute, type RoomPlan, type UnitPort, type V3 } from '@openline3d/core';
import { inputIndex } from '../units';
import { ROOF, type Building } from './building';
import { footprint } from './doors';
import { toWorld } from './items';
import { assignLanes } from './lanes';
import { OFF_WALL } from './open';
import { makeGrid, type Leg, type PLine } from './pathways';
import { BUSWAY_AMPS, HALF_WALL, r3 } from './rules';
import type { Laid } from './shape';

const LEVEL = 0.35;
const DROP = 0.45;
/** Between a tray and the middle of a wall. */
const EDGE = HALF_WALL + 0.05;
/** Conductors beside a unit: half of the least gap between two units. */
const BY = 0.075;
const DUCT = 0.9;
/** From busway to busway side by side, a little more than one is wide. */
const BUSWAY_PITCH = 0.35;

export interface RouteInput {
  model: Model;
  building: Building;
  units: PlacedUnit[];
  laid: Map<string, Laid>;
  doors: RoomPlan['doors'];
  /** height of the roof deck when the highest pathway is at `top` */
  deckAt: (top: number) => number;
}
export interface RouteResult {
  routes: PlanRoute[];
  trays: RoomPlan['trays'];
  /** highest pathway over the floor, 0 when there is none */
  top: number;
  /** the roof deck, when something stands on it, else 0 */
  deck: number;
}

export function placeRoutes({ model, building, units, laid, doors, deckAt }: RouteInput): RouteResult {
  const unitOf = new Map(units.flatMap((u) => u.ids.map((id) => [id, u] as const)));
  const siteOf = new Map(building.sites.flatMap((s) => s.draft.items.map((it) => [it.key, s] as const)));
  const indoorUnits = units.filter((u) => siteOf.get(u.key)!.band >= 0);
  const base = Math.max(2.5, ...indoorUnits.map((u) => u.size[1])) + DROP;

  // ------------------------------------------------ what each connection needs
  const links = [...model.links].sort((p, q) => key(p) - key(q) || (p.edge.id < q.edge.id ? -1 : 1));
  function key(l: (typeof model.links)[number]) {
    return model.nodes.get(l.edge.from)!.depth;
  }
  type Job = {
    edge: string;
    a: PlacedUnit;
    b: PlacedUnit;
    pa: V3;
    pb: V3;
    ea: UnitPort['entry'];
    eb: UnitPort['entry'];
    side: string | null;
    how: 'internal' | 'tray' | 'busway' | 'ground' | 'roof';
  };
  const jobs: Job[] = links.map((l) => {
    const a = unitOf.get(l.edge.from)!;
    const b = unitOf.get(l.edge.to)!;
    const outs = model.outgoing
      .get(l.edge.from)!
      .map((e) => e.id)
      .sort();
    const A = portOf(a, l.edge.from, 'load', outs.indexOf(l.edge.id));
    const B = portOf(b, l.edge.to, 'line', inputIndex(model, l.b));
    const onRoof = [a, b].some((u) => siteOf.get(u.key)!.band === ROOF);
    const outA = siteOf.get(a.key)!.band < 0;
    const outB = siteOf.get(b.key)!.band < 0;
    // an end without a known current is no reason for a busway
    const amps = Math.min(ampsOf(model, l.edge.from), ampsOf(model, l.edge.to));
    const sameRoom = a.room === b.room;
    const how =
      a === b
        ? 'internal'
        : onRoof
          ? 'roof'
          : outA || outB || (A.entry === 'bottom' && B.entry === 'bottom' && sameRoom)
            ? 'ground'
            : l.edge.kind === 'busway' || (sameRoom && amps >= BUSWAY_AMPS && !!(a.assembly || b.assembly))
              ? 'busway'
              : 'tray';
    const na = model.nodes.get(l.edge.from)!;
    return { edge: l.edge.id, a, b, pa: A.at, pb: B.at, ea: A.entry, eb: B.entry, side: na.side ?? model.nodes.get(l.edge.to)!.side, how };
  });
  const sidesOf = (list: Job[]) => [...new Set(list.map((j) => j.side ?? ''))].sort((p, q) => Number(!p) - Number(!q) || (p < q ? -1 : 1));
  const inTrays = jobs.filter((j) => j.how === 'tray');
  const sides = sidesOf(inTrays);
  /** busways to another room, which follow the pathways as trays do */
  const farBus = jobs.filter((j) => j.how === 'busway' && j.a.room !== j.b.room);
  const busLevel = jobs.some((j) => j.how === 'busway') ? base : 0;
  const tray0 = base + (busLevel ? 0.45 : 0);
  const sideAt = (s: string | null) => Math.max(0, sides.indexOf(s ?? ''));
  const levelOf = (s: string | null) => tray0 + LEVEL * sideAt(s);
  const service = tray0 + LEVEL * Math.max(1, sides.length);

  // ------------------------------------------------ the pathway grid
  const lines: PLine[] = [];
  const lineOf = new Map<string, PLine>();
  const addLine = (l: Omit<PLine, 'id'>) => {
    const line = { ...l, id: lines.length, c: Math.min(Math.max(l.c, l.min + 0.2), l.max - 0.2) };
    lines.push(line);
    return line;
  };
  for (const c of building.corridors)
    addLine({ o: 'x', c: (c.rect[1] + c.rect[3]) / 2, a: c.rect[0] + 0.3, b: c.rect[2] - 0.3, side: null, room: null, min: c.rect[1] + EDGE, max: c.rect[3] - EDGE });
  for (const s of building.sites) {
    if (s.band < 0) continue;
    const [x0, z0, x1, z1] = s.rect;
    const corridor = building.corridors.find((c) => c.bands.includes(s.band));
    const mid = corridor ? (corridor.rect[1] + corridor.rect[3]) / 2 : 0;
    for (const l of laid.get(s.draft.id)!.lines) {
      const x = l.o === 'x';
      let a = l.a + (x ? x0 : z0);
      let b = l.b + (x ? x0 : z0);
      if (!x && corridor) {
        if (corridor.bands[0] === s.band) b = mid;
        else a = mid;
      }
      const line = addLine({ o: l.o, c: l.c + (x ? z0 : x0), a, b, side: s.draft.side, room: s.draft.id, min: (x ? z0 : x0) + EDGE, max: (x ? z1 : x1) - EDGE });
      for (const it of l.for ?? []) lineOf.set(it.key, line);
    }
  }
  // neighbours without a wall between two sides share a pathway straight through the wall
  const inside = building.sites.filter((s) => s.band >= 0);
  for (const p of inside)
    for (const q of inside) {
      if (p === q || p.band !== q.band || Math.abs(p.rect[2] - q.rect[0]) > 1e-6) continue;
      if (p.draft.side !== q.draft.side && p.draft.side && q.draft.side) continue;
      if (building.corridors.length && (!p.draft.side || !q.draft.side)) continue;
      const zl = (r: string, last: boolean) => {
        const cs = lines.filter((l) => l.room === r && l.o === 'z').map((l) => l.c);
        return last ? Math.max(...cs) : Math.min(...cs);
      };
      addLine({
        o: 'x',
        c: (p.rect[1] + p.rect[3]) / 2,
        a: zl(p.draft.id, true),
        b: zl(q.draft.id, false),
        side: p.draft.side,
        room: p.draft.id,
        min: p.rect[1] + EDGE,
        max: p.rect[3] - EDGE,
      });
    }
  for (let i = 1; i < building.corridors.length; i++) {
    const [p, q] = [building.corridors[i - 1]!, building.corridors[i]!];
    // through the rooms between the two corridors, where no wall of either band is in the way
    const spans = inside
      .filter((r) => Math.abs(r.rect[1] - p.rect[3]) < 0.01)
      .flatMap((r) => inside.filter((t) => Math.abs(t.rect[3] - q.rect[1]) < 0.01).map((t): [number, number] => [Math.max(r.rect[0], t.rect[0]), Math.min(r.rect[2], t.rect[2])]))
      .filter(([lo, hi]) => hi > lo + 0.6)
      .sort((g, h) => g[0] - h[0]);
    const span = spans.find(([lo, hi]) => hi - lo >= 2) ?? spans.sort((g, h) => h[1] - h[0] - (g[1] - g[0]))[0];
    if (!span) continue;
    const [lo, hi] = span;
    addLine({
      o: 'z',
      c: lo + Math.min(0.8, (hi - lo) / 2),
      a: (p.rect[1] + p.rect[3]) / 2,
      b: (q.rect[1] + q.rect[3]) / 2,
      side: null,
      room: null,
      min: lo + EDGE,
      max: hi - EDGE,
    });
  }
  const grid = makeGrid(lines);

  // ------------------------------------------------ paths
  const legs = new Map<string, Leg[]>();
  for (const j of [...inTrays, ...farBus]) {
    const la = lineOf.get(j.a.key);
    const lb = lineOf.get(j.b.key);
    if (!la || !lb) continue;
    const p = grid.path(la, at(j.pa, la), lb, at(j.pb, lb), j.side);
    if (p) legs.set(j.edge, p);
  }
  const lanes = assignLanes(inTrays, legs, levelOf, sides);
  const busLanes = assignLanes(farBus, legs, () => busLevel, sidesOf(farBus), BUSWAY_PITCH);

  // ------------------------------------------------ points
  const boxes = units.map((u) => ({ u, r: footprint(u) }));
  const openings = doors.map((d) => ({ x: d.at[0], z: d.at[1], half: d.width / 2 + 0.2, along: d.along }));
  const risers: { x: number; z: number }[] = [];
  let ducts = 0;
  let feeds = 0;
  const busways: [V3, V3][] = [];
  let top = 0;

  /** From a bottom port of an indoor unit: under the floor, up beside the unit, to height y. */
  const climb = (u: PlacedUnit, p: V3, y: number): V3[] => {
    const [x0, z0, x1, z1] = boxes.find((b) => b.u === u)!.r;
    const room = siteOf.get(u.key)!.rect;
    const spots: [number, number][] = [
      [p[0], z0 - BY],
      [p[0], z1 + BY],
      [x0 - BY, p[2]],
      [x1 + BY, p[2]],
    ];
    const q = u.rotY;
    // the back first, then the sides, the front never
    const front: [number, number] = [Math.sin(q), Math.cos(q)];
    const free = spots
      .filter(([x, z]) => (x - u.pos[0]) * front[0] + (z - u.pos[2]) * front[1] < Math.min(u.size[2] / 2, u.size[0] / 2) + 0.05)
      .filter(([x, z]) => x > room[0] + HALF_WALL && x < room[2] - HALF_WALL && z > room[1] + HALF_WALL && z < room[3] - HALF_WALL)
      .filter(([x, z]) => !boxes.some((b) => x > b.r[0] - 0.02 && x < b.r[2] + 0.02 && z > b.r[1] - 0.02 && z < b.r[3] + 0.02));
    const [x, z] = free[0] ?? spots[0]!;
    return [p, [p[0], -0.25, p[2]], [x, -0.25, p[2]], [x, -0.25, z], [x, y, z]];
  };
  /** From a port of an outdoor unit down into the ground. */
  const sink = (u: PlacedUnit, p: V3, entry: UnitPort['entry'], y: number): V3[] => {
    if (entry === 'bottom') return [p, [p[0], y, p[2]]];
    const [x0, , x1] = boxes.find((b) => b.u === u)!.r;
    const x = p[0] - x0 < x1 - p[0] ? x0 - 0.2 : x1 + 0.2;
    return [p, [p[0], p[1] + 0.3, p[2]], [x, p[1] + 0.3, p[2]], [x, y, p[2]]];
  };
  /** A place on an outside wall for conductors to come out of the ground. */
  const riser = (x: number, wall: number, out: number, room: PlanRoom['rect']): number => {
    const z = wall + out * (HALF_WALL + 0.1);
    for (let k = 0; k < 400; k++) {
      const c = x + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.05;
      if (c < room[0] + 0.3 || c > room[2] - 0.3) continue;
      const blocked =
        openings.some((o) => o.along === 'x' && Math.abs(o.z - wall) < 0.3 && Math.abs(o.x - c) < o.half) ||
        risers.some((r) => Math.abs(r.z - z) < 0.05 && Math.abs(r.x - c) < 0.13);
      if (!blocked) {
        risers.push({ x: c, z });
        return c;
      }
    }
    return x;
  };

  const route = (j: Job): PlanRoute => {
    const done = (kind: PlanRoute['kind'], pts: V3[]): PlanRoute => ({ edge: j.edge, kind, pts: tidy(pts) });
    if (j.how === 'internal') {
      const y = Math.max(0.1, Math.min(j.pa[1], j.pb[1]) - 0.3);
      return done('internal', [j.pa, [j.pa[0], y, j.pa[2]], [j.pb[0], y, j.pa[2]], [j.pb[0], y, j.pb[2]], j.pb]);
    }
    if (j.how === 'roof') return done('tray', overRoof(j));
    if (j.how === 'ground') {
      const deep = -DUCT - 0.15 * (ducts++ % 3);
      const inA = siteOf.get(j.a.key)!.band >= 0;
      const inB = siteOf.get(j.b.key)!.band >= 0;
      const end = (u: PlacedUnit, p: V3, entry: UnitPort['entry'], indoor: boolean): V3[] => {
        if (!indoor || entry === 'bottom') return sink(u, p, entry, deep);
        const s = siteOf.get(u.key)!;
        const shell = building.shell!;
        const north = Math.abs(s.rect[1] - shell[1]) < 1e-6;
        const south = Math.abs(s.rect[3] - shell[3]) < 1e-6;
        if (!north && !south) {
          // no outside wall: down behind the unit and under the slab
          const y = p[1] + 0.3;
          const [x, , z] = climb(u, [p[0], 0, p[2]], y).pop()!;
          return [p, [p[0], y, p[2]], [x, y, p[2]], [x, y, z], [x, deep, z]];
        }
        top = Math.max(top, service);
        const wall = north ? shell[1] : shell[3];
        const out = north ? -1 : 1;
        const x = riser(p[0], wall, out, s.rect);
        const z = wall + out * (HALF_WALL + 0.1);
        return [p, [p[0], service, p[2]], [x, service, p[2]], [x, service, z], [x, deep, z]];
      };
      const from = end(j.a, j.pa, j.ea, inA);
      const to = end(j.b, j.pb, j.eb, inB);
      const p = from[from.length - 1]!;
      const q = to[to.length - 1]!;
      // along the building in front of it, or half way between two outdoor units
      const run = inA !== inB && building.shell ? building.shell[1] - 0.9 - 0.25 * (feeds++ % 6) : (p[2] + q[2]) / 2;
      const mid: V3[] = [
        [p[0], deep, run],
        [q[0], deep, run],
      ];
      return done('underground', [...from, ...mid, ...to.reverse()]);
    }
    const riseA = (y: number) => (j.ea === 'top' ? [j.pa, [j.pa[0], y, j.pa[2]] as V3] : climb(j.a, j.pa, y));
    const riseB = (y: number) => (j.eb === 'top' ? [j.pb, [j.pb[0], y, j.pb[2]] as V3] : climb(j.b, j.pb, y));
    const path = legs.get(j.edge);
    const bus = (y: number) => {
      top = Math.max(top, y);
      const from = riseA(y);
      const to = riseB(y).reverse();
      const p = from[from.length - 1]!;
      const q = to[0]!;
      // the first way across that keeps clear of the busways already there
      const tries = [p[2], q[2], ...[1, -1, 2, -2, 3, -3].flatMap((k) => [p[2] + k * 0.35, q[2] + k * 0.35])].map((z): V3[] => [p, [p[0], y, z], [q[0], y, z], q]);
      const clash = (way: V3[]) => way.slice(1).reduce((n, b, i) => n + busways.filter((r) => meets(way[i]!, b, r)).length, 0);
      const way = tries.reduce((best, t) => (clash(t) < clash(best) ? t : best));
      for (let i = 1; i < way.length; i++) if (Math.hypot(way[i]![0] - way[i - 1]![0], way[i]![2] - way[i - 1]![2]) > 0.01) busways.push([way[i - 1]!, way[i]!]);
      return done('busway', [...from, ...way.slice(1, -1), ...to]);
    };
    const direct = (y: number, kind: PlanRoute['kind']) => {
      top = Math.max(top, y);
      const from = riseA(y);
      const to = riseB(y);
      return done(kind, [...from, [to[to.length - 1]![0], y, from[from.length - 1]![2]], ...to.reverse()]);
    };
    if (j.how === 'busway' && j.a.room === j.b.room) return bus(busLevel);
    const kind = j.how === 'busway' ? 'busway' : 'tray';
    const y = kind === 'busway' ? busLevel : levelOf(j.side);
    if (!path) return direct(y, kind);
    top = Math.max(top, y);
    const from = riseA(y);
    const to = riseB(y);
    const cs = path.map((l) => (kind === 'busway' ? busLanes : lanes).at(l.line, j.edge));
    const pts: V3[] = [...from];
    const P = from[from.length - 1]!;
    const Q = to[to.length - 1]!;
    pts.push(path[0]!.line.o === 'x' ? [P[0], y, cs[0]!] : [cs[0]!, y, P[2]]);
    for (let i = 1; i < path.length; i++) pts.push(path[i]!.line.o === 'x' ? [cs[i - 1]!, y, cs[i]!] : [cs[i]!, y, cs[i - 1]!]);
    const n = path.length - 1;
    pts.push(path[n]!.line.o === 'x' ? [Q[0], y, cs[n]!] : [cs[n]!, y, Q[2]]);
    pts.push(...to.reverse());
    if (kind === 'busway') for (let i = from.length; i <= pts.length - to.length; i++) busways.push([pts[i - 1]!, pts[i]!]);
    return done(kind, pts);
  };

  // ------------------------------------------------ up to the roof
  const shell = building.shell;
  const isUp = (u: PlacedUnit) => siteOf.get(u.key)!.band === ROOF;
  const zLines = building.sites.filter((s) => s.band >= 0).flatMap((s) => [s.rect[0], s.rect[2]]);
  /** The place nearest to x where a pipe along z runs beside no wall. */
  const besideWalls = (x: number) => {
    for (let k = 0; k < 40; k++) for (const c of [x + k * 0.05, x - k * 0.05]) if (zLines.every((w) => Math.abs(w - c) > OFF_WALL) && c > shell![0] && c < shell![2]) return c;
    return x;
  };
  let deck = 0;
  let pipes = 0;
  /** From a port on the roof down to height y, behind the units at z: a pipe beside or before one would hide its front. */
  const behind = (p: V3, entry: UnitPort['entry'], y: number, z: number): V3[] =>
    entry === 'bottom' ? [p, [p[0], deck + 0.08, p[2]], [p[0], deck + 0.08, z], [p[0], y, z]] : [p, [p[0], p[1] + 0.25, p[2]], [p[0], p[1] + 0.25, z], [p[0], y, z]];
  /** A pipe above the trays and through the deck; between two units of the roof along the deck behind them. */
  function overRoof(j: Job): V3[] {
    const low = deck + 0.08;
    const back = Math.min(...boxes.filter((b) => isUp(b.u)).map((b) => b.r[1])) - 0.12;
    // pipes through the deck come up behind the ones that run along it
    const riseAt = back - 0.08;
    if (isUp(j.a) && isUp(j.b)) return [...behind(j.pa, j.ea, low, back), ...behind(j.pb, j.eb, low, back).reverse()];
    const flip = isUp(j.a);
    const [u, p, entry] = flip ? [j.b, j.pb, j.eb] : [j.a, j.pa, j.ea];
    const [q, into] = flip ? [j.pa, j.ea] : [j.pb, j.eb];
    const out: V3[] = [];
    if (siteOf.get(u.key)!.band >= 0) {
      const y = service + 0.08 * (pipes++ % 4);
      const from = entry === 'top' ? [p, [p[0], y, p[2]] as V3] : climb(u, p, y);
      const to = behind(q, into, y, riseAt);
      const [s, e] = [from[from.length - 1]!, to[to.length - 1]!];
      const x = besideWalls(e[0]);
      out.push(...from, [x, y, s[2]], [x, y, e[2]], ...to.reverse());
    } else {
      // out of the ground and up the outside of the wall
      const deep = -DUCT - 0.15 * (ducts++ % 3);
      const from = sink(u, p, entry, deep);
      const to = behind(q, into, low, riseAt);
      const [s, e] = [from[from.length - 1]!, to[to.length - 1]!];
      const x = riser(e[0], shell![1], -1, shell!);
      const z = shell![1] - HALF_WALL - 0.1;
      const run = shell![1] - 0.9 - 0.25 * (feeds++ % 6);
      out.push(...from, [s[0], deep, run], [x, deep, run], [x, deep, z], [x, low, z], [x, low, riseAt], ...to.reverse());
    }
    return flip ? out.reverse() : out;
  }

  const roofJobs = jobs.filter((j) => j.how === 'roof');
  // busways to another room first: those inside a room find a way around them
  const routes = [...farBus, ...jobs.filter((j) => j.how !== 'roof' && !farBus.includes(j))].map(route);
  if (units.some(isUp)) {
    if (roofJobs.some((j) => !isUp(j.a) || !isUp(j.b))) top = Math.max(top, service + 0.24);
    deck = deckAt(r3(top));
    for (const j of jobs) {
      if (isUp(j.a)) j.pa[1] = r3(j.pa[1] + deck);
      if (isUp(j.b)) j.pb[1] = r3(j.pb[1] + deck);
    }
    routes.push(...roofJobs.map(route));
  }
  return { routes: routes.sort((p, q) => (p.edge < q.edge ? -1 : 1)), trays: lanes.trays, top: r3(top), deck };
}

/** Two level runs that come closer than the width of a busway. */
function meets(a: V3, b: V3, [c, d]: [V3, V3]): boolean {
  const near = 0.28;
  return (
    [0, 2].every((k) => Math.min(a[k]!, b[k]!) < Math.max(c[k]!, d[k]!) + near && Math.min(c[k]!, d[k]!) < Math.max(a[k]!, b[k]!) + near) &&
    Math.hypot(a[0] - b[0], a[2] - b[2]) > 0.01
  );
}

const at = (p: V3, l: PLine) => (l.o === 'x' ? p[0] : p[2]);

function ampsOf(model: Model, id: string): number {
  const n = model.nodes.get(id)!;
  const r = n.node.rating;
  if (n.node.type === 'transformer' && r?.kva && n.vLoad) return (r.kva * 1000) / (Math.sqrt(3) * n.vLoad);
  return r?.a ?? 0;
}

function portOf(u: PlacedUnit, id: string, end: UnitPort['end'], index: number): { at: V3; entry: UnitPort['entry'] } {
  const own = u.ports.filter((p) => p.id === id);
  const list = own.filter((p) => p.end === end);
  const from = list.length ? list : own.length ? own : u.ports;
  const p = from.length ? from[Math.max(0, index) % from.length]! : { at: [0, u.size[1], 0] as V3, entry: 'top' as const };
  const quarter = Math.round(u.rotY / (Math.PI / 2));
  const w = toWorld(p.at, u.pos[0], u.pos[2], quarter);
  return { at: [r3(w[0]), r3(w[1] + u.pos[1]), r3(w[2])], entry: p.entry };
}

/** Drop repeated points and points in the middle of a straight run. */
function tidy(pts: V3[]): V3[] {
  const out: V3[] = [];
  for (const raw of pts) {
    const p: V3 = [r3(raw[0]), r3(raw[1]), r3(raw[2])];
    const a = out[out.length - 1];
    if (a && Math.hypot(a[0] - p[0], a[1] - p[1], a[2] - p[2]) < 0.002) continue;
    const b = out[out.length - 2];
    if (a && b) {
      const still = [0, 1, 2].filter((k) => Math.abs(a[k]! - b[k]!) < 0.0005 && Math.abs(p[k]! - a[k]!) < 0.0005).length;
      const k = [0, 1, 2].find((i) => Math.abs(p[i]! - a[i]!) >= 0.0005);
      if (still === 2 && k !== undefined && Math.sign(p[k]! - a[k]!) === Math.sign(a[k]! - b[k]!)) out.pop();
    }
    out.push(p);
  }
  return out;
}
