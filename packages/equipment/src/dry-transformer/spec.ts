import type { PartBox, ResolvedUnit, UnitContext, UnitPort, UnitSpec } from '@openline3d/core';
import { fedFrom } from '../shared/feeds';
import { conduitR, conduitRoom, drySizeFor, MONITOR, monitorX, monitorY } from './sizes';

export interface DryProps extends Record<string, unknown> {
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
  const s = drySizeFor(kva, Math.max(vLine, vLoad));
  const side = conduitRoom(s);
  const W = s.W + 2 * side;
  const front = s.D / 2;
  const parts: PartBox[] = [
    { id, part: 'body', center: [0, s.H / 2, 0], size: [s.W, s.H, s.D] },
    { id, part: 'nameplate', center: [0, s.H * 0.5, front - 0.03], size: [Math.min(0.4, s.W * 0.5), 0.2, 0.03] },
    ...ctx.ids.slice(1).map((x): PartBox => ({ id: x, part: 'cell', center: [0, s.H * 0.35, front - 0.05], size: [s.W * 0.4, s.H * 0.2, 0.08] })),
  ];
  if (s.form === 'panel') parts.push({ id, part: 'controller', center: [monitorX(s), monitorY(s), front - 0.03], size: [MONITOR.w + 0.02, MONITOR.h + 0.02, 0.04] });
  const x = s.form === 'hood' ? s.W / 2 + 0.03 + conduitR(s) : s.W * 0.3;
  const z = -s.D * (s.form === 'hood' ? 0.12 : 0.25);
  const ports: UnitPort[] = ctx.ids.flatMap((n): UnitPort[] => [
    { id: n, end: 'line', at: [-x, s.H, z], entry: 'top' },
    { id: n, end: 'load', at: [x, s.H, z], entry: 'top' },
  ]);
  const props: DryProps = {
    kva,
    vHigh: vLine,
    vLow: vLoad,
    zPct: node.rating?.zPct ?? null,
    from: fedFrom(ctx.model, id),
    note: s.beyond ? `CASE DRAWN AT ${s.kva} kVA SIZE` : '',
  };
  return { size: [W, s.H, s.D], parts, ports, props };
}

export const dryTransformerSpec: UnitSpec = {
  kind: 'dry-transformer',
  title: 'Dry-type transformer',
  siting: 'floor',
  clearance: { front: 0.91, rear: 0.15, side: 0.15, top: 0.3 },
  rearAccess: false,
  resolve,
  sources: [
    {
      doc: 'Siemens Canada brochure EM-LP-1612',
      where: 'page 3 table, page 5 drawing and photograph',
      url: 'https://assets.new.siemens.com/siemens/assets/api/uuid:43706747-18c1-43e3-bdb9-efd6c99f92a9/ca-si-lv-en-dry-type-transformers-brochure-em-lp-1612.pdf',
      fact: 'Height, width and depth for 15 to 300 kVA, 600 V class; sloped hood front and rear, two channel feet, front panel held by edge screws, labels in the middle of the front',
      basis: 'verified',
    },
    {
      doc: 'Hammond Power Solutions Millennium G brochure',
      where: 'pages 10 and 11 tables, pages 16 and 17 drawings',
      fact: 'Sizes for 15 to 225 kVA with a primary of 2400 or 4160 V in the same style of case; conduit entry through the side panel. It has no table for a 480 or 600 V primary',
      basis: 'verified',
    },
    {
      doc: 'Jefferson Electric three-phase ventilated transformers, catalogue section 2',
      where: 'page 2-3, tables 480 V delta to 208Y/120 V and 600 V delta to 208Y/120 V',
      url: 'https://res.cloudinary.com/wholesale-plumbing/image/upload/Documents2/BEMAG_423_2199_000_Specification_Sheet.pdf',
      fact: 'Height, width and depth for 15 to 1000 kVA, 600 V class. Equal to the first table up to 300 kVA, then 60 x 48 x 43.5 in at 500, 72 x 52 x 44 in at 750 and 81 x 66 x 61 in at 1000 kVA',
      basis: 'verified',
    },
    {
      doc: 'Hammond Power Solutions Millennium E brochure',
      where: 'cover photograph, page 10 drawings, tables for copper windings on pages 8 and 9',
      url: 'https://emea.hammondpowersolutions.com/-/media/Project/HPS/shared/Product-documents/Product-Catalogs/HPS-Millennium-E-Brochure.pdf',
      fact: 'Sizes from 225 kVA up by voltage class from 5 to 35 kV, enclosure with stubs up; four lift-off front panels with mesh at top and bottom, monitor in the right panel, base with fork slots, three coils in a row on one core',
      basis: 'verified',
    },
    {
      doc: 'Common practice',
      fact: 'Forced-air fans start when load passes the self-cooled rating. A real unit starts them on winding temperature, which the plant model does not have.',
      basis: 'typical',
    },
  ],
};
