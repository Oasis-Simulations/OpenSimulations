/**
 * Labels for a sheet that is seen from far. The ratings are too small to read there, so each tag
 * takes the room they leave: as large as it can be without touching a wire, a symbol or another
 * tag. A tag is a name and stays on one line. What is normally open says so at every scale. Tags of
 * one row keep one size.
 */
import { SWITCHING, type Model, type SheetLayout, type SheetNode } from '@openline3d/core';
import { groupTitle, ownTag } from './symbols';
import { labelBox, TEXT, textWidth, titleSpot } from './text';

type Rect = readonly [number, number, number, number];
export interface FarTag {
  /** a node, or a lineup whose tag is not that of its bus */
  id: string;
  text: string;
  /** normally open: N.O. stands under the tag */
  open: boolean;
  /** largest font size, in sheet units */
  size: number;
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
  /** which part of the text stays at `y` when it is drawn smaller */
  hold: 'top' | 'mid' | 'bottom';
}
export const OPEN_WORD = 'N.O.';
const LEAST = 10;
const MOST = 26;

const rowsOf = (t: FarTag) => (t.open ? 2 : 1);
/** Baseline of a far tag below its `y`, in font sizes. N.O. stands one font size lower. */
export const farBaseline = (t: FarTag): number => (t.hold === 'top' ? 0.8 : t.hold === 'mid' ? 0.35 - (rowsOf(t) - 1) * 0.5 : 0.8 - rowsOf(t));

export function farBox(t: FarTag, size = t.size): Rect {
  const w = Math.max(textWidth(t.text, size), t.open ? textWidth(OPEN_WORD, size) : 0);
  const h = rowsOf(t) * size;
  return [t.anchor === 'start' ? t.x : t.anchor === 'end' ? t.x - w : t.x - w / 2, t.hold === 'top' ? t.y : t.hold === 'mid' ? t.y - h / 2 : t.y - h, w, h];
}
const meet = (a: Rect, b: Rect, d: number) => a[0] < b[0] + b[2] + d && b[0] < a[0] + a[2] + d && a[1] < b[1] + b[3] + d && b[1] < a[1] + a[3] + d;

/** A device in a vertical wire is narrow on its left: only the arc of the contact stands out, on the right. */
const NARROW: ReadonlySet<string> = new Set(['breaker', 'drawout-breaker', 'switch', 'fuse']);
const LEFT = 7;
/** Where the letters begin beside such a device. The arc of an open one reaches 11.5. */
const BESIDE = 14;
export function inkOf(n: SheetNode): Rect {
  const [x, y, w, h] = n.box;
  return NARROW.has(n.symbol) && n.dir === 'down' ? [n.x - LEFT, y, x + w - n.x + LEFT, h] : n.box;
}

/** Symbols, wires and outlines: what no letter may touch. */
function inkRects(layout: SheetLayout): Rect[] {
  const out: Rect[] = Object.values(layout.nodes).map(inkOf);
  const line = (x0: number, y0: number, x1: number, y1: number) => out.push([Math.min(x0, x1) - 1, Math.min(y0, y1) - 1, Math.abs(x1 - x0) + 2, Math.abs(y1 - y0) + 2]);
  for (const w of layout.wires) for (let i = 1; i < w.pts.length; i++) line(...w.pts[i - 1]!, ...w.pts[i]!);
  for (const g of layout.groups) {
    const [x, y, w, h] = g.rect;
    line(x, y, x + w, y);
    line(x, y + h, x + w, y + h);
    line(x, y, x, y + h);
    line(x + w, y, x + w, y + h);
  }
  return out;
}

const holdOf = (n: SheetNode): { hold: FarTag['hold']; at: number } => {
  const [, y, , h] = labelBox(n.label);
  const hold = n.label.anchor !== 'middle' ? 'mid' : y > n.y ? 'top' : 'bottom';
  return { hold, at: hold === 'mid' ? y + h / 2 : hold === 'top' ? y : y + h };
};
const rowOf = (n: SheetNode) => {
  const { hold, at } = holdOf(n);
  return `${hold}${Math.round(at / 8)}${n.symbol}`;
};
const push = <T>(m: Map<string, T[]>, k: string, v: T) => (m.get(k) ?? m.set(k, []).get(k)!).push(v);

