/**
 * What stands on the paper beside the drawing: border, legend, notes and title block. Every
 * height is measured from the words, so nothing runs over a line, whatever the document says.
 * The live sheet, the PDF and the DXF draw the same list.
 */
import { SWITCHING, type Model, type SheetLayout, type V2 } from '@openline3d/core';
import { GLYPHS, glyphOf, HALF, type Glyph } from './symbols';
import { CABLE, cableNotes, cableText, DOUBT_R, doubtSpots } from './notes';
import { textWidth, wrap } from './text';

export type Rect = readonly [number, number, number, number];
export type LineTone = 'live' | 'dead' | 'backfeed' | 'unknown';
export type Ink =
  | { t: 'text'; s: string; x: number; y: number; size: number; bold?: boolean; soft?: boolean; note?: boolean; /** stands on the drawing, not beside it */ on?: 'cable' | 'doubt' }
  | { t: 'rule'; pts: V2[]; heavy?: boolean; on?: 'doubt' }
  /** a symbol of the legend, `k` times its size on the sheet */
  | { t: 'glyph'; glyph: Glyph; x: number; y: number; k: number; open: boolean }
  /** a wire in one state, 40 long; the live sheet only */
  | { t: 'tone'; tone: LineTone; x: number; y: number }
  /** a mark of the live sheet, for its legend: OFF NORMAL, or with `doubt` the one of a reading that nobody has checked */
  | { t: 'mark'; x: number; y: number; doubt?: boolean };
/** The mark of a device that is not in its normal position. */
export const OFF_NORMAL = 'OFF NORMAL';

export interface Paper {
  /** the border */
  inner: Rect;
  /** the drawing itself */
  area: Rect;
  strip: Rect;
  /** where the strip stands: on the right, or below a very wide drawing */
  place: 'side' | 'foot';
  ink: Ink[];
}
export interface PaperOptions {
  /** the live sheet explains its colours; paper explains what is normal */
  live: boolean;
  place?: 'side' | 'foot';
  /** least width and height inside the border, to fill a sheet of a fixed size */
  fill?: readonly [number, number];
}

const PAD = 12;
const SIDE = 200;
const COL = 180;
const TITLE = 220;
const NOTES = 240;
const HEAD = 15;
const NOTE = 11;

const NAMES: Readonly<Record<Glyph, string>> = {
  utility: 'Utility service',
  generator: 'Generator',
  transformer: 'Transformer',
  bus: 'Bus',
  breaker: 'Circuit breaker',
  'drawout-breaker': 'Drawout circuit breaker',
  'mv-breaker': 'Medium-voltage circuit breaker, drawout',
  starter: 'Starter: breaker, contactor and overload relay',
  switch: 'Disconnect switch',
  fuse: 'Fuse',
  ats: 'Transfer switch, N normal, E emergency',
  sts: 'Static transfer switch, sources 1 and 2',
  ups: 'UPS with static bypass',
  battery: 'Battery',
  pdu: 'Power distribution unit with transformer',
  panel: 'Panel',
  motor: 'Motor load',
  load: 'Load',
  'dual-load': 'Load with two feeds',
};
const TONE_WORDS: readonly (readonly [LineTone, string])[] = [
  ['live', 'Live'],
  ['dead', 'De-energized in the model'],
  ['backfeed', 'Backfed, from the load side'],
  ['unknown', 'Unknown'],
];
export const LIVE_WORDS = 'Colours show the model. They are not a test for the absence of voltage.';
const DOUBT_WORDS = 'Reading not checked';
/** What an imported drawing says of itself while somebody still has to compare it with the original. */
export const uncheckedWords = (n: number): string => `${n} ${n === 1 ? 'READING' : 'READINGS'} NOT CHECKED`;
const CHECK_WORDS = 'Read from another drawing by software. Compare each item marked ? with the original before use.';
const PRINT_WORDS = 'Devices are drawn in their normal position. N.O.: normally open.';
const MADE_WORDS = 'Made with open-line-3d. Check against the approved drawing before use.';

/** Symbols on this sheet, in a fixed order, and whether one of the kind is normally open. */
export function glyphsOf(model: Model): { glyph: Glyph; open: boolean }[] {
  const seen = new Map<Glyph, boolean>();
  for (const id of model.nodes.keys()) {
    const g = glyphOf(model, id);
    seen.set(g, !!seen.get(g) || model.nodes.get(id)!.node.normal === 'open');
  }
  return GLYPHS.filter((g) => seen.has(g)).map((glyph) => ({ glyph, open: seen.get(glyph)! }));
}
const SWITCHED: ReadonlySet<Glyph> = new Set<Glyph>(['breaker', 'drawout-breaker', 'mv-breaker', 'starter', 'switch', 'fuse']);

