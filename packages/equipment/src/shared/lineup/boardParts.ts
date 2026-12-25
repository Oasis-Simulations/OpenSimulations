/** Fronts of the compartments that the switchboard and the bypass cabinet share. */
import type { Cell } from '@openline3d/core';
import { deviceRating, fedFrom } from './arrange';
import { acb, acbBezel, lampBezels, lamps, ratingTile } from './breaker';
import { legend, METER, tripDisplay } from './instruments';
import type { Maker } from './maker';
import { mccbCase, mccbLive } from './mccb';
import { hasDisplay } from './mounting';
import { cover, door, grille, leaf, screw } from './steel';
import { groupSpots, GUTTER, HEAD, largeSpots, liesFlat } from './touch';

/** Vented covers above and below the mounting space. */
export function vents(m: Maker, i: number, foot: number) {
  const [l, r] = m.edges(i);
  const { b, h, p, zf } = m;
  cover(b, l, r, h - p.topBand, h, zf);
  cover(b, l, r, p.base, p.base + foot, zf);
  const w = r - l;
  grille(b, (l + r) / 2, p.base + foot / 2, w * 0.66, foot * 0.42, zf);
  // the head cover of the first section carries the title, so its vent sits in the strip above it
  if (i) grille(b, (l + r) / 2, h - p.topBand * 0.8, w * 0.66, p.topBand * 0.2, zf);
}

/** One large breaker behind a hinged door, with its plate and lamps above it. */
export function largeBreaker(m: Maker, i: number, c: Cell) {
  const id = c.id!;
  const [l, r] = m.edges(i);
  const { b, zf, tags } = m;
  const n = m.node(id);
  const top = c.y1 - HEAD;
  const face = m.p.faces[id]!;
  const { plate, handle } = largeSpots(c, [l, r], face);
  const { x: cx, y } = handle;
  cover(b, l, r, top, c.y1, zf);
  door(b, l, r, c.y0, top, zf);
  const from = n.role && n.role !== 'feeder' && n.role !== 'tie' ? fedFrom(m.model, id) : null;
  m.devicePlate(id, plate.x, plate.y, plate.w, plate.h, [deviceRating(n.node), from ? `FED FROM ${from}` : ''].filter(Boolean).join('   '));
  const lx = r - 0.125;
  const ly = c.y1 - HEAD / 2 + 0.009;
  lampBezels(b, lx, ly, zf, 0.058);
  m.live(id, lx, ly, (q, v) => lamps(q, v, 0, 0, 0, 0.058));
  m.lockAt(id, r - 0.04, y - 0.14);
  if (face === 'fixed' || face === 'drawout') {
    m.at(cx, y, acbBezel);
    const rate = ratingTile(tags, n);
    const trip = m.show(tripDisplay(id, m.model), 0.074, 0.042);
    m.live(id, cx, y, (q, v) => acb(q, v, tags, rate, m.screens, trip, face === 'drawout'));
  } else {
    mccbAt(m, id, c.frameA ?? 0, liesFlat(c), cx, y);
  }
}
function mccbAt(m: Maker, id: string, frame: number, flat: boolean, x: number, y: number) {
  const shape = { frame, flat };
  const screen = hasDisplay(frame) ? m.show(tripDisplay(id, m.model), 0.056, 0.032) : null;
  m.at(x, y, (b) => mccbCase(b, shape, m.tags, m.node(id), m.screens, screen));
  m.live(id, x, y, (q, v) => mccbLive(q, v, shape));
}

/** The gutter covers of a section with grouped breakers. */
export function gutters(m: Maker, i: number, y0: number, y1: number) {
  const [l, r] = m.edges(i);
  cover(m.b, l, l + GUTTER, y0, y1, m.zf);
  cover(m.b, r - GUTTER, r, y0, y1, m.zf);
}
/** One breaker of a group: a cover plate, the breaker at the left, its plate at the right. */
export function groupBreaker(m: Maker, i: number, c: Cell) {
  const [l, r] = m.edges(i);
  const { zf } = m;
  const a = l + GUTTER;
  const e = r - GUTTER;
  const id = c.id!;
  const { plate, handle } = groupSpots(c, [l, r]);
  const { y } = handle;
  leaf(m.b, a, e, c.y0, c.y1, zf);
  mccbAt(m, id, c.frameA ?? 0, true, handle.x, y);
  m.devicePlate(id, plate.x, plate.y, plate.w, plate.h, deviceRating(m.node(id).node));
  for (const sy of [-1, 1]) screw(m.b, e - 0.01, y + sy * ((c.y1 - c.y0) / 2 - 0.014), zf, 0.005);
}
/** Filler plates over the free mounting space. */
export function fillers(m: Maker, i: number, y0: number, y1: number) {
  const [l, r] = m.edges(i);
  const n = Math.max(1, Math.round((y1 - y0) / 0.1524));
  const h = (y1 - y0) / n;
  for (let k = 0; k < n; k++) m.filler(l + GUTTER, r - GUTTER, y0 + k * h, y0 + (k + 1) * h);
}
/** Meter door above a main. */
export function meterDoor(m: Maker, i: number, c: Cell, id: string) {
  const [l, r] = m.edges(i);
  const cx = (l + r) / 2;
  const y = (c.y0 + c.y1) / 2;
  door(m.b, l, r, c.y0, c.y1, m.zf);
  m.meterAt(id, cx, y);
  legend(m.b, m.tags, 'POWER METER', 0.1, 0.014, [cx, y + METER.h / 2 + 0.02, m.zf]);
}
