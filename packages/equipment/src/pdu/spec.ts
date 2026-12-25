import { kva as kvaText, kw as kwText, volts, type PartBox, type ResolvedUnit, type UnitContext, type UnitPort, type UnitSpec } from '@openline3d/core';
import { factsOf, type Facts } from '../shared/critical/facts';
import { phasesOf, supplyWords } from '../ups/phases';
import { pduSize, type PduSize } from './sizes';

export interface PduProps extends Record<string, unknown> {
  facts: Facts;
  rating: string | null;
  phases: 1 | 3 | null;
  primary: string | null;
  secondary: string | null;
  control: { x0: number; x1: number };
  /** doors with a panelboard behind them */
  doors: { x0: number; x1: number }[];
  /** the door of the transformer section, where it has one of its own */
  plain: { x0: number; x1: number }[];
  air: PduSize['air'];
  display: { x: number; y: number; w: number; h: number };
}

/** Rows of the rating plate. What nobody gave has no row and no word. */
export function plateOf(p: PduProps): [string, string][] {
  const { facts } = p;
  const rows: [string, string][] = [];
  if (p.rating) rows.push(['Rating', p.rating]);
  if (p.primary) rows.push(['Input', supplyWords(p.primary, p.phases, facts.hz)]);
  if (p.secondary) rows.push(['Output', supplyWords(p.secondary, p.phases, facts.hz)]);
  if (facts.fedFrom) rows.push(['Fed from', facts.fedFrom]);
  if (facts.feeds) rows.push(['Feeds', facts.feeds]);
  return rows;
}

function resolve(ctx: UnitContext): ResolvedUnit {
  const id = ctx.ids[0]!;
  const n = ctx.model.nodes.get(id)!;
  const r = n.node.rating;
  // the power factor chooses a cabinet and nothing else: the plate has what the document has
  const s = pduSize(r?.kva ?? (r?.kw ? r.kw / 0.95 : null));
  const { w, h, d } = s;
  let x = -w / 2;
  const leaves = s.doors.map((k) => ({ x0: x, x1: (x += k) }));
  const control = leaves[s.monitor]!;
  const doors = s.panels.map((i) => leaves[i]!);
  const plain = leaves.filter((k) => k !== control && !doors.includes(k));
  const cx = (control.x0 + control.x1) / 2;
  const vIn = r?.v ?? n.vLine;
  const display = { x: cx, y: 1.5, w: 0.22, h: 0.14 };
  const props: PduProps = {
    facts: factsOf(ctx.model, id),
    rating: r?.kva && r.kw ? `${kvaText(r.kva)} / ${kwText(r.kw)}` : r?.kva ? kvaText(r.kva) : r?.kw ? kwText(r.kw) : null,
    phases: phasesOf(ctx.model, id),
    primary: vIn > 0 ? volts(vIn) : null,
    // without one in the document the model carries the input through, which is no fact about a transformer
    secondary: r?.vSecondary ? volts(r.vSecondary) : null,
    control,
    doors,
    plain,
    air: s.air,
    display,
  };
  const parts: PartBox[] = [
    { id, part: 'body', center: [0, h / 2, 0], size: [w, h, d] },
    { id, part: 'controller', center: [display.x, display.y, d / 2 + 0.004], size: [display.w, display.h, 0.02] },
    { id, part: 'nameplate', center: [cx, h - 0.17, d / 2 + 0.002], size: [0.28, 0.08, 0.006] },
    ...doors.map((k): PartBox => ({ id, part: 'panel', center: [(k.x0 + k.x1) / 2, 1.25, d / 2 - 0.005], size: [k.x1 - k.x0, 1.2, 0.03] })),
  ];
  const ports: UnitPort[] = [
    { id, end: 'line', at: [cx, h, -d / 2 + 0.17], entry: 'top' },
    { id, end: 'load', at: [cx < 0 ? (control.x1 + w / 2) / 2 : w * 0.3, h, -d / 2 + 0.17], entry: 'top' },
  ];
  return { size: [w, h, d], parts, ports, props, rearAccess: s.rearAccess, clearance: s.clearance };
}

