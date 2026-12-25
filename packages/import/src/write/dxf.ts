/**
 * The sheet as an R12 ASCII DXF, the version that every CAD program opens. Each device is a
 * block with attributes, so that a schedule can be taken from the drawing again.
 */
import { type OneLine, type OneLineNode, type SheetLayout } from '@openline3d/core';
import { HALF, paperOf, type Glyph } from '@openline3d/layout';
import { buildScene, latin, paperArt, PEN, symbolArt, type Art, type Pt } from './scene';

type Row = [number, string | number];
const LAYERS: readonly [string, number, string][] = [
  ['E-ONE-WIRE', 7, 'CONTINUOUS'],
  ['E-ONE-BUS', 5, 'CONTINUOUS'],
  ['E-ONE-DEVC', 7, 'CONTINUOUS'],
  ['E-ONE-TEXT', 3, 'CONTINUOUS'],
  ['E-ONE-GEAR', 8, 'DASHED'],
  ['E-ONE-TTLB', 7, 'CONTINUOUS'],
  ['E-ONE-NOTE', 3, 'CONTINUOUS'],
];
/** symbols whose size changes: the block is drawn 2 by 2 and scaled */
const SCALED: ReadonlySet<Glyph> = new Set<Glyph>(['bus', 'panel', 'ats', 'sts', 'ups', 'pdu', 'dual-load']);
const num = (x: number) => {
  const s = x.toFixed(4).replace(/0+$/, '');
  return s.endsWith('.') ? `${s}0` : s === '-0.0' ? '0.0' : s;
};
/** One line, and no caret or percent codes that CAD would read as a command. */
const clean = (s: string) =>
  latin(s)
    .replace(/[\r\n^]/g, ' ')
    .replace(/%%/g, '%')
    .slice(0, 250);

class Out {
  readonly rows: string[] = [];
  put(...rows: Row[]): void {
    for (const [c, v] of rows) this.rows.push(String(c).padStart(3), typeof v === 'number' ? (c >= 60 && c < 80 ? String(Math.round(v)) : num(v)) : v);
  }
}
const xy = (p: Pt, n = 0): Row[] => [
  [10 + n, p[0]],
  [20 + n, p[1]],
  [30 + n, 0],
];

/** Draw art into a block or on the sheet. `to` maps sheet points, y down, to drawing points, y up. */
function draw(o: Out, a: Art, layer: string, to: (p: Pt) => Pt): void {
  if (a.t === 'text') return text(o, a.s, to(a.at), a.size, a.anchor, layer);
  if (a.t === 'arc') {
    if (a.a0 === undefined || a.a1 === undefined) o.put([0, 'CIRCLE'], [8, layer], ...xy(to(a.c)), [40, a.r]);
    // y turns over, so the arc runs the other way round
    else o.put([0, 'ARC'], [8, layer], ...xy(to(a.c)), [40, a.r], [50, (720 - a.a1) % 360], [51, (720 - a.a0) % 360]);
    return;
  }
  const pts = a.pts.map(to);
  if (a.fill === 'ink' && pts.length === 3) o.put([0, 'SOLID'], [8, layer], ...xy(pts[0]!), ...xy(pts[1]!, 1), ...xy(pts[2]!, 2), ...xy(pts[2]!, 3));
  // grey, so that the number on it can be read on a black screen and on white paper
  if (a.fill === 'ink' && pts.length === 4) o.put([0, 'SOLID'], [8, layer], [62, 9], ...xy(pts[0]!), ...xy(pts[1]!, 1), ...xy(pts[3]!, 2), ...xy(pts[2]!, 3));
  if (pts.length === 2 && !a.dash) {
    o.put([0, 'LINE'], [8, layer], ...xy(pts[0]!), ...xy(pts[1]!, 1));
    return;
  }
  o.put([0, 'POLYLINE'], [8, layer], ...(a.dash ? ([[6, 'DASHED']] as Row[]) : []), [66, 1], ...xy([0, 0]), [70, a.close ? 1 : 0]);
  for (const p of pts) o.put([0, 'VERTEX'], [8, layer], ...xy(p));
  o.put([0, 'SEQEND'], [8, layer]);
}
function text(o: Out, s: string, p: Pt, size: number, anchor: 'start' | 'middle' | 'end', layer: string): void {
  const j = anchor === 'start' ? 0 : anchor === 'middle' ? 1 : 2;
  // the letter height of CAD is that of a capital, about 0.72 of the type size
  o.put([0, 'TEXT'], [8, layer], ...xy(p), [40, size * 0.72], [1, clean(s)], [41, 0.85], [7, 'STANDARD'], [72, j], ...(j ? xy(p, 1) : []));
}

const blockName = (s: string) => `OL3D_${s.toUpperCase().replace(/-/g, '_')}`;

