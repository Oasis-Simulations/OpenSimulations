import { inch } from '../shared/resolve';

/** Overall and cabinet sizes of a three-phase compartmental pad-mounted transformer, in metres. */
export interface PadSize {
  /** largest rating this row covers */
  kva: number;
  H: number;
  /** overall width, with side radiators where the row has them */
  W: number;
  /** overall depth, with rear radiators */
  D: number;
  /** width of the terminal compartments */
  cab: number;
  /** depth of the terminal compartments */
  cabD: number;
  /** width of the high-voltage door */
  hv: number;
  tankD: number;
}

const row = (kva: number, H: number, W: number, D: number, cab: number, cabD: number, hv: number, tankD: number): PadSize => ({
  kva,
  H: inch(H),
  W: inch(W),
  D: inch(D),
  cab: inch(cab),
  cabD: inch(cabD),
  hv: inch(hv),
  tankD: inch(tankD),
});

/**
 * Up to 2500 kVA: a design guide's table, with its 9 inch allowance for bayonet fuses.
 * Above: a second maker's table. Tank depths up to 2500 kVA come from the second table too.
 * That table prints its columns A and D under each other's letter. On its drawing A is the width and is the
 * sum of the two compartments, B and C; in all ten rows it is D that is this sum. So D is read as the width
 * and A as the height. The first maker's heights for these ratings, 74 to 97 in at 15 kV, agree with that.
 */
export const PAD_SIZES: readonly PadSize[] = [
  row(112.5, 59, 68, 39, 68, 20, 42, 19),
  row(150, 59, 68, 49, 68, 20, 42, 25),
  row(225, 59, 72, 53, 72, 20, 42, 27),
  row(300, 59, 72, 55, 72, 20, 42, 29),
  row(500, 59, 72, 61, 72, 20, 42, 33),
  row(750, 73, 72, 63, 72, 20, 42, 34),
  row(1000, 73, 72, 64, 72, 20, 42, 36),
  row(1500, 82, 89, 71, 72, 24, 42, 37),
  row(2000, 82, 101, 75, 72, 24, 42, 38),
  row(2500, 82, 101, 99, 72, 24, 42, 42),
  row(3000, 75, 82, 102, 82, 24, 42, 35),
  row(3750, 84, 82, 106, 82, 24, 42, 35),
  row(Infinity, 81, 83, 123, 83, 30, 43, 36),
];

/** The smallest rating of the first table. The row up to 112.5 kVA is its size. */
export const FIRST_KVA = 45;
/** The last rating that the second table prints. The row above 3750 kVA is its size. */
export const LAST_KVA = 5000;

/** No rating on the drawing: 500 kVA, the middle of the range. */
export const padSizeFor = (kva: number | null): PadSize => PAD_SIZES.find((p) => p.kva >= (kva && kva > 0 ? kva : 500))!;
