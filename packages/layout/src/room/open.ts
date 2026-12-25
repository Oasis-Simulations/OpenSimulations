/**
 * Places in the open that are no yards: a strip of the roof for what stands on the roof, and parking
 * bays for vehicle chargers. Neither has a fence, a gate or a pad of its own.
 */
import type { PlanRoom } from '@openline3d/core';
import { frontNeed, sideGap, type Flow, type Item } from './items';
import { WALL } from './rules';
import type { Shape, Spot } from './shape';

/** Of the roof strip: what a person keeps from the edge. */
const EDGE = 0.55;
/** From a charger to the wheel stop, and a bay for a large car. */
const STOP = 1.05;
const BAY = { w: 2.75, d: 5.3 } as const;
/** Roof deck, insulation and membrane over the top of the walls. */
export const DECK = 0.18;
/** How far the walls go up past the ceiling. */
export const OVER = 0.3;

const node = (it: Item, id: string) => it.req.ctx.model.nodes.get(id)!.node;
/** The document says that this item stands on the roof. */
export const saysRoof = (it: Item) => it.req.ctx.ids.some((id) => node(it, id).params?.where === 'roof');

/**
 * Units that go on the roof: the connection of a rooftop unit, and the switch that feeds nothing
 * else. NEC 440.14 wants the disconnect in sight of the unit. Whole machines and lineups marked for the
 * roof stay below: they need a structure this plan knows nothing about.
 */
export function roofItems(items: Item[], flow: Flow): Set<string> {
  const out = new Set<string>();
  const loose = (it: Item) => it.req.base === 'load-box' || it.req.base === 'disconnect';
  for (const it of items) if (loose(it) && saysRoof(it)) out.add(it.key);
  for (const it of items) {
    const feeds = [...flow.down.get(it.key)!];
    if (it.req.base === 'disconnect' && feeds.length && feeds.every((k) => out.has(k)) && !it.roomText) out.add(it.key);
  }
  // without a building there is no roof
  return items.some((it) => !it.outdoor && !out.has(it.key)) ? out : new Set();
}
/** A charger on a post stands at a bay. */
export const atBay = (it: Item) => it.outdoor && it.req.base === 'load-box' && !it.roomText && it.req.ctx.ids.some((id) => node(it, id).load === 'ev-charger');

/** Two switches in a row, with room for the hand between them. */
const gapOf = (a: Item, b: Item) => Math.max(0.35, sideGap(a, b));

/** Rows along the back edge of the roof, all facing south. */
export function roofShapes(items: Item[]): Shape[] {
  const out: Shape[] = [];
  // the parapet side of a unit is as good as a wall to it
  const beside = Math.max(EDGE, ...items.map((it) => it.spec.clearance.side));
  const behind = Math.max(EDGE, ...items.map((it) => it.spec.clearance.rear));
  for (let per = 1; per <= items.length; per++) {
    const rows = Array.from({ length: Math.ceil(items.length / per) }, (_, r) => items.slice(r * per, (r + 1) * per));
    const long = (row: Item[]) => row.reduce((n, it, i) => n + it.w + (i ? gapOf(row[i - 1]!, it) : 0), 0);
    const spots: Spot[] = [];
    let z = behind;
    for (const row of rows) {
      const deep = Math.max(...row.map((it) => it.d));
      let x = beside;
      row.forEach((it, i) => {
        x += (i ? gapOf(row[i - 1]!, it) : 0) + it.w / 2;
        spots.push({ item: it, x, z: z + deep - it.d / 2, quarter: 0, front: 2 });
        x += it.w / 2;
      });
      z += deep + Math.max(...row.map((it) => frontNeed(it, 2).depth), ...row.map((it) => it.spec.clearance.rear)) + 0.05;
    }
    const need = Math.max(...rows.map(long)) + 2 * beside;
    const w = Math.max(3, need);
    const dx = (w - need) / 2;
    out.push({ w, d: z, lay: () => ({ spots: spots.map((s) => ({ ...s, x: s.x + dx })), lines: [], doorsAt: [] }) });
  }
  return out;
}
/** One bay for each charger, side by side, the car to the south of it. */
export function bayShape(items: Item[]): Shape {
  const wide = items.map((it) => Math.max(BAY.w, it.w + 2 * Math.max(0.4, it.spec.clearance.side)));
  const deep = Math.max(...items.map((it) => it.d));
  const back = Math.max(0.9, ...items.map((it) => it.spec.clearance.rear + 0.2));
  const front = Math.max(STOP, ...items.map((it) => frontNeed(it, 2).depth + 0.1));
  return {
    w: wide.reduce((a, b) => a + b, 0),
    d: back + deep + front + BAY.d,
    lay: () => {
      let x = 0;
      const spots = items.map((it, i): Spot => {
        x += wide[i]!;
        return { item: it, x: x - wide[i]! / 2, z: back + deep - it.d / 2, quarter: 0, front: 2 };
      });
      return { spots, lines: [], doorsAt: [] };
    },
  };
}

/** A strip of the roof among the rooms of a plan. */
export const isRoof = (r: Pick<PlanRoom, 'outdoor' | 'floorY'>) => r.outdoor && r.floorY > 1.5;
/** Ground in the open that has no fence: parking bays. */
export const isLot = (r: Pick<PlanRoom, 'outdoor' | 'floorY' | 'use'>) => r.outdoor && !isRoof(r) && r.use === 'general';
/** Space between a wall line and a pipe that goes through the floor above. */
export const OFF_WALL = WALL / 2 + 0.08;