/** What goes into the attributes of a device. Values keep their unit, so that a person can read them. */
function values(n: OneLineNode, lineup: string): [string, string][] {
  const r = n.rating ?? {};
  const all: [string, string | undefined][] = [
    ['TYPE', n.type],
    ['NAME', n.name],
    ['LOAD', n.load],
    ['V', r.v ? `${r.v} V` : undefined],
    ['VSEC', r.vSecondary ? `${r.vSecondary} V` : undefined],
    ['A', r.a ? `${r.a} A` : undefined],
    ['FRAME', r.frameA ? `${r.frameA} AF` : undefined],
    ['KVA', r.kva ? `${r.kva} KVA` : undefined],
    ['KW', r.kw ? `${r.kw} KW` : undefined],
    ['PF', r.pf ? String(r.pf) : undefined],
    ['HZ', r.hz ? `${r.hz} HZ` : undefined],
    ['PHASES', r.phases ? `${r.phases}PH` : undefined],
    ['WIRES', r.wires ? `${r.wires}W` : undefined],
    ['KA', r.ka ? `${r.ka} KA` : undefined],
    ['POLES', r.poles ? `${r.poles}P` : undefined],
    ['ZPCT', r.zPct ? `${r.zPct}%Z` : undefined],
    ['NORMAL', n.normal === 'open' ? 'N.O.' : n.normal === 'closed' ? 'N.C.' : undefined],
    ['STARTER', n.params?.starter === true ? 'YES' : undefined],
    ['ROLE', n.role],
    ['LINEUP', lineup || undefined],
    ['ROOM', n.room],
  ];
  return all.filter((x): x is [string, string] => !!x[1]);
}

