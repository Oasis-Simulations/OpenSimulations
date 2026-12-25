/** Enclosure sizes by rating. Metres. */
export interface AtsSize {
  w: number;
  h: number;
  d: number;
  mount: 'wall' | 'floor';
  sections: { use: 'transfer' | 'bypass' | 'power'; w: number }[];
}
/** From this depth on it is a power frame: sections with covers and a door each. A smaller one is a single door. */
export const DEEP = 1;
/** Middle of the nameplate: on the head cover of a deep frame, on the door of a small one. `h` and `d` are those of the unit. */
export const nameplateY = (mount: AtsSize['mount'], h: number, d: number) => h - (d >= DEEP ? 0.125 : mount === 'wall' ? 0.09 : h > 1.7 ? 0.2 : 0.12);
type Row = readonly [most: number, w: number, h: number, d: number, mount: AtsSize['mount']];
const FLOOR_600: Row = [600, 0.711, 1.473, 0.495, 'floor'];
const FIXED: readonly Row[] = [
  [200, 0.61, 0.813, 0.305, 'wall'],
  [400, 0.61, 1.168, 0.356, 'wall'],
  FLOOR_600,
  [1200, 1.016, 1.88, 0.495, 'floor'],
  [2000, 0.813, 2.286, 1.219, 'floor'],
  [3200, 1.118, 2.286, 1.219, 'floor'],
  [Infinity, 2.184, 2.286, 1.727, 'floor'],
];

/** `poles` counts: a four-pole switch above 260 A needs the box of the 600 A frame already at 400 A. */
export function atsSize(amps: number | null, bypassIsolation: boolean, poles: number | null = null): AtsSize {
  const a = amps ?? 400;
  if (bypassIsolation) {
    const large = a > 3200;
    const w = large ? 1.16 : 0.813;
    return {
      w: w * (large ? 3 : 2),
      h: 2.286,
      d: 1.524,
      mount: 'floor',
      sections: [{ use: 'transfer', w }, { use: 'bypass', w }, ...(large ? [{ use: 'power' as const, w }] : [])],
    };
  }
  const [, w, h, d, mount] = poles === 4 && a > 260 && a <= 600 ? FLOOR_600 : FIXED.find(([most]) => a <= most)!;
  return {
    w,
    h,
    d,
    mount,
    sections:
      w > 2
        ? [
            { use: 'transfer', w: 0.95 },
            { use: 'power', w: w - 0.95 },
          ]
        : [{ use: 'transfer', w }],
  };
}
