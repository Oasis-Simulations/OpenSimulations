/** Size tables of the motor driven machines. Inches unless a name says otherwise, as the drawings print them. */
import type { MotorFrame } from '../shared/nema';

export interface PumpRow {
  /** last motor frame height (NEMA D) this pump is paired with */
  maxD: number;
  /** nominal discharge and suction size, and the size of the suction riser on the diffuser */
  dis: number;
  suc: number;
  riser: number;
  /** shaft above the feet; shaft to discharge face; discharge centre to suction face; discharge centre beside the shaft */
  D: number;
  X: number;
  Y: number;
  Z: number;
  /** length from the shaft end to the suction face; width over the feet */
  CP: number;
  A: number;
  /** suction diffuser: centre to inlet, to bottom, to outlet face; overall length; outlet to support */
  sd: { a: number; b: number; c: number; d: number; e: number };
}
export const PUMPS: readonly PumpRow[] = [
  { maxD: 4.5, dis: 3, suc: 4, riser: 5, D: 7, X: 6, Y: 4.13, Z: 5, CP: 19.11, A: 8, sd: { a: 7.44, b: 4.2, c: 6.5, d: 11.59, e: 8.13 } },
  { maxD: 5.25, dis: 4, suc: 5, riser: 6, D: 8, X: 7.5, Y: 4.94, Z: 5.75, CP: 20.13, A: 11, sd: { a: 8, b: 4.81, c: 7.47, d: 13.23, e: 9.47 } },
  { maxD: 7, dis: 4, suc: 5, riser: 6, D: 10, X: 9.75, Y: 5.56, Z: 7.25, CP: 24.75, A: 16, sd: { a: 8, b: 4.81, c: 7.47, d: 13.23, e: 9.47 } },
  { maxD: 8, dis: 5, suc: 6, riser: 8, D: 11, X: 10.5, Y: 5.44, Z: 7.94, CP: 24.75, A: 16, sd: { a: 9, b: 5.71, c: 10, d: 16.48, e: 12.19 } },
  { maxD: 99, dis: 6, suc: 8, riser: 10, D: 12, X: 13.38, Y: 6.5, Z: 9.31, CP: 33.56, A: 23, sd: { a: 10.93, b: 6.99, c: 12.78, d: 21.12, e: 15.93 } },
];

/** Structural steel base by motor frame: width, length, height of the channel. */
const BASES: readonly [number, number, number, number][] = [
  [4.5, 12, 30, 3],
  [5.25, 17, 34, 3],
  [6.25, 18, 42, 4],
  [7, 18, 44, 4],
  [9, 18, 48, 4],
  [99, 22, 60, 4],
];
export const baseFor = (f: MotorFrame) => {
  const [, w, l, h] = BASES.find((b) => f.D <= b[0])!;
  return { w, l, h };
};

/** Nominal pipe size: outside diameter, class 125 flange outside diameter, butterfly valve face to face, stem height above the lug. */
export const PIPE: Readonly<Record<number, { od: number; flange: number; valve: number; stem: number }>> = {
  3: { od: 3.5, flange: 7.5, valve: 1.75, stem: 6.25 },
  4: { od: 4.5, flange: 9, valve: 2, stem: 7 },
  5: { od: 5.563, flange: 10, valve: 2.12, stem: 7.5 },
  6: { od: 6.625, flange: 11, valve: 2.12, stem: 8 },
  8: { od: 8.625, flange: 13.5, valve: 2.5, stem: 9.5 },
  10: { od: 10.75, flange: 16, valve: 2.5, stem: 10.75 },
};

/** Rotary screw air compressor packages by motor kW: length, width, height in millimetres. */
const COMPRESSORS: readonly [number, number, number, number][] = [
  [11, 686, 635, 1041],
  [22, 881, 820, 1274],
  [29, 1345, 880, 1612],
  [45, 1722, 920, 1659],
  [75, 2159, 1222, 1971],
  [132, 2337, 1372, 2039],
  [290, 2907, 2071, 2193],
];
export const compressorFor = (kw: number) => {
  const [, l, w, h] = COMPRESSORS.find((c) => c[0] * 1.02 >= kw) ?? COMPRESSORS[COMPRESSORS.length - 1]!;
  return { l: l / 1000, w: w / 1000, h: h / 1000 };
};

export interface FanRow {
  /** wheel size, inches */
  size: number;
  /** largest motor frame height it takes */
  maxD: number;
  /** shaft height for the top horizontal discharge, the one that is drawn; housing above, to the outlet side and to the other side of the shaft; outlet height */
  A: number;
  B: number;
  C: number;
  D: number;
  S: number;
  /** inlet sleeve diameter; base width; length along the shaft; housing width; housing centre to the inlet end */
  R: number;
  L: number;
  BB: number;
  CC: number;
  DD: number;
}
export const FANS: readonly FanRow[] = [
  { size: 12, maxD: 4.5, A: 18.5, B: 13.31, C: 14.25, D: 11.75, S: 13.375, R: 12.94, L: 18.75, BB: 36.31, CC: 9.75, DD: 11.19 },
  { size: 15, maxD: 5.25, A: 21.5, B: 16.69, C: 16.56, D: 14.75, S: 16.75, R: 16.19, L: 20.75, BB: 41.69, CC: 12.16, DD: 12.56 },
  { size: 18, maxD: 6.25, A: 24.25, B: 20, C: 18.875, D: 17.69, S: 20.06, R: 19.5, L: 27.75, BB: 49.25, CC: 14.6, DD: 13.625 },
  { size: 27, maxD: 7, A: 32.625, B: 29.81, C: 25.75, D: 26.375, S: 30.06, R: 28.94, L: 33.125, BB: 61.94, CC: 21.75, DD: 17.19 },
  { size: 33, maxD: 8, A: 40, B: 35.56, C: 30, D: 31.44, S: 35.69, R: 34.5, L: 47.25, BB: 70.94, CC: 26.03, DD: 19.31 },
  { size: 44, maxD: 9, A: 51.25, B: 47.94, C: 44.03, D: 42.63, S: 48.06, R: 46.63, L: 59.63, BB: 82.44, CC: 34.13, DD: 23.63 },
  { size: 54, maxD: 99, A: 47.75, B: 60.94, C: 53.06, D: 51.69, S: 58.625, R: 56.75, L: 69.5, BB: 97.06, CC: 42.56, DD: 27.375 },
];
