/**
 * An imported drawing keeps the places of its page. Paper is large and mostly empty, so on a screen
 * the names came out too small to read. Here the empty room goes and everything else stays: what is
 * in one line remains in one line, and nothing changes its place in the order from left to right or
 * from top to bottom.
 */
import { buildModel, type OneLine, type SheetLayout } from '@openline3d/core';
import { drawnLayout, FAR_PX, farTags, hasPositions, labelBox, layoutSheet, READ, SHEET_TEXT } from '@openline3d/layout';

type Box = readonly [number, number, number, number];
/** A thing on the sheet: where it reaches, and the coordinate that carries each of its two sides. */
interface Thing {
  box: Box;
  /** [side of x, side of x, side of y, side of y] */
  on: readonly [number, number, number, number];
  kind: 'node' | 'text' | 'wire' | 'frame';
  of: string;
}

/** Free room between two things that stand beside or below each other. */
const GAP = 12;
/** The parts of an empty strip that may stay: a little of it keeps groups apart, none gives the largest names. */
const SHARES = [0.12, 0] as const;
/** The sheet draws two symbols at least this far apart, or it scales the whole drawing up. */
const APART = [46, 14] as const;

function thingsOf(layout: SheetLayout): Thing[] {
  const out: Thing[] = [];
  for (const n of Object.values(layout.nodes)) {
    const [x, y, w, h] = n.box;
    // a panel is as wide as its wires need, and its middle carries it like any other symbol
    const bar = n.symbol === 'bus' ? n.bar : undefined;
    const lie = bar?.dir === 'h';
    const stand = bar?.dir === 'v';
    const on = [lie ? x : n.x, lie ? x + w : n.x, stand ? y : n.y, stand ? y + h : n.y] as const;
    out.push({ box: n.box, on, kind: 'node', of: n.id });
    const text = labelBox(n.label);
    // the words at a bar go with the end of it that they stand at
    const at = (a: number, len: number, lo: number, hi: number) => (Math.abs(a + len / 2 - lo) <= Math.abs(a + len / 2 - hi) ? lo : hi);
    const [tx, ty] = [at(text[0], text[2], on[0], on[1]), at(text[1], text[3], on[2], on[3])];
    out.push({ box: text, on: [tx, tx, ty, ty], kind: 'text', of: n.id });
  }
  for (const w of layout.wires)
    for (let i = 1; i < w.pts.length; i++) {
      const [[ax, ay], [bx, by]] = [w.pts[i - 1]!, w.pts[i]!];
      const [x0, x1, y0, y1] = [Math.min(ax, bx), Math.max(ax, bx), Math.min(ay, by), Math.max(ay, by)];
      out.push({ box: [x0, y0, x1 - x0, y1 - y0], on: [x0, x1, y0, y1], kind: 'wire', of: w.edge });
    }
  return out;
}

/** New places for the coordinates of one axis: the first is 0, and each is as near to the one before as the things allow. */
function pack(things: readonly Thing[], axis: 0 | 1, share: number): Map<number, number> {
  const lo = (t: Thing) => t.on[2 * axis]!;
  const hi = (t: Thing) => t.on[2 * axis + 1]!;
  const cross = 1 - axis;
  const all = [...new Set(things.flatMap((t) => [lo(t), hi(t)]))].sort((a, b) => a - b);
  const index = new Map(all.map((v, i) => [v, i]));
  /** for each coordinate, how far it has to be behind an earlier one */
  const needs: Map<number, number>[] = all.map(() => new Map());
  const need = (a: number, b: number, d: number) => {
    const [i, j] = [index.get(a)!, index.get(b)!];
    if (i < j && d > (needs[j]!.get(i) ?? 0)) needs[j]!.set(i, d);
  };
  for (const t of things) if (t.kind === 'node' && hi(t) > lo(t)) need(lo(t), hi(t), 40);
  for (const a of things)
    for (const b of things) {
      if (a === b || hi(a) >= lo(b)) continue;
      const [ca, cb] = [a.box[cross]!, b.box[cross]!];
      const symbols = a.kind === 'node' && b.kind === 'node';
      const wires = a.kind === 'wire' && b.kind === 'wire';
      const pad = symbols ? APART[cross] : 2;
      if (ca >= cb + b.box[2 + cross]! + pad || cb >= ca + a.box[2 + cross]! + pad) continue;
      const after = a.box[axis]! + a.box[2 + axis]! - hi(a);
      const before = lo(b) - b.box[axis]!;
      need(hi(a), lo(b), after + before + (symbols ? Math.max(GAP, APART[axis]) : wires ? 10 : a.kind === 'wire' || b.kind === 'wire' ? 5 : GAP));
    }
  const to: number[] = [];
  all.forEach((v, j) => {
    let x = j ? to[j - 1]! + share * (v - all[j - 1]!) : 0;
    for (const [i, d] of needs[j]!) x = Math.max(x, to[i]! + d);
    to.push(10 * Math.ceil(x / 10 - 1e-9));
  });
  return new Map(all.map((v, i) => [v, to[i]!]));
}