interface Row {
  h: number;
  ink: Ink[];
}
const text = (s: string, x: number, y: number, size: number, more: { bold?: boolean; soft?: boolean; note?: boolean } = {}): Ink => ({ t: 'text', s, x, y, size, ...more });
const moved = (i: Ink, dx: number, dy: number): Ink => (i.t === 'rule' ? { ...i, pts: i.pts.map(([x, y]): V2 => [x + dx, y + dy]) } : { ...i, x: i.x + dx, y: i.y + dy });

function legend(model: Model, live: boolean, width: number): Row[] {
  const rows: Row[] = [];
  if (live) {
    for (const [tone, word] of TONE_WORDS) rows.push({ h: 15, ink: [{ t: 'tone', tone, x: 0, y: 6 }, text(word, 50, 9, 9)] });
    if ([...model.nodes.values()].some((n) => SWITCHING.has(n.node.type)))
      rows.push({ h: 17, ink: [{ t: 'mark', x: 0, y: 1 }, ...wrap('Not in its normal position', width - 66, 9).map((l, i) => text(l, 66, 10 + i * 9, 9))] });
    if (model.unchecked.length) rows.push({ h: 17, ink: [{ t: 'mark', doubt: true, x: 20, y: 7 }, text(DOUBT_WORDS, 50, 10, 9)] });
  }
  for (const { glyph, open } of glyphsOf(model)) {
    const two = SWITCHED.has(glyph) && (live || open);
    const [hw, hh] = HALF[glyph];
    const k = Math.min(1, 20 / hw, 15 / hh);
    const words = wrap(two ? `${NAMES[glyph]}, closed and open` : NAMES[glyph], width - 52, 9);
    const h = Math.max(2 * hh * k, words.length * NOTE - 2) + 7;
    const y = h / 2;
    const at = (x: number, o: boolean): Ink => ({ t: 'glyph', glyph, x, y, k, open: o });
    rows.push({ h, ink: [...(two ? [at(9, false), at(32, true)] : [at(20, false)]), ...words.map((l, i) => text(l, 50, y + 3 + (i - (words.length - 1) / 2) * NOTE, 9))] });
  }
  const last = wrap(live ? LIVE_WORDS : PRINT_WORDS, width, 8.5);
  rows.push({ h: last.length * 10 + 4, ink: last.map((l, i) => text(l, 0, 11 + i * 10, 8.5, { soft: true })) });
  return rows;
}
/** Cables that found no free spot beside their wires. */
function cableRows(model: Model, layout: SheetLayout, width: number): Row[] {
  const tag = (id: string) => model.nodes.get(id)!.tag;
  return cableNotes(model, layout).listed.flatMap((id) => {
    const e = model.edges.get(id)!;
    const lines = wrap(`${tag(e.from)} to ${tag(e.to)}: ${cableText(model, id)!.join(', ')}`, width, 9);
    return lines.map((l, k): Row => ({ h: k === lines.length - 1 ? NOTE + 3 : NOTE, ink: [text(l, 0, 8, 9)] }));
  });
}
const noteRows = (model: Model, width: number): Row[] =>
  (model.doc.drawing?.notes ?? []).flatMap((n, i) => {
    const lead = textWidth(`${i + 1}. `, 9) + 1;
    const lines = wrap(n, width - lead, 9);
    return lines.map(
      (l, k): Row => ({ h: k === lines.length - 1 ? NOTE + 3 : NOTE, ink: [...(k ? [] : [text(`${i + 1}.`, 0, 8, 9, { note: true })]), text(l, lead, 8, 9, { note: true })] }),
    );
  });

/** Rows from top to bottom, then in the next column. */
function flow(head: string, rows: Row[], height: number, col: number): { ink: Ink[]; cols: number; h: number } {
  const ink: Ink[] = [text(head, 0, 9, 10, { bold: true })];
  let [c, y, most] = [0, HEAD, HEAD];
  for (const r of rows) {
    if (y + r.h > height && y > HEAD) {
      c++;
      y = HEAD;
    }
    ink.push(...r.ink.map((i) => moved(i, c * col, y)));
    y += r.h;
    most = Math.max(most, y);
  }
  return { ink, cols: c + 1, h: most };
}

