/**
 * Marks of the wires. Many offices write `600S` in an oval on a feeder and explain it in a schedule
 * of wire sizes. Such a mark names the wire, and never the breaker that stands beside it.
 */
import { gap, mid, type Box } from '../drawing';
import { asTag, hint, read } from '../grammar';
import type { Wire } from './nets';
import type { Line } from './words';

const FIRST = /^(WIRE|FEEDER|FDR|CABLE|CONDUCTOR)S?$/i;
const SECOND = /^(TAG|ID|MARK|SYMBOL|CODE|NO\.?|NUMBER|CALLOUT|DESIGNATION)$/i;
const CODE = /^\(?[A-Z]{0,2}-?\d{1,4}[A-Z]{0,3}\)?$/i;

const flat = (l: Line) => l.rot < 4 || l.rot > 356;
const same = (a: Line, b: Line) => Math.abs(mid(a.box)[0] - mid(b.box)[0]) < 2.5 * a.h;

/** Every mark in a column under `WIRE TAG`, `FEEDER NO.` and the like, in capitals. */
export function wireMarks(all: readonly Line[]): Set<string> {
  const out = new Set<string>();
  const lines = all.filter(flat);
  for (const l of lines) {
    const w = l.s.trim().split(/\s+/);
    if (w.length > 2 || !FIRST.test(w[0]!)) continue;
    // the heading stands on one line or on two
    const head =
      w.length === 2 ? (SECOND.test(w[1]!) ? l : undefined) : lines.find((q) => SECOND.test(q.s.trim()) && same(l, q) && q.box[1] > l.box[1] && q.box[1] - l.box[3] < 1.5 * l.h);
    if (!head) continue;
    const column = lines.filter((q) => q !== l && q !== head && same(head, q) && q.box[1] > head.box[1]).sort((a, b) => a.box[1] - b.box[1]);
    let foot = head.box[3];
    const found: string[] = [];
    for (const q of column) {
      if (q.box[1] - foot > 4 * head.h || !CODE.test(q.s.trim())) break;
      foot = q.box[3];
      found.push(q.s.trim().toUpperCase());
    }
    if (found.length >= 2) found.forEach((s) => out.add(s));
  }
  return out;
}

/** The lines that mark a wire: a mark from the schedule, or a code written right on a wire that runs on at both sides. */
export function takeCallouts(lines: readonly Line[], all: readonly Line[], wires: readonly Wire[], u: number): Map<Line, number> {
  const marks = wireMarks(all);
  const out = new Map<Line, number>();
  const boxes = wires.map((w): Box => [Math.min(w.a[0], w.b[0]), Math.min(w.a[1], w.b[1]), Math.max(w.a[0], w.b[0]), Math.max(w.a[1], w.b[1])]);
  for (const l of lines) {
    const s = l.s.trim();
    if (!CODE.test(s)) continue;
    const c = mid(l.box);
    const on = boxes.findIndex((b, i) => {
      if (wires[i]!.axis !== 'v') return false;
      return Math.abs(c[0] - b[0]) < 0.35 * u && b[1] < l.box[1] - 0.4 * u && b[3] > l.box[3] + 0.4 * u;
    });
    // `4000S` belongs to a schedule that goes further than its table, and `A2` on a wire may be anything
    if (on >= 0 && (marks.has(s.toUpperCase()) || (/^\d{2,4}[A-Z]{0,3}$/.test(s) && !hint(s) && read(s).share < 0.9))) out.set(l, on);
    else if (marks.has(s.toUpperCase()) && asTag(s).sure > 0.5) {
      const near = boxes.map((b, i) => ({ i, g: gap(b, l.box) })).sort((p, q) => p.g - q.g)[0];
      if (near && near.g < 3 * u) out.set(l, near.i);
    }
  }
  return out;
}
