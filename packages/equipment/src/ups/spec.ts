import { kva as kvaText, kw as kwText, volts, type Model, type PartBox, type ResolvedUnit, type UnitContext, type UnitPort, type UnitSpec } from '@openline3d/core';
import { factsOf, sourceOf, type Facts } from '../shared/critical/facts';
import { phasesOf, supplyWords } from './phases';
import { upsSize, type Bay, type UpsSize } from './sizes';

export interface PlacedBay {
  use: Bay['use'];
  x0: number;
  x1: number;
}
export interface UpsProps extends Record<string, unknown> {
  facts: Facts;
  rating: string | null;
  phases: 1 | 3 | null;
  /** voltage of the output, when the document gives one of its own */
  output: string | null;
  cabinets: { x0: number; x1: number; bays: PlacedBay[] }[];
  exhaust: UpsSize['exhaust'];
  /** tag of the source on each connection, or null when the document has none */
  input: string | null;
  bypass: string | null;
  battery: string | null;
  display: { x: number; y: number; w: number; h: number };
  /** an emergency power-off button on the door */
  stop: boolean;
  gland: { x: number; z: number; w: number; d: number };
}

/** Everything on the battery connection: with two batteries the plate must not name one of them alone. */
function batteriesOf(model: Model, id: string): string | null {
  const tags = model.links.filter((l) => l.b === `${id}#dc`).map((l) => model.nodes.get(l.edge.from)!.tag);
  return tags.length > 3 ? `${tags.length} connections` : tags.join(', ') || null;
}

/** Rows of the rating plate. What nobody gave has no row and no word. */
export function plateOf(p: UpsProps): [string, string][] {
  const { facts } = p;
  const rows: [string, string][] = [];
  if (p.rating) rows.push(['Rating', p.rating]);
  if (facts.volts) rows.push([p.output ? 'Input' : 'Voltage', supplyWords(facts.volts, p.phases, facts.hz)]);
  if (p.output) rows.push(['Output', supplyWords(p.output, p.phases, facts.hz)]);
  if (p.input) rows.push(['Input from', p.input]);
  if (p.bypass) rows.push(['Bypass from', p.bypass]);
  if (p.battery) rows.push(['Battery', p.battery]);
  if (facts.feeds) rows.push(['Feeds', facts.feeds]);
  return rows;
}

