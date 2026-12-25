import type { Model, PartBox, UnitSpec, V3 } from '@openline3d/core';

interface Row {
  /** fan power, kW */
  kw: number;
  w: number;
  d: number;
  h: number;
  fans: number;
  /** nominal chilled water pipe size, mm */
  dn: number;
}
/** Downflow chilled water air handlers by input power; millimetres. */
const TABLE: readonly Row[] = [
  { kw: 1.7, w: 1180, d: 900, h: 2000, fans: 1, dn: 32 },
  { kw: 2.3, w: 1250, d: 1000, h: 2100, fans: 1, dn: 50 },
  { kw: 4.8, w: 1830, d: 1000, h: 2100, fans: 2, dn: 50 },
  { kw: 7.2, w: 2730, d: 1000, h: 2100, fans: 3, dn: 65 },
  { kw: 10.5, w: 3000, d: 1000, h: 2400, fans: 3, dn: 50 },
  { kw: 13.2, w: 3300, d: 1000, h: 2400, fans: 4, dn: 65 },
];
const DEFAULT_KW = 7;
const OD: Readonly<Record<number, number>> = { 32: 0.0422, 50: 0.0603, 65: 0.073 };
/** Room beside the cabinet for the chilled water valves. */
const VALVES = 0.34;

export interface CrahLayout {
  size: V3;
  fans: number;
  /** cabinet, left and right side */
  x0: number;
  x1: number;
  pipe: number;
  base: number;
  /** full height front doors, all of one width; the one at the right end is the electrical one */
  doors: number;
  /** strip at the right end of the roof where the supply enters */
  electrical: number;
}
export function crahLayout(model: Model, id: string): CrahLayout {
  const kw = model.nodes.get(id)?.node.rating?.kw ?? DEFAULT_KW;
  // drawings round fan power, so a rating up to 5 percent above a size still takes that size
  const t = TABLE.find((r) => r.kw * 1.05 >= kw) ?? TABLE[TABLE.length - 1]!;
  const h = t.h / 1000;
  const w = t.w / 1000 + VALVES;
  return { size: [w, h, t.d / 1000], fans: t.fans, x0: -w / 2 + VALVES, x1: w / 2, pipe: OD[t.dn]! / 2, base: 0.09, doors: Math.max(2, Math.round(t.w / 900)), electrical: 0.3 };
}
/** Display on the electrical door, at eye height. */
export const crahDisplay = (l: CrahLayout) => ({ x: l.x1 - (l.x1 - l.x0) / l.doors / 2, y: 1.56, w: 0.22, h: 0.15 });
/** Nameplate at the top of the first door. */
export const crahPlate = (l: CrahLayout) => ({ x: l.x0 + 0.24, y: l.size[1] - 0.2 });

export const crahSpec: UnitSpec = {
  kind: 'crah',
  title: 'Computer room air handler',
  siting: 'raised-floor',
  clearance: { front: 0.914, rear: 0, side: 0.3, top: 0.6 },
  rearAccess: false,
  resolve(ctx) {
    const id = ctx.ids[0]!;
    const l = crahLayout(ctx.model, id);
    const [, h, d] = l.size;
    const s = crahDisplay(l);
    const parts: PartBox[] = [
      { id, part: 'body', center: [0, h / 2, 0], size: l.size },
      { id, part: 'controller', center: [s.x, s.y, d / 2 - 0.005], size: [s.w, s.h, 0.01] },
      { id, part: 'nameplate', center: [crahPlate(l).x, crahPlate(l).y, d / 2 - 0.004], size: [0.28, 0.14, 0.004] },
    ];
    const at: V3 = [l.x1 - l.electrical / 2, h, -d * 0.2];
    return {
      size: l.size,
      parts,
      ports: [
        { id, end: 'line', at, entry: 'top' },
        { id, end: 'load', at, entry: 'top' },
      ],
      props: { fans: l.fans },
    };
  },
  sources: [
    {
      doc: 'Smardt chilled water air conditioner data sheet, models TRAC035AC to TRAC230AC, 2 pages',
      where: 'page 2, specifications; page 1 for the photograph',
      url: 'https://cdn.sanity.io/files/e1r156ge/production/c65b3d198d03062ca4de348f5e3da58d82b50f3b.pdf',
      fact: 'Input power, width, depth, height, number of fans and pipe size for six sizes, 1.7 to 13.2 kW, at 380 to 415 V and 50 Hz. The photograph shows plain dark doors of full height with small flush latches, and the display and the disconnect on the door at the right.',
      basis: 'verified',
    },
    {
      doc: 'Vertiv Liebert CW 38 to 181 kW installer and user guide SL-18060',
      where: 'PDF pages 107, 109, 110 and 141: drawings DPN002869, DPN003192 and DPN001628',
      url: 'https://www.vertiv.com/4a6b1a/globalassets/products/thermal-management/room-cooling/liebert-cw-038-181kw--chilled-water-cooling/cw-38-181-kw-installer-and-user-guide-sl-18060.pdf',
      fact: 'Downflow arrangement: air returns through filters in the top, crosses the coil and leaves through fans in the bottom; display and disconnect in the upper front, wide front panels, 914 mm clear in front, condensate line. Gives 889 mm depth and 1829 mm height, where the other sheet gives 1000 and 2100; the model follows the sheet that ties size to power.',
      basis: 'verified',
    },
    { doc: 'Common practice', fact: 'Chilled water valves beside the cabinet. Above 13.2 kW the largest size is used.', basis: 'typical' },
  ],
};
