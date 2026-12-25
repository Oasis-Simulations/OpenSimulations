/**
 * The way of the three cables from their terminators to the ground, as numbers a test can check:
 * two come from the far side and pass behind the pole, one comes straight in, and all three go down
 * the pole under one U-guard that lies flat on the wood.
 */
import { levels, phaseX, poleR, type PoleClass } from './sizes';

export type P3 = [number, number, number];
export const CABLE_R = 0.0175;
/** Where the guard sits on the pole: on the right, a little to the rear, clear of the signs and the ground lead. */
export const GUARD_AZ = 0.6;
/** The 3 in guard: half its width inside, its height off the wood, one length, the flange on each side. */
export const GUARD = { half: 0.04, high: 0.082, length: 3.048, flange: 0.019 } as const;

/** A point beside the pole: `az` from the right hand towards the rear, `off` from the wood. */
export const beside = (p: PoleClass, y: number, az: number, off: number): P3 => {
  const r = poleR(p, y) + off;
  return [r * Math.cos(az), y, -r * Math.sin(az)];
};
/** The guard ends a hand below the neutral. */
export const guardTop = (p: PoleClass) => levels(p).neutral - 0.15;
/** Seats of the cables inside the guard: along the wood, and off it. */
const SEAT = [
  [0, 0.055],
  [0.02, 0.02],
  [-0.02, 0.02],
] as const;

/** Terminators stand on brackets in front of the arrester arm. */
export const terminatorAt = (p: PoleClass, i: number): P3 => [phaseX(p)[i]! - 0.12, levels(p).arr - 0.03, poleR(p, p.H) + 0.265];

/** A point of the ground lead, which goes down the front of the pole a little to the left. */
export const groundLead = (p: PoleClass, y: number): P3 => [-0.05, y, Math.sqrt(poleR(p, y) ** 2 - 0.0025) + 0.004];
/** The tail of an arrester, from under it to the top of the ground lead. */
export function groundTail(p: PoleClass, i: number): P3[] {
  const { arr } = levels(p);
  const [x, , z] = terminatorAt(p, i);
  const xa = x + 0.22;
  return [[xa, arr - 0.07, z], [xa * 0.7, arr - 0.2, z - 0.08], groundLead(p, arr - 0.24)];
}

export function cablePath(p: PoleClass, i: number): P3[] {
  const { arr, neutral } = levels(p);
  const k = (arr - neutral) / 1.524;
  const [u, v] = SEAT[i]!;
  const from = terminatorAt(p, i);
  const top = guardTop(p);
  const seat = (y: number) => beside(p, y, GUARD_AZ + u / (poleR(p, y) + v), v);
  const down: P3[] = [seat(top + 0.14), seat(top), seat(top - 0.2)];
  const start: P3[] = [
    [from[0], from[1] + 0.02, from[2]],
    [from[0] * 0.97, arr - 0.32 * k, from[2] * 0.92],
  ];
  if (i === 2) return [...start, [from[0] * 0.48, arr - 0.85 * k, 0.09], beside(p, arr - 1.2 * k, 0.32, v + 0.05), ...down];
  // the outer cable of the two comes in lower and lies on the outside all the way round
  const low = i ? 0 : 0.13;
  return [
    ...start,
    [from[0] * 0.5 - 0.1, arr - (0.7 + low) * k, 0.12],
    beside(p, arr - (0.96 + low) * k, 2.75, v + 0.05),
    beside(p, arr - (1.12 + low) * k, 2, v + 0.012),
    beside(p, arr - (1.28 + low / 2) * k, 1.25, v + 0.006),
    ...down,
  ];
}
