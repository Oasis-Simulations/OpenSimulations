import { kva as kvaText, kw as kwText, volts as voltText, type PartBox, type ResolvedUnit, type UnitContext, type UnitPort, type UnitSpec } from '@openline3d/core';
import { feeds } from '../shared/feeds';
import { phasesOf } from '../ups/phases';
import { genLayout } from './layout';
import { enclosureFor } from './sizes';

/** Plain data the model prints and scales by. `null` means the document does not say. */
export interface GeneratorProps extends Record<string, unknown> {
  kw: number | null;
  kva: number | null;
  /** of the document, or worked out from what the set is connected to */
  volts: number | null;
  phases: 1 | 3 | null;
  /** chooses the enclosure and stands on no plate: without kW in the document it is worked out from the kVA */
  sizeKw: number | null;
  feeds: string;
  breakers: string[];
}

/** The rating as the plate prints it. What nobody gave has no word. */
export const ratingOf = (p: Pick<GeneratorProps, 'kw' | 'kva' | 'volts' | 'phases'>): string =>
  [p.kw && kwText(p.kw), p.kva && kvaText(p.kva), p.volts && voltText(p.volts), p.phases && `${p.phases}PH`].filter(Boolean).join('  ');

function resolve(ctx: UnitContext): ResolvedUnit {
  const id = ctx.ids[0]!;
  const info = ctx.model.nodes.get(id)!;
  const r = info.node.rating;
  const sizeKw = r?.kw || (r?.kva ? r.kva * (r.pf ?? 0.8) : null);
  const breakers = ctx.ids.slice(1);
  const row = enclosureFor(sizeKw);
  const l = genLayout(row, breakers.length);
  const props: GeneratorProps = {
    kw: r?.kw || null,
    kva: r?.kva || null,
    volts: info.vLoad || r?.v || null,
    phases: phasesOf(ctx.model, id),
    sizeKw,
    feeds: feeds(ctx.model, id, breakers),
    breakers,
  };

  const parts: PartBox[] = [
    { id, part: 'body', center: [0, l.H / 2, 0], size: [l.L, l.H, l.W] },
    { id, part: 'controller', center: [l.ctrl.x, l.ctrl.y, l.zf], size: [l.ctrl.w, l.ctrl.h, 0.09] },
    { id, part: 'nameplate', center: [l.plate.x, l.plate.y, l.zf + 0.016], size: [l.plate.w, l.plate.h, 0.01] },
    { id, part: 'fuel', center: [l.fuel.x, l.fuel.y, l.zf - 0.02], size: [l.fuel.w, l.fuel.h, 0.05] },
    ...breakers.flatMap((b, i): PartBox[] => {
      const c = l.breakers[i]!;
      return [
        { id: b, part: 'cell', center: [c.x, c.y, l.zf], size: [c.w, c.h, 0.09] },
        // the plate at the head of the compartment, and the face of the breaker with its toggle
        { id: b, part: 'nameplate', center: [c.x, c.y + c.h * 0.33, l.zf], size: [c.w * 0.86, c.h * 0.2, 0.04] },
        { id: b, part: 'handle', center: [c.x - c.w * 0.04, c.y - c.h * 0.12, l.zf], size: [c.w * 0.5, c.h * 0.42, 0.09] },
      ];
    }),
  ];
  // The feeder comes up through the open stub-up area under the alternator, at the louver end.
  const x0 = -l.L / 2 + 0.3;
  const reach = l.zf - 0.15;
  const ports: UnitPort[] = ctx.ids.flatMap((n, i): UnitPort[] => {
    const z = -reach * ((i + 1) / (ctx.ids.length + 1));
    return [
      { id: n, end: 'line', at: [x0, 0, z], entry: 'bottom' },
      { id: n, end: 'load', at: [x0 + 0.14, 0, z], entry: 'bottom' },
    ];
  });
  return { size: [l.L, l.H, l.W], parts, ports, props };
}

const K = 'https://resources.kohler.com/power/kohler/industrial/pdf';
export const generatorSpec: UnitSpec = {
  kind: 'generator',
  title: 'Standby diesel generator',
  siting: 'outdoor',
  clearance: { front: 1.5, rear: 1.5, side: 1.2, top: 0 },
  rearAccess: false,
  resolve,
  sources: [
    {
      doc: 'Kohler G6-141, 9/19i, sound enclosure and subbase tank, 15 to 60 kW',
      where: 'size tables',
      url: `${K}/g6141.pdf`,
      fact: 'Length, width, height and tank height for 20 to 60 kW sets with a 24 hour tank',
      basis: 'verified',
    },
    {
      doc: 'Kohler G6-99, 2/21ai, sound enclosure and subbase tank, 40 to 300 kW',
      where: 'pages 6 and 7, size tables',
      url: `${K}/g6099.pdf`,
      fact: 'Sizes for 80 to 300 kW sets with a 24 hour tank',
      basis: 'verified',
    },
    {
      doc: 'Kohler G6-133, 3/19g, 350 to 500 kW',
      where: 'pages 3, 7 to 9',
      url: `${K}/g6133.pdf`,
      fact: 'Sizes for 350 to 500 kW; door pairs, inlet louvers over the alternator end, upward discharge with a grid and rain cap',
      basis: 'verified',
    },
    {
      doc: 'Kohler G6-122, 5/20j, 500 to 600 kW',
      where: 'pages 3 and 8',
      url: `${K}/g6122.pdf`,
      fact: 'Sizes for 600 kW; full-height inlet bay, bolted panel seams, skid rail over a ribbed tank, fill and vents at the tank end',
      basis: 'verified',
    },
    {
      doc: 'Kohler G6-154, 11/19m, 800 to 2500 kW',
      where: 'pages 3 and 6, size tables; page 8 for 1750 kW',
      url: `${K}/g6154.pdf`,
      fact: 'Sizes for 800 to 2500 kW with a 24 hour tank; at 1750 kW 9594 x 3033 x 4214 mm on a tank 635 mm high',
      basis: 'verified',
    },
    {
      doc: 'Generac SD250 drawing 0K5099 rev D',
      where: 'level 1 enclosure',
      fact: 'A second maker at 250 kW: 4.57 x 1.37 x 2.41 m, against 4.12 x 1.34 x 2.73 m here. The unit follows the table that covers every size.',
      basis: 'verified',
    },
    { doc: 'Common practice', fact: 'Sets above 2500 kW take the 2500 kW width and height with one more bay of length. No open size table was found.', basis: 'typical' },
  ],
};
