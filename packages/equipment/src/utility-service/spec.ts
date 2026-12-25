import type { PartBox, ResolvedUnit, UnitContext, UnitPort, UnitSpec } from '@openline3d/core';
import { feeds } from '../shared/feeds';
import { phasesOf } from '../ups/phases';
import { beside, GUARD, GUARD_AZ } from './riser';
import { footprint, levels, poleFor, RISER } from './sizes';

export interface UtilityProps extends Record<string, unknown> {
  volts: number;
  phases: 1 | 3 | null;
  name: string | null;
  feeds: string;
}

function resolve(ctx: UnitContext): ResolvedUnit {
  const id = ctx.ids[0]!;
  const { node, vLoad } = ctx.model.nodes.get(id)!;
  const volts = vLoad || node.rating?.v || 0;
  const p = poleFor(volts);
  const { W, D, x } = footprint(p);
  const primary = p.form === 'primary';
  const l = levels(p);
  const [cx, , cz] = primary ? beside(p, 0, GUARD_AZ, GUARD.high / 2) : [RISER.x + 0.05, 0, 0];
  const parts: PartBox[] = [
    // the pole itself, so that the space beside it stays free to click through
    { id, part: 'body', center: [x + 0.081, p.H / 2, 0], size: [0.474, p.H, 0.33] },
    { id, part: 'nameplate', center: [x + 0.03, 1.86, 0.155], size: [0.3, 0.2, 0.02] },
    ...(primary ? [{ id, part: 'cutouts', center: [0, l.cut, D / 2 - 0.25], size: [p.arm, 0.9, 0.5] } satisfies PartBox] : []),
    ...ctx.ids.slice(1).map((c): PartBox => ({ id: c, part: 'cell', center: [x, 1.4, 0.15], size: [0.3, 0.3, 0.03] })),
  ];
  const ports: UnitPort[] = ctx.ids.flatMap((n): UnitPort[] => [
    { id: n, end: 'line', at: [x, p.H, 0], entry: 'top' },
    { id: n, end: 'load', at: [x + cx, 0, cz], entry: 'bottom' },
  ]);
  const props: UtilityProps = { volts, phases: phasesOf(ctx.model, id), name: node.name ?? null, feeds: feeds(ctx.model, id) };
  // a narrow pole still needs room beside it for a ladder and for the drip loops overhead
  return { size: [W, p.H, D], parts, ports, props, ...(primary ? {} : { clearance: { front: 1.5, rear: 0, side: 0.35, top: 0 } }) };
}

export const utilityServiceSpec: UnitSpec = {
  kind: 'utility-service',
  title: 'Utility service pole',
  siting: 'outdoor',
  clearance: { front: 1.5, rear: 0, side: 0, top: 0 },
  rearAccess: false,
  resolve,
  sources: [
    {
      doc: 'We Energies and Wisconsin Public Service standard URP3-1, three phase riser 300 A, 03/01/22',
      where: 'page 3 drawing, dead-end form; page 2 view; pages 5 and 6 material',
      url: 'https://www.wisconsinpublicservice.com/joint-use-management/ju-standards/three-phase-riser.pdf',
      fact: 'Centre phase dead-ended on the pole 4 in below the top, 10 ft crossarm at 12 in, cutout arm 42 in below it, arrester and terminator arm 60 in below that, neutral 60 in below that; cutouts at 24 and 52 in on one side and 52 in on the other; animal wrap above the neutral; one run of 3 in x 10 ft U-guards flat on the pole; tag and sign on the pole near the ground',
      basis: 'verified',
    },
    {
      doc: 'Clark Public Utilities construction standard 1300, 2/11/2025',
      where: 'sheets U3 and U3R, three phase primary riser',
      fact: '100 A cutout, arrester at the terminator, ground lead down the pole. It runs the cables in schedule 80 conduit on 10 1/2 in brackets, where the first standard uses U-guards.',
      basis: 'verified',
    },
    {
      doc: 'Common practice',
      fact: '45 ft pole for 15 and 25 kV, 50 ft for 35 kV, 35 ft for a low-voltage service, set a tenth of its length plus 2 ft deep; insulator lengths by voltage class',
      basis: 'typical',
    },
    { doc: 'Common practice', fact: 'The last span is slack, so the pole carries no guy wire into the yard', basis: 'typical' },
  ],
};
