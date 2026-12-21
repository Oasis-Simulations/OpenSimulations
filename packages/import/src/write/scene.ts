/**
 * The sheet as plain strokes and words, in sheet units with y down. PDF and DXF are two ways to
 * write the same scene. Symbols follow IEEE Std 315: breaker 9.4.1, drawout 9.4.7, transformer
 * 6.4.15, fuse 9.1, separable contacts drawn as chevrons.
 */
import { buildModel, type AssemblyKind, type Model, type OneLine, type SheetLayout, type SheetNode } from '@openline3d/core';
import { glyphOf, groupTitle, HALF, junctions, titleSpot, windingsOf, type Glyph, type Ink, type Winding } from '@openline3d/layout';

export type Pt = readonly [number, number];
export type Art =
  | { t: 'line'; pts: Pt[]; w: number; close?: boolean; fill?: 'ink' | 'paper'; dash?: readonly number[] }
  /** angles in degrees, y down, from a0 through increasing angle to a1; a full circle without them */
  | { t: 'arc'; c: Pt; r: number; w: number; a0?: number; a1?: number; fill?: 'ink' | 'paper' }
  | { t: 'text'; at: Pt; s: string; size: number; anchor: 'start' | 'middle' | 'end'; bold?: boolean; /** white, on a solid symbol */ paper?: boolean; note?: boolean };

export interface Scene {
  model: Model;
  groups: { id: string; kind: AssemblyKind; art: Art[] }[];
  wires: { edge: string; pts: Pt[] }[];
  dots: Pt[];
  /** `art` is drawn around 0,0 with the supply on top; `turn` degrees clockwise puts it on the sheet */
  nodes: { id: string; glyph: Glyph; open: boolean; at: Pt; turn: number; art: Art[]; words: Art[]; node: SheetNode }[];
}

/** Line widths in sheet units. */
export const PEN = { wire: 1.3, thin: 0.8, body: 1.2, bar: 5 } as const;
const TURN: Readonly<Record<SheetNode['dir'], number>> = { down: 0, left: 90, up: 180, right: 270 };

const line = (pts: Pt[], w: number = PEN.wire): Art => ({ t: 'line', pts, w });
const box = (x: number, y: number, w: number, h: number, pen: number = PEN.body): Art => ({
  t: 'line',
  pts: [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ],
  w: pen,
  close: true,
});
const ring = (x: number, y: number, r: number, w: number = PEN.body): Art => ({ t: 'arc', c: [x, y], r, w });
const word = (s: string, x: number, y: number, size: number, bold = true): Art => ({ t: 'text', at: [x, y], s, size, anchor: 'middle', bold });
/** Winding turns from x: half circles that bulge towards the core. */
const turns = (x: number, y: number, n: number, down: boolean, r = 4): Art[] =>
  Array.from({ length: n }, (_, i): Art => ({ t: 'arc', c: [x + r + 2 * r * i, y], r, w: PEN.body, a0: down ? 0 : 180, a1: down ? 180 : 360 }));
/** Separable contacts: the tip points away from the device. */
const plug = (y: number, up: boolean): Art[] =>
  [0, 5].map((d) =>
    line(
      up
        ? [
            [-5, y + 5 + d],
            [0, y + d],
            [5, y + 5 + d],
          ]
        : [
            [-5, y - 5 - d],
            [0, y - d],
            [5, y - 5 - d],
          ],
      PEN.body,
    ),
  );

/** Where the blade of an open device stands, in degrees about its hinge at the lower contact. */
const AWAY = 30;
/** The same strokes, turned about a point of the axis. */
const swing = (art: Art[], y: number, deg: number): Art[] => {
  const t = (deg * Math.PI) / 180;
  const on = ([px, py]: Pt): Pt => [px * Math.cos(t) - (py - y) * Math.sin(t), y + px * Math.sin(t) + (py - y) * Math.cos(t)];
  return art.map((a) =>
    a.t === 'line'
      ? { ...a, pts: a.pts.map(on) }
      : a.t === 'arc'
        ? { ...a, c: on(a.c), ...(a.a0 === undefined || a.a1 === undefined ? {} : { a0: a.a0 + deg, a1: a.a1 + deg }) }
        : a,
  );
};