export const pduSpec: UnitSpec = {
  kind: 'pdu',
  title: 'Power distribution unit',
  siting: 'raised-floor',
  // the size table has the free space of each cabinet
  clearance: { front: 1.067, rear: 1.067, side: 0, top: 0.457 },
  rearAccess: true,
  resolve,
  sources: [
    {
      doc: 'Vertiv Liebert PPC 15-225 kVA user manual SL-20140, revision 7, August 2018',
      where: 'PDF pages 11 to 15, figures 1 to 3',
      url: 'https://www.vertiv.com/globalassets/products/critical-power/power-distribution/liebert-ppc-user-manual.pdf',
      fact: '15 to 125 kVA: 813 wide with one panelboard. 150 to 225 kVA: 1118 wide with two. 1959 high, 813 deep overall. 457 mm free above, 1067 mm in front and 1067 mm at one other side or the rear for service.',
      basis: 'verified',
    },
    {
      doc: 'Vertiv Liebert FPC 15-300 kVA user manual SL-20417, revision 7, August 2018',
      where: 'PDF page 8, figure 2, and PDF page 10',
      url: 'https://www.vertiv.com/globalassets/products/critical-power/power-distribution/liebert-fpc-15-300kva-with-vpmp-user-manual_00.pdf',
      fact: '50 to 300 kVA: base 1194 x 925 mm, 1995 high; 1235 mm wide with the side panels, which are not added here. 1067 mm free in front and at the rear for service. Vent field at the foot of the front, perforated roof.',
      basis: 'verified',
    },
    {
      doc: 'Vertiv Liebert TFX guide specification SL-70549, revision D, November 2024',
      where: 'pages 5 and 6',
      url: 'https://vertiv.com/4adf7a/globalassets/products/critical-power/power-distribution/liebert-tfx-pdu-guide-specification-sl-70549.pdf',
      fact: '50 to 300 kVA in 1052 x 915 x 2071 mm, 142 mm narrower than the size used here. Hinged lockable doors, convection cooled with a screened top, covered emergency power-off button.',
      basis: 'verified',
    },
    {
      doc: 'Schneider Galaxy PDU 400-500 kVA installation and operation manual 990-5936H-001',
      where: 'PDF pages 18 to 20 and 38',
      url: 'https://download.schneider-electric.com/files?p_Doc_Ref=SPD_MPOD-AYKK85_EN',
      fact: '1511 x 1092 x 2044 mm. Two doors, meter at eye height at the left. Solid roof, air through the front and the rear at the top and the bottom. Cables enter through the roof at the rear. 914 mm free in front, 533 above, 127 behind. 914 mm at the left only for work on the transformer beyond routine. The emergency power-off button is an option.',
      basis: 'verified',
    },
    {
      doc: 'LayerZero ePODS outline 94-MS-01106201, revision C, 2021, with a 1000 kVA transformer and mains of 1600 A frame',
      where: 'sheet 1',
      url: 'https://www.layerzero.com/wp-content/uploads/94-MS-01106201_C-V2.00.pdf',
      fact: '2138 x 1069 x 2440 mm. Three doors with the screen on the middle one, louvres on both sides, louvred base band. 1067 mm free in front, 152 at the rear and both sides, 457 above.',
      basis: 'verified',
    },
    {
      doc: 'Vertiv Liebert PPC guide specification SL-80355, revision A, December 2025',
      where: 'pages 5, 11 and 12',
      url: 'https://www.vertiv.com/4abef6/globalassets/shared/vertiv-liebert-ppc_guide-specifications_na_en_sl-80355_reva.pdf',
      fact: '400 to 1000 kVA: covered emergency power-off button. The monitor shows voltage, current, kW, kVA and percent load.',
      basis: 'verified',
    },
    {
      doc: 'Common practice',
      fact: 'To 500 kVA a controls column at the left with the monitor, panelboards behind the other doors. Each maker arranges this in its own way. The main breaker stands behind the door: the document does not have it, so nothing is said about its position.',
      basis: 'typical',
    },
  ],
};
