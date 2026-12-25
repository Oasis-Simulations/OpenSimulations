/** Units with the numbers the plan needs: size, side, working space, and who feeds whom. */
import { byTag, pickUnit, type Catalog, type Model, type ResolvedUnit, type UnitSpec, type V3 } from '@openline3d/core';
import { listUnits, type UnitRequest } from '../units';
import { WALK, workingDepth, workingWidth, type Condition, type Depth } from './rules';

export interface Item {
  key: string;
  tag: string;
  req: UnitRequest;
  spec: UnitSpec;
  res: ResolvedUnit;
  w: number;
  h: number;
  d: number;
  /** distinct sides of the nodes in the unit */
  sides: string[];
  side: string | null;
  volts: number;
  amps: number;
  depth: number;
  wall: boolean;
  outdoor: boolean;
  /** has breakers or controls a person works on, so that it counts as live gear across an aisle */
  live: boolean;
  /** room text from the document */
  roomText: string | null;
}

const LIVE = new Set([
  'mv-switchgear',
  'lv-switchgear',
  'switchboard',
  'mcc',
  'panelboard',
  'disconnect',
  'bypass-cabinet',
  'ats',
  'sts',
  'ups',
  'battery-cabinet',
  'pdu',
  'rpp',
  'dry-transformer',
]);

export function makeItems(model: Model, catalog: Catalog): Item[] {
  return listUnits(model).map((req) => {
    const unit = pickUnit(catalog, req.base, req.ctx);
    const res = unit.resolve(req.ctx);
    // a unit may change its siting and its free space with its size
    const spec = { ...unit, siting: res.siting ?? unit.siting, clearance: res.clearance ?? unit.clearance, rearAccess: res.rearAccess ?? unit.rearAccess };
    const infos = req.ctx.ids.map((id) => model.nodes.get(id)!);
    const sides = [...new Set(infos.map((n) => n.side).filter((s): s is string => !!s))].sort(byTag);
    const texts = [req.ctx.assembly?.room, ...infos.map((n) => n.node.room)].map((t) => t?.trim()).filter((t): t is string => !!t);
    return {
      key: req.key,
      tag: req.tag,
      req,
      spec,
      res,
      w: res.size[0],
      h: res.size[1],
      d: res.size[2],
      sides,
      side: sides.length === 1 ? sides[0]! : null,
      volts: Math.max(req.ctx.assembly?.volts ?? 0, ...infos.filter((n) => n.node.type !== 'battery').map((n) => Math.max(n.vLine, n.vLoad))),
      amps: Math.max(req.ctx.assembly?.rating?.a ?? 0, ...infos.map((n) => n.node.rating?.a ?? 0)),
      depth: Math.min(...infos.map((n) => n.depth)),
      wall: spec.siting === 'wall',
      outdoor: spec.siting === 'outdoor',
      live: LIVE.has(req.base),
      roomText: texts.sort(byTag)[0] ?? null,
    };
  });
}

/** Free depth in front: the voltage rule, or what the equipment itself asks for when that is more. */
export function frontNeed(it: Item, c: Condition): Depth {
  if (it.req.base === 'rack-row') return { depth: it.spec.clearance.front, rule: `Cold aisle in front of racks: ${it.spec.clearance.front.toFixed(2)} m` };
  return larger(workingDepth(it.volts, c), it.spec.clearance.front, it);
}
export function rearNeed(it: Item, c: Condition): Depth {
  return larger(workingDepth(it.volts, c), it.spec.clearance.rear, it);
}
/** The larger of the two always counts. A difference that nobody can see in the numbers needs no words. */
const larger = (rule: Depth, own: number, it: Item): Depth => ({
  depth: Math.max(rule.depth, own),
  rule: own > rule.depth + 0.02 ? `Service space of the ${it.spec.title.toLowerCase()}: ${own.toFixed(2)} m, more than ${rule.rule}` : rule.rule,
});

/** How far the working space of a narrow unit reaches past its sides. */
export const spareSide = (it: Item) => Math.max(0, (workingWidth(it.volts, it.w) - it.w) / 2);

/** Gap between two units side by side, so that each keeps the least width of its working space. */
export function sideGap(a: Item, b: Item): number {
  return Math.max(a.wall && b.wall ? 0.2 : 0.15, a.spec.clearance.side, b.spec.clearance.side, spareSide(a) + 0.01, spareSide(b) + 0.01);
}
/** The same along a wall: beside gear that is worked on from behind there is a way in, next to gear that stands against the wall. */
export function gapIn(a: Item, b: Item): number {
  return a.spec.rearAccess !== b.spec.rearAccess ? Math.max(WALK, sideGap(a, b)) : sideGap(a, b);
}
/** Length of units in a row along a wall, with the gaps between them. */
export const lengthOf = (row: Item[]) => row.reduce((n, it, i) => n + it.w + (i ? gapIn(row[i - 1]!, it) : 0), 0);
/** Space beside the first or the last unit of a run that ends at a wall. */
export const cornerGap = (it: Item) => Math.max(0.05, it.spec.clearance.side, spareSide(it) + 0.005, it.spec.rearAccess ? WALK : 0);

/**
 * Space between the back of a unit and the wall behind it: a working space when people work there, and
 * else what the unit asks for. Gear that hangs flat on the wall asks for none.
 */
export const standoff = (it: Item) => (it.spec.rearAccess ? rearNeed(it, 2).depth : it.wall ? it.spec.clearance.rear : Math.max(0.05, it.spec.clearance.rear));

