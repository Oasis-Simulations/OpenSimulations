/** A vector PDF of the sheet, written by hand: one page, two standard fonts, no dependency. */
import { type Model, type OneLine, type SheetLayout } from '@openline3d/core';
import { paperOf, textWidth, type Paper } from '@openline3d/layout';
import { lettersWidth as width } from '../letters';
import { buildScene, latin, paperArt, PEN, place, type Art, type Pt } from './scene';

/** ANSI sheet sizes A to E, in points, long side first. */
const SHEETS: readonly (readonly [number, number])[] = [
  [792, 612],
  [1224, 792],
  [1584, 1224],
  [2448, 1584],
  [3168, 2448],
];
const MARGIN = 28;
/** 0.6 points to a sheet unit keeps the rating text at 6 points, the least that prints well. */
const LEAST = 0.6;
const MOST = 1.05;

const n2 = (x: number) => {
  const s = x.toFixed(2).replace(/\.?0+$/, '');
  return s === '-0' ? '0' : s;
};
const quote = (s: string) =>
  `(${[...latin(s)]
    .map((c) => {
      const k = c.charCodeAt(0);
      return c === '(' || c === ')' || c === '\\' ? `\\${c}` : k > 126 ? `\\${k.toString(8).padStart(3, '0')}` : c;
    })
    .join('')})`;

class Ink {
  readonly out: string[] = [];
  private pen = -1;
  private dash = '';
  constructor(
    readonly h: number,
    readonly k: number,
    readonly dx: number,
    readonly dy: number,
  ) {}
  private xy(p: Pt): string {
    return `${n2(this.dx + p[0] * this.k)} ${n2(this.h - (this.dy + p[1] * this.k))}`;
  }
  private use(w: number, dash?: readonly number[]): void {
    const d = dash ? `[${dash.map((x) => n2(x * this.k)).join(' ')}] 0 d` : '[] 0 d';
    if (w !== this.pen) this.out.push(`${n2(w * this.k)} w`);
    if (d !== this.dash) this.out.push(d);
    this.pen = w;
    this.dash = d;
  }
  draw(a: Art, at: Pt = [0, 0], turn = 0): void {
    if (a.t === 'text') return this.text(a.s, place(a.at, at, turn), a.size, a.anchor, !!a.bold, !!a.paper);
    if (a.t === 'line') {
      this.use(a.w, a.dash);
      const pts = a.pts.map((p) => this.xy(place(p, at, turn)));
      this.out.push(
        `${pts[0]} m ${pts
          .slice(1)
          .map((p) => `${p} l`)
          .join(' ')} ${a.fill === 'ink' ? 'b' : a.close ? 's' : 'S'}`,
      );
      return;
    }
    this.use(a.w);
    const [from, to] = [a.a0 ?? 0, a.a1 ?? 360];
    const parts = Math.ceil((to - from) / 90);
    const step = ((to - from) / parts) * (Math.PI / 180);
    const c = (4 / 3) * Math.tan(step / 4) * a.r;
    const on = (t: number): Pt => [a.c[0] + a.r * Math.cos(t), a.c[1] + a.r * Math.sin(t)];
    const cmd: string[] = [];
    let t = (from * Math.PI) / 180;
    cmd.push(`${this.xy(place(on(t), at, turn))} m`);
    for (let i = 0; i < parts; i++, t += step) {
      const [p, q] = [on(t), on(t + step)];
      const p1: Pt = [p[0] - c * Math.sin(t), p[1] + c * Math.cos(t)];
      const q1: Pt = [q[0] + c * Math.sin(t + step), q[1] - c * Math.cos(t + step)];
      cmd.push(`${[p1, q1, q].map((z) => this.xy(place(z, at, turn))).join(' ')} c`);
    }
    this.out.push(`${cmd.join(' ')} ${a.fill === 'ink' ? (a.w ? 'b' : 'f') : a.a0 === undefined ? 's' : 'S'}`);
  }
  text(s: string, p: Pt, size: number, anchor: 'start' | 'middle' | 'end', bold: boolean, paper = false): void {
    const t = latin(s);
    if (!t.trim()) return;
    const full = width(t, size, bold);
    // the layout measured a narrower face, so a long label is set a little tighter
    const fit = Math.min(1, Math.max(0.78, textWidth(t, size) / full));
    const w = full * fit;
    const x = anchor === 'start' ? p[0] : anchor === 'end' ? p[0] - w : p[0] - w / 2;
    const show = `BT /${bold ? 'F2' : 'F1'} ${n2(size * this.k)} Tf ${n2(fit * 100)} Tz 1 0 0 1 ${this.xy([x, p[1]])} Tm ${quote(t)} Tj ET`;
    this.out.push(paper ? `1 g ${show} 0 g` : show);
  }
}

