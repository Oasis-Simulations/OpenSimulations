/**
 * `3C, 12 AWG ----o----o----o`: one note for the cables of several feeders, with a ring where its
 * line crosses each of them. The line carries nothing. Read as a wire it joins all those feeders.
 */
import { Bins, boxOf, dist, gap, grow, hits, mid, type Arc, type Box, type Drawing, type P, type Seg } from '../drawing';
import { asTag, cable, hint } from '../grammar';
import { lie } from './shapes';
import type { Line } from './words';

export function dropLeaders(d: Drawing, lines: readonly Line[], u: number): number {
  const notes = lines.filter((l) => cable(l.s));
  if (!notes.length) return 0;
  const rings = d.circles.filter((c) => !c.filled && c.r > 0.15 * u && c.r < 0.9 * u);
  if (!rings.length) return 0;
  const bins = new Bins<number>(8 * u);
  d.segs.forEach((s, i) => bins.add(boxOf([s.a, s.b]), i));
  const goneSegs = new Set<number>();
  const goneRings = new Set<(typeof rings)[number]>();
  d.segs.forEach((s, i) => {
    const axis = lie(s);
    if (!axis || dist(s.a, s.b) < 2 * u || goneSegs.has(i)) return;
    const k = axis === 'h' ? 0 : 1;
    const o = s.a[1 - k]!;
    let [lo, hi] = [Math.min(s.a[k]!, s.b[k]!), Math.max(s.a[k]!, s.b[k]!)];
    // the line is often plotted in pieces
    const own = [i];
    for (let more = true; more && own.length < 40; ) {
      more = false;
      for (const j of bins.near(k === 0 ? [lo - 0.1 * u, o, hi + 0.1 * u, o] : [o, lo - 0.1 * u, o, hi + 0.1 * u])) {
        const q = d.segs[j]!;
        if (own.includes(j) || lie(q) !== axis || Math.abs(q.a[1 - k]! - o) > 0.05 * u || Math.abs(q.w - s.w) > 0.1 * s.w) continue;
        const [x, y] = [Math.min(q.a[k]!, q.b[k]!), Math.max(q.a[k]!, q.b[k]!)];
        if (x > hi + 0.1 * u || y < lo - 0.1 * u) continue;
        own.push(j);
        [lo, hi] = [Math.min(lo, x), Math.max(hi, y)];
        more = true;
      }
    }
    const at = (v: number): P => (k === 0 ? [v, o] : [o, v]);
    const named = notes.some((l) => {
      const c = mid(l.box)[1 - k]!;
      return Math.abs(c - o) < 0.8 * u && Math.min(...[lo, hi].map((v) => gap(l.box, boxOf([at(v)])))) < 2 * u;
    });
    if (!named) return;
    const on = rings.filter((c) => Math.abs(c.c[1 - k]! - o) < 0.15 * u && c.c[k]! > lo - c.r - 0.1 * u && c.c[k]! < hi + c.r + 0.1 * u);
    if (!on.length) return;
    // each ring sits on a wire that goes on above and below it
    const crossed = on.every((c) =>
      bins.near(grow([...c.c, ...c.c], 0.2 * u)).some((j) => {
        const q = d.segs[j]!;
        const l = lie(q);
        if (own.includes(j) || !l || l === axis || Math.abs(q.a[k]! - c.c[k]!) > 0.15 * u) return false;
        return Math.min(q.a[1 - k]!, q.b[1 - k]!) < o - 1.5 * c.r && Math.max(q.a[1 - k]!, q.b[1 - k]!) > o + 1.5 * c.r;
      }),
    );
    if (!crossed) return;
    own.forEach((j) => goneSegs.add(j));
    on.forEach((c) => goneRings.add(c));
  });
  if (!goneSegs.size) return 0;
  d.segs = d.segs.filter((_, i) => !goneSegs.has(i));
  d.circles = d.circles.filter((c) => !goneRings.has(c));
  return goneSegs.size;
}

/** The kinds a name must give before its arrow counts as a pointer. */
const NAMED: ReadonlySet<string> = new Set(['panel', 'transformer', 'ats', 'sts', 'ups', 'pdu', 'generator', 'breaker', 'switch']);
/** Words of a feeder that arrives: there the arrow is a wire. */
const ARRIVES = /\b(FROM|FED|FEED(ER)?S?|TO|VIA|SERVICE|SOURCE|INCOMING)\b/i;

/**
 * `PANEL LC ------> [ ]`: a name that stands apart from its box, with an arrow to the wall of it.
 * Read as a wire it makes a second panel and leaves the box without a name. The words go to the
 * box and the arrow goes away. A box that has a name of its own keeps it, and the arrow stays a wire.
 */
