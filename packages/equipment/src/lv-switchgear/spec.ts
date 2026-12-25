import type { Cell, UnitContext, UnitSpec } from '@openline3d/core';
import { blankCell, blocksOf, busAmps, chunk, deviceCell, finishLineup, inch, inOrder, type Block, type Device, type Face, type PlannedSection } from '../shared/lineup/arrange';
import { lvSpots } from '../shared/lineup/touch';

const FRAMES = [800, 1600, 2000, 3200, 4000, 5000, 6000] as const;
/** Structure height of rear-access gear: 92 in in two of the three guides, 91.5 in in the third. */
const H = inch(92);
const BASE = inch(3);
const TOP = inch(4.6);
/** Four compartments of the same height in each section. */
const CELL = (H - BASE - TOP) / 4;
const row = (k: number): [number, number] => [H - TOP - CELL * (k + 1), H - TOP - CELL * k];

/** Section width by breaker frame: 22 in to 3200 A, 32 in from 4000 A. */
const widthFor = (frame: number) => (frame <= 3200 ? inch(22) : inch(32));

/**
 * Feeders to 3200 A in sections 22 in wide, first fit in the order of the document. One 3200 A breaker
 * to a section, with none above 1600 A beside it; three of 2000 A at most, and the top compartment
 * only for 1600 A and less. The three guides differ, and this is the part they all allow.
 */
export function feederStacks(feeders: readonly Device[]): Device[][] {
  const out: Device[][] = [];
  const count = (s: readonly Device[], over: number) => s.filter((d) => d.frame > over).length;
  for (const d of feeders) {
    const home = out.find((s) => {
      const all = [...s, d];
      return all.length <= 4 && count(all, 1600) <= (count(all, 2000) ? 1 : 3);
    });
    if (home) home.push(d);
    else out.push([d]);
  }
  for (const s of out) {
    if (s.length < 4 || s[0]!.frame <= 1600) continue;
    s.unshift(
      ...s.splice(
        s.findIndex((d) => d.frame <= 1600),
        1,
      ),
    );
  }
  return out;
}

function plan(b: Block, metered: boolean): { sources: PlannedSection[]; feeders: PlannedSection[]; ties: PlannedSection[] } {
  const small = b.feeders.filter((d) => d.frame <= 2000);
  const large = b.feeders.filter((d) => d.frame > 3200);
  // as many feeders below the mains of 2000 A or less as saves a feeder section, and no more
  const room = Math.min(small.length, b.sources.filter((m) => m.frame <= 2000).length * 2);
  const without = (n: number) => {
    const under = small.slice(0, n);
    return feederStacks(b.feeders.filter((d) => d.frame <= 3200 && !under.includes(d)));
  };
  let under = 0;
  for (let n = 1; n <= room; n++) if (without(n).length < without(under).length) under = n;
  const shared = small.slice(0, under);
  const stacks = without(under);

  const single = (d: Device, use: PlannedSection['use'], top: Cell['use'], below: Device[]): PlannedSection => {
    const cells: Cell[] = [blankCell(...row(0), top)];
    // a 6000 A breaker takes two compartments
    const span = d.frame >= 6000 ? 2 : 1;
    cells.push(deviceCell(d, row(span)[0], row(1)[1]));
    for (let k = span + 1; k < 4; k++) {
      const f = below.shift();
      cells.push(f ? deviceCell(f, ...row(k)) : blankCell(...row(k)));
    }
    return { use, width: widthFor(d.frame), cells, bus: b.bus };
  };
  const sources = b.sources.map((d) => single(d, d.role === 'generator' ? 'generator' : 'main', 'metering', d.frame <= 2000 ? shared : []));
  if (b.mirrored) sources.reverse();
  const feeders: PlannedSection[] = [];
  // the guide has no 6000 A feeder: it is drawn like a main, alone
  for (const d of large.filter((d) => d.frame >= 6000)) feeders.push(single(d, 'feeder', 'blank', []));
  for (const g of chunk(
    large.filter((d) => d.frame < 6000),
    2,
  ))
    feeders.push({
      use: 'feeder',
      width: inch(32),
      bus: b.bus,
      cells: [blankCell(...row(0)), deviceCell(g[0]!, ...row(1)), g[1] ? deviceCell(g[1], ...row(2)) : blankCell(...row(2)), blankCell(...row(3))],
    });
  for (const g of stacks) {
    const free = 4 - g.length;
    feeders.push({ use: 'feeder', width: inch(22), bus: b.bus, cells: [0, 1, 2, 3].map((k) => (k < free ? blankCell(...row(k)) : deviceCell(g[k - free]!, ...row(k)))) });
  }
  if (!sources.length && !feeders.length && !b.ties.length)
    feeders.push({ use: 'blank', width: inch(22), bus: b.bus, cells: [0, 1, 2, 3].map((k) => blankCell(...row(k), k === 0 && metered ? 'metering' : 'blank')) });
  return { sources, feeders, ties: b.ties.map((d) => single(d, 'tie', 'instrument', [])) };
}

