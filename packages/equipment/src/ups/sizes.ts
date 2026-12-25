/** Cabinet sizes by rating, from documents for 480 V, and the free space each of them asks for. Metres. */
export interface Bay {
  use: 'control' | 'power' | 'io' | 'wiring';
  w: number;
}
export interface UpsSize {
  /** separate cabinets, left to right, each with its own bays */
  cabinets: Bay[][];
  h: number;
  d: number;
  /** where the air leaves: through the back, or through the roof with a closed back */
  exhaust: 'rear' | 'top';
  clearance: { front: number; rear: number; side: number; top: number };
}
const c = (w: number): Bay => ({ use: 'control', w });
const p = (w: number): Bay => ({ use: 'power', w });
const io = (w: number): Bay => ({ use: 'io', w });
/** narrow cabinet beside the small units through which the power cables come down from the roof */
const wiring = (w: number): Bay => ({ use: 'wiring', w });

/** 1.07 m is the working space of NFPA 70 at this voltage; the documents of these units ask for less. */
const REAR_EXHAUST = { h: 1.88, d: 1.067, exhaust: 'rear', clearance: { front: 1.07, rear: 0.254, side: 0, top: 0.457 } } as const;
const TOP_EXHAUST = { h: 2.009, d: 0.914, exhaust: 'top', clearance: { front: 1.27, rear: 0, side: 0, top: 0.61 } } as const;

const ROWS: readonly [kva: number, size: UpsSize][] = [
  [100, { cabinets: [[c(0.56)], [wiring(0.202)]], ...REAR_EXHAUST }],
  [250, { cabinets: [[c(0.56)], [wiring(0.315)]], ...REAR_EXHAUST }],
  [400, { cabinets: [[c(0.6), p(0.7)]], ...TOP_EXHAUST }],
  [600, { cabinets: [[c(0.6), p(0.5), p(0.5)]], ...TOP_EXHAUST }],
  [800, { cabinets: [[c(0.742), p(0.63), p(0.63)]], ...TOP_EXHAUST }],
  [1200, { cabinets: [[c(0.742), p(0.63), p(0.63), p(0.652)]], ...TOP_EXHAUST }],
];
/** Above 1200 kVA: one input, output and controls cabinet, then one power cabinet for each 250 kVA. */
const IO_CABINET: Bay[] = [c(0.64), io(0.68), io(0.68)];
const MODULE_KVA = 250;
const MOST_MODULES = 8;

export function upsSize(kva: number | null): UpsSize {
  const want = kva ?? 500;
  const row = ROWS.find(([most]) => want <= most);
  if (row) return row[1];
  const n = Math.min(MOST_MODULES, Math.ceil(want / MODULE_KVA - 0.01));
  return {
    cabinets: [IO_CABINET, ...Array.from({ length: n }, () => [p(0.6)])],
    h: 1.97,
    d: 0.9,
    exhaust: 'top',
    clearance: { front: 1.07, rear: 0, side: 0, top: 0.53 },
  };
}