/** Enlarge whole rows step by step, all of them in turn. A row stops at the last size that every item in it has room for. */
function growRows<K extends string, T extends Record<K, number>>(rows: Iterable<T[]>, key: K, from: number, most: number, step: number, free: (t: T) => boolean): void {
  const set = (row: T[], v: number) => row.forEach((t) => (t[key] = v as T[K]));
  const open = new Set(rows);
  for (let v = from; v <= most && open.size; v += step)
    for (const row of [...open]) {
      const was = row[0]![key];
      set(row, v);
      if (row.every(free)) continue;
      set(row, was);
      open.delete(row);
    }
}

export function farTags(model: Model, layout: SheetLayout): FarTag[] {
  const things = inkRects(layout);
  const tags: FarTag[] = [];
  const rows = new Map<string, FarTag[]>();
  for (const n of Object.values(layout.nodes)) {
    const l = n.label;
    const { hold, at } = holdOf(n);
    const { node } = model.nodes.get(n.id)!;
    const x = NARROW.has(n.symbol) && n.dir === 'down' && l.anchor === 'start' && l.x > n.x ? Math.min(l.x, n.x + BESIDE) : l.x;
    const t: FarTag = { id: n.id, text: l.lines[0] ?? n.id, open: SWITCHING.has(node.type) && node.normal === 'open', size: LEAST, x, y: at, anchor: l.anchor, hold };
    tags.push(t);
    push(rows, rowOf(n), t);
  }
  for (const g of layout.groups) {
    const own = ownTag(model, g.id);
    if (!own) continue;
    const spot = titleSpot(layout, g, groupTitle(model, g.id));
    const t: FarTag = { id: g.id, text: own, open: false, size: LEAST, x: spot.x, y: g.rect[1] + 2, anchor: 'start', hold: 'top' };
    tags.push(t);
    push(rows, `lineup${g.id}`, t);
  }
  // only what a tag can reach at its largest
  const near = new Map(
    tags.map((t) => {
      const most = farBox(t, MOST);
      return [t, { things: things.filter((b) => meet(most, b, 3)), tags: tags.filter((o) => o !== t && meet(most, farBox(o, MOST), 3)) }] as const;
    }),
  );
  const free = (t: FarTag) => {
    const b = farBox(t);
    // the first view ends at the border, 12 units outside the drawing
    if (b[0] < -8 || b[1] < -8 || b[0] + b[2] > layout.w + 8 || b[1] + b[3] > layout.h + 8) return false;
    return !near.get(t)!.things.some((o) => meet(b, o, 0)) && !near.get(t)!.tags.some((o) => meet(b, farBox(o), 2));
  };
  growRows(rows.values(), 'size', LEAST + 0.5, MOST, 0.5, free);
  return tags;
}

/** What is printed below this many pixels is not read. */
const LEGIBLE = 5.7;
/** Tags are drawn no larger than this on the screen. */
export const FAR_PX = 11;
/** Below this scale the plain labels are too small, and the sheet shows the far ones. */
export const READ = 0.68;
/** All labels stay near one size, so that none of them looks more important than a bus. */
const GROW = 1.35;
/** Beside enlarged ratings the tag of a lineup steps back, so that its bus can say its own. The style sheet has the same number. */
export const LINEUP = 13;

export interface FarLabels {
  /** from which scale on the ratings of which items are shown; empty when only the plain labels have room for them */
  levels: { from: number; ids: ReadonlySet<string> }[];
  /** how much larger the whole label of an item is drawn then, about its `at` */
  scale: Map<string, { by: number; at: readonly [number, number] }>;
}

/**
 * Between far and near: the whole label, larger than on paper, wherever nothing is in the way. The
 * sheet changes over as soon as most labels can be read; the others follow in two steps.
 */