function resolve(ctx: UnitContext) {
  const blocks = blocksOf(ctx, FRAMES, { source: 1600, feeder: 800 });
  const sections = inOrder(blocks, (b) => plan(b, !!ctx.assembly));
  const faces: Record<string, Face> = {};
  const all = blocks.flatMap((b) => [...b.sources, ...b.feeders, ...b.ties]);
  for (const d of all) faces[d.id] = d.switching ? 'drawout' : 'other';
  // cable-connected breakers of 3200 A and more need the deeper cable compartment
  const deep = busAmps(ctx) > 3200 || all.some((d) => d.frame >= 3200);
  return finishLineup(ctx, sections, {
    height: H,
    depth: deep ? inch(72) : inch(60),
    base: BASE,
    topBand: TOP,
    trim: inch(1),
    faces,
    spots: (c, at, face) => (face === 'drawout' ? lvSpots(c, at) : null),
  });
}

const SOURCE = {
  siemens: 'Siemens Canada, Power Product Catalogue, section 12, Type WL low-voltage metal-enclosed switchgear, 48-page edition, file of February 2024, no number printed',
  eaton: 'Eaton design guide DG019004EN, Magnum DS low-voltage switchgear, January 2021',
  sqd: 'Schneider Electric catalog 6037CT9901, Power-Zone 4 low-voltage switchgear',
  abb: 'ABB technical application guide 1VAL106901-TG, ReliaGear LV SG',
};

const SIEMENS_URL = 'https://assets.new.siemens.com/siemens/assets/api/uuid:233575f6-27f8-4510-bb80-bc986c43bc5b/sie-sg-wl-switchgear.pdf';

export const lvSwitchgearSpec: UnitSpec = {
  kind: 'lv-switchgear',
  title: 'Low-voltage switchgear',
  siting: 'floor',
  clearance: { front: 1.07, rear: 0.91, side: 0, top: 0.3 },
  rearAccess: true,
  resolve,
  sources: [
    {
      doc: SOURCE.siemens,
      where: 'p. 12-23 and 12-24, section configurations',
      url: SIEMENS_URL,
      fact: 'Four compartments per section, A at the top. Sections 22 in wide to 3200 A and 32 in wide from 4000 A. A main or tie sits in compartment B with an instrument compartment above it. Feeders of 800 to 2000 A may sit below a main. A 3200 A feeder sits in B, C or D, never in A. Two feeders of 4000 or 5000 A share a 32 in section in B and C. The page ends at 5000 A for feeders.',
      basis: 'verified',
    },
    {
      doc: SOURCE.eaton,
      where: 'p. 20.1-25, notes b to d',
      fact: 'A 22 in section holds two 3200 A breakers at most, one of which must be a main or a tie, so a feeder section holds one. It holds three of 2000 A at most, in compartments B, C and D.',
      basis: 'verified',
    },
    {
      doc: SOURCE.sqd,
      where: 'p. 135, figure 93',
      fact: 'Every 22 in feeder section with a 3200 A breaker has one, in compartment B, C or D, with breakers of 800 to 1600 A round it.',
      basis: 'verified',
    },
    {
      doc: SOURCE.siemens,
      where: 'p. 12-23 and 12-25',
      url: SIEMENS_URL,
      fact: 'Depth 60 in standard. Sections with cable-connected breakers of 3200 A or more need at least 70 in.',
      basis: 'verified',
    },
    { doc: SOURCE.siemens, where: 'p. 12-26, floor plan', url: SIEMENS_URL, fact: 'End trim panels add 2 in to the lineup width. Cable space is at the rear.', basis: 'verified' },
    { doc: SOURCE.eaton, where: 'p. 20.1-30, figure 20.1-5', fact: 'Structure height 92.00 in (2336.8 mm).', basis: 'verified' },
    { doc: SOURCE.eaton, where: 'p. 20.1-23, figure 20.1-3', fact: 'Main-tie-main order: main 1, feeders, tie, feeders, main 2.', basis: 'verified' },
    {
      doc: SOURCE.eaton,
      where: 'p. 20.1-4',
      fact: 'The breaker is racked, charged, opened and closed through the closed door. Closing springs discharge when the breaker is withdrawn.',
      basis: 'verified',
    },
    { doc: SOURCE.eaton, where: 'p. 20.1-33, table 20.1-9', fact: 'Rear-access depths of 60 and 72 in are both standard.', basis: 'verified' },
    { doc: SOURCE.sqd, where: 'p. 142, figure 101', fact: 'Height 91.50 in to the roof, instrument compartment above the main, base channel at the floor.', basis: 'verified' },
    {
      doc: SOURCE.abb,
      where: 'p. 112, figure 89',
      fact: 'Height 92.00 in, depth 54 to 74 in, breaker compartment at the front, bus and cable compartment behind.',
      basis: 'verified',
    },
    { doc: 'IEEE C37.20.1 and UL 1558', fact: 'Name of the class: metal-enclosed low-voltage power circuit breaker switchgear.', basis: 'typical' },
  ],
};
