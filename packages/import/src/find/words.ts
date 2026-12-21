/** Puts the pieces of text on a page together: words to lines, lines to blocks. */
import { Bins, boxOf, gap, grow, join, mid, type Box, type Text } from '../drawing';
import { LIMITS } from '../limits';
import { cable } from '../grammar';
import { decode } from '../read/cad-text';

export interface Line {
  s: string;
  h: number;
  /** 0, 90, 180 or 270, or the odd angle it has */
  rot: number;
  box: Box;
  drawn?: boolean;
  /** the name of a cable: it stands beside equipment and is not the name of it */
  cable?: boolean;
}
export interface Block {
  lines: Line[];
  box: Box;
  h: number;
}

const flat = (r: number) => r < 4 || r > 356 || Math.abs(r - 180) < 4;
const steep = (r: number) => Math.abs(r - 90) < 4 || Math.abs(r - 270) < 4;

/** Position along the reading direction and across it. */
function frame(t: { rot: number; box: Box }): { u0: number; u1: number; v0: number; v1: number } {
  const [x0, y0, x1, y1] = t.box;
  if (steep(t.rot)) return Math.abs(t.rot - 90) < 4 ? { u0: -y1, u1: -y0, v0: x0, v1: x1 } : { u0: y0, u1: y1, v0: -x1, v1: -x0 };
  if (Math.abs(t.rot - 180) < 4) return { u0: -x1, u1: -x0, v0: -y1, v1: -y0 };
  return { u0: x0, u1: x1, v0: y0, v1: y1 };
}