function resolve(ctx: UnitContext): ResolvedUnit {
  const id = ctx.ids[0]!;
  const { node } = ctx.model.nodes.get(id)!;
  const r = node.rating;
  const size = upsSize(r?.kva ?? (r?.kw ? r.kw / 0.95 : null));
  const w = size.cabinets.flat().reduce((s, b) => s + b.w, 0);
  const { h, d } = size;
  let x = -w / 2;
  const cabinets = size.cabinets.map((bays) => {
    const x0 = x;
    const placed = bays.map((b): PlacedBay => ({ use: b.use, x0: x, x1: (x += b.w) }));
    return { x0, x1: x, bays: placed };
  });
  const control = cabinets[0]!.bays[0]!;
  const cx = (control.x0 + control.x1) / 2;
  const display = { x: cx, y: 1.5, w: 0.3, h: 0.2 };
  // conductors land over the input and output doors or the wiring cabinet when the unit has them, else over the controls
  const io = cabinets.flatMap((k) => k.bays).filter((b) => b.use === 'io' || b.use === 'wiring');
  const land = io.length ? { x0: io[0]!.x0, x1: io[io.length - 1]!.x1 } : control;
  // clear of the caps of the lifting eyes in the corners
  const narrow = io[0]?.use === 'wiring';
  const gland = narrow
    ? { x: (land.x0 + land.x1) / 2, z: -d / 2 + 0.451 + 0.25, w: land.x1 - land.x0 - 0.042, d: 0.5 }
    : { x: (land.x0 + land.x1) / 2, z: -d / 2 + 0.22, w: Math.min(land.x1 - land.x0 - 0.16, 0.9), d: 0.3 };
  // a narrow plate takes the conductors one behind the other
  const at = (k: number): UnitPort['at'] => (narrow ? [gland.x, h, gland.z + gland.d * (0.5 - k)] : [gland.x + gland.w * (k - 0.5), h, gland.z]);

  const props: UpsProps = {
    facts: factsOf(ctx.model, id),
    rating: r?.kva && r.kw ? `${kvaText(r.kva)} / ${kwText(r.kw)}` : r?.kva ? kvaText(r.kva) : r?.kw ? kwText(r.kw) : null,
    phases: phasesOf(ctx.model, id),
    output: r?.vSecondary ? volts(r.vSecondary) : null,
    cabinets,
    exhaust: size.exhaust,
    input: sourceOf(ctx.model, id, 'input'),
    bypass: sourceOf(ctx.model, id, 'bypass'),
    battery: batteriesOf(ctx.model, id),
    display,
    // the cabinets up to 250 kVA have terminals for a button on the wall and none on the door
    stop: size.exhaust === 'top',
    gland,
  };
  const parts: PartBox[] = [
    { id, part: 'body', center: [0, h / 2, 0], size: [w, h, d] },
    { id, part: 'controller', center: [display.x, display.y, d / 2 + 0.004], size: [display.w, display.h, 0.02] },
    { id, part: 'nameplate', center: [cx, h - 0.17, d / 2 + 0.002], size: [0.3, 0.09, 0.006] },
  ];
  // The three line ports of one id tell the route builder where to land each conductor. The order
  // is fixed: input first, then bypass, then the battery. The output is the only load port.
  const ports: UnitPort[] = [
    { id, end: 'line', at: at(0.14), entry: 'top' },
    { id, end: 'line', at: at(0.38), entry: 'top' },
    { id, end: 'line', at: at(0.62), entry: 'top' },
    { id, end: 'load', at: at(0.86), entry: 'top' },
  ];
  return { size: [w, h, d], parts, ports, props, clearance: size.clearance };
}

