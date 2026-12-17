/** Text sizes on the sheet. The layout has no DOM, so widths come from a table of the drawing font. */
import type { SheetGroup, SheetLayout, SheetNode } from '@openline3d/core';

/** Sheet units: 1 unit is 1 px at 100 percent. */
export const TEXT = { tag: 11, rating: 10, header: 9.5, line: 12 } as const;

/** Advance widths of ASCII 32 to 126 in a condensed drawing face, in hundredths of the font size. */
const ADVANCE = [
  21, 26, 38, 64, 54, 84, 63, 22, 30, 30, 41, 54, 25, 36, 25, 35, 54, 54, 54, 54, 54, 54, 54, 54, 54, 54, 26, 26, 54, 54, 54, 43, 80, 58, 59, 56, 61, 53, 51, 63, 64, 36, 46, 57,
  45, 73, 64, 64, 55, 64, 58, 53, 52, 61, 55, 81, 56, 53, 52, 29, 35, 29, 54, 51, 54, 48, 52, 45, 52, 50, 29, 48, 51, 23, 23, 48, 25, 79, 51, 50, 52, 52, 33, 44, 32, 51, 45, 70,
  46, 45, 42, 31, 29, 31, 54,
];
/** Room for the bold weight and for a fallback face. */
const SPARE = 1.08;

export function textWidth(s: string, size: number): number {
  let w = 0;
  for (const ch of s) w += ADVANCE[ch.codePointAt(0)! - 32] ?? 62;
  return (w * size * SPARE) / 100;
}

export function linesWidth(lines: readonly string[]): number {
  return lines.reduce((m, l, i) => Math.max(m, textWidth(l, i ? TEXT.rating : TEXT.tag)), 0);
}

/** The space a label takes: x, y, w, h. `label.y` is the baseline of its first line. */
export function labelBox(l: SheetNode['label']): [number, number, number, number] {
  const w = linesWidth(l.lines);
  const x = l.anchor === 'start' ? l.x : l.anchor === 'end' ? l.x - w : l.x - w / 2;
  return [x, l.y - 9, w, l.lines.length * TEXT.line];
}

/** First baseline of a block of n lines that is centred on y. */
export const centred = (y: number, n: number) => y - (n * TEXT.line) / 2 + 9.5;

/** Where the text of an enclosure goes: along its top edge, where no wire comes in. */
export function titleSpot(s: SheetLayout, g: SheetGroup, title: string): { x: number; y: number } {
  const [x, y, w] = g.rect;
  const need = textWidth(title, TEXT.header) + 4;
  const taken: [number, number][] = [];
  const add = (a: number, b: number, top: number, bottom: number) => {
    if (top < y + 13 && bottom > y + 1) taken.push([a, b]);
  };
  for (const e of s.wires)
    for (let i = 1; i < e.pts.length; i++) {
      const [p, q] = [e.pts[i - 1]!, e.pts[i]!];
      add(Math.min(p[0], q[0]) - 3, Math.max(p[0], q[0]) + 3, Math.min(p[1], q[1]), Math.max(p[1], q[1]));
    }
  taken.sort((a, b) => a[0] - b[0]);
  let at = x + 6;
  for (const [a, b] of taken) {
    if (b <= at) continue;
    if (a >= at + need) break;
    at = b;
  }
  return { x: at + need <= x + w ? at : x + 6, y: y + 10.5 };
}

/** Points where wires on one terminal part, for the dot a drafter puts there. */
export function junctions(s: SheetLayout): { x: number; y: number; edge: string }[] {
  const at = new Map<string, string[]>();
  for (const n of Object.values(s.nodes)) for (const [e, t] of Object.entries(n.taps)) (at.get(t.join()) ?? at.set(t.join(), []).get(t.join())!).push(e);
  const pts = new Map(s.wires.map((w) => [w.edge, w.pts]));
  const out = new Map<string, { x: number; y: number; edge: string }>();
  for (const list of at.values()) {
    if (list.length < 2) continue;
    const arms = new Map<string, Set<string>>();
    const mark = (x: number, y: number, d: string) => (arms.get(`${x},${y}`) ?? arms.set(`${x},${y}`, new Set()).get(`${x},${y}`)!).add(d);
    const segs = list.flatMap((e) => (pts.get(e) ?? []).slice(1).map((q, i) => [pts.get(e)![i]!, q] as const));
    const corners = segs.flat();
    for (const [a, b] of segs)
      for (const c of corners) {
        const flat = a[1] === b[1];
        const k = flat ? 0 : 1;
        if (c[1 - k] !== a[1 - k]) continue;
        const [lo, hi] = [Math.min(a[k], b[k]), Math.max(a[k], b[k])];
        if (c[k] > lo && c[k] <= hi) mark(c[0], c[1], flat ? 'l' : 'u');
        if (c[k] >= lo && c[k] < hi) mark(c[0], c[1], flat ? 'r' : 'd');
      }
    for (const [k, d] of arms) if (d.size > 2) out.set(k, { x: Number(k.split(',')[0]), y: Number(k.split(',')[1]), edge: list[0]! });
  }
  return [...out.values()];
}

/** Break text at spaces to a width in sheet units. A word that is wider than the line is broken too. */
export function wrap(text: string, width: number, size: number): string[] {
  const out: string[] = [];
  let line = '';
  for (let word of text.trim().split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (textWidth(next, size) <= width) {
      line = next;
      continue;
    }
    if (line) out.push(line);
    while (word.length > 1 && textWidth(word, size) > width) {
      let n = word.length - 1;
      while (n > 1 && textWidth(word.slice(0, n), size) > width) n--;
      out.push(word.slice(0, n));
      word = word.slice(n);
    }
    line = word;
  }
  if (line) out.push(line);
  return out;
}
