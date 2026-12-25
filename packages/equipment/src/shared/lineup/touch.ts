/**
 * Where a device of a lineup is read and where it is worked: its engraved plate, and its handle,
 * pushbuttons or toggle. The specs hand these boxes to the room, which puts the click and the tag by
 * them; the models draw at the same numbers. Pure, on the front plane: x from the middle of the
 * lineup, y from the floor.
 */
import type { Cell } from '@openline3d/core';
import type { Face } from './arrange';
import { caseFor } from './mounting';

export interface Spot {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Spots {
  plate: Spot;
  handle: Spot;
}
/** Left and right edge of the door or of the section that holds the cell. */
type Edges = readonly [l: number, r: number];

/** Bezel of a power circuit breaker on its door; charging handle, pushbuttons and racking port are inside it. */
export const BEZEL = { w: 0.352, h: 0.392 } as const;

/** Wiring trough cover above each breaker door of low-voltage switchgear, inside its compartment. */
export const LV_STRIP = 0.088;
export function lvSpots(c: Cell, [l, r]: Edges): Spots {
  const w = Math.min(0.26, (r - l) * 0.42);
  return {
    plate: { x: l + 0.05 + w / 2, y: c.y1 - LV_STRIP / 2, w, h: 0.062 },
    handle: { x: (l + r) / 2 - 0.028, y: (c.y0 + c.y1 - LV_STRIP) / 2, ...BEZEL },
  };
}

/** Middle of the relay, lamps and control switch below the top of their door. */
export const MV_CONTROLS = 0.31;
/** With the controls above, they sit in the door over the breaker, `above`. */
export function mvSpots(c: Cell, [l, r]: Edges, above: Cell | undefined): Spots {
  const x = (l + r) / 2;
  const y = above ? above.y1 - 0.3 : c.y1 - MV_CONTROLS;
  return { plate: { x, y: c.y1 - 0.075, w: 0.4, h: 0.085 }, handle: { x: x + 0.22, y: y - 0.045, w: 0.1, h: 0.1 } };
}

/** Height of the plate strip at the head of a breaker compartment. */
export const HEAD = 0.1;
/** Width of the covers over the wiring gutters beside a breaker column. */
export const GUTTER = 0.152;
/** An upright breaker needs a door as tall as its case; in a low compartment it lies flat. */
export const liesFlat = (c: Cell) => c.y1 - HEAD - c.y0 < caseFor(c.frameA ?? 0).l + 0.06;
/** One large breaker behind a hinged door. */
export function largeSpots(c: Cell, [l, r]: Edges, face: Face): Spots {
  const w = Math.min(0.34, (r - l) * 0.46);
  const k = caseFor(c.frameA ?? 0);
  const power = face === 'fixed' || face === 'drawout';
  return {
    plate: { x: l + 0.045 + w / 2, y: c.y1 - HEAD / 2, w, h: 0.072 },
    handle: { x: (l + r) / 2, y: (c.y0 + c.y1 - HEAD) / 2, ...(power ? BEZEL : liesFlat(c) ? { w: k.l, h: k.w } : { w: k.w, h: k.l }) },
  };
}
/** One breaker of a group: the breaker at the left between the gutters, its plate at the right. */
export function groupSpots(c: Cell, [l, r]: Edges): Spots {
  const k = caseFor(c.frameA ?? 0);
  const y = (c.y0 + c.y1) / 2;
  const x = l + GUTTER + 0.022 + k.l / 2;
  const e = r - GUTTER;
  const w = Math.min(0.25, e - 0.03 - (x + k.l / 2 + 0.014));
  return { plate: { x: e - 0.022 - w / 2, y, w, h: Math.min(0.066, (c.y1 - c.y0) * 0.6) }, handle: { x, y, w: k.l, h: k.w } };
}
/** A board, by the face that the breaker shows. */
export const boardSpots = (c: Cell, at: Edges, face: Face): Spots | null => (face === 'other' ? null : face === 'mccb' ? groupSpots(c, at) : largeSpots(c, at, face));

/** One plug-in unit of a motor control center: handle at the left, plate at the top. */
export function bucketSpots(c: Cell, [l, r]: Edges): Spots {
  const x0 = l + 0.135;
  const w = r - 0.05 - x0;
  return { plate: { x: x0 + w / 2, y: c.y1 - 0.05, w, h: 0.062 }, handle: { x: l + 0.075, y: c.y1 - 0.166, w: 0.082, h: 0.204 } };
}
