/** Gives the words on a page to the symbols they stand next to. */
import { Bins, gap, grow, mid, type Box } from '../drawing';
import { asTag, cable, hint, isProse, longBusLabel, read, type Reading } from '../grammar';
import type { Sym } from './shapes';
import type { Wire } from './nets';
import { toBlocks, type Block, type Line } from './words';

export interface Holder {
  sym: Sym;
  text: Line[];
  gone?: boolean;
  made?: boolean;
}

interface Bit {
  block: Block;
  tag: number;
  kva: boolean;
  amps: boolean;
  type: string | null;
  /** the name of a meter or a current transformer */
  meter: boolean;
}

const METER_TAG = /^(CT|PT|VT|AM|VM|V|A|KWH|PM|PQM?|DMM|DPM|BM|SPD|TVSS|K)[- ]?\d+[A-Z]?(,[A-Z])*$|^\d{2,4}[/:]5A?$/i;

/** Share out the lines. Returns the lines that found no place. */
export function giveLabels(holders: readonly Holder[], lines: readonly Line[], wires: readonly Wire[], u: number): { cables: Map<number, string[]>; rest: Line[] } {
  const inside = new Set(holders.flatMap((h) => h.sym.words));
  const held = new Set(holders.flatMap((h) => h.text));
  const cables = new Map<number, string[]>();
  const rest: Line[] = [];
  const wireBins = new Bins<number>(8 * u);
  wires.forEach((w, i) => wireBins.add([Math.min(w.a[0], w.b[0]), Math.min(w.a[1], w.b[1]), Math.max(w.a[0], w.b[0]), Math.max(w.a[1], w.b[1])], i));

  const loose: Line[] = [];
  for (const l of lines) {
    if (inside.has(l) || held.has(l) || l.s.length < 1) continue;
    if (cable(l.s)) {
      const near = wireBins
        .near(grow(l.box, 5 * u))
        .map((i) => ({
          i,
          g:
            gap(l.box, [
              Math.min(wires[i]!.a[0], wires[i]!.b[0]),
              Math.min(wires[i]!.a[1], wires[i]!.b[1]),
              Math.max(wires[i]!.a[0], wires[i]!.b[0]),
              Math.max(wires[i]!.a[1], wires[i]!.b[1]),
            ]) + (wires[i]!.axis === 'h' ? 0.5 * u : 0),
        }))
        .sort((a, b) => a.g - b.g)[0];
      if (near) {
        const q = cables.get(near.i);
        if (q) q.push(l.s);
        else cables.set(near.i, [l.s]);
        continue;
      }
    }
    loose.push(l);
  }
  const strong = (l: Line) => asTag(l.s).sure >= 0.8 || !!longBusLabel(l.s);
  // two tags under each other are two labels, and a tag starts a new label after ratings
  const blocks = toBlocks(loose).flatMap((b) => splitAtTags(b, strong));
  const bits: Bit[] = [];
  for (const b of blocks) {
    const text = b.lines.map((l) => l.s).join(' ');
    if (b.lines.some((l) => isProse(l.s)) || b.lines.length > 9) {
      rest.push(...b.lines);
      continue;
    }
    const r = b.lines.map((l) => read(l.s));
    const h = b.lines.map((l) => hint(l.s)).find((x) => x && x.sure >= 0.7) ?? null;
    const long = b.lines.some((l) => longBusLabel(l.s));
    bits.push({
      block: b,
      tag: Math.max(heads(b, r) ? 0.7 : 0, long ? 0.9 : 0, ...b.lines.map((l) => asTag(l.s).sure)),
      kva: r.some((x) => x.rating.kva !== undefined || x.rating.zPct !== undefined || x.rating.vSecondary !== undefined),
      amps: r.some((x) => x.rating.a !== undefined),
      meter: b.lines.some((l) => METER_TAG.test(l.s)),
      type: long ? 'bus' : h && !/^(bus|breaker)$/.test(h.type) ? h.type : text && h ? h.type : null,
    });
  }

  const bins = new Bins<number>(10 * u);
  holders.forEach((h, i) => {
    if (!h.gone) bins.add(h.sym.box, i);
  });
  const reach = 6.5 * u;
  const cost = (b: Bit, i: number): number => {
    const s = holders[i]!.sym;
    // a CAD block with a tag of its own needs no words from around it
    if (s.placed?.attrs.TAG) return Infinity;
    const box = b.block.box;
    let g = nearest(b.block, s.box) / u;
    if (s.bar) {
      // a bus label stands over the bar or at its end, close to it
      const off = s.axis === 'h' ? Math.max(0, s.box[1] - box[3], box[1] - s.box[3]) : Math.max(0, s.box[0] - box[2], box[0] - s.box[2]);
      if (off > 3.2 * u) return Infinity;
      g += b.amps || b.type === 'bus' || b.tag > 0.55 ? 0.8 : 1.6;
      const atEnd = s.axis === 'h' ? mid(box)[0] < s.box[0] + 4 * u || mid(box)[0] > s.box[2] - 4 * u : true;
      if (atEnd) g -= 0.5;
    }
    const k = s.kind;
    if (holders[i]!.made) g += 4;
    if (b.meter) return k === 'aux' ? g - 1 : k === 'end' ? g : g + 3;
    if (k === 'aux') return b.tag > 0.55 || b.kva || b.amps ? g + 2.2 : g;
    if (b.type && b.type !== 'bus') g += b.type === k ? -1.5 : b.type === 'breaker' || k === 'box' || k === 'end' ? 0.3 : 1.6;
    if (b.type === 'bus') g += s.bar || k === 'panel' ? -1 : 1.5;
    if (b.kva && !['transformer', 'generator', 'ups', 'pdu', 'load', 'box', 'end', 'utility'].includes(k)) g += 3;
    if (b.amps && !b.kva && k === 'transformer') g += 2.5;
    // text beside a symbol reads as its label more than text above or under it
    const [cx, cy] = mid(box),
      [sx, sy] = mid(s.box);
    if (s.axis === 'v' && !s.bar && Math.abs(cy - sy) < (s.box[3] - s.box[1]) / 2 + 0.6 * u && Math.abs(cx - sx) > 0.3 * u) g -= 0.8;
    if (s.axis === 'h' && !s.bar && Math.abs(cx - sx) < (s.box[2] - s.box[0]) / 2 + 0.6 * u) g -= 0.8;
    return g;
  };
  const options = bits.map((b) =>
    bins
      .near(grow(b.block.box, reach))
      .map((i) => ({ i, c: cost(b, i) }))
      .filter((o) => o.c < 7)
      .sort((p, q) => p.c - q.c),
  );

  // the side on which this drawing puts its tags, by kind of symbol
  const sides = new Map<string, [number, number, number]>();
  const place = (b: Bit, i: number) => {
    const [cx, cy] = mid(b.block.box),
      [sx, sy] = mid(holders[i]!.sym.box);
    return [Math.sign(Math.round((cx - sx) / u / 0.8)), Math.sign(Math.round((cy - sy) / u / 0.8))] as const;
  };
  bits.forEach((b, n) => {
    const [o, p] = options[n]!;
    if (!o || b.tag < 0.55 || o.c > 3 || (p && p.c - o.c < 1)) return;
    const k = holders[o.i]!.sym.kind;
    const [px, py] = place(b, o.i);
    const q = sides.get(k) ?? [0, 0, 0];
    sides.set(k, [q[0] + px, q[1] + py, q[2] + 1]);
  });
  bits.forEach((b, n) => {
    for (const o of options[n]!) {
      const q = sides.get(holders[o.i]!.sym.kind);
      if (!q || q[2] < 3) continue;
      const [px, py] = place(b, o.i);
      if (Math.abs(q[0]) > 0.6 * q[2] && px === -Math.sign(q[0])) o.c += 1.3;
      if (Math.abs(q[1]) > 0.6 * q[2] && py === -Math.sign(q[1])) o.c += 1.3;
    }
    options[n]!.sort((p, q) => p.c - q.c);
  });

  // tags first, one for each symbol, the closest pairs first
  const tagged = new Set<number>();
  holders.forEach((h, i) => {
    if (h.sym.placed?.attrs.TAG || [...h.sym.words, ...h.text].some((l) => asTag(l.s).sure > 0.8)) tagged.add(i);
  });
  const done = new Set<number>();
  const pairs = bits.flatMap((b, n) => (b.tag > 0.55 ? options[n]!.slice(0, 4).map((o) => ({ n, ...o })) : [])).sort((p, q) => p.c - q.c);
  for (const p of pairs) {
    if (done.has(p.n) || tagged.has(p.i)) continue;
    // a label far away from everything belongs to nothing
    if (p.c > 5.5) continue;
    done.add(p.n);
    tagged.add(p.i);
    holders[p.i]!.text.push(...bits[p.n]!.block.lines);
  }
  // the name of a bus can stand well over it, in the corner of its lineup
  holders.forEach((h, i) => {
    const s = h.sym;
    if (h.gone || !s.bar || s.axis !== 'h' || tagged.has(i)) return;
    const over = bits
      .map((b, n) => ({ b, n, off: s.box[1] - b.block.box[3] - (b.amps ? 4 * u : 0) }))
      .filter(({ b, n, off }) => {
        if (done.has(n) || !(b.type === 'bus' ? b.tag >= 0.4 : b.tag > 0.8 && b.amps)) return false;
        const [cx] = mid(b.block.box);
        if (cx < s.box[0] - 3 * u || cx > s.box[2] + 3 * u || b.block.box[3] > s.box[1] || off > 18 * u) return false;
        // another bar in between is the one that this name belongs to
        return !holders.some(
          (q) => q !== h && !q.gone && q.sym.bar && q.sym.axis === 'h' && q.sym.box[1] < s.box[1] && q.sym.box[1] > b.block.box[3] && cx > q.sym.box[0] && cx < q.sym.box[2],
        );
      })
      .sort((p, q) => p.off - q.off)[0];
    if (!over) return;
    done.add(over.n);
    tagged.add(i);
    h.text.push(...over.b.block.lines);
  });
  bits.forEach((b, n) => {
    if (done.has(n)) return;
    const o = options[n]![0];
    if (o && o.c < 4.5) holders[o.i]!.text.push(...b.block.lines);
    else rest.push(...b.block.lines);
  });
  return { cables, rest };
}

/** `DM` over `800 A, 3P`: letters alone are no tag, but on top of ratings they are what the device is called. */
const heads = (b: Block, r: readonly Reading[]): boolean =>
  /^[A-Z]{2,4}$/.test(b.lines[0]!.s) && asTag(b.lines[0]!.s).sure >= 0.5 && r.slice(1).some((x) => x.share > 0.7 && (x.rating.a !== undefined || x.rating.kva !== undefined));

const nearest = (b: Block, s: Box) => Math.min(...b.lines.map((l) => gap(l.box, s)));

function splitAtTags(b: Block, strong: (l: Line) => boolean): Block[] {
  const out: Line[][] = [];
  let cur: Line[] = [];
  let has = false;
  for (const l of b.lines) {
    const t = strong(l);
    if (t && has) {
      out.push(cur);
      cur = [];
      has = false;
    }
    cur.push(l);
    has ||= t;
  }
  out.push(cur);
  if (out.length === 1) return [b];
  return out.map((lines) => ({
    lines,
    h: b.h,
    box: lines.map((l) => l.box).reduce((p, q) => [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[2], q[2]), Math.max(p[3], q[3])]),
  }));
}
