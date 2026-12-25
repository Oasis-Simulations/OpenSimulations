import type { Model, PartBox, UnitPort, UnitSpec, V3 } from '@openline3d/core';

/** One cabinet, metres. */
export const CABINET = { w: 0.6, d: 1.2 };
/** 1.75 in, the height unit of a 19 in rack */
export const U = 0.04445;
const H42 = 2.011;
const KW_PER_CABINET = 12;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : null);

export interface RackLayout {
  /** cabinets that are drawn */
  racks: number;
  /** cabinets that the document gives, or null: then the number drawn is a guess from the load and stands on no sign */
  given: number | null;
  units: number;
  size: V3;
  /** the feeds that the document draws; a cabinet has a rack PDU for each of them */
  feeds: readonly Feed[];
}
export type Feed = 'A' | 'B';
/** The terminal of each cord, in the order of the drawing: `feedA`, `feedB`. The model gives a cord without a port the first one that is free. */
export const cordsOf = (model: Model, id: string): string[] => (model.incoming.get(id) ?? []).map((e) => model.links.find((l) => l.edge.id === e.id)!.b.slice(id.length + 1));
/** The sides that have a cord. A row without any is drawn with an A side. */
function feedsOf(model: Model, id: string): Feed[] {
  const cords = cordsOf(model, id);
  const feeds = (['A', 'B'] as const).filter((f) => cords.includes(`feed${f}`));
  return feeds.length ? feeds : ['A'];
}
export function rackLayout(model: Model, id: string): RackLayout {
  const node = model.nodes.get(id)?.node;
  const kw = node?.rating?.kw;
  const fromKw = kw ? Math.ceil(kw / KW_PER_CABINET) : null;
  const given = count(node?.params?.racks);
  const racks = clamp(given ?? fromKw ?? 10, 1, 40);
  const units = clamp(count(node?.params?.u) ?? 42, 42, 48);
  return { racks, given, units, size: [racks * CABINET.w, H42 + (units - 42) * U, CABINET.d], feeds: feedsOf(model, id) };
}
/** Middle of cabinet `i`, counted from the left as you face the doors. */
export const cabinetX = (racks: number, i: number) => (i - (racks - 1) / 2) * CABINET.w;

/** The two rack PDUs, seen from the rear: A on the left hand, B on the right. */
export const PDU = { w: 0.056, h: 1.638, d: 0.0444, x: 0.246, z: -0.492 };
export const pduY = (h: number) => 0.1 + (h - 0.2) / 2;

/** Cable entries in the roof of one cabinet and the perforated field between them. Read off a photograph. */
export const ROOF = { x: 0.2, w: 0.11, d: 0.15, z: [-0.43, 0, 0.43], field: [0.25, 0.96] } as const;

/** The sign at each end of the row, metres. */
export const SIGN = { y: 1.6, w: 0.4, h: 0.2 };

export const rackRowSpec: UnitSpec = {
  kind: 'rack-row',
  title: 'Server rack row',
  siting: 'raised-floor',
  clearance: { front: 1.2, rear: 0.9, side: 0, top: 0.5 },
  rearAccess: true,
  resolve(ctx) {
    const id = ctx.ids[0]!;
    const { racks, units, size, feeds } = rackLayout(ctx.model, id);
    const [w, h] = size;
    const parts: PartBox[] = [
      { id, part: 'body', center: [0, h / 2, 0], size },
      ...[-1, 1].map((s): PartBox => ({ id, part: 'nameplate', center: [s * (w / 2 - 0.002), SIGN.y, 0], size: [0.004, SIGN.h, SIGN.w], normal: [s, 0, 0] })),
    ];
    // facing the rear, the left hand is +x
    const x0 = cabinetX(racks, 0);
    const side = (f: Feed) => (f === 'A' ? 1 : -1);
    for (const f of feeds) parts.push({ id, part: `feed${f}`, center: [x0 + side(f) * PDU.x, pduY(h), PDU.z], size: [PDU.w, PDU.h, PDU.d], normal: [0, 0, -1] });
    // each feed comes down through a rear entry of its own side
    const z = ROOF.z[0];
    const ports: UnitPort[] = [
      ...feeds.map((f): UnitPort => ({ id, end: 'line', at: [x0 + side(f) * ROOF.x, h, z], entry: 'top' })),
      { id, end: 'load', at: [x0, h, z], entry: 'top' },
    ];
    return { size, parts, ports, props: { racks, units } };
  },
  sources: [
    {
      doc: 'Lenovo Press LP1498, 42U and 48U heavy duty rack cabinets, product guide',
      where: 'PDF page 18, table 15',
      url: 'https://lenovopress.lenovo.com/lp1498.pdf',
      fact: '42U cabinet 2011 mm and 48U cabinet 2277 mm high, 600 mm wide, 1200 mm deep.',
      basis: 'verified',
    },
    {
      doc: 'FS GR600 42U 600 x 1100 mm server cabinet data sheet',
      where: 'pages 2 to 4',
      url: 'https://img-en.fs.com/file/datasheet/42u-server-cabinet-datasheet.pdf',
      fact: 'Perforated front door, split perforated rear doors, brackets for two vertical PDUs, lockable side panels in halves, six brush covered openings in the roof, three on each side of a perforated field, levelling feet, EIA RS-310-D rails. It is at most 2037 mm high and 1100 mm deep; the model takes the size of the other cabinet.',
      basis: 'verified',
    },
    {
      doc: 'Vertiv 01230401 rack PDU data sheet',
      where: 'page 1, mechanical',
      url: 'https://vertiv.com/49343f/globalassets/products/critical-power/power-distribution/vertiv-rack-mount-pdu-01230401-data-sheet.pdf',
      fact: 'Vertical rack PDU 1638 x 56 x 44.4 mm with 18 C13 and 6 C19 outlets. It is a 32 A unit of the 400 V class. Only its size and outlets are used here; a 480/208 V site takes the model for its own voltage.',
      basis: 'verified',
    },
    {
      doc: 'Common practice',
      fact: 'About 12 kW per cabinet when the drawing does not give the number of cabinets.',
      basis: 'typical',
    },
  ],
};
