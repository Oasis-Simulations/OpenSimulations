import { inch } from '../shared/resolve';

export interface PoleClass {
  /** highest line-to-line volts this row covers */
  v: number;
  /** `primary`: crossarm, cutouts and cable riser. `secondary`: rack and weatherhead. */
  form: 'primary' | 'secondary';
  /** pole top above grade */
  H: number;
  arm: number;
  /** distance from the pole to the first cutout, then between cutouts */
  clear: number;
  pitch: number;
  /** cutout and terminator insulation length */
  insul: number;
  /** dead-end insulator length */
  strain: number;
  sheds: number;
}

const FT = 0.3048;
/** Set depth of a wood pole: a tenth of its length plus two feet. */
const above = (feet: number) => (feet - (feet * 0.1 + 2)) * FT;

export const POLES: readonly PoleClass[] = [
  { v: 1000, form: 'secondary', H: above(35), arm: 0, clear: 0, pitch: 0, insul: 0, strain: 0, sheds: 0 },
  { v: 15000, form: 'primary', H: above(45), arm: 10 * FT, clear: inch(24), pitch: inch(28), insul: 0.3, strain: 0.36, sheds: 5 },
  { v: 25000, form: 'primary', H: above(45), arm: 10 * FT, clear: inch(24), pitch: inch(30), insul: 0.4, strain: 0.46, sheds: 7 },
  { v: 36000, form: 'primary', H: above(50), arm: 10 * FT, clear: inch(24), pitch: inch(30), insul: 0.52, strain: 0.62, sheds: 9 },
  { v: Infinity, form: 'primary', H: above(60), arm: 12 * FT, clear: inch(28), pitch: inch(38), insul: 0.75, strain: 0.95, sheds: 13 },
];
export const poleFor = (volts: number): PoleClass => POLES.find((p) => p.v >= (volts > 0 ? volts : 12470))!;

/** Heights of the dead-end form of the riser standard, page 3: centre phase on the pole itself, phase arm, cutout arm, arrester arm, neutral. */
export function levels(p: PoleClass) {
  const k = p.v > 36000 ? 1.35 : 1;
  const arm = p.H - inch(12) * k;
  const cut = arm - inch(42) * k;
  const arr = cut - inch(60) * k;
  return { centre: p.H - inch(4), arm, cut, arr, neutral: arr - inch(60) * k };
}
/** Where the three cutouts sit along the arm: two on one side of the pole, one on the other. */
export const phaseX = (p: PoleClass): readonly number[] => [-(p.clear + p.pitch), -p.clear, p.clear + p.pitch];

/** Conduit of the low-voltage form, on brackets beside the pole. */
export const RISER = { x: 0.19, r: 0.0635 } as const;

/**
 * Width and depth of what stands on the pole, and how far the pole is from the middle of that box.
 * A pole with a riser alone is wider on the side of the riser. The incoming span leaves over the rear
 * and is not part of the size.
 */
export function footprint(p: PoleClass): { W: number; D: number; x: number } {
  if (p.form === 'primary') return { W: p.arm, D: 1.174, x: 0 };
  const left = poleR(p, 0);
  const right = RISER.x + 0.05 + RISER.r + 0.016;
  return { W: left + right, D: 0.33, x: (left - right) / 2 };
}
export const poleR = (p: PoleClass, y: number) => 0.098 + (0.158 - 0.098) * (1 - y / p.H);
