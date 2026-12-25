import type { Model, PartBox, UnitSpec, V3 } from '@openline3d/core';

interface Row {
  /** largest nominal input power of this frame, kW */
  kw: number;
  l: number;
  w: number;
  h: number;
  /** in one machine */
  compressors: number;
  /** two complete machines side by side, joined by header pipes at the water end */
  twin?: true;
  /** nominal size of the water connections, evaporator and condenser, mm */
  dn: [number, number];
}
/** Water-cooled screw chillers by nominal input power; length, width and height in millimetres. */
const TABLE: readonly Row[] = [
  { kw: 57.2, l: 2742, w: 960, h: 1568, compressors: 1, dn: [125, 125] },
  { kw: 86.1, l: 2746, w: 970, h: 1693, compressors: 1, dn: [125, 125] },
  { kw: 96.6, l: 2763, w: 970, h: 1693, compressors: 1, dn: [125, 125] },
  { kw: 127.6, l: 3084, w: 1119, h: 1873, compressors: 1, dn: [150, 150] },
  { kw: 157.4, l: 3080, w: 1135, h: 1950, compressors: 1, dn: [200, 200] },
  { kw: 201.1, l: 4008, w: 1050, h: 1896, compressors: 2, dn: [200, 200] },
  { kw: 252.7, l: 4488, w: 1526, h: 2563, compressors: 1, dn: [200, 200] },
  { kw: 269.2, l: 4488, w: 1524, h: 2563, compressors: 1, dn: [200, 200] },
  { kw: 297.3, l: 4761, w: 1338, h: 2307, compressors: 2, dn: [200, 200] },
  { kw: 301, l: 4787, w: 1258, h: 2307, compressors: 2, dn: [200, 200] },
  { kw: 349.3, l: 4593, w: 2570, h: 1846, compressors: 2, twin: true, dn: [200, 250] },
  { kw: 392.3, l: 4602, w: 2570, h: 1896, compressors: 2, twin: true, dn: [200, 250] },
  { kw: 442.2, l: 5321, w: 2846, h: 2064, compressors: 2, twin: true, dn: [300, 300] },
  { kw: 489.2, l: 5359, w: 2932, h: 2064, compressors: 2, twin: true, dn: [300, 300] },
  { kw: 522.3, l: 5358, w: 2932, h: 2064, compressors: 2, twin: true, dn: [300, 300] },
  { kw: 570, l: 5422, w: 3066, h: 2307, compressors: 2, twin: true, dn: [300, 300] },
  { kw: 594.9, l: 5422, w: 3066, h: 2307, compressors: 2, twin: true, dn: [300, 300] },
];
const XW = 'https://www.carrier.com/commercial/en/my/media/30XW_tcm177-84440.pdf';
const DEFAULT_KW = 200;
/** outside diameter of steel pipe by nominal size, metres */
const OD: Readonly<Record<number, number>> = { 125: 0.1413, 150: 0.1683, 200: 0.2191, 250: 0.273, 300: 0.3239 };
/** Water connections of one machine of a twin: those of the single machine of the same capacity. */
const TWIN_DN = 200;
/** Length that the header pipes of a twin take at the water end. */
const HEADERS = 0.6;
/** Tube sheet to the end of the water connection. */
const NOZZLE = 0.42;

/** Closed water box beyond the tube sheet, and the disconnect knob in front of the cabinet: both end at the size in the table. */
const WATER_BOX = 0.183;
const KNOB = 0.073;

export interface ChillerLayout {
  size: V3;
  twin: boolean;
  /** in one machine */
  compressors: number;
  /** size of one machine; the same as `size` unless it is a twin */
  w: number;
  /** condenser and evaporator: radius over the paint or the insulation, height of the centre */
  rc: number;
  yc: number;
  re: number;
  ye: number;
  /** centre of both shells, front to back */
  zs: number;
  /** tube sheets, left and right */
  x0: number;
  x1: number;
  /** end with the water connections, and where they stop */
  nozzles: -1 | 1;
  mouth: number;
  /** radius of the pipes of one machine, evaporator and condenser */
  pipeE: number;
  pipeC: number;
  /** radius of the header pipes of a twin */
  headE: number;
  headC: number;
  cab: { x: number; y: number; z: number; w: number; h: number; d: number };
}
export function chillerLayout(model: Model, id: string): ChillerLayout {
  const kw = model.nodes.get(id)?.node.rating?.kw ?? DEFAULT_KW;
  const t = TABLE.find((r) => r.kw >= kw) ?? TABLE[TABLE.length - 1]!;
  const [l, wide, h] = [t.l / 1000, t.w / 1000, t.h / 1000];
  const w = t.twin ? wide / 2 : wide;
  const k = t.twin ? Math.min(h, 2.2) : h;
  const rc = k * 0.122;
  const re = k * 0.138;
  const yc = 0.1 + k * 0.025 + rc;
  const ye = yc + rc + k * 0.03 + re;
  const zs = -w / 2 + re + 0.13;
  const d = Math.min(0.42, w / 2 - (zs + re) - KNOB - 0.01);
  const mouth = -l / 2 + (t.twin ? HEADERS : 0);
  const cabH = h * 0.44;
  const cab = { x: l * 0.03 + (t.twin ? HEADERS / 2 : 0), y: ye + re * 0.55, z: w / 2 - KNOB - d / 2, w: Math.min(1.9, l * 0.42), h: cabH, d };
  return {
    size: [l, h, wide],
    twin: !!t.twin,
    compressors: t.compressors,
    w,
    rc,
    yc,
    re,
    ye,
    zs,
    x0: mouth + NOZZLE,
    x1: l / 2 - WATER_BOX,
    nozzles: -1,
    mouth,
    pipeE: OD[t.twin ? TWIN_DN : t.dn[0]]! / 2,
    pipeC: OD[t.twin ? TWIN_DN : t.dn[1]]! / 2,
    headE: OD[t.dn[0]]! / 2,
    headC: OD[t.dn[1]]! / 2,
    cab,
  };
}
/**
 * The rear machine of a twin in its own frame. It is turned round, so that its cabinet can be reached,
 * and its water connections are on the other hand: both machines meet the same headers.
 */
