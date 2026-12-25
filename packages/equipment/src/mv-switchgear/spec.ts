import type { Cell, UnitContext, UnitSpec } from '@openline3d/core';
import { blankCell, blocksOf, deviceCell, finishLineup, inch, unitVolts, type Block, type Device, type Face, type PlannedSection } from '../shared/lineup/arrange';
import { mvSpots } from '../shared/lineup/touch';

const FRAMES = [1200, 2000, 3000, 4000] as const;
const H = inch(95);
const BASE = inch(2);
const TOP = inch(3.5);

interface Class {
  width: number;
  depth: number;
  /** two breakers one above the other fit */
  twoHigh: boolean;
  /** the section after a tie has to give up the compartment at the level of the tie for the bus that crosses over */
  transition: boolean;
  /** least free space that the guide asks for */
  front: number;
  rear: number;
  side: number;
}
/** Structure by voltage class. An unknown voltage is taken as the 15 kV class. */
const classFor = (v: number): Class =>
  v <= 15000
    ? { width: inch(36), depth: inch(96.25), twoHigh: true, transition: true, front: inch(70), rear: inch(36), side: inch(32) }
    : v <= 27000
      ? { width: inch(36), depth: inch(96.25), twoHigh: false, transition: true, front: inch(72), rear: inch(36), side: inch(32) }
      : { width: inch(42), depth: inch(124.36), twoHigh: false, transition: false, front: inch(84), rear: inch(42), side: inch(38) };

const isHeavy = (d: Device) => d.frame > 1200;
/** Two breakers of 2000 A do not fit one above the other: sections that these feeders take. */
const pairCount = (ds: readonly Device[]) => Math.max(ds.filter(isHeavy).length, Math.ceil(ds.length / 2));

/** Feeders two to a section, at most one of them of 2000 A, in the order of the document. */
export function feederPairs(ds: readonly Device[]): Device[][] {
  const rest = [...ds];
  const out: Device[][] = [];
  while (rest.length) {
    const d = rest.shift()!;
    const heavy = rest.filter(isHeavy).length;
    // enough 1200 A breakers have to stay for the 2000 A ones
    const i = isHeavy(d) || heavy > rest.length - heavy ? rest.findIndex((x) => isHeavy(x) !== isHeavy(d)) : 0;
    const e = i >= 0 ? rest.splice(i, 1)[0] : undefined;
    out.push(e ? [d, e] : [d]);
  }
  return out;
}

/** A free lower compartment that may take a feeder. */
interface Slot {
  section: PlannedSection;
  takes: (d: Device) => boolean;
  /** end of the block it stands at, so that the feeders stay in order */
  at: 'first' | 'last';
}

/**
 * Sections of one block, left to right. `afterTie` is the tie that stands left of the block. `owner`
 * collects the device that an auxiliary section speaks for.
 */
