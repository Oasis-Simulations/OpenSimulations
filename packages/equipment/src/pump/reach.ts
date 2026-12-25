/** How far the operator of a butterfly valve reaches. The layout and the drawing share these numbers. */
/** A valve of this pipe size and above has a gear. */
export const GEARED = 8;
export const WHEEL = 0.1;
export const RIM = 0.009;
/** From the middle of the pipe to the outside of the operator, along the stem. `od` is the lug circle. */
export const valveReach = (od: number, neck: number, geared: boolean) => od / 2 + neck + (geared ? 0.045 + WHEEL + RIM : 0.036);
/** From the middle of the pipe to the outside of the hand wheel, across the stem. */
export const WHEEL_REACH = 0.186;
