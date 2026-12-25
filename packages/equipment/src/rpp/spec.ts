import { amps, type Model, type PartBox, type ResolvedUnit, type UnitContext, type UnitPort, type UnitSpec } from '@openline3d/core';
import { factsOf, type Facts } from '../shared/critical/facts';
import { NAME, panelTop, PANEL_H, PER_PANEL } from './layout';

export type Lines = [circuits: string, load: string][];
export interface Directory {
  odd: Lines;
  even: Lines;
}

export interface RppProps extends Record<string, unknown> {
  facts: Facts;
  rating: string | null;
  panels: number;
  /** load tags in panel order; each panel has up to 14 three-pole breakers, null is a filler */
  circuits: (string | null)[][];
  /** directory of each panel, as it is ruled on the real card: circuit numbers and load, odd left and even right */
  directory: Directory[];
  /** breakers that the loads ask for and four panelboards do not hold, by load */
  over: { tag: string; n: number }[];
  display: { x: number; y: number; w: number; h: number };
}

/** The largest cabinet of the sources has four panelboards. */
const MOST = 4;
/** Amps of the three-pole branch breaker that the count is worked out from when the document has no rack count. */
const BRANCH_A = 30;

/** How many three-pole breakers a load gets: one for each rack, or enough for its kW at 80 percent of 30 A. */
function breakersFor(model: Model, id: string, v: number): number {
  const { node } = model.nodes.get(id)!;
  const racks = Number(node.params?.racks);
  if (Number.isFinite(racks) && racks > 0) return Math.round(racks);
  const kw = node.rating?.kw;
  return kw ? Math.max(1, Math.ceil((kw * 1000) / (Math.sqrt(3) * v * BRANCH_A * 0.8))) : 1;
}

const SCREEN_Y = 1.8;
/** Where the cabinet has its name: over the front door, and where the display would be over the rear one. `face`: 1 at the front, -1 at the rear. */
export const namesOf = (panels: number, h: number) => [{ y: h - 0.073, face: 1 }, ...(panels > 2 ? [{ y: SCREEN_Y, face: -1 }] : [])];

function resolve(ctx: UnitContext): ResolvedUnit {
  const id = ctx.ids[0]!;
  const { node, vLine } = ctx.model.nodes.get(id)!;
  const a = node.rating?.a ?? null;
  const asked = Number(node.params?.panels);
  const v = node.rating?.v ?? (vLine > 0 ? vLine : 415);
  const wanted = (ctx.model.outgoing.get(id) ?? []).map((e) => ({ tag: ctx.model.nodes.get(e.to)!.tag, n: breakersFor(ctx.model, e.to, v) }));
  const total = wanted.reduce((s, x) => s + x.n, 0);
  // the drawing decides; without a number there are as many panelboards as the loads need
  const given = Number.isFinite(asked) && asked >= 1;
  const panels = Math.min(MOST, given ? Math.round(asked) : Math.max(a !== null && a <= 225 ? 1 : 2, Math.ceil(total / PER_PANEL)));
  const [w, h, d] = panels > 2 ? [0.648, 1.994, 0.965] : [0.61, 2.02, 0.62];
  const room = panels * PER_PANEL;
  // each load gets all its breakers until the places run out, but one place is kept for every load after it
  const flat: (string | null)[] = [];
  const over: RppProps['over'] = [];
  wanted.forEach((x, i) => {
    const n = Math.max(0, Math.min(x.n, room - flat.length - (wanted.length - 1 - i)), flat.length < room ? 1 : 0);
    for (let k = 0; k < n; k++) flat.push(x.tag);
    if (n < x.n) over.push({ tag: x.tag, n: x.n - n });
  });
  while (flat.length < room) flat.push(null);
  const circuits = Array.from({ length: panels }, (_, k) => flat.slice(k * PER_PANEL, (k + 1) * PER_PANEL));
  const directory = circuits.map((c): Directory => ({ odd: linesOf(c, 0), even: linesOf(c, 1) }));

  const display = { x: 0, y: SCREEN_Y, w: 0.2, h: 0.1 };
  const props: RppProps = {
    facts: factsOf(ctx.model, id),
    rating: a ? amps(a) : null,
    panels,
    circuits,
    directory,
    over,
    display,
  };
  const parts: PartBox[] = [
    { id, part: 'body', center: [0, h / 2, 0], size: [w, h, d] },
    { id, part: 'controller', center: [0, display.y, d / 2 + 0.004], size: [display.w, display.h, 0.02] },
    ...namesOf(panels, h).map(({ y, face }): PartBox => ({ id, part: 'nameplate', center: [0, y, face * (d / 2 + 0.002)], size: [NAME.w, NAME.h, 0.006], normal: [0, 0, face] })),
    ...circuits.map((_, k): PartBox => {
      const front = k < 2;
      return {
        id,
        part: 'panel',
        center: [0, panelTop(k % 2) - PANEL_H / 2, front ? d / 2 - 0.1 : -d / 2 + 0.1],
        size: [w - 0.14, PANEL_H - 0.02, 0.06],
        normal: [0, 0, front ? 1 : -1],
      };
    }),
  ];
  const ports: UnitPort[] = [
    { id, end: 'line', at: [-0.13, h, 0], entry: 'top' },
    { id, end: 'load', at: [0.13, h, 0], entry: 'top' },
  ];
  // the third and fourth panelboards are behind doors at the rear, so the unit is worked on from both sides
  const both = panels > 2 ? { rearAccess: true, clearance: { front: 1.07, rear: 1.07, side: 0, top: 0.46 } } : {};
  return { size: [w, h, d], parts, ports, props, ...both };
}

