import type { PartBox, UnitContext, UnitPort, UnitSpec } from '@openline3d/core';
import { blocksOf, busAmps, inch, type Device } from '../shared/lineup/arrange';
import { BRANCH_L, branchH, caseFor } from '../shared/lineup/mounting';
import type { Spots } from '../shared/lineup/touch';

const FRAMES = [125, 250, 400, 600, 800, 1200] as const;

/** One breaker, or the place of one, on the front of a panel. */
export interface Slot {
  id: string;
  look: 'branch' | 'half' | 'full' | 'other';
  /** -1 left of the bus, 1 right of it, 0 across */
  side: -1 | 0 | 1;
  poles: number;
  frame: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}
export interface PanelProps extends Record<string, unknown> {
  /** `door`: a lighting panel with its door closed. `open`: the breakers are in the document and stand in view. */
  style: 'door' | 'open';
  /** `space`: bottom and top of the mounting space of a distribution panel; what no breaker takes has blank covers */
  boxes: { x0: number; x1: number; y0: number; y1: number; space?: [number, number] }[];
  slots: Slot[];
  /** the front of a closed panel above 250 A has rows of vents */
  vented: boolean;
}

interface Box {
  w: number;
  d: number;
  h: number;
  /** clear height above the breakers */
  end: number;
  /** mounting space of a distribution panel */
  space?: number;
}
const pick = (table: readonly (readonly [limit: number, h: number])[], n: number) => (table.find(([l]) => l >= n) ?? table[table.length - 1]!)[1];

/** Lighting panel: 20 in wide to 400 A, 24 in to 800 A. Height by circuits. */
function lightingBox(a: number, circuits: number): Box {
  if (a <= 250)
    return {
      w: inch(20),
      d: inch(5.75),
      h: inch(
        pick(
          [
            [18, 32],
            [30, 38],
            [42, 44],
            [54, 50],
            [66, 56],
          ],
          circuits,
        ),
      ),
      end: inch(11.5),
    };
  if (a <= 400)
    return {
      w: inch(20),
      d: inch(5.75),
      h: inch(
        pick(
          [
            [30, 56],
            [42, 62],
            [54, 68],
            [66, 74],
          ],
          circuits,
        ),
      ),
      end: inch(18),
    };
  return {
    w: inch(24),
    d: inch(7.75),
    h: inch(
      pick(
        [
          [18, 56],
          [30, 62],
          [42, 68],
          [54, 74],
          [66, 80],
        ],
        circuits,
      ),
    ),
    end: inch(18),
  };
}
/** Distribution panel: mounting space and box height by the rating. More breakers than fit take the next height. */
const POWER = [
  { a: 400, space: 30, h: 60 },
  { a: 600, space: 45, h: 75 },
  { a: 1200, space: 60, h: 90 },
] as const;
const MOST = inch(POWER[2].space);
/** Height above the mounting space, where the cables of a main breaker or of main lugs bend. */
const END = { breaker: inch(13), lugs: inch(15.967) } as const;
function powerBox(a: number, need: number, main: keyof typeof END): Box {
  const row = POWER.find((r) => r.a >= a && inch(r.space) >= need - 1e-6) ?? POWER[2];
  return { w: inch(38), d: inch(12.75), h: inch(row.h), space: inch(row.space), end: END[main] };
}

/** Top of the box above the floor: the highest handle stays within reach. */
const topOf = (h: number) => Math.max(inch(74), h + inch(2));
/**
 * Plate and toggle of one breaker. Branch breakers stand beside the bus with their plates outside. The
 * pairs of a distribution panel are the other way round: breakers outside, names between them.
 */
