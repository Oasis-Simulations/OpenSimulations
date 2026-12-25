/** Cabinet sizes by rating, and the free space each of them asks for. Metres. */
export interface StsSize {
  w: number;
  h: number;
  d: number;
  /** controls door, breaker door, then plain bays for the switch and cables */
  control: number;
  breakers: number;
  bays: number;
  /**
   * The outlet for air in the roof, a grille: from the left side, from the rear, width and depth. null where
   * no document shows the roof of the cabinet; that one has fans.
   */
  exhaust: { left: number; rear: number; w: number; d: number } | null;
  /** a person works at the back as well */
  rearAccess: boolean;
  clearance: { front: number; rear: number; side: number; top: number };
}
/** 1.07 m in front, or the 42 in of the manual, which is the same. */
const FRONT = 1.07;
const small = { rearAccess: false, clearance: { front: FRONT, rear: 0, side: 0, top: 0.457 } } as const;
const compact = { exhaust: null, rearAccess: true, clearance: { front: FRONT, rear: FRONT, side: 0, top: 1.07 } } as const;
const wide = { exhaust: null, rearAccess: false, clearance: { front: FRONT, rear: 0.102, side: 0, top: 1.52 } } as const;
const deep = { exhaust: null, rearAccess: true, clearance: { front: FRONT, rear: FRONT, side: 0, top: 1.52 } } as const;

const ROWS: readonly [amps: number, size: StsSize][] = [
  [250, { w: 0.762, h: 1.95, d: 0.813, control: 0.342, breakers: 0.42, bays: 0, exhaust: { left: 0.1, rear: 0.303, w: 0.41, d: 0.325 }, ...small }],
  [600, { w: 0.965, h: 1.95, d: 0.813, control: 0.425, breakers: 0.54, bays: 0, exhaust: { left: 0.152, rear: 0.282, w: 0.506, d: 0.392 }, ...small }],
  [1200, { w: 1.168, h: 1.981, d: 0.864, control: 0.478, breakers: 0.69, bays: 0, ...compact }],
  [1600, { w: 2.286, h: 2.286, d: 0.914, control: 0.54, breakers: 0.794, bays: 1, ...wide }],
  [2000, { w: 3.048, h: 1.956, d: 1.524, control: 0.54, breakers: 0.794, bays: 2, ...deep }],
  [Infinity, { w: 4.572, h: 2.286, d: 0.914, control: 0.54, breakers: 0.794, bays: 4, ...wide }],
];
export const stsSize = (amps: number | null): StsSize => ROWS.find(([most]) => (amps ?? 400) <= most)![1];