/** The notes of the document, then the cables that stand nowhere else. */
function besides(model: Model, layout: SheetLayout, width: number, height: number, col: number): ReturnType<typeof flow> | null {
  const notes = noteRows(model, width);
  const cables = cableRows(model, layout, width);
  if (!cables.length) return notes.length ? flow('NOTES', notes, height, col) : null;
  return notes.length ? flow('NOTES', [...notes, { h: HEAD + 6, ink: [text('CABLES', 0, 15, 10, { bold: true })] }, ...cables], height, col) : flow('CABLES', cables, height, col);
}

/** What paper shows on the drawing beside symbols and wires: cables, and the marks of unchecked readings. */
function onDrawing(model: Model, layout: SheetLayout): Ink[] {
  const ink: Ink[] = [];
  for (const n of cableNotes(model, layout).notes) n.lines.forEach((l, i) => ink.push({ t: 'text', s: l, x: n.box[0], y: n.y + i * CABLE.line, size: CABLE.size, on: 'cable' }));
  for (const d of doubtSpots(model, layout)) {
    const ring = Array.from({ length: 17 }, (_, i): V2 => [d.x + DOUBT_R * Math.cos((i * Math.PI) / 8), d.y + DOUBT_R * Math.sin((i * Math.PI) / 8)]);
    ink.push({ t: 'rule', pts: ring, on: 'doubt' }, { t: 'text', s: '?', x: d.x - textWidth('?', 9) / 2.16, y: d.y + 3.2, size: 9, bold: true, on: 'doubt' });
  }
  return ink;
}

/** Text that is made smaller until it fits, and cut only when it could no longer be read. */
function fitted(s: string, x: number, y: number, size: number, width: number, more: { bold?: boolean } = {}): Ink {
  const k = Math.min(size, (size * width) / Math.max(1e-6, textWidth(s, size)));
  if (k >= 6) return text(s, x, y, k, more);
  let t = s;
  while (t.length > 1 && textWidth(`${t}...`, 6) > width) t = t.slice(0, -1);
  return text(`${t.trimEnd()}...`, x, y, 6, more);
}

const FOOTER = 40;
const MIDDLE = 48;
function titleBlock(model: Model, w: number, live: boolean): { h: number; ink(h: number): Ink[] } {
  const { doc } = model;
  const d = doc.drawing;
  const name = wrap(doc.name, w - 20, 14);
  const made = live ? [] : wrap(MADE_WORDS, w - 20, 7);
  // whoever signs the sheet reads this first
  const open = live ? 0 : model.unchecked.length;
  const check = open ? wrap(CHECK_WORDS, w - 20, 8) : [];
  const notice = open ? 26 + check.length * 10 : 0;
  const upper = notice + 24 + name.length * 16 + made.length * 9;
  return {
    h: upper + MIDDLE + FOOTER,
    ink: (h) => {
      const foot = h - FOOTER;
      const mid = foot - MIDDLE;
      const by = [d?.by, d?.date].filter(Boolean).join(', ');
      return [
        ...(open
          ? [
              fitted(uncheckedWords(open), 10, 17, 11, w - 20, { bold: true }),
              ...check.map((l, i) => text(l, 10, 28 + i * 10, 8)),
              {
                t: 'rule' as const,
                pts: [
                  [0, notice],
                  [w, notice],
                ] as V2[],
              },
            ]
          : []),
        text('PROJECT', 10, notice + 14, 7, { soft: true }),
        ...name.map((l, i) => text(l, 10, notice + 30 + i * 16, 14, { bold: true })),
        ...made.map((l, i) => text(l, 10, mid - 6 - (made.length - 1 - i) * 9, 7, { soft: true })),
        {
          t: 'rule',
          pts: [
            [0, mid],
            [w, mid],
          ],
        },
        text('DRAWING', 10, mid + 12, 7, { soft: true }),
        fitted('ELECTRICAL ONE-LINE DIAGRAM', 10, mid + 27, 11, w - 20, { bold: true }),
        ...(by ? [fitted(by, 10, mid + 40, 9, w - 20)] : []),
        {
          t: 'rule',
          pts: [
            [0, foot],
            [w, foot],
          ],
        },
        {
          t: 'rule',
          pts: [
            [w - 60, foot],
            [w - 60, h],
          ],
        },
        text('SHEET', 10, foot + 12, 7, { soft: true }),
        fitted(d?.number ?? '-', 10, foot + 32, 20, w - 80, { bold: true }),
        text('REV', w - 50, foot + 12, 7, { soft: true }),
        fitted(d?.revision ?? '-', w - 50, foot + 32, 20, 42, { bold: true }),
      ];
    },
  };
}

