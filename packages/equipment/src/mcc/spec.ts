import type { Cell, Model, UnitContext, UnitSpec } from '@openline3d/core';
import { standardHp } from '../shared/nema';
import {
  blankCell,
  blocksOf,
  busAmps,
  deviceCell,
  finishLineup,
  inch,
  inOrder,
  unitVolts,
  type Block,
  type Device,
  type Face,
  type PlannedSection,
} from '../shared/lineup/arrange';
import { bucketSpots, largeSpots } from '../shared/lineup/touch';

const FRAMES = [125, 250, 400, 600, 800, 1200, 1600, 2000, 2500, 3000, 4000] as const;
const H = inch(91.125);
const BASE = inch(1.125);
/** Wireways above and below the 72 in of unit space. */
const TOP = inch(12);
const FOOT = inch(6);
const Y1 = H - TOP;
/** The vertical wireway at the right of the units. A section with one large breaker has none in view. */
export const WIREWAY = inch(4);
const SPACE = 72;

/** Largest motor in hp of starter sizes 1 to 7 by motor voltage, and the unit height in inches. The table has no size 7 below 460 V. */
const STARTERS: readonly { hp: readonly [v208: number, v230: number, v400: number, v460: number]; height: number }[] = [
  { hp: [7.5, 7.5, 10, 10], height: 12 },
  { hp: [10, 15, 25, 25], height: 12 },
  { hp: [25, 30, 50, 50], height: 18 },
  { hp: [40, 50, 75, 100], height: 24 },
  { hp: [75, 100, 150, 200], height: 36 },
  { hp: [150, 200, 300, 400], height: 48 },
  { hp: [0, 0, 0, 600], height: 72 },
];
/** Column of the table for a system voltage. An unknown voltage is taken as 480 V. */
const columnFor = (v: number) => (v <= 0 || v > 415 ? 3 : v > 240 ? 2 : v > 210 ? 1 : 0);
const starterHeight = (hp: number, v: number) => STARTERS.find((s) => s.hp[columnFor(v)]! >= hp)?.height ?? SPACE;
const feederHeight = (frame: number) => (frame <= 250 ? 12 : frame <= 1200 ? 24 : SPACE);
const mainHeight = (frame: number) => (frame <= 125 ? 18 : frame <= 1200 ? 24 : SPACE);
const lugHeight = (a: number) => (a <= 600 ? 12 : a <= 1600 ? 18 : 36);
/** Units with an insulated case breaker need a wider section of their own. */
const widthFor = (frame: number) => inch(frame > 1200 ? 30 : 20);

/** Motor size behind a starter in hp: from the load's kW, else from the breaker, which is about 2.5 A per hp at 460 V. */
function motorHp(model: Model, d: Device, v: number): number | null {
  const n = model.nodes.get(d.id)!.node;
  const loads = model.outgoing.get(d.id)!.map((e) => model.nodes.get(e.to)!.node);
  const motor = loads.some((l) => l.load === 'motor' || l.load === 'pump');
  if (n.params?.starter !== true && !motor) return null;
  const kw = loads.reduce((s, l) => s + (l.rating?.kw ?? 0), 0);
  // 75 kW is sold as a 100 hp motor: the ratings are names, not conversions
  if (kw) return standardHp(kw);
  return (n.rating?.a ?? 40) / (v > 0 && v <= 240 ? 5 : 2.5);
}

interface Item {
  h: number;
  cell: (y0: number, y1: number) => Cell;
  width: number;
}
const item = (d: Device, h: number): Item => ({ h, cell: (y0, y1) => deviceCell(d, y0, y1), width: widthFor(d.frame) });
const panel = (h: number, use: Cell['use'], width = inch(20)): Item => ({ h, cell: (y0, y1) => blankCell(y0, y1, use), width });
/** An incoming or tie breaker with its instruments, which stand above it when it fills a section. */
const big = (d: Device, use: Cell['use']): Item[] => (d.frame > 1200 ? [panel(18, use, widthFor(d.frame)), item(d, SPACE - 18)] : [item(d, mainHeight(d.frame))]);

/** Deep section of a main above 1600 A, and the depth of all others. */
const DEEP = inch(30);
const DEPTH = inch(20);

/**
 * Sections of units from the top down. Each run opens a section of its own, because its first unit has
 * to stand at the top. The other units fill the free space from the first section on, in document order.
 */
function pack(runs: readonly (readonly Item[])[], units: readonly Item[], use: PlannedSection['use'], bus: string | null): PlannedSection[] {
  const open: { s: PlannedSection; left: number }[] = [];
  const put = (o: (typeof open)[number], x: Item) => {
    const y1 = Y1 - inch(SPACE - o.left);
    o.s.cells.push(x.cell(y1 - inch(x.h), y1));
    o.left -= x.h;
  };
  const start = (x: Item) => {
    const o = { s: { use: open.length ? 'feeder' : use, width: x.width, cells: [], bus } as PlannedSection, left: SPACE };
    open.push(o);
    return o;
  };
  const fits = (o: (typeof open)[number] | undefined, x: Item) => !!o && x.h <= o.left && x.width === o.s.width;
  for (const run of runs) {
    let o: (typeof open)[number] | undefined;
    for (const x of run) {
      if (!o || !fits(o, x)) o = start(x);
      put(o, x);
    }
  }
  let at = 0;
  for (const x of units) {
    while (at < open.length && !fits(open[at], x)) at++;
    put(open[at] ?? start(x), x);
  }
  for (const o of open) if (o.left) o.s.cells.push(blankCell(Y1 - inch(SPACE), Y1 - inch(SPACE - o.left)));
  return open.map((o) => o.s);
}