export function toLines(texts: readonly Text[]): Line[] {
  const odd: Line[] = [];
  const items = texts.filter((t) => {
    if (flat(t.rot) || steep(t.rot)) return true;
    odd.push({ s: t.s, h: t.h, rot: t.rot, box: t.box });
    return false;
  });
  const bins = new Bins<number>(24);
  items.forEach((t, i) => bins.add(t.box, i));
  const f = items.map(frame);
  const next = new Array<number>(items.length).fill(-1);
  const prev = new Array<number>(items.length).fill(-1);
  const order = items.map((_, i) => i).sort((a, b) => f[a]!.u0 - f[b]!.u0 || f[a]!.v0 - f[b]!.v0);
  for (const i of order) {
    const t = items[i]!;
    const a = f[i]!;
    let best = -1;
    let bestGap = Infinity;
    for (const j of bins.near(grow(t.box, 1.2 * t.h))) {
      const q = items[j]!;
      if (j === i || prev[j] !== -1 || Math.abs(q.rot - t.rot) > 3) continue;
      const b = f[j]!;
      if (Math.max(q.h, t.h) > 1.35 * Math.min(q.h, t.h)) continue;
      const over = Math.min(a.v1, b.v1) - Math.max(a.v0, b.v0);
      if (over < 0.6 * Math.min(t.h, q.h)) continue;
      const g = b.u0 - a.u1;
      if (b.u0 <= a.u0 || g < -0.4 * t.h || g > 0.95 * t.h) continue;
      if (g < bestGap) {
        bestGap = g;
        best = j;
      }
    }
    if (best >= 0) {
      next[i] = best;
      prev[best] = i;
    }
  }
  const out: Line[] = [];
  items.forEach((t, i) => {
    if (prev[i] !== -1) return;
    let s = t.s;
    let box = t.box;
    let guard = 0;
    for (let a = i, b = next[i]!; b !== -1 && guard++ < 500; a = b, b = next[b]!) {
      s += (f[b]!.u0 - f[a]!.u1 > 0.22 * t.h ? ' ' : '') + items[b]!.s;
      box = join(box, items[b]!.box);
    }
    out.push({ s: (s.includes('%%') ? decode(s) : s).trim().slice(0, 2 * LIMITS.text), h: t.h, rot: t.rot, box, ...(t.drawn ? { drawn: true } : {}) });
  });
  // the same words printed twice for a bold look
  const seen = new Set<string>();
  return [...out, ...odd].filter((l) => {
    const k = `${l.s}|${Math.round(l.box[0] / l.h)}|${Math.round(l.box[1] / l.h)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** `C-PDU-A1`: the cable to PDU-A1. The other name stands on the page too, or the size of the cable stands under this one. */
export function markCables(lines: readonly Line[]): Line[] {
  const plainTag = (t: string) => t.toUpperCase().replace(/[\s_-]/g, '');
  const names = new Set(lines.map((l) => plainTag(l.s)));
  return lines.map((l) => {
    const of = /^(?:C|W|CBL|CABLE)[-_ ]([A-Z][A-Z0-9]*[-_ ]?(?=[A-Z0-9_-]*\d)[A-Z0-9_-]+)$/i.exec(l.s.trim())?.[1];
    if (!of) return l;
    const under = lines.some(
      (m) => m !== l && Math.abs(m.rot - l.rot) < 3 && gap(m.box, l.box) < 1.1 * l.h && Math.abs(frame(m).u0 - frame(l).u0) < l.h && frame(m).v0 > frame(l).v0 && cable(m.s),
    );
    return names.has(plainTag(of)) || under ? { ...l, cable: true } : l;
  });
}

/** Lines that stand under each other and belong together. */
export function toBlocks(lines: readonly Line[], apart?: (a: Line, b: Line) => boolean): Block[] {
  const bins = new Bins<number>(24);
  lines.forEach((l, i) => bins.add(l.box, i));
  const up = lines.map((_, i) => i);
  const root = (i: number): number => (up[i] === i ? i : (up[i] = root(up[i]!)));
  lines.forEach((l, i) => {
    const a = frame(l);
    for (const j of bins.near(grow(l.box, 1.1 * l.h))) {
      if (j <= i) continue;
      const m = lines[j]!;
      if (Math.abs(m.rot - l.rot) > 3 || Math.max(m.h, l.h) > 1.3 * Math.min(m.h, l.h)) continue;
      const b = frame(m);
      const g = Math.max(a.v0, b.v0) - Math.min(a.v1, b.v1);
      if (g < -0.35 * l.h || g > 1.0 * l.h) continue;
      const over = Math.min(a.u1, b.u1) - Math.max(a.u0, b.u0);
      if (over <= 0) continue;
      const d = 0.8 * l.h;
      const aligned = Math.abs(a.u0 - b.u0) < d || Math.abs(a.u1 - b.u1) < d || Math.abs((a.u0 + a.u1 - b.u0 - b.u1) / 2) < d;
      if (!aligned || apart?.(l, m)) continue;
      up[root(j)] = root(i);
    }
  });
  const groups = new Map<number, Line[]>();
  lines.forEach((l, i) => {
    const r = root(i);
    const g = groups.get(r);
    if (g) g.push(l);
    else groups.set(r, [l]);
  });
  return [...groups.values()].map((g) => {
    g.sort((p, q) => frame(p).v0 - frame(q).v0 || frame(p).u0 - frame(q).u0);
    return { lines: g, box: boxOf(g.flatMap((l) => [[l.box[0], l.box[1]] as [number, number], [l.box[2], l.box[3]] as [number, number]])), h: g[0]!.h };
  });
}

/** The letter height most of the drawing uses: the ruler for everything else on the page. */
export function letterHeight(lines: readonly Line[], w: number, h: number): number {
  // a figure in a page of running text has its own, smaller letters
  const short = lines.filter((l) => l.s.length <= 40);
  const hs = (short.length >= 8 ? short : lines).flatMap((l) => (l.s.length > 1 && l.h > 0.5 ? [l.h] : [])).sort((a, b) => a - b);
  const m = hs[Math.floor(hs.length / 2)];
  const size = Math.min(w, h);
  if (hs.length < 4 || !m) return Math.max(2, size / 130);
  return Math.min(Math.max(m, size / 400), size / 40);
}
export const centre = (l: { box: Box }) => mid(l.box);
export { gap };
