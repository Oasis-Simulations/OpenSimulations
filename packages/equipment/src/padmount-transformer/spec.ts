import type { PartBox, ResolvedUnit, UnitContext, UnitPort, UnitSpec } from '@openline3d/core';
import { fedFrom } from '../shared/feeds';
import { FIRST_KVA, LAST_KVA, padSizeFor } from './sizes';

export interface PadmountProps extends Record<string, unknown> {
  kva: number | null;
  vHigh: number;
  vLow: number;
  zPct: number | null;
  from: string;
  /** what the picture cannot follow, printed on the unit; empty when it follows a table */
  note: string;
}

function resolve(ctx: UnitContext): ResolvedUnit {
  const id = ctx.ids[0]!;
  const { node, vLine, vLoad } = ctx.model.nodes.get(id)!;
  const kva = node.rating?.kva ?? null;
  const s = padSizeFor(kva);
  const front = s.D / 2;
  const hvX = -s.cab / 2 + s.hv / 2;
  const lvX = s.cab / 2 - (s.cab - s.hv) / 2;
  const parts: PartBox[] = [
    { id, part: 'body', center: [0, s.H / 2, 0], size: [s.W, s.H, s.D] },
    { id, part: 'hv-compartment', center: [hvX, s.H * 0.52, front - s.cabD / 2], size: [s.hv, s.H * 0.9, s.cabD] },
    { id, part: 'lv-compartment', center: [lvX, s.H * 0.52, front - s.cabD / 2], size: [s.cab - s.hv, s.H * 0.9, s.cabD] },
    { id, part: 'nameplate', center: [lvX, s.H * 0.74, front - 0.02], size: [(s.cab - s.hv) * 0.7, 0.2, 0.02] },
    // a unit stands for one transformer, but any other id it is given still gets a box
    ...ctx.ids.slice(1).map((x): PartBox => ({ id: x, part: 'cell', center: [lvX, s.H * 0.4, front - 0.05], size: [0.3, 0.3, 0.08] })),
  ];
  const z = front - s.cabD / 2;
  const ports: UnitPort[] = ctx.ids.flatMap((n): UnitPort[] => [
    { id: n, end: 'line', at: [hvX, 0, z], entry: 'bottom' },
    { id: n, end: 'load', at: [lvX, 0, z], entry: 'bottom' },
  ]);
  const props: PadmountProps = {
    kva,
    vHigh: vLine,
    vLow: vLoad,
    zPct: node.rating?.zPct ?? null,
    from: fedFrom(ctx.model, id),
    note: kva && kva > LAST_KVA ? `TANK DRAWN AT ${LAST_KVA} kVA SIZE` : kva && kva < FIRST_KVA ? `TANK DRAWN AT ${FIRST_KVA} kVA SIZE` : '',
  };
  return { size: [s.W, s.H, s.D], parts, ports, props };
}

export const padmountTransformerSpec: UnitSpec = {
  kind: 'padmount-transformer',
  title: 'Pad-mounted transformer',
  siting: 'outdoor',
  clearance: { front: 3, rear: 1, side: 1, top: 0 },
  rearAccess: false,
  resolve,
  sources: [
    {
      doc: 'Eaton consulting application guide CA08104001E, tab 17, April 2016',
      where: 'figures 17.0-12 and 17.0-13, tables 17.0-13 and 17.0-19',
      url: 'https://content.voltimum.com/tr/39129/section_17_-_pad-mounted_transformers_.pdf',
      fact: 'Height, overall width, depth, cabinet width and depth, and door widths for 45 to 2500 kVA; 9 inches more height for bayonet fuses; side radiators from 1500 kVA. From 3000 to 5000 kVA its cabinets are 74 to 97 inches high and 100 to 111 deep in the 15 kV class, and wider and taller at 25 and 35 kV',
      basis: 'verified',
    },
    {
      doc: 'JCL Energy three-phase pad-mount data sheet SA01010035',
      where: 'page 2 drawing and table',
      url: 'https://www.jcl.energy/media/literature/JCL-3Ph-Padmount-Spec-Sheet.pdf',
      fact: 'Sizes for 3000 to 5000 kVA. On the drawing A is the width, the sum of the compartments B and C; in the table B and C add up to D in every row, so the columns A and D are read exchanged: 82 or 83 inches wide, 75 to 84 high. Tank depth for all sizes, fixed sill below the doors, rear radiators, pressure relief device on the tank cover, gauges inside the low-voltage compartment',
      basis: 'verified',
    },
    {
      doc: 'Prolec GE brochure 3PPMTR-1208-1',
      where: 'page 2 table and photograph',
      url: 'https://www.gevernova.com/grid-solutions/products/brochures/CommercialThreePhasePadMounted.pdf',
      fact: 'Heights of 64 to 87 inches agree within 5 inches. Its width and depth columns read 46 x 65 inches at 75 kVA, which cannot hold two compartments side by side, so they look exchanged; the unit follows the other two.',
      basis: 'verified',
    },
    {
      doc: 'Gainesville Regional Utilities standards T-95.11 to T-95.16, revisions to 7-29-19',
      where: 'T-95.11 figures 1 and 2, T-95.12 4.3, T-95.13 paint',
      url: 'https://www.gru.com/Portals/0/Legacy/Pdf/StandPage/Electric/T-95.11.pdf',
      fact: 'High-voltage door 38 in min and low-voltage 34 in min, radiators at most 10 inches past the cabinet, label order on the high-voltage door, a five-sided bolt on that door that can be reached only when the low-voltage door is open, paint Munsell 7GY 3.29/1.5, IEEE C57.12.34 and C57.12.28 called up',
      basis: 'verified',
    },
    { doc: 'Common practice', fact: 'Clear space of 3 m in front of the doors for hot stick work', basis: 'typical' },
  ],
};