export function slotSpots(s: Slot): Spots | null {
  if (s.look === 'other') return null;
  const branch = s.look === 'branch';
  const tall = s.y1 - s.y0;
  const y = (s.y0 + s.y1) / 2;
  const edge = branch ? 0.006 : 0.014;
  const l = branch ? BRANCH_L : caseFor(s.frame).l;
  const room = s.x1 - s.x0 - l - (branch ? 0.02 : 3 * edge);
  const w = branch ? room : Math.min(0.24, room);
  const left = s.side < 0 === branch && s.side !== 0;
  return {
    plate: { x: left ? s.x0 + edge + w / 2 : s.x1 - edge - w / 2, y, w, h: branch ? tall * (tall > 0.06 ? 0.72 : 0.62) : Math.min(0.064, tall * 0.58) },
    handle: { x: left ? s.x1 - edge - l / 2 : s.x0 + edge + l / 2, y, w: l, h: branch ? tall : caseFor(s.frame).w },
  };
}
/** To 0.1 mm. Adding 0 turns a negative zero into a plain one, so that the props survive JSON. */
const r4 = (v: number) => Math.round(v * 1e4) / 1e4 + 0;

function resolve(ctx: UnitContext) {
  const { model } = ctx;
  const blocks = blocksOf(ctx, FRAMES, { source: 225, feeder: 20 });
  const own = blocks.flatMap((b) => [...b.sources, ...b.feeders, ...b.ties]).filter((d) => model.nodes.get(d.id)!.node.type !== 'panel');
  const a = busAmps(ctx);
  const boxes: PanelProps['boxes'] = [];
  const slots: Slot[] = [];
  let size: [number, number, number];

  if (!own.length) {
    // circuits that the drawing does not show are taken as the common 42
    const circuits = Math.max(42, ...ctx.ids.map((id) => model.outgoing.get(id)!.length));
    const box = a > 800 ? powerBox(a, 0, 'lugs') : lightingBox(a, circuits);
    const top = topOf(box.h);
    boxes.push({ x0: r4(-box.w / 2), x1: r4(box.w / 2), y0: r4(top - box.h), y1: r4(top) });
    size = [r4(box.w), r4(top), r4(box.d)];
  } else {
    const heads = blocks.flatMap((b) => [...b.sources, ...b.ties]);
    const feeders = blocks.flatMap((b) => b.feeders);
    const lighting = a <= 400 && heads.every((d) => d.switching && d.frame <= 400) && feeders.every((d) => d.switching && d.frame <= 125);
    const tubs = lighting ? lightingTubs(ctx, a, heads, feeders) : powerTubs(a, heads, feeders);
    const h = Math.max(...tubs.map((t) => t.box.h));
    const { w, d } = tubs[0]!.box;
    const top = topOf(h);
    const total = tubs.length * w;
    tubs.forEach((t, i) => {
      const x0 = -total / 2 + i * w;
      const { end, space } = t.box;
      // a box beside a higher one has its height, and blank covers on the space that it wins
      boxes.push({ x0: r4(x0), x1: r4(x0 + w), y0: r4(top - h), y1: r4(top), ...(space ? { space: [r4(top - end - space - (h - t.box.h)), r4(top - end)] } : {}) });
      for (const s of t.slots) slots.push({ ...s, x0: r4(x0 + s.x0), x1: r4(x0 + s.x1), y0: r4(top - s.y1), y1: r4(top - s.y0) });
    });
    size = [r4(total), r4(top), r4(d)];
  }

  const [w, h, d] = size;
  const y0 = Math.min(...boxes.map((b) => b.y0));
  const body = ctx.assembly?.id ?? ctx.ids[0]!;
  const parts: PartBox[] = [{ id: body, part: 'body', center: [0, r4((y0 + h) / 2), 0], size: [w, r4(h - y0), d] }];
  const T = 0.03;
  for (const s of slots) {
    parts.push({ id: s.id, part: 'cell', center: [r4((s.x0 + s.x1) / 2), r4((s.y0 + s.y1) / 2), r4(d / 2 - T / 2)], size: [r4(s.x1 - s.x0), r4(s.y1 - s.y0), T] });
    const at = slotSpots(s);
    if (at)
      for (const [part, q] of [
        ['nameplate', at.plate],
        ['handle', at.handle],
      ] as const)
        parts.push({ id: s.id, part, center: [r4(q.x), r4(q.y), r4(d / 2 - T / 2)], size: [r4(q.w), r4(q.h), T] });
  }
  const rest = ctx.ids.filter((id) => id !== body && !slots.some((s) => s.id === id));
  // buses and nested panels: the band at the head of the box
  rest.forEach((id, i) =>
    parts.push({ id, part: 'bus', center: [r4(-w / 2 + (w * (i + 0.5)) / rest.length), r4(h - 0.05), r4(d / 2 - T / 2)], size: [r4(w / rest.length), 0.1, T] }),
  );

  const ports: UnitPort[] = ctx.ids.flatMap((id, i) => {
    const x = r4(-w / 2 + (w * (i + 0.5)) / ctx.ids.length);
    const dx = ctx.ids.length === 1 ? 0.08 : 0;
    return [
      { id, end: 'line', at: [r4(x - dx), h, r4(-d * 0.12)], entry: 'top' },
      { id, end: 'load', at: [r4(x + dx), h, r4(-d * 0.34)], entry: 'top' },
    ] satisfies UnitPort[];
  });
  const props: PanelProps = { style: own.length ? 'open' : 'door', boxes, slots, vented: a > 250 };
  return { size, parts, ports, props };
}