export function nameByArrow(d: Drawing, lines: readonly Line[], u: number, tick: () => void): Line[] {
  const heads = d.fills.filter((f) => f.pts.length === 3 && Math.max(f.box[2] - f.box[0], f.box[3] - f.box[1]) < 3 * u);
  const names = lines.filter((l) => NAMED.has(hint(l.s)?.type ?? '') && !ARRIVES.test(l.s) && !cable(l.s) && asTag(l.s).tag.length > 0);
  if (!heads.length) return [...lines];
  const bins = new Bins<number>(8 * u);
  d.segs.forEach((s, i) => bins.add(boxOf([s.a, s.b]), i));
  const goneSegs = new Set<number>();
  const goneHeads = new Set<(typeof heads)[number]>();
  const moved = new Map<Line, P>();
  const reach: { i: number; end: 'a' | 'b'; at: P; head: (typeof heads)[number] }[] = [];
  for (const f of heads) {
    tick();
    const c: P = mid(f.box);
    for (const i of bins.near(grow(f.box, 0.1 * u))) {
      const s = d.segs[i]!;
      const axis = lie(s);
      if (!axis || goneSegs.has(i) || s.dash || dist(s.a, s.b) < 2.5 * u) continue;
      const k = axis === 'h' ? 0 : 1;
      if (Math.abs(s.a[1 - k]! - c[1 - k]!) > 0.15 * u) continue;
      const [head, tail] = dist(s.a, c) < dist(s.b, c) ? [s.a, s.b] : [s.b, s.a];
      const way = Math.sign(head[k]! - tail[k]!);
      const tip = Math.max(...f.pts.map((p) => p[k]! * way)) * way;
      // a point in front and a flat back, not the other way round
      if (f.pts.filter((p) => Math.abs(p[k]! - tip) < 0.1 * u).length !== 1 || Math.abs(head[k]! - tip) > 2.2 * u) continue;
      const spot = (v: number, off = 0): P => (k === 0 ? [v, c[1] + off] : [c[0] + off, v]);
      const across = (at: P, long: number) =>
        bins.near(grow([...at, ...at], 0.6 * u)).some((j) => {
          const q = d.segs[j]!;
          const l = lie(q);
          return (
            j !== i &&
            !!l &&
            l !== axis &&
            dist(q.a, q.b) > long &&
            Math.abs(q.a[k]! - at[k]!) < 0.6 * u &&
            Math.min(q.a[1 - k]!, q.b[1 - k]!) < c[1 - k]! &&
            Math.max(q.a[1 - k]!, q.b[1 - k]!) > c[1 - k]!
          );
        });
      if (!across(spot(tip), 1.2 * u)) continue;
      reach.push({ i, end: head === s.a ? 'a' : 'b', at: spot(tip), head: f });
      // `(9) GENERATOR DOCKING STATION`: the arrow starts at a number in a circle, with the name beside it
      const key = d.circles.find((q) => !q.filled && q.r > 0.5 * u && q.r < 1.8 * u && Math.abs(dist(q.c, tail) - q.r) < 0.2 * u);
      const keyed = key && lines.some((l) => /^\d{1,2}$/.test(l.s) && dist(mid(l.box), key.c) < 0.6 * key.r);
      const from: Box = key && keyed ? grow([...key.c, ...key.c], key.r) : [...tail, ...tail];
      // the other end is bare but for the name
      if (!keyed && bins.near(grow([...tail, ...tail], 0.12 * u)).some((j) => j !== i && dist(d.segs[j]!.a, d.segs[j]!.b) > 0.3 * u)) continue;
      const own = names.filter((l) => gap(l.box, from) < 1.2 * u && !moved.has(l));
      if (!own.length) {
        if (!keyed) continue;
        goneSegs.add(i);
        goneHeads.add(f);
        break;
      }
      const block = lines.filter((l) => !cable(l.s) && (own.includes(l) || (Math.abs(l.rot - own[0]!.rot) < 4 && gap(l.box, own[0]!.box) < 0.8 * u && gap(l.box, from) < 2.6 * u)));
      const inside = boxOf([spot(tip + 0.2 * u * way, -1.5 * u), spot(tip + 3.5 * u * way, 1.5 * u)]);
      if (lines.some((l) => !block.includes(l) && hits(l.box, inside) && asTag(l.s).sure > 0.6)) continue;
      goneSegs.add(i);
      goneHeads.add(f);
      const at = spot(tip + u * way);
      block.forEach((l, n) => moved.set(l, [at[0], at[1] + 0.1 * n * u]));
      break;
    }
  }
  // an arrow that stays is a wire, and it goes on to the point of its head
  for (const { i, end, at, head } of reach) {
    if (goneSegs.has(i)) continue;
    d.segs[i] = { ...d.segs[i]!, [end]: at };
    goneHeads.add(head);
  }
  d.fills = d.fills.filter((f) => !goneHeads.has(f));
  if (!goneSegs.size) return [...lines];
  d.segs = d.segs.filter((_, i) => !goneSegs.has(i));
  return lines.map((l) => {
    const at = moved.get(l);
    return at ? { ...l, box: grow([...at, ...at], 0.05 * u) } : l;
  });
}