/** Breaker: two terminals and an arc beside them. Open, the arc hangs away from the upper one. */
const breaker = (lead: number, reach: number, open: boolean, at = 0): Art[] => {
  const r = 1.8;
  const s = reach + 1;
  // the arc spans the two terminals and stands off to the right
  const R = 1.25 * s;
  const cx = 2.2 - Math.sqrt(R * R - s * s);
  const a = (Math.atan2(s, 2.2 - cx) * 180) / Math.PI;
  const blade: Art[] = [{ t: 'arc', c: [cx + 1.6, at], r: R, w: PEN.body, a0: -a, a1: a }];
  return [
    line([
      [0, at - lead],
      [0, at - reach - r],
    ]),
    line([
      [0, at + reach + r],
      [0, at + lead],
    ]),
    ring(0, at - reach, r),
    ring(0, at + reach, r),
    ...(open ? swing(blade, at + reach, AWAY) : blade),
  ];
};
const down = (y0: number, y1: number, x = 0): Art =>
  line([
    [x, y0],
    [x, y1],
  ]);
const level = (x0: number, x1: number, y: number, w: number = PEN.wire): Art =>
  line(
    [
      [x0, y],
      [x1, y],
    ],
    w,
  );

export interface Shape {
  /** half size as drawn, across and along the flow of power */
  hw: number;
  hh: number;
  open?: boolean;
  windings?: readonly [Winding | null, Winding | null];
}
const mark = (kind: Winding, y: number): Art[] => [
  ...(kind === 'delta'
    ? [
        {
          t: 'line',
          pts: [
            [-16, y + 3.5],
            [-8, y + 3.5],
            [-12, y - 3.5],
          ],
          w: PEN.thin,
          close: true,
        } as Art,
      ]
    : [
        [0, 4],
        [-4, -3.5],
        [4, -3.5],
      ].map(([dx, dy]) =>
        line(
          [
            [-12, y],
            [-12 + dx!, y + dy!],
          ],
          PEN.thin,
        ),
      )),
  ...(kind === 'wye-g' ? [level(-17, -12, y, PEN.thin), down(y - 2, y + 2, -17), down(y - 1.1, y + 1.1, -18.6)] : []),
];