export const rearMachine = (l: ChillerLayout): ChillerLayout => ({
  ...l,
  x0: -l.x1,
  x1: -l.x0,
  nozzles: 1,
  mouth: -l.mouth,
  cab: { ...l.cab, x: -l.cab.x },
});
/** Offset of the front machine of a twin. */
export const frontZ = (l: ChillerLayout) => (l.twin ? l.w / 2 : 0);

export const chillerSpec: UnitSpec = {
  kind: 'chiller',
  title: 'Water-cooled chiller',
  siting: 'floor',
  clearance: { front: 1.07, rear: 0.9, side: 0.9, top: 0.9 },
  rearAccess: true,
  resolve(ctx) {
    const id = ctx.ids[0]!;
    const l = chillerLayout(ctx.model, id);
    const { size, cab, twin, compressors } = l;
    const z = cab.z + frontZ(l);
    const parts: PartBox[] = [
      { id, part: 'body', center: [0, size[1] / 2, 0], size },
      { id, part: 'controller', center: [cab.x, cab.y, z], size: [cab.w, cab.h, cab.d] },
      { id, part: 'nameplate', center: [cab.x - cab.w * 0.34, cab.y + cab.h * 0.32, z + cab.d / 2 + 0.004], size: [0.26, 0.13, 0.004] },
    ];
    const at: V3 = [cab.x + cab.w * 0.4, size[1], z - cab.d * 0.15];
    return {
      size,
      parts,
      ports: [
        { id, end: 'line', at, entry: 'top' },
        { id, end: 'load', at, entry: 'top' },
      ],
      props: { twin, compressors: compressors * (twin ? 2 : 1) },
    };
  },
  sources: [
    {
      doc: 'Carrier 30XW water-cooled liquid chiller catalogue, CAT_30XW_E-1709_12, September 2017',
      where: 'PDF pages 7 and 8, physical data',
      url: XW,
      fact: 'Length, width, height, compressors in each circuit and size of the water connections for nominal input power from 57.2 to 594.9 kW. Above 301 kW: one compressor on circuit A and one on circuit B in each of two modules, four in total, with connections of 200 and 250 mm or 300 mm',
      basis: 'verified',
    },
    {
      doc: 'Carrier 30XW water-cooled liquid chiller catalogue, CAT_30XW_E-1709_12, September 2017',
      where: 'Cover, PDF pages 4 and 5, guide specification on PDF pages 17 and 18',
      url: XW,
      fact: 'Condenser shell below, insulated evaporator above it, semi-hermetic twin screw compressors on top, control box with display and main disconnect on the front, grooved water connections at one end, one inlet and one outlet for each water circuit, liquid line with filter driers, sight glass and expansion valve',
      basis: 'verified',
    },
    {
      doc: 'Trane CenTraVac installation manual CVHE-SVX04K-EN, December 2023',
      where: 'Page 12',
      url: 'https://www.trane.com/Resources/Partners/fb799aab-2927-4547-9df9-325f08a26b53/documents/TCVHE-SVX04K-EN_1223.pdf',
      fact: '1.07 m clear in front of a unit mounted starter up to 600 V, 0.9 m above the unit, and room at one end to pull tubes',
      basis: 'verified',
    },
    {
      doc: 'Common practice',
      fact: 'Shell diameters and the place of each part inside the overall size are proportions, not makers dimensions. The catalogue has no drawing of a double machine: back to back machines and the run of the header pipes are ours. Above 594.9 kW the largest size is used',
      basis: 'typical',
    },
  ],
};
