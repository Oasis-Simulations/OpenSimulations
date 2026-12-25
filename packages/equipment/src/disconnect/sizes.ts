import { inch } from '../shared/resolve';

export interface SwitchSize {
  /** frame amperes of the row, or null above the largest printed size */
  a: number | null;
  W: number;
  H: number;
  D: number;
  /** how far the side handle reaches out of the box, to the right and to the front */
  outX: number;
  outZ: number;
  /** height of the bottom of the box above the floor */
  y0: number;
}

type Row = readonly [a: number, H: number, W: number, D: number, handleW: number, handleD: number];
/** Safety switch, 3 pole, 600 V class, inches: box height, width, depth, then width and depth over the handle. */
const ROWS: readonly Row[] = [
  [30, 14.26, 6.64, 5.05, 9.01, 10.17],
  [60, 16.26, 9.15, 5.05, 11.53, 10.17],
  [100, 21.95, 9.64, 5.05, 12.01, 10.17],
  [200, 29.9, 14.62, 6.36, 16.98, 12.33],
  [400, 45.32, 22.4, 6.94, 23.404, 9.93],
  [600, 45.32, 22.4, 6.94, 23.404, 9.93],
  [800, 66.67, 38.4, 9.24, 39.96, 14.68],
  [1200, 66.67, 38.4, 9.24, 39.96, 14.68],
];
/** Enclosed molded case breaker, general purpose box for the wall, inches: height, width, depth. */
const BREAKER_ROWS: readonly (readonly [a: number, H: number, W: number, D: number])[] = [
  [225, 23.25, 8.56, 6.28],
  [250, 34.7, 10.92, 7.2],
  [600, 51.06, 21.87, 9.96],
  [1200, 63.5, 23, 17.5],
];
/** Above the printed sizes a switch is a floor-standing section. No single source: a common bolted pressure switch cabinet. */
const FLOOR = { H: 90, W: 40, D: 24 };

const TOP = 1.75;
const LOWEST = 0.15;

/** No rating on the drawing: the 100 A box. */
export function switchSizeFor(amps: number | null): SwitchSize {
  const r = ROWS.find((x) => x[0] >= (amps ?? 100));
  if (!r) return { a: null, W: inch(FLOOR.W), H: inch(FLOOR.H), D: inch(FLOOR.D), outX: 0.06, outZ: 0.13, y0: 0 };
  const H = inch(r[1]);
  return { a: r[0], W: inch(r[2]), H, D: inch(r[3]), outX: Math.max(0.045, inch(r[4] - r[2])), outZ: inch(r[5] - r[3]), y0: Math.max(LOWEST, TOP - H) };
}

/** The box of an enclosed breaker. Its toggle comes through the cover, so nothing reaches out at the side. */
export function breakerSizeFor(frame: number | null): SwitchSize {
  const r = BREAKER_ROWS.find((x) => x[0] >= (frame ?? 100));
  if (!r) return switchSizeFor(frame);
  const H = inch(r[1]);
  return { a: Math.min(r[0], frame ?? 100), W: inch(r[2]), H, D: inch(r[3]), outX: 0, outZ: 0.05, y0: Math.max(LOWEST, TOP - H) };
}

/** Conduit hub on top of the box: outside radius of the conduit by amperes, half inch at 30 A up to 4 in. */
export const hubRadius = (a: number | null) => (a === null ? 0.057 : a <= 30 ? 0.0135 : a <= 60 ? 0.021 : a <= 100 ? 0.024 : a <= 200 ? 0.03 : a <= 400 ? 0.045 : 0.057);
/** Height of that hub over the box. The unit ends there, where the conduit starts. */
export const HUB = 0.022;
/** Pivot of the side handle above the bottom of the box: about hand height, and clear of both ends of the side wall. */
export const leverY = (s: SwitchSize) => Math.max(s.H * 0.55, Math.min(s.H * 0.68, 1.35 - s.y0));