/**
 * One line for each load on one side of a panelboard. The numbers of a side go up in twos, so a range
 * that crosses the bus would take in circuits of a neighbour.
 */
function linesOf(c: readonly (string | null)[], side: 0 | 1): Lines {
  const out: Lines = [];
  let from = 0;
  for (let i = side; i < c.length; i += 2) {
    const t = c[i];
    if (i < 2 || c[i - 2] !== t) from = circuitOf(i);
    if (t && c[i + 2] !== t) out.push([`${from} to ${circuitOf(i) + 4}`, t]);
  }
  return out;
}

/** First circuit number of three-pole breaker `i`: odd numbers on the left, even on the right. */
export const circuitOf = (i: number) => 6 * Math.floor(i / 2) + (i % 2) + 1;

export const rppSpec: UnitSpec = {
  kind: 'rpp',
  title: 'Remote power panel',
  siting: 'raised-floor',
  clearance: { front: 1.07, rear: 0, side: 0, top: 0.46 },
  rearAccess: false,
  resolve,
  sources: [
    {
      doc: 'LayerZero eRPP outline 94-MS-01099501, revision D, 20 August 2020',
      where: 'sheet 1',
      url: 'https://www.layerzero.com/wp-content/uploads/eRPPFSL_Outline.pdf',
      fact: '610 mm wide, 620 mm deep and 2020 mm high, with two 42 circuit panelboards one above the other. The input breakers, 400 A frame and 225 A trip, are worked from the left side. Front access only is needed for the panelboards. Viewing windows, leveling feet, gland plates and a ventilation plate in the roof.',
      basis: 'verified',
    },
    {
      doc: 'Vertiv Liebert RDC user manual SL-30750, revision 4, August 2014',
      where: 'figure 1, printed page 3, page 7 of the file',
      url: 'https://www.vertiv.com/globalassets/products/critical-power/power-distribution/liebert-rdc-power-distribution-cabinet/liebert-rdc-user-manual.pdf',
      fact: '610 x 610 mm footprint, 1981 high, monitor at the top of the door, perforated roof. 457 mm free above. 914 mm recommended at the front, the rear and the right side, because this cabinet opens on three sides.',
      basis: 'verified',
    },
    {
      doc: 'Vertiv Liebert FDC user manual SL-20402, revision 8, August 2018',
      where: 'pages 10 and 48 of the file',
      url: 'https://www.vertiv.com/globalassets/products/critical-power/power-distribution/liebert-fdc-user-manual.pdf',
      fact: 'Four panelboards at most, two at the front and two at the rear, 168 poles: 648 x 965 x 1994 mm with doors at both sides. Each has a main breaker. 914 mm recommended at the front and at the rear.',
      basis: 'verified',
    },
    { doc: 'Common practice', fact: '1.07 m of working space at each side with doors, more than the 914 mm of the manuals.', basis: 'typical' },
    { doc: 'NFPA 70 (NEC) 408.4(A)', fact: 'Every circuit is named in a directory on or in the panel.', basis: 'typical' },
    { doc: 'Common practice', fact: 'Panelboard breakers are spaced one inch a pole, odd circuits left and even right.', basis: 'typical' },
    {
      doc: 'Common practice',
      fact: 'One three-pole breaker for each rack. Without a rack count, enough 30 A breakers for the kW at 80 percent. The one-line does not list branch breakers.',
      basis: 'typical',
    },
  ],
};