/** Slots of one box, measured from its left edge and down from its top. */
interface Tub {
  box: Box;
  slots: Slot[];
}
const slot = (d: Device, look: Slot['look'], side: Slot['side'], poles: number, x0: number, x1: number, y0: number, h: number): Slot => ({
  id: d.id,
  look: d.switching ? look : 'other',
  side,
  poles,
  frame: d.frame,
  x0,
  x1,
  y0,
  y1: y0 + h,
});

/** Mains across the head, branch breakers in two columns below. At most 33 poles in a column. */
function lightingTubs(ctx: UnitContext, a: number, heads: readonly Device[], feeders: readonly Device[]): Tub[] {
  const polesOf = (d: Device) => ctx.model.nodes.get(d.id)!.node.rating?.poles ?? 3;
  const headH = heads.reduce((s, d) => s + caseFor(d.frame).row, 0);
  const groups: { d: Device; side: -1 | 1; at: number }[][] = [[]];
  let fill = [0, 0];
  const max = 33;
  for (const d of feeders) {
    const n = polesOf(d);
    let k = fill[0]! <= fill[1]! ? 0 : 1;
    if (fill[k]! + n > max) {
      groups.push([]);
      fill = [0, 0];
      k = 0;
    }
    groups[groups.length - 1]!.push({ d, side: k ? 1 : -1, at: fill[k]! });
    fill[k]! += n;
  }
  return groups.map((g, i) => {
    const rows = Math.max(0, ...g.map((s) => s.at + polesOf(s.d)));
    const top = i ? 0 : headH;
    const need = top + inch(rows) + inch(17);
    let box = lightingBox(a, rows * 2);
    if (box.h < need) box = { ...box, h: need };
    // every box starts its rows at the same height, so that the covers of a pair line up
    const y = box.end * 0.74;
    const gutter = inch(2.4);
    let hy = y;
    const slots = i
      ? []
      : heads.map((d) => {
          const s = slot(d, 'full', 0, 3, gutter, box.w - gutter, hy, caseFor(d.frame).row);
          hy += caseFor(d.frame).row;
          return s;
        });
    for (const s of g) {
      const [x0, x1] = s.side < 0 ? [gutter, box.w / 2] : [box.w / 2, box.w - gutter];
      slots.push(slot(s.d, 'branch', s.side, polesOf(s.d), x0, x1, y + top + inch(s.at), branchH(polesOf(s.d))));
    }
    return { box, slots };
  });
}