/** What each symbol looks like. `words` are upright on the sheet whatever the turn. */
export function symbolArt(glyph: Glyph, o: Shape = { hw: HALF[glyph][0], hh: HALF[glyph][1] }): { art: Art[]; words: Art[] } {
  const only = (art: Art[]) => ({ art, words: [] as Art[] });
  const open = !!o.open;
  const boxed = (s: string, size: number, y: number) => ({ art: [box(-o.hw, -o.hh, 2 * o.hw, 2 * o.hh)], words: [word(s, 0, y, size)] });
  switch (glyph) {
    case 'bus':
      return only([level(-o.hw, o.hw, 0, PEN.bar)]);
    case 'breaker':
      return only(breaker(20, 7, open));
    case 'drawout-breaker':
      return only([down(-25, -20), ...plug(-20, true), ...breaker(15, 5.6, open), ...plug(20, false), down(20, 25)]);
    case 'mv-breaker':
      // solid is closed and hollow is open, as on a mimic panel
      return {
        art: [
          down(-25, -20),
          ...plug(-20, true),
          down(-15, -7),
          { ...box(-7, -7, 14, 14), ...(open ? {} : { fill: 'ink' as const }) } as Art,
          down(7, 15),
          ...plug(20, false),
          down(20, 25),
        ],
        words: [{ ...word('52', 0, 2.8, 8), ...(open ? {} : { paper: true }) } as Art],
      };
    case 'starter':
      return only([
        ...breaker(15, 7, open, -20),
        // contactor: two contacts face to face
        down(-5, -3),
        level(-6, 6, -3),
        level(-6, 6, 3),
        down(3, 9),
        // overload relay: the wire bends around a heater
        { t: 'arc', c: [0, 13], r: 4, w: PEN.wire, a0: 90, a1: 270 },
        { t: 'arc', c: [0, 21], r: 4, w: PEN.wire, a0: -90, a1: 90 },
        down(25, 35),
      ]);
    case 'switch':
      return only([
        down(-20, -11.8),
        ring(0, -10, 1.8),
        // closed, the blade lies against the contact
        line(
          open
            ? [
                [1.1, 8.6],
                [8.5, -7.5],
              ]
            : [
                [0.4, 8.2],
                [2.4, -10.6],
              ],
          PEN.body,
        ),
        ring(0, 10, 1.8),
        down(11.8, 20),
      ]);
    case 'fuse': {
      const link: Art[] = [down(-10, 10), box(-4.5, -10, 9, 20)];
      return only(open ? [down(-20, -10), down(10, 20), ...swing(link, 10, 40)] : [down(-20, 20), box(-4.5, -10, 9, 20)]);
    }
    case 'utility':
      return only([ring(0, 0, 15), { t: 'arc', c: [-4, 0], r: 4, w: PEN.body, a0: 180, a1: 360 }, { t: 'arc', c: [4, 0], r: 4, w: PEN.body, a0: 0, a1: 180 }]);
    case 'generator':
      return { art: [ring(0, 0, 15)], words: [word('G', 0, 5, 14)] };
    case 'motor':
      return { art: [ring(0, 0, 15)], words: [word('M', 0, 5, 14)] };
    case 'transformer':
      return only([
        down(-25, -6),
        ...turns(-16, -6, 4, true),
        ...turns(-16, 6, 4, false),
        down(6, 25),
        ...(o.windings?.[0] ? mark(o.windings[0], -17) : []),
        ...(o.windings?.[1] ? mark(o.windings[1], 17) : []),
      ]);
    case 'battery':
      return only([level(-11, 11, -6, 1.6), level(-5, 5, -2, 1.6), level(-11, 11, 2, 1.6), level(-5, 5, 6, 1.6), down(6, 12)]);
    case 'ats':
      return boxed('ATS', 12, 5);
    case 'sts':
      return boxed('STS', 12, 5);
    case 'ups':
      return boxed('UPS', 14, 5);
    case 'pdu':
      return boxed('PDU', 12, 5);
    case 'panel':
      return boxed('PANEL', 9, 3.2);
    case 'dual-load':
      return boxed('LOAD', 9, 3.2);
    case 'load':
      return only([
        down(-12, 0),
        {
          t: 'line',
          pts: [
            [-6, 0],
            [6, 0],
            [0, 12],
          ],
          w: PEN.body,
          close: true,
          fill: 'ink',
        },
      ]);
  }
}

const PORT: Readonly<Record<string, string>> = { normal: 'N', emergency: 'E', s1: 'S1', s2: 'S2', input: 'IN', bypass: 'BYP', dc: 'DC', feedA: 'A', feedB: 'B' };