function resolve(ctx: UnitContext) {
  const v = unitVolts(ctx);
  const total = busAmps(ctx);
  const blocks = blocksOf(ctx, FRAMES, { source: 600, feeder: 125 });
  const faces: Record<string, Face> = {};
  for (const b of blocks)
    for (const d of [...b.sources, ...b.ties, ...b.feeders])
      faces[d.id] = !d.switching ? 'other' : d.frame > 1200 ? 'fixed' : d.role === 'feeder' && motorHp(ctx.model, d, v) !== null ? 'bucket' : 'feeder-bucket';
  const sections = inOrder(blocks, (b: Block) => {
    const heads = b.sources.map((d) => big(d, 'metering'));
    if (!heads.length) heads.push([panel(lugHeight(total), 'cable')]);
    // the meter goes below the first incoming unit when that unit leaves room for it
    if (!heads.flat().some((x) => x.cell(0, 1).use === 'metering')) heads[0]!.splice(1, 0, panel(12, 'metering'));
    const tops: Item[] = [];
    const units: Item[] = [];
    for (const d of b.feeders) {
      const hp = motorHp(ctx.model, d, v);
      const x = item(d, !d.switching ? 36 : hp === null ? feederHeight(d.frame) : Math.max(starterHeight(hp, v), d.frame > 1200 ? SPACE : 0));
      // cables from above reach a feeder above 600 A only at the top of a section. The table says this of feeder breakers, not of starters
      (x.h === SPACE || (d.switching && hp === null && d.frame > 600) ? tops : units).push(x);
    }
    const all = pack([...heads, ...tops.map((x) => [x])], units, 'main', b.bus);
    if (b.mirrored) all.reverse();
    const ties = pack(
      b.ties.map((d) => big(d, 'instrument')),
      [],
      'tie',
      b.bus,
    );
    return { sources: [], feeders: all, ties };
  });
  const deep = (p: PlannedSection) => p.cells.some((c) => (c.frameA ?? 0) > 1600);
  for (const p of sections) if (!deep(p)) p.depth = DEPTH;
  return finishLineup(ctx, sections, {
    height: H,
    depth: sections.some(deep) ? DEEP : DEPTH,
    base: BASE,
    topBand: TOP,
    trim: inch(0.75),
    faces,
    landing: { load: 0.12, line: 0.25, bus: 0.37 },
    extra: { foot: FOOT },
    spots: (c, [l, r], face) => (face === 'other' ? null : face === 'fixed' ? largeSpots(c, [l, r], face) : bucketSpots(c, [l, r - WIREWAY])),
  });
}

const SOURCE = {
  siemens: 'Siemens Canada, Power Product Catalogue, section 14, tiastar motor control centres',
  manual: 'Siemens tiastar motor control centers instruction manual SIDS-T40061-00-4AUS',
  abb: 'ABB application and selection guide GET-6728 (4TLB000361), Spectra Series and 8000-Line motor control centers, March 2025',
};

export const mccSpec: UnitSpec = {
  kind: 'mcc',
  title: 'Motor control center',
  siting: 'floor',
  clearance: { front: 1.07, rear: 0, side: 0, top: 0.3 },
  rearAccess: false,
  resolve,
  sources: [
    {
      doc: SOURCE.siemens,
      where: 'p. 14-3 and 14-5',
      fact: 'Sections 20 in wide, 15 or 20 in deep, 90 in high on a 1.125 in sill. Top wireway 12 in, bottom wireway 6 in, 72 in of unit space, vertical wireway 4 in wide.',
      basis: 'verified',
    },
    {
      doc: SOURCE.siemens,
      where: 'p. 14-14 to 14-17, starter tables',
      fact: 'Full-voltage starter units with a circuit breaker: 12 in high for sizes 1 and 2, 18 in for 3, 24 in for 4, 36 in for 5, 48 in for 6, 72 in for 7. Largest motors at 460 V: 10, 25, 50, 100, 200, 400 and 600 hp. The same tables have columns for 208, 230, 400 and 575 V.',
      basis: 'verified',
    },
    {
      doc: SOURCE.manual,
      where: 'p. 17 and 18, table 3.12',
      fact: 'Main lugs at the top take 12 in of unit space or less at 600 A, 18 in to 1600 A and 36 in at 2000 and 2500 A.',
      basis: 'verified',
    },
    {
      doc: SOURCE.abb,
      where: 'p. 33',
      fact: 'Main breakers take 18 in at 150 A and 24 in from 225 to 1200 A. A 1200 A main with cables from above has to be at the top of its section. At 1600 A the main fills a section 30 in wide and 20 in deep, at 2000 and 2500 A one 30 in wide and 30 in deep. The table ends at 2500 A.',
      basis: 'verified',
    },
    {
      doc: SOURCE.abb,
      where: 'p. 34',
      fact: 'Feeder breakers take 12 in with accessories to 250 A and 24 in at 600 and 1200 A. A 1200 A feeder with cables from above has to be at the top of its section. The table has no feeder breaker above 1200 A.',
      basis: 'verified',
    },
    { doc: SOURCE.siemens, where: 'p. 14-30, order form', fact: 'A structure 20 in deep has units at the front only, so nothing is worked on from behind.', basis: 'verified' },
    { doc: 'UL 845', fact: 'Name of the class: motor control centers.', basis: 'typical' },
  ],
};