const FLOOR =
  /^\W*((LEVEL|FLOOR|LVL)\s*[-#]?\s*([A-Z]?\d{1,2}|ONE|TWO|THREE|FOUR|B)|(\d{1,2}(ST|ND|RD|TH)|FIRST|SECOND|THIRD|FOURTH|GROUND|LOWER|UPPER|MAIN|ROOF|PENTHOUSE|MEZZANINE|BASEMENT)\s+(FLOOR|LEVEL)|(FIN(ISH(ED)?)?\.?\s+)?(GRADE|FLOOR|CEILING)|F\.?F\.?E?\.?L?\.?|ROOF|BASEMENT|PENTHOUSE|MEZZANINE)\W*$/i;

/** `LEVEL 2` on a line across the sheet: a riser diagram shows the floors. All wires cross that line and none meets it. */
export function dropFloors(d: Drawing, lines: readonly Line[], u: number): void {
  const names = lines.filter((l) => FLOOR.test(l.s));
  if (!names.length) return;
  d.segs = d.segs.filter((s) => {
    if (lie(s) !== 'h' || dist(s.a, s.b) < 60 * u) return true;
    const [lo, hi] = [Math.min(s.a[0], s.b[0]), Math.max(s.a[0], s.b[0])];
    return !names.some((l) => {
      const c = mid(l.box);
      return Math.abs(c[1] - s.a[1]) < 2.2 * u && (Math.abs(c[0] - lo) < 14 * u || Math.abs(c[0] - hi) < 14 * u);
    });
  });
}

/** The wave across the end of a wire that goes on elsewhere: two arcs that meet on the wire and bend opposite ways. Without it the end of the wire is bare, and the words there are read. */
export function dropBreakSigns(d: Drawing, u: number, tick: () => void): void {
  const small = d.arcs.filter((a) => dist(a.p0, a.p1) > 0.3 * u && dist(a.p0, a.p1) < 2 * u && a.sweep < 2.6);
  if (small.length < 2) return;
  const bins = new Bins<Arc>(4 * u);
  small.forEach((a) => bins.add(boxOf([a.p0, a.p1]), a));
  const gone = new Set<Arc>();
  for (const s of d.segs) {
    tick();
    const axis = lie(s);
    if (!axis || dist(s.a, s.b) < u) continue;
    const k = axis === 'h' ? 0 : 1;
    for (const end of [s.a, s.b]) {
      const here = bins.near(grow([...end, ...end], 0.12 * u)).filter((a) => !gone.has(a) && Math.min(dist(a.p0, end), dist(a.p1, end)) < 0.12 * u);
      if (here.length !== 2) continue;
      const [a, b] = here as [Arc, Arc];
      const far = (x: Arc) => (dist(x.p0, end) < dist(x.p1, end) ? x.p1 : x.p0);
      const [p, q] = [far(a), far(b)];
      // one to each side of the wire, at the same height, one bent up and one bent down
      const apart = (p[1 - k]! - end[1 - k]!) * (q[1 - k]! - end[1 - k]!) < 0 && Math.abs(p[k]! - end[k]!) < 0.5 * u && Math.abs(q[k]! - end[k]!) < 0.5 * u;
      if (!apart || (a.c[k]! - end[k]!) * (b.c[k]! - end[k]!) >= 0) continue;
      gone.add(a).add(b);
    }
  }
  if (gone.size) d.arcs = d.arcs.filter((a) => !gone.has(a));
}

/**
 * The loose cable of a pump that hangs in its well is drawn as a wave. It is one connection from its
 * first point to its last.
 */
export function straightenWaves(d: Drawing, u: number): void {
  const by = new Map<number, (Seg | Drawing['arcs'][number])[]>();
  const add = (k: number, x: Seg | Drawing['arcs'][number]) => void (by.get(k)?.push(x) ?? by.set(k, [x]));
  for (const s of d.segs) if (s.path >= 0 && !s.dash) add(s.path, s);
  for (const a of d.arcs) if (a.path >= 0) add(a.path, a);
  const gone = new Set<unknown>();
  const straight: Seg[] = [];
  for (const all of by.values()) {
    if (all.length < 12 || all.length > 400) continue;
    const ends = all.map((q): [P, P] => ('a' in q ? [q.a, q.b] : [q.p0, q.p1]));
    if (ends.some(([a, b]) => dist(a, b) > 1.5 * u)) continue;
    const spot = (p: P) => `${Math.round((p[0] * 20) / u)},${Math.round((p[1] * 20) / u)}`;
    const uses = new Map<string, { n: number; p: P }>();
    for (const p of ends.flat()) uses.set(spot(p), { n: (uses.get(spot(p))?.n ?? 0) + 1, p });
    const tips = [...uses.values()].filter((q) => q.n === 1).map((q) => q.p);
    // two loose ends: one line that never branches and never closes
    if (tips.length !== 2 || [...uses.values()].some((q) => q.n > 2)) continue;
    const [a, b] = tips as [P, P];
    const long = dist(a, b);
    const way = ends.reduce((n, [p, q]) => n + dist(p, q), 0);
    if (long < 5 * u || way < 1.03 * long || way > 2.2 * long) continue;
    // to which side of the straight line it stands, along the way: a wave goes over it again and again
    const off = [...uses.values()]
      .map(({ p }) => ({ at: ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / long, off: ((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / long }))
      .sort((p, q) => p.at - q.at);
    if (off.some((q) => Math.abs(q.off) > 1.5 * u)) continue;
    let turns = 0;
    let top = off[0]!.off;
    let up = 0;
    for (const q of off) {
      if (up >= 0 && q.off > top) top = q.off;
      else if (up <= 0 && q.off < top) top = q.off;
      else if (Math.abs(q.off - top) > 0.25 * u) {
        up = Math.sign(q.off - top);
        top = q.off;
        turns++;
        continue;
      }
      if (!up && Math.abs(top) > 0.25 * u) up = Math.sign(top);
    }
    if (turns < 4) continue;
    all.forEach((q) => gone.add(q));
    straight.push({ a, b, w: all[0]!.w, dash: false, color: all[0]!.color, path: all[0]!.path });
  }
  if (!straight.length) return;
  d.segs = [...d.segs.filter((s) => !gone.has(s)), ...straight];
  d.arcs = d.arcs.filter((q) => !gone.has(q));
}

/** `____ _ ____`: one wire in a chain style with a single short piece between two long ones is still one wire. */
export function joinChains(d: Drawing, u: number, tick: () => void): void {
  const bins = new Bins<Seg>(8 * u);
  d.segs.forEach((s) => bins.add(boxOf([s.a, s.b]), s));
  const gone = new Set<Seg>();
  const add: Seg[] = [];
  for (const s of d.segs) {
    tick();
    const axis = lie(s);
    const n = dist(s.a, s.b);
    if (!axis || s.dash || n < 0.2 * u || n > 1.2 * u || gone.has(s)) continue;
    const k = axis === 'h' ? 0 : 1;
    const o = s.a[1 - k]!;
    const [lo, hi] = [Math.min(s.a[k]!, s.b[k]!), Math.max(s.a[k]!, s.b[k]!)];
    const near = bins
      .near(grow(boxOf([s.a, s.b]), 0.9 * u))
      .filter((q) => q !== s && !q.dash && !gone.has(q) && lie(q) === axis && Math.abs(q.a[1 - k]! - o) < 0.03 * u && Math.abs(q.w - s.w) < 0.05 * s.w);
    const before = near.filter((q) => Math.max(q.a[k]!, q.b[k]!) < lo - 0.2 * u);
    const after = near.filter((q) => Math.min(q.a[k]!, q.b[k]!) > hi + 0.2 * u);
    if (before.length !== 1 || after.length !== 1 || near.length !== 2) continue;
    const [p, q] = [before[0]!, after[0]!];
    if (Math.min(dist(p.a, p.b), dist(q.a, q.b)) < 1.5 * n) continue;
    const [g0, g1] = [lo - Math.max(p.a[k]!, p.b[k]!), Math.min(q.a[k]!, q.b[k]!) - hi];
    if (Math.abs(g0 - g1) > 0.1 * Math.max(g0, g1)) continue;
    const ends = [p.a, p.b, q.a, q.b].sort((x, y) => x[k]! - y[k]!);
    [s, p, q].forEach((x) => gone.add(x));
    add.push({ ...p, a: ends[0]!, b: ends[3]! });
  }
  if (add.length) d.segs = [...d.segs.filter((s) => !gone.has(s)), ...add];
}