export const upsSpec: UnitSpec = {
  kind: 'ups',
  title: 'Double-conversion UPS',
  siting: 'floor',
  // the size table has the free space of each cabinet
  clearance: { front: 1.07, rear: 0.254, side: 0, top: 0.61 },
  rearAccess: false,
  resolve,
  sources: [
    {
      doc: 'Eaton 93PM UPS 480 V three-wire, 100 kW frame, installation and operation manual 164000227, revision 15',
      where: 'PDF page 29, table 4; page 30, figure 3; pages 32 and 33, figures 5 and 6; page 77, remote emergency switch',
      url: 'https://automotive.eaton.com/content/dam/eaton/products/backup-power-ups-surge-it-power-distribution/backup-power-ups/eaton-93pm-ups/manuals/eaton-93pm-100-ups-P-164000227.pdf',
      fact: '480 V cabinet 560 x 1067 x 1880 mm (width, depth, height), 762 mm wide with the wiring sidecar that conductors from the top need. Air leaves at the rear: 254 mm free behind, 914 in front, 457 above. The emergency switch is a separate one on a wall.',
      basis: 'verified',
    },
    {
      doc: 'Eaton 93PM Gen 2 250 kW UPS installation and operation manual P-164001031, revision 04',
      where: 'PDF page 28, table 2; page 29, table 5; pages 30 to 32, figure 3 and the figures of the sidecar; page 112, remote emergency switch',
      url: 'https://automotive.eaton.com/content/dam/eaton/products/backup-power-ups-surge-it-power-distribution/backup-power-ups/eaton-93pm-ups/93pm-480v/eaton-93pm-480v-gen2-250kw-ups-manual-p-164001031.pdf',
      fact: '480 V, 50 to 250 kW: 560 x 1067 x 1880 mm, 875 mm wide with the wiring sidecar for conductors from the top. The same free space as the smaller frame.',
      basis: 'verified',
    },
    {
      doc: 'Vertiv Liebert EXL S1 installer guide, 250 to 1200 kVA, 60 Hz, 2025',
      where: 'PDF pages 45 to 47, table 5.2; section 2.4.2; outline notes on PDF pages 63 and 69',
      url: 'https://www.vertiv.com/globalassets/products/critical-power/uninterruptible-power-supplies-ups/liebert-exl-s1-ups-250-1200kva-single--multi-module-installation-manual.pdf',
      fact: 'At 480 V without options, 250 to 400 kVA: 1300 wide, 500 and 600: 1600, 625 to 800: 2002, 1000 to 1200: 2654, all 914 deep and 2009 high. No grilles at the sides or the rear, no access from the rear. 610 mm free above and about 1270 mm in front for service. Listed to UL 1778, 5th edition. Options add 300 to 780 mm of width, which is not drawn. There is no outline drawing for 1000 to 1200 kVA.',
      basis: 'verified',
    },
    {
      doc: 'Schneider Galaxy VX with 1500 kW I/O cabinet, installation manual 990-5783M',
      where: 'PDF page 39',
      url: 'https://download.schneider-electric.com/files?p_Doc_Ref=SPD_MBPN-ADZJ3H_EN',
      fact: 'Input and output cabinet 2000 wide plus 600 mm power cabinets, 1970 high, 900 deep: 4400 mm in all at 1000 kVA, 5000 at 1250, 5600 at 1500, 6200 at 1750. 530 mm free above, 1020 mm in front. May stand against a wall.',
      basis: 'verified',
    },
    {
      doc: 'Mitsubishi 9900D facility planner U-ENS00080',
      where: 'page 1, table',
      url: 'https://mitsubishicritical.com/wp-content/uploads/2025/02/u-ens00080-9900d-facility-planner.pdf',
      fact: '1200 kVA is 3.40 m and 1500 kVA 4.30 m wide, 2.05 m high. The unit here is 2.65 m and 5.6 m.',
      basis: 'verified',
    },
    {
      doc: "Mitsubishi 9900D owner's manual U-ENM00055",
      where: 'PDF page 18, figure 1.4, and PDF page 24, section 2.2 item 7. The manual has no lasting address on record',
      fact: 'Fans on the roof, levelling feet, display at eye height. An emergency power-off button beside the operation panel of units of 300 to 1200 kVA.',
      basis: 'verified',
    },
    {
      doc: 'Toshiba G9000 installation and operation manual 61480-014, revision F, August 2015',
      where: 'PDF page 30, table 3-4; PDF page 33; PDF page 37, section 4.2 item 7',
      url: 'https://cigroup-us.com/wp-content/uploads/2022/02/Toshiba/G9000/Toshiba_G9000_Installation_and_Operation_Manual.pdf',
      fact: '480 V: 100 kVA 700 mm, 160 and 225 kVA 900 mm, 300 kVA 1300 mm, 500 kVA 1800 mm, 750 kVA 2300 mm wide, 833 deep. Cables from below, above or the left. No free space behind, 25 mm at the sides. An emergency power-off button among the controls of the front.',
      basis: 'verified',
    },
    {
      doc: 'ABB TLE Series 160 to 500 kVA UL S2B installation guide 4NWD005336, revision A, March 2020',
      where: 'page 15',
      url: 'https://library.e.abb.com/public/01e2246dead74d6d8e4ba3c303255c99/ABB_UPS_ISG_TLE_SUL_M16_M50_2bU_REV-A.pdf',
      fact: '160 to 250 kVA 1120 mm and 300 to 500 kVA 1620 mm wide, 865 deep, 1905 high. The rear may stand against a wall.',
      basis: 'verified',
    },
    {
      doc: 'NFPA 70 (NEC) 110.26(A)(1)',
      where: 'table of working spaces. Not opened for this unit',
      fact: 'Working space in front of equipment of 151 to 600 V to ground: 1.07 m facing a grounded wall.',
      basis: 'typical',
    },
  ],
};