export function farLabels(layout: SheetLayout, tags: readonly FarTag[]): FarLabels {
  const things = inkRects(layout);
  const far = new Map(tags.map((t) => [t.id, t]));
  const lineups = tags.filter((t) => !layout.nodes[t.id]);
  type Text = { n: SheetNode; at: readonly [number, number]; by: number };
  const box = ({ n, at, by }: Text): Rect => {
    const [x, y, w, h] = labelBox(n.label);
    return [at[0] + (x - at[0]) * by, at[1] + (y - at[1]) * by, w * by, h * by];
  };
  const all: Text[] = Object.values(layout.nodes).map((n) => ({ n, at: [far.get(n.id)!.x, holdOf(n).at], by: 1 }));
  // the plain label may stand a little further from its symbol than the far one
  for (const t of all) if (t.n.label.anchor === 'start') t.at = [t.n.label.x, t.at[1]];
  const rows = new Map<string, Text[]>();
  for (const t of all) push(rows, rowOf(t.n), t);
  const reach = (t: Text) => box({ ...t, by: GROW });
  const near = new Map(
    all.map(
      (t) =>
        [
          t,
          {
            things: [...things, ...lineups.map((l) => farBox(l, Math.min(l.size, LINEUP)))].filter((b) => meet(reach(t), b, 1)),
            texts: all.filter((o) => o !== t && meet(reach(t), reach(o), 2)),
          },
        ] as const,
    ),
  );
  const free = (t: Text) => {
    const b = box(t);
    if (b[0] < -8 || b[0] + b[2] > layout.w + 8 || b[1] < -8 || b[1] + b[3] > layout.h + 8) return false;
    return !near.get(t)!.things.some((o) => meet(b, o, 0)) && !near.get(t)!.texts.some((o) => meet(b, box(o), 1.5));
  };
  growRows(rows.values(), 'by', 1.05, GROW, 0.05, free);
  const rated = all.filter((t) => t.n.label.lines.length > 1);
  const levels: FarLabels['levels'] = [];
  // the scale at which most ratings can be read, then two more on the way to the plain labels
  for (let k = 0.4; k < READ && !levels.length && rated.length; k += 0.02) {
    const ids = shownAt(k);
    if (ids.size >= 0.75 * rated.length) levels.push({ from: k, ids });
  }
  const seen = levels[0]?.ids;
  if (seen) {
    const later = rated.map((t) => (seen.has(t.n.id) ? 0 : Math.ceil((100 * LEGIBLE) / (t.by * TEXT.rating)) / 100)).filter((k) => k > levels[0]!.from && k < READ);
    later.sort((a, b) => a - b);
    for (const from of new Set([later[later.length >> 1], later[later.length - 1]])) {
      const ids = from === undefined ? seen : shownAt(from);
      if (from !== undefined && ids.size > levels[levels.length - 1]!.ids.size) levels.push({ from, ids });
    }
  }
  return { levels, scale: new Map(all.map((t) => [t.n.id, { by: t.by, at: t.at }])) };

  /** Whole labels that can be read at this scale, clear of the tags that the others keep. */
  function shownAt(k: number): Set<string> {
    const shown = new Set(rated.filter((t) => t.by * TEXT.rating * k >= LEGIBLE));
    const tag = (t: Text) => farBox(far.get(t.n.id)!, Math.min(FAR_PX / k, far.get(t.n.id)!.size));
    const kept = [...shown];
    const boxes = new Map(kept.map((t) => [t, box(t)]));
    // one that gives way shows its tag, and that can be in the way of another
    for (let rest = all.filter((t) => !shown.has(t)); rest.length; ) {
      const tags = rest.map(tag);
      rest = kept.filter((t) => shown.has(t) && tags.some((b) => meet(b, boxes.get(t)!, 0)));
      for (const t of rest) shown.delete(t);
    }
    return new Set([...shown].map((t) => t.n.id));
  }
}