/** Turn a point of the unit's frame about +y by quarter turns and move it to the unit's place. */
export function toWorld(p: V3, x: number, z: number, quarter: number): V3 {
  switch (((quarter % 4) + 4) % 4) {
    case 1:
      return [x + p[2], p[1], z - p[0]];
    case 2:
      return [x - p[0], p[1], z - p[2]];
    case 3:
      return [x - p[2], p[1], z + p[0]];
    default:
      return [x + p[0], p[1], z + p[2]];
  }
}

export const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? s[Math.floor((s.length - 1) / 2)]! : 0;
};

export interface Flow {
  /** unit key to the unit keys it feeds, and the reverse */
  down: Map<string, Set<string>>;
  up: Map<string, Set<string>>;
}

export function flowOf(model: Model, items: Item[]): Flow {
  const home = new Map(items.flatMap((it) => it.req.ctx.ids.map((id) => [id, it] as const)));
  const down = new Map(items.map((it) => [it.key, new Set<string>()]));
  const up = new Map(items.map((it) => [it.key, new Set<string>()]));
  for (const e of model.doc.edges) {
    let a = home.get(e.from)!;
    let b = home.get(e.to)!;
    if (a === b) continue;
    // a battery stands after the UPS it belongs to, not before it
    if (a.req.base === 'battery-cabinet') [a, b] = [b, a];
    down.get(a.key)!.add(b.key);
    up.get(b.key)!.add(a.key);
  }
  return { down, up };
}

const standby = (it: Item) => {
  const roles = it.req.ctx.ids.map((id) => it.req.ctx.model.nodes.get(id)!.role);
  return roles.includes('generator') && !roles.includes('main');
};

/**
 * A lineup with two mains stands between the transformers that feed it: the double-ended
 * substation. The three form one block, and no row may end inside it. Everything else is a block of one,
 * also a second lineup on a transformer that already stands beside another one.
 */
export function doubleEnded(order: Item[], flow: Flow): Item[][] {
  let out = order.map((it) => [it]);
  for (const gear of order) {
    if (gear.sides.length !== 2) continue;
    const feeds = order.filter((it) => it.req.base === 'dry-transformer' && flow.up.get(gear.key)!.has(it.key));
    const [first, second] = gear.sides.map((s) => feeds.filter((it) => it.side === s));
    // on a wall they hang wherever there is room
    if ([gear, ...feeds].some((it) => it.wall)) continue;
    if (feeds.length !== 2 || first!.length !== 1 || second!.length !== 1) continue;
    if (!feeds.every((it) => out.some((b) => b.length === 1 && b[0] === it))) continue;
    out = out.filter((b) => !feeds.includes(b[0]!));
    out.splice(
      out.findIndex((b) => b[0] === gear),
      1,
      [first![0]!, gear, second![0]!],
    );
  }
  return out;
}

/**
 * The order in which a person would meet the units when following the power: a unit comes after
 * what feeds it, a branch is finished before the next one starts, and short branches come first.
 */
export function walkOrder(items: Item[], flow: Flow, bySide: boolean): Item[] {
  const here = new Map(items.map((it) => [it.key, it]));
  const tagOf = new Map<string, string>();
  // links inside the room, also through units that stand in another room
  const next = new Map<string, string[]>();
  for (const it of items) {
    const found = new Set<string>();
    const seen = new Set<string>([it.key]);
    const stack = [...flow.down.get(it.key)!];
    while (stack.length) {
      const k = stack.pop()!;
      if (seen.has(k)) continue;
      seen.add(k);
      if (here.has(k)) found.add(k);
      else stack.push(...flow.down.get(k)!);
    }
    next.set(it.key, [...found]);
    tagOf.set(it.key, [...flow.up.get(it.key)!].sort(byTag)[0] ?? '');
  }
  const waits = new Map(items.map((it) => [it.key, 0]));
  for (const to of next.values()) for (const k of to) waits.set(k, waits.get(k)! + 1);
  const size = new Map<string, number>();
  for (const it of items) {
    const seen = new Set<string>();
    const stack = [...next.get(it.key)!];
    while (stack.length) {
      const k = stack.pop()!;
      if (!seen.has(k)) {
        seen.add(k);
        stack.push(...next.get(k)!);
      }
    }
    size.set(it.key, seen.size);
  }
  const first = (a: Item, b: Item) =>
    (bySide ? byTag(a.side ?? '', b.side ?? '') : 0) ||
    // the utility service before the standby plant
    Number(standby(a)) - Number(standby(b)) ||
    a.depth - b.depth ||
    byTag(a.side ?? '', b.side ?? '') ||
    byTag(tagOf.get(a.key)!, tagOf.get(b.key)!) ||
    byTag(a.tag, b.tag) ||
    (a.key < b.key ? -1 : 1);
  const branch = (a: Item, b: Item) => size.get(a.key)! - size.get(b.key)! || first(a, b);
  const out: Item[] = [];
  const done = new Set<string>();
  const ready: Item[] = items
    .filter((it) => !waits.get(it.key))
    .sort(first)
    .reverse();
  const rest = [...items].sort(first);
  while (out.length < items.length) {
    // a loop has no first unit: start it at the one nearest the source
    const it = ready.pop() ?? rest.find((x) => !done.has(x.key))!;
    done.add(it.key);
    out.push(it);
    const freed: Item[] = [];
    for (const k of next.get(it.key)!) {
      waits.set(k, waits.get(k)! - 1);
      if (waits.get(k) === 0 && !done.has(k)) freed.push(here.get(k)!);
    }
    ready.push(...freed.sort(branch).reverse());
  }
  return out;
}