/** R12 ASCII, with a block and attributes for each device. */
export function exportDxf(doc: OneLine, layout: SheetLayout): string {
  const scene = buildScene(doc, layout);
  const paper = paperOf(scene.model, layout, { live: false });
  const [px, py, W, H] = paper.inner;
  const up = (p: Pt): Pt => [p[0] - px, H - (p[1] - py)];
  const local = (p: Pt): Pt => [p[0], -p[1]];

  // ---- which blocks are needed, each drawn once; an open device is a block of its own
  const kindOf = (n: (typeof scene.nodes)[number]): string => blockName(n.glyph) + (n.open ? '_OPEN' : '');
  const kinds = new Map(scene.nodes.map((n) => [kindOf(n), n]));

  const o = new Out();
  o.put(
    [0, 'SECTION'],
    [2, 'HEADER'],
    [9, '$ACADVER'],
    [1, 'AC1009'],
    [9, '$INSBASE'],
    ...xy([0, 0]),
    [9, '$EXTMIN'],
    ...xy([0, 0]),
    [9, '$EXTMAX'],
    ...xy([W, H]),
    [9, '$LTSCALE'],
    [40, 1],
    [0, 'ENDSEC'],
  );
  o.put([0, 'SECTION'], [2, 'TABLES']);
  o.put([0, 'TABLE'], [2, 'LTYPE'], [70, 2]);
  o.put([0, 'LTYPE'], [2, 'CONTINUOUS'], [70, 0], [3, 'Solid line'], [72, 65], [73, 0], [40, 0]);
  o.put([0, 'LTYPE'], [2, 'DASHED'], [70, 0], [3, 'Dashed'], [72, 65], [73, 2], [40, 11], [49, 7], [49, -4]);
  o.put([0, 'ENDTAB'], [0, 'TABLE'], [2, 'LAYER'], [70, LAYERS.length + 1]);
  o.put([0, 'LAYER'], [2, '0'], [70, 0], [62, 7], [6, 'CONTINUOUS']);
  for (const [name, color, type] of LAYERS) o.put([0, 'LAYER'], [2, name], [70, 0], [62, color], [6, type]);
  o.put([0, 'ENDTAB'], [0, 'TABLE'], [2, 'STYLE'], [70, 1]);
  o.put([0, 'STYLE'], [2, 'STANDARD'], [70, 0], [40, 0], [41, 1], [50, 0], [71, 0], [42, 7], [3, 'txt'], [4, '']);
  o.put([0, 'ENDTAB'], [0, 'ENDSEC']);

  o.put([0, 'SECTION'], [2, 'BLOCKS']);
  for (const [name, { glyph: k, open }] of [...kinds].sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
    o.put([0, 'BLOCK'], [8, '0'], [2, name], [70, 2], ...xy([0, 0]), [3, name], [1, '']);
    if (k === 'bus') {
      const h = PEN.bar / 2;
      o.put([0, 'SOLID'], [8, '0'], ...xy([-1, -h]), ...xy([1, -h], 1), ...xy([-1, h], 2), ...xy([1, h], 3));
    } else if (SCALED.has(k))
      draw(
        o,
        {
          t: 'line',
          pts: [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
          ],
          w: 1,
          close: true,
        },
        '0',
        local,
      );
    else {
      symbolArt(k, { hw: HALF[k][0], hh: HALF[k][1], open }).art.forEach((a) => draw(o, a, '0', local));
    }
    o.put([0, 'ATTDEF'], [8, '0'], ...xy([0, 0]), [40, 7], [1, ''], [3, 'Equipment tag'], [2, 'TAG'], [70, 0]);
    o.put([0, 'ATTDEF'], [8, '0'], ...xy([0, 0]), [40, 7], [1, ''], [3, 'Kind of equipment'], [2, 'TYPE'], [70, 1]);
    o.put([0, 'ENDBLK'], [8, '0']);
  }
  o.put([0, 'ENDSEC']);

  o.put([0, 'SECTION'], [2, 'ENTITIES']);
  // ---- border, legend, notes and title block
  draw(
    o,
    {
      t: 'line',
      pts: [
        [0, 0],
        [W, 0],
        [W, H],
        [0, H],
      ],
      w: 1,
      close: true,
    },
    'E-ONE-TTLB',
    (p) => p,
  );
  for (const a of paperArt(paper.ink, 1, 1)) draw(o, a, a.t === 'text' && a.note ? 'E-ONE-NOTE' : 'E-ONE-TTLB', up);

  for (const g of scene.groups) g.art.forEach((a) => draw(o, a, a.t === 'text' ? 'E-ONE-TEXT' : 'E-ONE-GEAR', up));
  for (const w of scene.wires) if (w.pts.length > 1) draw(o, { t: 'line', pts: w.pts, w: PEN.wire }, 'E-ONE-WIRE', up);
  // R12 has no filled circle: a closed polyline of two wide half circles is the usual dot
  for (const p of scene.dots) {
    const [cx, cy] = up(p);
    o.put([0, 'POLYLINE'], [8, 'E-ONE-WIRE'], [66, 1], ...xy([0, 0]), [70, 1], [40, 2.4], [41, 2.4]);
    for (const s of [-1.2, 1.2]) o.put([0, 'VERTEX'], [8, 'E-ONE-WIRE'], ...xy([cx + s, cy]), [40, 2.4], [41, 2.4], [42, 1]);
    o.put([0, 'SEQEND'], [8, 'E-ONE-WIRE']);
  }

  for (const n of scene.nodes) {
    const info = scene.model.nodes.get(n.id)!;
    const k = n.glyph;
    const [bw, bh] = [n.node.box[2] / 2, n.node.box[3] / 2];
    const turned = n.turn === 90 || n.turn === 270;
    const [sx, sy] = k === 'bus' ? [n.node.bar?.half ?? bw, 1] : SCALED.has(k) ? (turned ? [bh, bw] : [bw, bh]) : [1, 1];
    const layer = k === 'bus' ? 'E-ONE-BUS' : 'E-ONE-DEVC';
    const at = up(n.at);
    o.put([0, 'INSERT'], [8, layer], [66, 1], [2, kindOf(n)], ...xy(at), [41, sx], [42, sy], [43, 1], [50, (360 - n.turn) % 360]);
    const attr = (name: string, value: string, p: Pt, size: number, shown: boolean, anchor: 'start' | 'middle' | 'end' = 'start') => {
      const j = anchor === 'start' ? 0 : anchor === 'middle' ? 1 : 2;
      o.put(
        [0, 'ATTRIB'],
        [8, 'E-ONE-TEXT'],
        ...xy(p),
        [40, size * 0.72],
        [1, clean(value)],
        [2, name],
        [70, shown ? 0 : 1],
        [41, 0.85],
        [7, 'STANDARD'],
        [72, j],
        ...(j ? xy(p, 1) : []),
      );
    };
    const l = n.node.label;
    const label = n.words.filter(
      (w): w is Extract<Art, { t: 'text' }> => w.t === 'text' && w.at[0] === l.x && w.at[1] >= l.y - 0.01 && (w.at[1] - l.y) % 12 < 0.01 && w.anchor === l.anchor,
    );
    attr('TAG', info.tag, up([l.x, l.y]), 11, label.length > 0, l.anchor);
    label.slice(1).forEach((w, i) => attr(`LINE${i + 2}`, w.s, up(w.at), 10, true, l.anchor));
    const home = info.node.in ? (scene.model.assemblies.get(info.node.in)?.tag ?? '') : '';
    for (const [name, value] of values(info.node, home)) attr(name, value, at, 5, false);
    o.put([0, 'SEQEND'], [8, layer]);
    for (const w of n.words) if (!label.includes(w as never)) draw(o, w, 'E-ONE-TEXT', up);
  }
  o.put([0, 'ENDSEC'], [0, 'EOF']);
  return `${o.rows.join('\r\n')}\r\n`;
}