export function buildScene(doc: OneLine, layout: SheetLayout): Scene {
  const model = buildModel(doc);
  const ports = new Map(doc.edges.map((e) => [e.id, e.port]));
  const nodes: Scene['nodes'] = [];
  for (const n of Object.values(layout.nodes)) {
    const it = model.nodes.get(n.id);
    if (!it) continue;
    const [, , bw, bh] = n.box;
    const flat = n.dir === 'left' || n.dir === 'right';
    const upright = n.symbol === 'bus' || n.symbol === 'panel';
    const long = n.bar ? n.bar.half : bw / 2;
    const size = upright ? { hw: long, hh: n.bar?.dir === 'v' ? bw / 2 : bh / 2 } : flat ? { hw: bh / 2, hh: bw / 2 } : { hw: bw / 2, hh: bh / 2 };
    const glyph = glyphOf(model, n.id);
    // a drawing shows the normal position; what the plant does now is the business of the live sheet
    const open = it.node.normal === 'open';
    const drawn = symbolArt(glyph, { ...size, open, windings: glyph === 'transformer' ? windingsOf(it.node.params) : undefined });
    const words: Art[] = drawn.words.map((a) => (a.t === 'text' ? { ...a, at: [n.x + a.at[0], n.y + a.at[1]] } : a));
    if (['ats', 'sts', 'ups', 'load'].includes(n.symbol))
      for (const [e, t] of Object.entries(n.taps)) {
        const p = PORT[ports.get(e) ?? ''];
        if (!p || model.edges.get(e)?.to !== n.id) continue;
        // just inside the box, where the wire lands
        const [dx, dy] = [t[0] - n.x, t[1] - n.y];
        const side = Math.abs(dx) / (bw / 2) > Math.abs(dy) / (bh / 2);
        const small = n.symbol === 'load';
        words.push({
          t: 'text',
          s: p,
          size: small ? 6 : 7,
          anchor: 'middle',
          at: side ? [t[0] - Math.sign(dx) * (p.length * 2.4 + 3), t[1] + 2.5] : [t[0], t[1] + (dy < 0 ? (small ? 6.5 : 8.5) : -3)],
        });
      }
    const l = n.label;
    l.lines.forEach((s, i) => words.push({ t: 'text', s, at: [l.x, l.y + 12 * i], size: i ? 10 : 11, anchor: l.anchor, bold: i === 0 }));
    nodes.push({ id: n.id, glyph, open, at: [n.x, n.y], turn: upright ? (n.bar?.dir === 'v' ? 90 : 0) : TURN[n.dir], art: drawn.art, words, node: n });
  }
  const groups = layout.groups.map((g) => {
    const [x, y, w, h] = g.rect;
    const title = groupTitle(model, g.id);
    const at = titleSpot(layout, g, title);
    return { id: g.id, kind: g.kind, art: [{ ...box(x, y, w, h, PEN.thin), dash: [7, 4] } as Art, { t: 'text', s: title, at: [at.x, at.y], size: 9.5, anchor: 'start' } as Art] };
  });
  return { model, groups, wires: layout.wires.map((w) => ({ edge: w.edge, pts: w.pts.map((p): Pt => [p[0], p[1]]) })), dots: junctions(layout).map((j): Pt => [j.x, j.y]), nodes };
}

/** Turn a point of a symbol and move it to its place. */
export function place(p: Pt, at: Pt, turn: number): Pt {
  const [x, y] = p;
  const q: Pt = turn === 90 ? [-y, x] : turn === 180 ? [-x, -y] : turn === 270 ? [y, -x] : [x, y];
  return [q[0] + at[0], q[1] + at[1]];
}

/** Border, legend, notes and title block as strokes and words. */
export function paperArt(ink: readonly Ink[], heavy: number, light: number): Art[] {
  return ink.flatMap((i): Art[] => {
    switch (i.t) {
      case 'text':
        return [{ t: 'text', at: [i.x, i.y], s: i.s, size: i.size, anchor: 'start', bold: i.bold, note: i.note }];
      case 'rule':
        return [line(i.pts, i.heavy ? heavy : light)];
      case 'glyph': {
        const [hw, hh] = HALF[i.glyph];
        const { art, words } = symbolArt(i.glyph, { hw, hh, open: i.open });
        const on = ([x, y]: Pt): Pt => [i.x + x * i.k, i.y + y * i.k];
        return [...art, ...words].map((a) =>
          a.t === 'line'
            ? { ...a, pts: a.pts.map(on), w: a.w * i.k }
            : a.t === 'arc'
              ? { ...a, c: on(a.c), r: a.r * i.k, w: a.w * i.k }
              : { ...a, at: on(a.at), size: a.size * i.k },
        );
      }
      // the live sheet explains its colours; paper has none
      case 'tone':
      case 'mark':
        return [];
    }
  });
}

/** A PDF or DXF text can hold Latin letters only; the rest would turn into noise. */
export function latin(s: string): string {
  return s
    .replace(/[‐-―−]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7e\xa0-\xff]/g, '?');
}
