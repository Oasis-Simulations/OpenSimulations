/**
 * Small notes on the drawing itself: the cable beside its wire, and a mark at every reading of an
 * importer that nobody has checked. Both look for a free spot, so they work on any arrangement, and
 * the live sheet, the PDF and the DXF show them in the same place.
 */
import type { Model, SheetLayout, V2 } from '@openline3d/core';
import { groupTitle } from './symbols';
import { labelBox, TEXT, textWidth, titleSpot, wrap } from './text';

type Rect = readonly [number, number, number, number];

export const CABLE = { size: 9, line: 10 } as const;
const WIDE = 76;
/** Radius of the mark at a reading that nobody has checked. */
export const DOUBT_R = 5.5;

const FEET = 3.28084;
/** What is printed beside a cable: the conductors, then the length. Null when the document has neither. */
export function cableText(model: Model, edge: string): string[] | null {
  const e = model.edges.get(edge)!;
  const m = e.lengthM;
  // a drawing at 60 Hz comes from a country that measures in feet
  const long = m === undefined ? '' : model.doc.hz === 60 ? `${Math.round(m * FEET)} ft (${Number(m.toFixed(1))} m)` : `${Number(m.toFixed(1))} m`;
  const lines = [e.conductors?.trim() ?? '', long].filter(Boolean);
  return lines.length ? lines : null;
}
const wrapped = (text: readonly string[], width: number) => text.flatMap((l) => wrap(l, width, CABLE.size));
const widthOf = (lines: readonly string[]) => Math.max(...lines.map((l) => textWidth(l, CABLE.size)));

/** The room that the automatic drawing keeps free beside a wire. */
export function cableRoom(model: Model, edge: string): { w: number; h: number } | null {
  const text = cableText(model, edge);
  if (!text) return null;
  const lines = wrapped(text, WIDE);
  return { w: widthOf(lines) + 6, h: lines.length * CABLE.line + 6 };
}

export interface CableNote {
  edge: string;
  lines: readonly string[];
  /** baseline of the first line */
  x: number;
  y: number;
  anchor: 'start' | 'end' | 'middle';
  box: Rect;
}
export interface CableNotes {
  notes: CableNote[];
  /** cables without a free spot on the drawing: they are listed beside it */
  listed: string[];
}

const hits = (a: Rect, b: Rect) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
const segments = (pts: readonly V2[]) => pts.slice(1).map((b, i) => [pts[i]!, b] as const);

interface Things {
  fixed: { box: Rect; node?: string }[];
  wires: { box: Rect; edge: string }[];
}
function thingsOf(model: Model, layout: SheetLayout): Things {
  const fixed: Things['fixed'] = [];
  for (const n of Object.values(layout.nodes)) {
    const [x, y, w, h] = labelBox(n.label);
    fixed.push({ box: n.box, node: n.id }, { box: [x - 2, y - 1, w + 4, h + 2] });
  }
  for (const g of layout.groups) {
    const [x, y, w, h] = g.rect;
    const text = groupTitle(model, g.id);
    const at = titleSpot(layout, g, text);
    fixed.push({ box: [x - 1.5, y - 1.5, w + 3, 3] }, { box: [x - 1.5, y + h - 1.5, w + 3, 3] }, { box: [x - 1.5, y, 3, h] }, { box: [x + w - 1.5, y, 3, h] });
    fixed.push({ box: [at.x - 2, at.y - 9, textWidth(text, TEXT.header) + 4, 12] });
  }
  const wires = layout.wires.flatMap((w) =>
    segments(w.pts).map(([a, b]) => ({ edge: w.edge, box: [Math.min(a[0], b[0]) - 2, Math.min(a[1], b[1]) - 2, Math.abs(a[0] - b[0]) + 4, Math.abs(a[1] - b[1]) + 4] as Rect })),
  );
  return { fixed, wires };
}

/** Work something out once for a model and its layout. The same layout can serve another model, with other readings. */
function once<T extends object>(work: (model: Model, layout: SheetLayout) => T): (model: Model, layout: SheetLayout) => T {
  const known = new WeakMap<Model, WeakMap<SheetLayout, T>>();
  return (model, layout) => {
    const mine = known.get(model) ?? known.set(model, new WeakMap()).get(model)!;
    return mine.get(layout) ?? mine.set(layout, work(model, layout)).get(layout)!;
  };
}