export function paperOf(model: Model, layout: SheetLayout, opt: PaperOptions): Paper {
  const place = opt.place ?? (layout.w > 2.1 * layout.h ? 'foot' : 'side');
  const [fw, fh] = opt.fill ?? [0, 0];
  const need: V2 = [layout.w + 2 * PAD, layout.h + 2 * PAD];
  const ink: Ink[] = opt.live ? [] : onDrawing(model, layout);
  let inner: [number, number, number, number];
  let strip: Rect;
  if (place === 'side') {
    const w = SIDE - 20;
    const key = flow('LEGEND', legend(model, opt.live, w), Infinity, COL);
    const notes = besides(model, layout, w, Infinity, w);
    const title = titleBlock(model, SIDE, opt.live);
    const stack = 8 + key.h + 8 + (notes ? notes.h + 16 : 0) + title.h;
    const free: V2 = [Math.max(need[0], fw - SIDE), Math.max(need[1], fh, stack)];
    inner = [-PAD - (free[0] - need[0]) / 2, -PAD - (free[1] - need[1]) / 2, free[0] + SIDE, free[1]];
    const [x, y] = [inner[0] + free[0], inner[1]];
    strip = [x, y, SIDE, free[1]];
    ink.push({
      t: 'rule',
      heavy: true,
      pts: [
        [x, y],
        [x, y + free[1]],
      ],
    });
    ink.push(...key.ink.map((i) => moved(i, x + 10, y + 8)));
    if (notes) {
      const ny = y + 16 + key.h;
      ink.push(
        {
          t: 'rule',
          pts: [
            [x, ny],
            [x + SIDE, ny],
          ],
        },
        ...notes.ink.map((i) => moved(i, x + 10, ny + 8)),
      );
    }
    const ty = y + free[1] - title.h;
    ink.push(
      {
        t: 'rule',
        heavy: true,
        pts: [
          [x, ty],
          [x + SIDE, ty],
        ],
      },
      ...title.ink(title.h).map((i) => moved(i, x, ty)),
    );
  } else {
    const w = Math.max(need[0], fw, 640);
    const title = titleBlock(model, TITLE, opt.live);
    const keys = legend(model, opt.live, COL - 14);
    // the lowest strip in which everything finds a column
    let h = Math.max(110, title.h);
    let key = flow('LEGEND', keys, h - 14, COL);
    let notes = besides(model, layout, NOTES - 20, h - 14, NOTES);
    while (20 + key.cols * COL + (notes ? notes.cols * NOTES : 0) + TITLE > w && h < 4000) {
      h += 10;
      key = flow('LEGEND', keys, h - 14, COL);
      notes = besides(model, layout, NOTES - 20, h - 14, NOTES);
    }
    h = Math.max(h, key.h + 14, (notes?.h ?? 0) + 14);
    const free = Math.max(need[1], fh - h);
    inner = [-PAD - (w - need[0]) / 2, -PAD - (free - need[1]) / 2, w, free + h];
    const [x, y] = [inner[0], inner[1] + free];
    strip = [x, y, w, h];
    ink.push({
      t: 'rule',
      heavy: true,
      pts: [
        [x, y],
        [x + w, y],
      ],
    });
    ink.push(...key.ink.map((i) => moved(i, x + 10, y + 8)));
    if (notes) {
      const nx = x + 10 + key.cols * COL;
      ink.push(
        {
          t: 'rule',
          pts: [
            [nx, y],
            [nx, y + h],
          ],
        },
        ...notes.ink.map((i) => moved(i, nx + 10, y + 8)),
      );
    }
    ink.push(
      {
        t: 'rule',
        heavy: true,
        pts: [
          [x + w - TITLE, y],
          [x + w - TITLE, y + h],
        ],
      },
      ...title.ink(h).map((i) => moved(i, x + w - TITLE, y)),
    );
  }
  return { inner, area: [0, 0, layout.w, layout.h], strip, place, ink };
}