/** The box of a thing after one axis has moved. */
const moved = (t: Thing, axis: 0 | 1, to: ReadonlyMap<number, number>): Thing => {
  const [l, h] = [t.on[2 * axis]!, t.on[2 * axis + 1]!];
  const a = to.get(l)! + t.box[axis]! - l;
  const b = to.get(h)! + t.box[axis]! + t.box[2 + axis]! - h;
  return { ...t, box: axis ? [t.box[0], a, t.box[2], b - a] : [a, t.box[1], b - a, t.box[3]] };
};

function packed(doc: OneLine, things: readonly Thing[], share: number): OneLine {
  const x = pack(things, 0, share);
  const y = pack(
    things.map((t) => moved(t, 0, x)),
    1,
    share,
  );
  const place = new Map(things.flatMap((t) => (t.kind === 'node' ? [[t.of, t] as const] : [])));
  return {
    ...doc,
    nodes: doc.nodes.map((n) => {
      const [l, r, t, b] = place.get(n.id)!.on;
      const [x0, x1, y0, y1] = [x.get(l)!, x.get(r)!, y.get(t)!, y.get(b)!];
      const half = Math.max(x1 - x0, y1 - y0) / 2;
      const bar = half && n.type === 'bus' ? { half, dir: x1 > x0 ? ('h' as const) : ('v' as const) } : undefined;
      return { ...n, pos: { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, ...(bar && { bar }) };
    }),
  };
}

/** The drawing beside the room on a common laptop, and what its paper and its buttons take of that. */
const PANE = [530, 510] as const;
const EDGE = 72;
/** Names of this many pixels are read without zooming in. */
const LEGIBLE = 7;

/** How large the names are on the first view, in pixels: the mean of the usual one and of the small ones. */
export function namesOn(doc: OneLine): number {
  const model = buildModel(doc);
  const layout = layoutSheet(model);
  const k = Math.min(2, PANE[0] / (layout.w + EDGE), PANE[1] / (layout.h + EDGE));
  const px = farTags(model, layout)
    .map((t) => (k >= READ ? SHEET_TEXT.tag * k : Math.min(FAR_PX, t.size * k)))
    .sort((a, b) => a - b);
  return (px[Math.floor(0.1 * (px.length - 1))]! + px[Math.floor(0.5 * (px.length - 1))]!) / 2;
}

export interface Tight {
  doc: OneLine;
  /** what became of the page: nothing, its empty room is gone, or another arrangement */
  how: 'same' | 'closer' | 'anew';
  /** the names can be read on the first view */
  legible: boolean;
}

/**
 * The arrangement of the page is worth a lot to whoever knows the drawing, so it goes only when the
 * names cannot be read with it and can be read much better without it.
 */
export function tighten(doc: OneLine): Tight {
  const same: Tight = { doc, how: 'same', legible: true };
  if (doc.nodes.length < 3) return same;
  const model = buildModel(doc);
  if (!hasPositions(model)) return same;
  const things = thingsOf(drawnLayout(model));
  let best = same;
  let most = 1.1 * namesOn(doc);
  same.legible = most >= 1.1 * LEGIBLE;
  for (const share of SHARES) {
    const next = packed(doc, things, share);
    const names = namesOn(next);
    if (names > (best.how === 'same' ? most : 1.1 * most)) [best, most] = [{ doc: next, how: 'closer', legible: names >= LEGIBLE }, names];
  }
  if (most >= LEGIBLE) return best;
  const anew = { ...doc, nodes: doc.nodes.map(({ pos: _pos, bar: _bar, ...n }) => n) };
  const names = namesOn(anew);
  return names > 1.3 * most ? { doc: anew, how: 'anew', legible: names >= LEGIBLE } : best;
}
