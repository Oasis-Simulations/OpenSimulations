/** Cabinet sizes by transformer rating, and the free space each of them asks for. Metres. */
export interface PduSize {
  w: number;
  h: number;
  d: number;
  /** door widths from left to right */
  doors: number[];
  /** the door with the monitor */
  monitor: number;
  /** the doors with a panelboard behind them */
  panels: number[];
  /**
   * `covers`: vented covers over the transformer with the doors above them, the roof is perforated.
   * `front`: tall doors with vent bands at the top and at the foot, front and rear, under a closed roof.
   * `sides`: tall doors over a louvred base band, louvres in both sides.
   */
  air: 'covers' | 'front' | 'sides';
  /** a person works at the back as well */
  rearAccess: boolean;
  clearance: { front: number; rear: number; side: number; top: number };
}
/** Service space in front and behind, as the documents ask above 150 V to ground. */
const BOTH = { air: 'covers', rearAccess: true, clearance: { front: 1.067, rear: 1.067, side: 0, top: 0.457 } } as const;
const ROWS: readonly [kva: number, size: PduSize][] = [
  [125, { w: 0.813, h: 1.959, d: 0.813, doors: [0.35, 0.463], monitor: 0, panels: [1], ...BOTH }],
  [225, { w: 1.118, h: 1.959, d: 0.813, doors: [0.36, 0.379, 0.379], monitor: 0, panels: [1, 2], ...BOTH }],
  [300, { w: 1.194, h: 1.995, d: 0.925, doors: [0.38, 0.407, 0.407], monitor: 0, panels: [1, 2], ...BOTH }],
  [
    500,
    { w: 1.511, h: 2.044, d: 1.092, doors: [0.62, 0.891], monitor: 0, panels: [1], air: 'front', rearAccess: false, clearance: { front: 1.067, rear: 0.127, side: 0, top: 0.533 } },
  ],
  [
    Infinity,
    {
      w: 2.138,
      h: 2.44,
      d: 1.069,
      doors: [0.663, 0.663, 0.812],
      monitor: 1,
      panels: [2],
      air: 'sides',
      rearAccess: false,
      clearance: { front: 1.067, rear: 0.152, side: 0.152, top: 0.457 },
    },
  ],
];
export const pduSize = (kva: number | null): PduSize => ROWS.find(([most]) => (kva ?? 150) <= most)![1];