export const cableNotes = once((model: Model, layout: SheetLayout): CableNotes => {
  const notes: CableNote[] = [];
  const listed: string[] = [];
  const out: CableNotes = { notes, listed };
  const all = layout.wires.flatMap((w) => {
    const text = cableText(model, w.edge);
    return text ? [{ ...w, text }] : [];
  });
  if (!all.length) return out;
  const things = thingsOf(model, layout);
  const free = (b: Rect, edge: string) =>
    b[0] >= 0 &&
    b[1] >= 0 &&
    b[0] + b[2] <= layout.w &&
    b[1] + b[3] <= layout.h &&
    !things.fixed.some((o) => hits(b, o.box)) &&
    !things.wires.some((o) => o.edge !== edge && hits(b, o.box)) &&
    !notes.some((o) => hits(b, o.box));
  for (const w of all) {
    const spot = (): CableNote | null => {
      // near the load, where the wire is alone
      const runs = segments(w.pts).reverse();
      const sizes = [WIDE, 1e4, 56].map((width) => wrapped(w.text, width)).filter((l, i, a) => a.findIndex((o) => o.length === l.length) === i);
      for (const lines of sizes) {
        const [bw, bh] = [widthOf(lines), lines.length * CABLE.line];
        for (const [a, b] of runs) {
          if (a[0] !== b[0]) continue;
          const [top, foot] = [Math.min(a[1], b[1]) + 2, Math.max(a[1], b[1]) - 2 - bh];
          for (let k = 0; k <= foot - top; k += 4)
            for (const right of [true, false]) {
              const y = b[1] >= a[1] ? foot - k : top + k;
              const x = right ? a[0] + 5 : a[0] - 5 - bw;
              const box: Rect = [x, y, bw, bh];
              if (free(box, w.edge)) return { edge: w.edge, lines, x: right ? x : x + bw, y: y + 7.5, anchor: right ? 'start' : 'end', box };
            }
        }
      }
      for (const lines of sizes) {
        const [bw, bh] = [widthOf(lines), lines.length * CABLE.line];
        for (const [a, b] of runs) {
          if (a[1] !== b[1] || Math.abs(a[0] - b[0]) < bw) continue;
          const mid = (a[0] + b[0]) / 2;
          for (const y of [a[1] - 4 - bh, a[1] + 4]) {
            const box: Rect = [mid - bw / 2, y, bw, bh];
            if (free(box, w.edge)) return { edge: w.edge, lines, x: mid, y: y + 7.5, anchor: 'middle', box };
          }
        }
      }
      return null;
    };
    const n = spot();
    if (n) notes.push(n);
    else listed.push(w.edge);
  }
  return out;
});

export interface DoubtSpot {
  kind: 'node' | 'edge';
  id: string;
  x: number;
  y: number;
}
/** Where the question mark of each unchecked reading stands: at a corner of its symbol, or beside its wire. */
export const doubtSpots = once((model: Model, layout: SheetLayout): DoubtSpot[] => {
  const out: DoubtSpot[] = [];
  if (!model.unchecked.length) return out;
  const things = thingsOf(model, layout);
  const notes = cableNotes(model, layout).notes;
  const r = DOUBT_R + 0.5;
  const clear = (x: number, y: number, own: string) => {
    const b: Rect = [x - r, y - r, 2 * r, 2 * r];
    return (
      !things.fixed.some((o) => o.node !== own && hits(b, o.box)) &&
      !things.wires.some((o) => o.edge !== own && hits(b, o.box)) &&
      !notes.some((o) => hits(b, o.box)) &&
      !out.some((o) => hits(b, [o.x - r, o.y - r, 2 * r, 2 * r]))
    );
  };
  const wires = new Map(layout.wires.map((w) => [w.edge, w.pts]));
  for (const u of model.unchecked) {
    const spots: V2[] = [];
    if (u.kind === 'node') {
      const [x, y, w, h] = layout.nodes[u.id]!.box;
      // Away from the label first, where it could be read as a part of the tag, and from the flags of
      // the live sheet at the upper left. The first distance keeps the ring clear of the corner itself.
      for (const d of [4.5, 8, 1])
        spots.push(
          [x - d, y + h + d],
          [x + w + d, y - d],
          [x + w + d, y + h + d],
          [x - d, y - d],
          [x + w + d + 2, y + 5],
          [x - d - 2, y + 5],
          [x - d - 5, y + h / 2],
          [x + w + d + 5, y + h / 2],
        );
    } else {
      const pts = wires.get(u.id)!;
      const runs = segments(pts).sort((p, q) => len(q) - len(p));
      // two symbols that touch share one point and have no wire between them: beside that point then
      if (!runs.length) for (const d of [1.5, 12, 30]) spots.push([pts[0]![0] - r - d, pts[0]![1]], [pts[0]![0] + r + d, pts[0]![1]]);
      // beside the wire: on it, the line would run through the mark
      for (const [a, b] of runs)
        for (const f of [0.5, 0.35, 0.65, 0.2, 0.8])
          for (const d of [-r - 1.5, r + 1.5]) spots.push([a[0] + (b[0] - a[0]) * f + (a[0] === b[0] ? d : 0), a[1] + (b[1] - a[1]) * f + (a[0] === b[0] ? 0 : d)]);
    }
    const [x, y] = spots.find(([a, b]) => clear(a, b, u.id)) ?? spots[0]!;
    out.push({ kind: u.kind, id: u.id, x, y });
  }
  return out;
});
const len = ([a, b]: readonly [V2, V2]) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
