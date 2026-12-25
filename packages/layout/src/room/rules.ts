/**
 * The clearance rules the room follows, as numbers. Sources and reasons are in docs/ROOM-LAYOUT.md.
 * Depths are the foot values of the tables, because the rounded metric ones are a little smaller.
 */

import type { OneLine } from '@openline3d/core';

const FT = 0.3048;

/** Nominal system voltages of the United States, line to line and to neutral (ANSI C84.1), and what is printed on motors for them. */
const US_VOLTS = [
  115, 120, 200, 208, 230, 240, 277, 440, 460, 480, 575, 600, 2300, 2400, 4000, 4160, 4800, 6900, 7200, 7620, 7970, 8320, 12000, 12470, 13200, 13800, 14400, 20780, 22860, 23000,
  23900, 24940, 26400, 34500, 46000, 69000, 115000, 138000, 161000, 230000, 345000, 500000, 765000,
];
/** The voltage of a rack feed in a US data hall, and of a whole building elsewhere. */
const EITHER = 415;
const near = (v: number, list: readonly number[]) => list.some((n) => Math.abs(v - n) <= n * 0.01);
/**
 * What in a one-line says that the plant stands outside the United States, in words, or null. The
 * tables below are US rules, so the notes have to say so then.
 */
export function abroad(doc: OneLine): string | null {
  const ratings = [...doc.nodes, ...(doc.assemblies ?? [])].flatMap((n) => (n.rating ? [n.rating] : []));
  // a battery string has a voltage of its own everywhere
  const ac = [...doc.nodes.filter((n) => n.type !== 'battery'), ...(doc.assemblies ?? [])].flatMap((n) => [n.rating?.v, n.rating?.vSecondary]).filter((v): v is number => !!v);
  const known = [...new Set(ac)].sort((a, b) => a - b);
  const odd = known.filter((v) => !near(v, US_VOLTS) && v !== EITHER);
  if (known.includes(EITHER) && !known.some((v) => near(v, US_VOLTS))) odd.push(EITHER);
  const fifty = doc.hz === 50 || ratings.some((r) => r.hz === 50);
  if (!fifty && !odd.length) return null;
  const volts = odd.length ? `${odd.slice(0, 3).join(' V and ')} V` : null;
  return [fifty ? '50 Hz' : null, volts].filter(Boolean).join(' and ');
}

/** Walls are drawn this thick, centred on the edges of a room's rectangle. */
export const WALL = 0.2;
export const HALF_WALL = WALL / 2;

export const DOOR = { width: 0.915, double: 1.83, height: 2.13, gate: 2.4, gateHeight: 2.13 } as const;

/** Clear end of a row: wide enough for a door and for a person to pass someone at the gear. */
export const END_AISLE = 1.2;
/** End of a row beside a double door, where gear is moved in and out. */
export const MOVE_AISLE = 2.1;
export const CORRIDOR = 2.1;
/** Least width of a way past or behind gear. */
export const WALK = 0.92;
export const COLD_AISLE = 1.22;
export const HOT_AISLE = 1.2;
/** Across the rack rows, straight on from a double door. */
export const GEAR_AISLE = 1.95;
/** Generators and transformers stand at least this far from the building: working space and fire separation. */
export const YARD_SETBACK = 3.05;
export const YARD_EDGE = 1.5;
/**
 * The way through a door runs straight on for as far as a double door is wide, over the whole width of
 * the door: a person who leaves meets no cabinet, and gear on a cart can turn.
 */
export const WAY = DOOR.double;
/** From the fence with the gate to the first row of a yard. */
export const GATE_WAY = WAY + 0.07;

/** Large equipment: an entrance at each end of the working space. */
export const LARGE_AMPS = 1200;
export const LARGE_WIDTH = 1.83;
/** Personnel doors near gear of this rating open out and have panic hardware. */
export const PANIC_AMPS = 800;
export const BUSWAY_AMPS = 3000;

export type Condition = 2 | 3;

/** Nominal volts to ground up to `max`, then the depths in feet for conditions 1, 2 and 3. */
const TABLE_110_26: readonly [max: number, c1: number, c2: number, c3: number][] = [
  [150, 3, 3, 3],
  [600, 3, 3.5, 4],
  [1000, 3, 4, 5],
];
const TABLE_110_34: readonly [max: number, c1: number, c2: number, c3: number][] = [
  [2500, 3, 4, 5],
  [9000, 4, 5, 6],
  [25000, 5, 6, 9],
  [75000, 6, 8, 10],
  [Infinity, 8, 10, 12],
];

export interface Depth {
  depth: number;
  rule: string;
}

const feet = (v: number) => (v % 1 ? `${Math.floor(v)} ft 6 in` : `${v} ft`);

/** Depth of the working space for a line-to-line voltage. A solidly grounded wye system is assumed. */
export function workingDepth(volts: number, condition: Condition): Depth {
  const known = volts > 0;
  const vg = (known ? volts : 480) / Math.sqrt(3);
  // NEC 110.26 covers 1000 V to ground and below; this project draws the line at 1000 V line to line
  const high = volts > 1000;
  const rows = high ? TABLE_110_34 : TABLE_110_26;
  const row = rows.find((r) => vg <= r[0])!;
  const ft = row[condition];
  const depth = Math.ceil(ft * FT * 1000) / 1000;
  const v = known ? `${Math.round(vg)} V to ground` : 'voltage not given, taken as 480 V';
  return { depth, rule: `NEC ${high ? '110.34(A)' : '110.26(A)(1)'}, ${v}, condition ${condition}: ${feet(ft)} (${depth.toFixed(2)} m)` };
}

/** Least width of the working space: 30 in, or 3 ft above 1000 V. The equipment width when that is more. */
export const workingWidth = (volts: number, width: number) => Math.max(width, volts > 1000 ? 0.915 : 0.762);

export const r3 = (v: number) => {
  const r = Math.round(v * 1000) / 1000;
  return r === 0 ? 0 : r;
};