/** Distribution panel: breakers to 250 A in pairs, larger ones across, in document order. */
function powerTubs(a: number, heads: readonly Device[], feeders: readonly Device[]): Tub[] {
  const { w } = powerBox(0, 0, 'lugs');
  const amps = a || Math.max(0, ...heads.map((d) => d.frame));
  const gutter = inch(5);
  const rows: { h: number; put: (y: number) => Slot[] }[] = [];
  const full = (d: Device) => {
    const h = d.switching ? caseFor(d.frame).row : inch(12);
    rows.push({ h, put: (y) => [slot(d, 'full', 0, 3, gutter, w - gutter, y, h)] });
  };
  heads.forEach(full);
  let half: Device | null = null;
  const pair = (l: Device, r: Device | null) => {
    const h = Math.max(caseFor(l.frame).row, r ? caseFor(r.frame).row : 0);
    rows.push({ h, put: (y) => [slot(l, 'half', -1, 3, gutter, w / 2, y, h), ...(r ? [slot(r, 'half', 1, 3, w / 2, w - gutter, y, h)] : [])] });
  };
  for (const d of feeders) {
    if (!d.switching || d.frame > 250) {
      if (half) pair(half, null);
      half = null;
      full(d);
    } else if (half) {
      pair(half, d);
      half = null;
    } else half = d;
  }
  if (half) pair(half, null);
  // the first box has the main breaker; a second one is fed through lugs
  const main = (i: number) => (i === 0 && heads.some((d) => d.switching) ? 'breaker' : 'lugs');
  const out: Tub[] = [];
  let y = Infinity;
  for (const r of rows) {
    if (y + r.h > MOST + 1e-6) {
      out.push({ box: powerBox(amps, 0, main(out.length)), slots: [] });
      y = 0;
    }
    const t = out[out.length - 1]!;
    t.slots.push(...r.put(y));
    y += r.h;
    t.box = powerBox(amps, y, main(out.length - 1));
  }
  for (const t of out) for (const s of t.slots) ((s.y0 += t.box.end), (s.y1 += t.box.end));
  return out;
}

const SOURCE = {
  siemens: 'Siemens Canada, Power Product Catalogue, section 10, panelboards',
  squareD: 'Schneider Electric catalog 1640CT0801 R10/19, NQ circuit breaker panelboards, class 1640',
  nec: 'NFPA 70, National Electrical Code, 408.4',
};

export const panelboardSpec: UnitSpec = {
  kind: 'panelboard',
  title: 'Panelboard',
  siting: 'wall',
  clearance: { front: 0.91, rear: 0, side: 0, top: 0.3 },
  rearAccess: false,
  resolve,
  sources: [
    {
      doc: SOURCE.siemens,
      where: 'p. 10-4 and 10-27',
      fact: 'Lighting panels to 400 A: box 20 in wide and 5.75 in deep. Heights 26 to 56 in at 250 A and 56 to 74 in at 400 A, in steps of 6 in. 18 to 66 circuits.',
      basis: 'verified',
    },
    { doc: SOURCE.siemens, where: 'p. 10-46', fact: 'Panels of 400 to 800 A: box 24 in wide, 7.75 in deep, 56 to 80 in high.', basis: 'verified' },
    {
      doc: SOURCE.siemens,
      where: 'p. 10-61, panelboard specifications',
      fact: 'Distribution panels to 1200 A: box 38 in wide and 12.75 in deep. Mounting space 30 in in a 60 in box at 400 A, 45 in in 75 in at 600 A, 60 in in 90 in at 800 and 1200 A. Above it 13.0 in with a main breaker and 15.967 in with main lugs. The front has four pieces and ventilation.',
      basis: 'verified',
    },
    {
      doc: SOURCE.siemens,
      where: 'p. 10-4, photograph of type S5, and p. 10-62',
      fact: 'No door: the handles stand in view. A vent grille at the head and at the foot of the middle column, covers of full height at both sides. In a pair the breakers stand outside and the names between them. A large breaker alone stands at the left.',
      basis: 'verified',
    },
    {
      doc: SOURCE.squareD,
      where: 'p. 23 and 24',
      url: 'https://www.se.com/us/en/download/document/1640CT0801',
      fact: 'A second maker with the same box: 20 in wide and 5.75 in deep. Galvanized box, gray front with a flush lock and concealed hinges, vented front at 400 to 600 A. The directory card is inside the door.',
      basis: 'verified',
    },
    {
      doc: SOURCE.siemens,
      where: 'table on p. 10-4',
      fact: 'Flush lock, concealed door hinges and concealed trim screws on lighting panels.',
      basis: 'verified',
    },
    { doc: SOURCE.nec, fact: 'Each circuit is named in a directory on the face of the door, inside it, or beside it.', basis: 'typical' },
  ],
};