interface Fit {
  size: readonly [number, number];
  k: number;
  paper: Paper;
}
/** The largest scale at which the drawing, its legend and its notes stand inside the border. */
function fit(model: Model, layout: SheetLayout, size: readonly [number, number], place: Paper['place']): Fit {
  const room = [size[0] - 2 * MARGIN, size[1] - 2 * MARGIN] as const;
  const at = (k: number) => paperOf(model, layout, { live: false, place, fill: [room[0] / k, room[1] / k] });
  let [lo, hi] = [0.02, MOST];
  for (let i = 0; i < 14; i++) {
    const k = i ? (lo + hi) / 2 : hi;
    const [, , w, h] = at(k).inner;
    if (w * k <= room[0] + 0.01 && h * k <= room[1] + 0.01) lo = k;
    else hi = k;
    if (lo === hi) break;
  }
  return { size, k: lo, paper: at(lo) };
}

/** One vector page: the sheet with a border and a title block. */
export function exportPdf(doc: OneLine, layout: SheetLayout): Uint8Array {
  const scene = buildScene(doc, layout);
  // ---- the smallest sheet on which the text can still be read
  let best: Fit | undefined;
  for (const [a, b] of SHEETS) {
    const all = (['side', 'foot'] as const).flatMap((p) => [fit(scene.model, layout, [a, b], p), fit(scene.model, layout, [b, a], p)]);
    best = all.reduce((x, y) => (y.k > x.k + 0.005 ? y : x));
    if (best.k >= LEAST) break;
  }
  const {
    size: [W, H],
    k,
    paper,
  } = best!;
  const [px, py, pw, ph] = paper.inner;
  const ink = new Ink(H, k, MARGIN - px * k, MARGIN - py * k);
  ink.out.push('0 G 0 g 1 J 1 j');
  ink.draw({
    t: 'line',
    pts: [
      [px, py],
      [px + pw, py],
      [px + pw, py + ph],
      [px, py + ph],
    ],
    w: 1.4 / k,
    close: true,
  });
  for (const a of paperArt(paper.ink, 1.4 / k, 0.7 / k)) ink.draw(a);
  for (const g of scene.groups) g.art.forEach((a) => ink.draw(a));
  for (const w of scene.wires) if (w.pts.length > 1) ink.draw({ t: 'line', pts: w.pts, w: PEN.wire });
  for (const p of scene.dots) ink.draw({ t: 'arc', c: p, r: 2.4, w: 0, fill: 'ink' });
  for (const n of scene.nodes) n.art.forEach((a) => ink.draw(a, n.at, n.turn));
  for (const n of scene.nodes) n.words.forEach((a) => ink.draw(a));
  const content = ink.out.join('\n');

  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>`,
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Title ${quote(doc.name)} /Creator (open-line-3d) >>`,
  ];
  let file = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const at: number[] = [];
  objects.forEach((o, i) => {
    at.push(file.length);
    file += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const start = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  // every character above is below 256, so one character is one byte
  return Uint8Array.from(file, (c) => c.charCodeAt(0));
}