function plan(b: Block, c: Class, afterTie: string | null, auto: ReadonlySet<string>, owner: Map<PlannedSection, string>): PlannedSection[] {
  const y0 = BASE;
  const y1 = H - TOP;
  const mid = c.twoHigh ? (y0 + y1) / 2 : y1 - inch(36);
  const section = (use: PlannedSection['use'], cells: Cell[]): PlannedSection => ({ use, width: c.width, bus: b.bus, cells });
  const low = (d: Device, use: PlannedSection['use'], top: Cell['use']) => section(use, [blankCell(mid, y1, top), deviceCell(d, y0, mid)]);
  const aux = (use: PlannedSection['use'], top: Cell['use'], of: string) => {
    const s = section(use, [blankCell(mid, y1, top), blankCell(y0, mid)]);
    owner.set(s, of);
    return s;
  };
  const slots: Slot[] = [];

  const sources = b.sources.map((d) => {
    const use = d.role === 'generator' ? 'generator' : 'main';
    if (!c.twoHigh || d.frame < 3000) return [low(d, use, 'metering')];
    // the other half of the section is for its air, so the voltage transformers stand beside it
    const beside = aux('metering', 'metering', d.id);
    slots.push({ section: beside, takes: () => true, at: b.mirrored ? 'last' : 'first' });
    return b.mirrored ? [beside, low(d, use, 'blank')] : [low(d, use, 'blank'), beside];
  });
  if (b.mirrored) sources.reverse();

  const pairable = b.feeders.filter((d) => c.twoHigh && d.frame < 3000);
  const alone = b.feeders.filter((d) => !pairable.includes(d)).map((d) => low(d, 'feeder', c.twoHigh ? 'blank' : 'instrument'));

  const head: PlannedSection[] = [];
  // a source with its transformers above has no breaker at the level of the tie
  const clear = c.twoHigh && sources.length > 0 && (!b.mirrored || !b.feeders.length);
  if (afterTie && c.transition && !clear) {
    const s = aux('transition', 'bus', afterTie);
    if (c.twoHigh) slots.unshift({ section: s, takes: () => true, at: 'first' });
    head.push(s);
  }
  const ties = b.ties.flatMap((d, i) => {
    if (!c.twoHigh) {
      const s = [low(d, 'tie', 'instrument')];
      return i < b.ties.length - 1 && c.transition ? [...s, aux('transition', 'bus', d.id)] : s;
    }
    const s = section('tie', [deviceCell(d, mid, y1), blankCell(y0, mid, 'instrument')]);
    if (d.frame < 3000 && !auto.has(d.id)) slots.push({ section: s, takes: (f) => !isHeavy(f) || !isHeavy(d), at: 'last' });
    return i < b.ties.length - 1 ? [s, aux('transition', 'bus', d.id)] : [s];
  });

  // a feeder goes below an auxiliary compartment or a tie only when that saves a section
  let rest = pairable;
  let best: { rest: Device[]; put: [Slot, Device][] } = { rest: pairable, put: [] };
  const put: [Slot, Device][] = [];
  for (const slot of slots) {
    const ok = rest.filter(slot.takes);
    const heavy = rest.filter(isHeavy).length;
    const wanted = heavy > rest.length - heavy && ok.some(isHeavy) ? ok.filter(isHeavy) : ok;
    const d = slot.at === 'first' ? wanted[0] : wanted[wanted.length - 1];
    if (!d) continue;
    rest = rest.filter((x) => x !== d);
    put.push([slot, d]);
    if (pairCount(rest) < pairCount(best.rest)) best = { rest, put: [...put] };
  }
  for (const [slot, d] of best.put) slot.section.cells[1] = deviceCell(d, y0, mid);
  const pairs = feederPairs(best.rest).map(([p, q]) => (q ? section('feeder', [deviceCell(p!, mid, y1), deviceCell(q, y0, mid)]) : low(p!, 'feeder', 'blank')));

  const feeders = [...alone, ...pairs];
  const src = sources.flat();
  const all = b.mirrored ? [...head, ...feeders, ...src, ...ties] : [...head, ...src, ...feeders, ...ties];
  return all.length ? all : [section('blank', [blankCell(mid, y1), blankCell(y0, mid)])];
}

function resolve(ctx: UnitContext) {
  const c = classFor(unitVolts(ctx));
  const blocks = blocksOf(ctx, FRAMES, { source: 1200, feeder: 1200 });
  const faces: Record<string, Face> = {};
  for (const b of blocks) for (const d of [...b.sources, ...b.feeders, ...b.ties]) faces[d.id] = d.switching ? 'vacuum' : 'other';
  const auto = new Set(ctx.model.doc.automation.map((a) => a.tie));
  const owner = new Map<PlannedSection, string>();
  const sections = blocks.flatMap((b, i) => {
    const before = i ? blocks[i - 1]!.ties : [];
    return plan(b, c, before[before.length - 1]?.id ?? null, auto, owner);
  });
  /** device that a section without one of its own speaks for */
  const speaksFor = Object.fromEntries(sections.flatMap((s, i) => (owner.has(s) ? [[i, owner.get(s)!]] : [])));
  return {
    ...finishLineup(ctx, sections, {
      height: H,
      depth: c.depth,
      base: BASE,
      topBand: TOP,
      trim: inch(0.5),
      faces,
      landing: { load: 0.32, line: 0.62, bus: 1.0 },
      extra: { controlsAbove: !c.twoHigh, speaksFor },
      spots: (cell, at, face, s) => (face === 'vacuum' ? mvSpots(cell, at, c.twoHigh ? undefined : s.cells[0]) : null),
    }),
    clearance: { front: c.front, rear: c.rear, side: c.side, top: 0.5 },
  };
}

const SOURCE = {
  guide: 'Eaton design guide DG022001EN, VacClad-W medium-voltage metal-clad switchgear',
  book: 'Eaton consulting application guide CA08104001E, section 5, April 2017',
  gm38: 'Siemens type GM38 metal-clad switchgear flyer',
};

