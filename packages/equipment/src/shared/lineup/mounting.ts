/** Sizes of molded case breakers. Kept apart from their drawing, so that specs can read them. */
import { inch } from './arrange';

/** Case length along the throw of the toggle, case width, and the mounting height a frame takes. */
interface Case {
  l: number;
  w: number;
  row: number;
}
const CASES: readonly [frame: number, c: Case][] = [
  [125, { l: 0.165, w: 0.092, row: inch(4.5) }],
  [250, { l: 0.2, w: 0.104, row: inch(4.5) }],
  [400, { l: 0.28, w: 0.14, row: inch(6) }],
  [600, { l: 0.33, w: 0.168, row: inch(7.5) }],
  [1200, { l: 0.41, w: 0.208, row: inch(9) }],
  // never grouped: it has a compartment of its own, so the row is only its width
  [2500, { l: 0.4125, w: 0.42, row: inch(18) }],
];
export const caseFor = (frame: number): Case => (CASES.find(([f]) => f >= frame) ?? CASES[CASES.length - 1]!)[1];
/** Frames from 400 A carry an electronic trip unit with a display; smaller ones a dial. */
export const hasDisplay = (frame: number) => frame >= 400;

/** Branch breaker of a lighting panel: 1 in high for each pole. */
export const BRANCH_L = 0.094;
export const branchH = (poles: number) => inch(poles);