const GUIDE_URL = 'https://eatonarabia.com/wp-content/uploads/2022/01/eaton-vacclad-w-5-15kv-metal-clad-medium-voltage-switchgear-design-guide-dg022001en.pdf';
const BOOK_URL =
  'https://web.archive.org/web/20240414141217id_/https://www.eaton.com/content/dam/eaton/products/medium-voltage-power-distribution-control-systems/vacclad-w-pages/vacclad-w-cag-full-line-tb02201001e.pdf';

export const mvSwitchgearSpec: UnitSpec = {
  kind: 'mv-switchgear',
  title: 'Medium-voltage metal-clad switchgear',
  siting: 'floor',
  // the 15 kV class; `resolve` gives those of the other two
  clearance: { front: inch(70), rear: inch(36), side: inch(32), top: 0.5 },
  rearAccess: true,
  resolve,
  sources: [
    {
      doc: SOURCE.guide,
      where: 'p. 5.1-30 to 5.1-35',
      url: GUIDE_URL,
      fact: 'Sections of the 5 and 15 kV class are 36 in wide, 95 in high and 96.25 in deep.',
      basis: 'verified',
    },
    {
      doc: SOURCE.guide,
      where: 'p. 5.1-30 to 5.1-32, figures 5.1-17 to 5.1-22',
      url: GUIDE_URL,
      fact: 'Main-tie-main lineups: a main takes the lower half, with voltage transformers above. A tie of 1200 or 2000 A takes the upper half, and a feeder may stand below it. A 3000 A main has its voltage transformers in the section beside it.',
      basis: 'verified',
    },
    {
      doc: SOURCE.guide,
      where: 'p. 5.1-33, figure 5.1-23, note 1',
      url: GUIDE_URL,
      fact: 'The compartment beside a tie, at its level, is the bus transition. No breaker can stand there. Auxiliaries can, and a feeder below it.',
      basis: 'verified',
    },
    {
      doc: SOURCE.guide,
      where: 'p. 5.1-33, figure 5.1-24',
      url: GUIDE_URL,
      fact: 'Breakers one above the other: 1200 over 1200, 1200 over 2000 and 2000 over 1200 A. Two of 2000 A are not in the figure. A 3000 A breaker leaves the other half for ventilation or an auxiliary.',
      basis: 'verified',
    },
    {
      doc: SOURCE.guide,
      where: 'p. 5.1-35',
      url: GUIDE_URL,
      fact: 'Free space for the 5 and 15 kV class: 70 in at the front, 32 in at the left end, 36 in at the rear.',
      basis: 'verified',
    },
    {
      doc: SOURCE.book,
      where: 'p. 5.5-14 and 5.5-20',
      url: BOOK_URL,
      fact: 'Free space for the 27 kV class: 72 in at the front, 32 in at the left end, 36 in at the rear. For the 38 kV class: 84, 38 and 42 in.',
      basis: 'verified',
    },
    {
      doc: SOURCE.book,
      where: 'p. 5.5-14, 5.5-17 and 5.5-28',
      fact: 'The 27 kV class is 36 in wide, 95 in high and 96.25 in deep with one breaker in a section. A design with two breakers in a section exists and is not drawn.',
      basis: 'verified',
    },
    {
      doc: SOURCE.book,
      where: 'p. 5.5-18, 5.5-20 and 5.5-38',
      fact: 'The 38 kV class is 42 in wide, 95 in high and 124.36 in deep. The control compartment is on top and the breaker below it carries no relays on its door.',
      basis: 'verified',
    },
    {
      doc: SOURCE.gm38,
      fact: 'Another maker gives 48 in wide, 110 in high and 130 in deep for 38 kV. The unit follows the smaller frame.',
      where: 'dimensions table',
      basis: 'verified',
    },
    {
      doc: SOURCE.book,
      where: 'p. 5.1-3, 5.2-3 and 5.2-4, photographs',
      fact: 'Doors carry a relay, test switches, lamps and a control switch. Breakers are racked through the closed door. Cables enter at the rear.',
      basis: 'verified',
    },
    {
      doc: SOURCE.book,
      where: 'p. 5.4-23',
      fact: 'Control power for tripping, relays and lamps comes from a station battery, so they stay alive on a dead bus.',
      basis: 'verified',
    },
    { doc: 'IEEE C37.20.2', fact: 'Name of the class: metal-clad switchgear.', basis: 'typical' },
  ],
};
