/**
 * Follows the wires. Pieces that touch are one net: end to end, an end on the side of another
 * wire, or a crossing with a dot. Two wires that cross without a dot do not touch.
 */
import type { Budget } from '../limits';
import { Bins, boxOf, dist, gap, grow, hits, inside, type Box, type P, type Seg } from '../drawing';
import { lie, type Axis, type Link, type Shapes, type Sym } from './shapes';

export interface Wire {
  a: P;
  b: P;
  axis: Axis;
  w: number;
  dash: boolean;
  /** a point where two drawn pieces meet inside this line */
  joints: number[];
}
export interface Landing {
  sym: number;
  at: P;
  wire: number;
}
export interface Net {
  wires: number[];
  landings: Landing[];
  /** ends that touch nothing */
  loose: { at: P; axis: Axis; dir: -1 | 1 }[];
  dash: boolean;
  links: Link[];
}

const segBox = (s: { a: P; b: P }): Box => [Math.min(s.a[0], s.b[0]), Math.min(s.a[1], s.b[1]), Math.max(s.a[0], s.b[0]), Math.max(s.a[1], s.b[1])];

/** Cut level and upright lines where they run through a symbol, then join what is in one line. */
export function toWires(segs: readonly Seg[], syms: readonly Sym[], u: number): Wire[] {
  const cutters = new Bins<Sym>(8 * u);
  for (const s of syms) if (s.kind !== 'end') cutters.add(s.box, s);
  const rows = new Map<string, { lo: number; hi: number; o: number; w: number; dash: boolean }[]>();
  for (const s of segs) {
    const axis = lie(s);
    if (!axis) continue;
    const k = axis === 'h' ? 0 : 1;
    const o = (s.a[1 - k]! + s.b[1 - k]!) / 2;
    let parts: [number, number][] = [[Math.min(s.a[k], s.b[k]), Math.max(s.a[k], s.b[k])]];
    for (const c of cutters.near(segBox(s))) {
      const m = 0.02 * u;
      if (o < c.box[1 - k]! + m || o > c.box[3 - k]! - m) continue;
      // a bus is not cut by its own symbol box, it has none yet; everything else ends the wire
      parts = parts.flatMap(([lo, hi]): [number, number][] => {
        const [x, y] = [c.box[k]!, c.box[k + 2]!];
        if (hi <= x + m || lo >= y - m) return [[lo, hi]];
        const out: [number, number][] = [];
        if (lo < x - m) out.push([lo, x]);
        if (hi > y + m) out.push([y, hi]);
        return out;
      });
    }
    for (const [lo, hi] of parts) {
      if (hi - lo < 0.02 * u) continue;
      const key = `${axis}${Math.round((o * 6) / u)}`;
      const r = rows.get(key);
      const it = { lo, hi, o, w: s.w, dash: s.dash };
      if (r) r.push(it);
      else rows.set(key, [it]);
    }
  }
  const out: Wire[] = [];
  for (const [key, list] of rows) {
    const axis = key[0] as Axis;
    list.sort((a, b) => a.lo - b.lo || a.hi - b.hi);
    let cur: { lo: number; hi: number; o: number; w: number; dash: boolean; joints: number[] } | null = null;
    const push = () => {
      if (!cur) return;
      const [lo, hi, o] = [cur.lo, cur.hi, cur.o];
      out.push({ a: axis === 'h' ? [lo, o] : [o, lo], b: axis === 'h' ? [hi, o] : [o, hi], axis, w: cur.w, dash: cur.dash, joints: cur.joints });
    };
    for (const it of list) {
      if (cur && it.lo <= cur.hi + 0.06 * u && (Math.abs(it.w - cur.w) <= 0.45 * Math.max(it.w, cur.w) || it.hi <= cur.hi)) {
        if (it.lo > cur.lo + 0.05 * u && it.lo >= cur.hi - 0.1 * u) cur.joints.push(it.lo);
        cur.hi = Math.max(cur.hi, it.hi);
        cur.w = Math.max(cur.w, it.w);
        cur.dash = cur.dash && it.dash;
      } else {
        push();
        cur = { ...it, joints: [] };
      }
    }
    push();
  }
  return out;
}

/** Some drawings stop a wire at the rim of a junction dot. It is meant to reach the middle. */
export function reachDots(wires: readonly Wire[], dots: Shapes['dots'], u: number): Wire[] {
  const bins = new Bins<P>(4 * u);
  for (const c of dots) bins.add([c.c[0] - c.r, c.c[1] - c.r, c.c[0] + c.r, c.c[1] + c.r], c.c);
  return wires.map((x) => {
    const k = x.axis === 'h' ? 0 : 1;
    const move = (p: P): P => {
      const c = bins.near(grow([...p, ...p], 0.1 * u)).find((q) => Math.abs(q[1 - k]! - p[1 - k]!) < 0.15 * u);
      return c ? (k === 0 ? [c[0], p[1]] : [p[0], c[1]]) : p;
    };
    const [a, b] = [move(x.a), move(x.b)];
    return b[k]! - a[k]! > 0.02 * u ? { ...x, a, b } : x;
  });
}

/**
 * A main and a feeder that stand opposite each other on a bus make one straight line. Where the
 * line was drawn in two pieces that meet on the bar, both end there.
 */
export function cutAtBars(wires: readonly Wire[], bars: readonly { a: P; b: P; w: number }[], u: number): Wire[] {
  return wires.flatMap((x) => {
    const k = x.axis === 'h' ? 0 : 1;
    const o = x.a[1 - k]!;
    const cuts = x.joints
      .filter((z) =>
        bars.some(
          (q) =>
            Math.abs(q.a[k]! - q.b[k]!) < 0.2 * u &&
            Math.abs(q.a[k]! - z) < 0.15 * u + q.w / 2 &&
            Math.min(q.a[1 - k]!, q.b[1 - k]!) <= o + 0.1 * u &&
            Math.max(q.a[1 - k]!, q.b[1 - k]!) >= o - 0.1 * u,
        ),
      )
      .sort((p, q) => p - q);
    if (!cuts.length) return [x];
    const at = (z: number): P => (k === 0 ? [z, o] : [o, z]);
    const stops = [x.a[k]!, ...cuts, x.b[k]!];
    return stops.slice(1).flatMap((hi, i) => (hi - stops[i]! < 0.05 * u ? [] : [{ ...x, a: at(stops[i]!), b: at(hi), joints: x.joints.filter((z) => z > stops[i]! && z < hi) }]));
  });
}

/**
 * Bus bars. In most drawings a bar is a much heavier line than the wires. Where every power line
 * is heavy, or none is, a bar is a straight line that several wires leave on its way.
 */
export function findBars(wires: readonly Wire[], syms: readonly Sym[], { dots, links }: Shapes, u: number, budget: Budget): Set<number> {
  const bins = new Bins<number>(6 * u);
  wires.forEach((x, i) => bins.add(segBox(x), i));
  const solid = wires.map((x, i) => ({ x, i, l: dist(x.a, x.b) })).filter((q) => !q.x.dash && q.l > 1 * u);
  // the width that most of the wire length has
  const byW = new Map<number, number>();
  for (const q of solid) byW.set(Math.round(q.x.w * 5) / 5, (byW.get(Math.round(q.x.w * 5) / 5) ?? 0) + 1);
  const usual = [...byW].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 1;
  const half = (b: Wire) => (b.w > 1.65 * usual ? b.w / 2 : 0);
  const touches = (i: number) => {
    const b = wires[i]!;
    // a wire can end on the edge of a thick line instead of on its middle
    const t = 0.2 * u + half(b);
    const k = b.axis === 'h' ? 0 : 1;
    let ends = 0,
      corners = 0,
      heavy = 0,
      sides = 0;
    const at: number[] = [];
    for (const j of bins.near(grow(segBox(b), t))) {
      if (j === i) continue;
      const q = wires[j]!;
      if (q.axis === b.axis || q.dash) continue;
      const near = [q.a, q.b].map((p) => Math.abs(p[1 - k]! - b.a[1 - k]!) < t);
      const pos = q.a[k]!;
      if (!near[0] && !near[1]) {
        // two feeders that leave a bar opposite each other were joined into one line; the seam is on the bar
        if (q.joints.some((z) => Math.abs(z - b.a[1 - k]!) < t) || dots.some((c) => Math.abs(c.c[k]! - pos) < 0.5 * u && Math.abs(c.c[1 - k]! - b.a[1 - k]!) < 0.5 * u)) {
          ends += 2;
          at.push(pos);
        }
        continue;
      }
      const tip = Math.min(Math.abs(pos - b.a[k]!), Math.abs(pos - b.b[k]!)) < t;
      if (tip) corners++;
      ends++;
      at.push(pos);
      if (q.w > 0.75 * b.w) heavy++;
      sides |= near[0] ? 1 : 2;
    }
    const dotted = at.filter((x, n) => at.indexOf(x) === n && dots.some((c) => Math.abs(c.c[k]! - x) < 0.3 * u && Math.abs(c.c[1 - k]! - b.a[1 - k]!) < 0.3 * u + half(b))).length;
    const spots = at.sort((p, q) => p - q).filter((p, n, all) => n === 0 || p - all[n - 1]! > 0.5 * u).length;
    return { ends, corners, heavy, sides, spots, dotted };
  };
  const landing = (i: number) => {
    const b = wires[i]!;
    return syms.filter((s) => s.kind !== 'aux' && s.kind !== 'end' && s.axis && s.axis !== b.axis && gap(s.box, segBox(b)) < 0.3 * u + half(b)).length;
  };
  /** ends of the line that run straight into a device */
  const inline = (i: number) => {
    const b = wires[i]!;
    return [b.a, b.b].filter(
      (p) =>
        syms.some((s) => s.kind !== 'aux' && s.kind !== 'end' && gap(s.box, [p[0], p[1], p[0], p[1]]) < 0.35 * u && (!s.axis || s.axis === b.axis)) ||
        links.some((l) => l.what !== 'coil' && (!l.axis || l.axis === b.axis) && gap(l.box, [p[0], p[1], p[0], p[1]]) < 0.35 * u),
    ).length;
  };
  /** taps that only serve a meter or a note do not make a bar */
  const idle = (i: number) => {
    const b = wires[i]!;
    const k = b.axis === 'h' ? 0 : 1;
    const t = 0.2 * u + half(b);
    let n = 0;
    for (const j of bins.near(grow(segBox(b), t))) {
      const q = wires[j]!;
      if (j === i || q.axis === b.axis) continue;
      const far = Math.abs(q.a[1 - k]! - b.a[1 - k]!) < t ? q.b : q.a;
      if (dist(far, q.a) + dist(far, q.b) < 14 * u && syms.some((s) => s.kind === 'aux' && gap(s.box, [far[0], far[1], far[0], far[1]]) < 0.4 * u)) n++;
    }
    return n;
  };
  /** Ends that touch nothing. A wire always goes somewhere; a bar stands out past its last feeder. */
  const openEnds = (i: number) =>
    [wires[i]!.a, wires[i]!.b].filter((p) => {
      const at: Box = [p[0], p[1], p[0], p[1]];
      return (
        !bins.near(grow(at, 0.3 * u)).some((j) => j !== i) &&
        !syms.some((s) => gap(s.box, at) < 0.45 * u) &&
        !links.some((l) => gap(l.box, at) < 0.45 * u) &&
        !dots.some((c) => dist(c.c, p) < c.r + 0.3 * u)
      );
    }).length;
  /** Taps that run to a device or a plug. The lines of a table or an outline run only to each other. */
  const leads = (i: number) => {
    const b = wires[i]!;
    const k = b.axis === 'h' ? 0 : 1;
    const t = 0.2 * u + half(b);
    const at = new Set<number>();
    const ahead = (q: Wire, p: P) => {
      const zone: Box = [p[0], p[1], p[0], p[1]];
      return (
        syms.some((s) => s.kind !== 'aux' && gap(s.box, zone) < 0.45 * u && (!s.axis || s.axis === q.axis)) ||
        links.some((m) => m.what !== 'coil' && (!m.axis || m.axis === q.axis) && gap(m.box, zone) < 0.45 * u)
      );
    };
    for (const j of bins.near(grow(segBox(b), t))) {
      const q = wires[j]!;
      if (j === i || q.axis === b.axis || q.dash) continue;
      if ([q.a, q.b].some((p) => Math.abs(p[1 - k]! - b.a[1 - k]!) > t && ahead(q, p))) at.add(Math.round(q.a[k]! / u));
    }
    return at.size + landing(i);
  };
  const standsOut = (i: number, n: number, l: number) => {
    // one wire that hangs from the middle of a level line with nothing at its ends: the bus of the supplier
    if (n === 1 && l > 6 * u && wires[i]!.axis === 'h' && openEnds(i) === 2 && touches(i).corners === 0 && leads(i) === 1) return true;
    const f = l > 5 * u && n >= 2 ? openEnds(i) : 0;
    return (f === 2 || (f === 1 && n >= 3 && l > 8 * u)) && leads(i) >= 2;
  };
  /** from one device to the next, with nothing but meters tapped off on the way */
  const passing = (i: number) => inline(i) === 2 && leads(i) < 2;
  /** A long level line with dots where its feeders leave, that ends in no device, is a bus even when it turns a corner. */
  const spine = (i: number, dotted: number, l: number) =>
    wires[i]!.axis === 'h' && !inline(i) && ((dotted >= 3 && l > 10 * u && leads(i) >= 3) || (dotted >= 2 && l > 25 * u && leads(i) >= 2));
  /** an end that stands on another line of the same weight: a piece of heavy cable that branches off */
  const branch = (i: number) => {
    const b = wires[i]!;
    return [b.a, b.b].some((p) =>
      bins.near(grow([...p, ...p], 0.2 * u + half(b))).some((j) => j !== i && wires[j]!.axis !== b.axis && !wires[j]!.dash && Math.abs(wires[j]!.w - b.w) < 0.1 * b.w),
    );
  };
  const heavy: number[] = [];
  let asWire = 0;
  const free = new Set<number>();
  for (const q of solid) {
    budget.check();
    if (q.x.w < 1.65 * usual || q.x.w < usual + 0.25 || q.l < 2.5 * u) continue;
    const c = touches(q.i);
    const off = branch(q.i);
    if (c.corners + inline(q.i) > 0 || off) asWire++;
    else free.add(q.i);
    if (off && c.spots + landing(q.i) < 3) continue;
    // heavy lines that turn corners into each other are heavy wires
    if (c.corners > 0 && c.heavy >= c.corners) continue;
    if (c.heavy >= Math.max(2, c.ends) && c.ends > 0) {
      if (c.spots < 3) continue;
    }
    const taps = c.spots + landing(q.i);
    if (inline(q.i) > 0 && taps < 3) continue;
    // a heavy cable from one device to the next has its meters tapped off on the way
    if (passing(q.i)) continue;
    // a bar has free ends, or enough taps to make up for it
    if (c.corners + inline(q.i) > 0 && taps - c.corners < 2) continue;
    if (taps >= 1) heavy.push(q.i);
  }
  // where most heavy lines run from device to device, heavy means `power cable`
  const cable = asWire >= 3 && asWire > free.size;
  if (heavy.length) {
    const out = new Set(heavy.filter((i) => !cable || free.has(i) || touches(i).spots + landing(i) >= 5));
    // a drawing with real bars can still have a thin one, but it must look the part
    for (const q of solid) {
      if (out.has(q.i) || q.l < 5 * u) continue;
      const c = touches(q.i);
      const n = c.spots + landing(q.i) - idle(q.i);
      if ((q.l > 14 * u && n >= 5 && !passing(q.i)) || standsOut(q.i, n, q.l) || spine(q.i, c.dotted, q.l)) out.add(q.i);
    }
    return out;
  }
  const out = new Set<number>();
  const taps = new Map<number, number>();
  for (const q of solid) {
    if (q.l < 5 * u) continue;
    const c = touches(q.i);
    const n = c.spots + landing(q.i) - idle(q.i);
    taps.set(q.i, n);
    if ((n >= 4 && q.l > 8 * u && !passing(q.i)) || standsOut(q.i, n, q.l) || spine(q.i, c.dotted, q.l)) out.add(q.i);
  }
  // the other half of a bus stands in line with the first, behind the tie
  for (const i of [...out])
    for (const q of solid) {
      const b = wires[i]!;
      const k = b.axis === 'h' ? 0 : 1;
      if (out.has(q.i) || q.x.axis !== b.axis || q.l < 12 * u || (taps.get(q.i) ?? 0) < 2 || Math.abs(q.x.a[1 - k]! - b.a[1 - k]!) > 0.2 * u) continue;
      const between = Math.max(Math.min(q.x.a[k]!, q.x.b[k]!) - Math.max(b.a[k]!, b.b[k]!), Math.min(b.a[k]!, b.b[k]!) - Math.max(q.x.a[k]!, q.x.b[k]!));
      if (between > 0 && between < 9 * u && inline(q.i) && inline(i)) out.add(q.i);
    }
  return out;
}

export function findNets(wires: readonly Wire[], shapes: Shapes, syms: readonly Sym[], u: number, budget: Budget): Net[] {
  const n = wires.length;
  const links = shapes.links;
  const up = Array.from({ length: n + links.length }, (_, i) => i);
  const root = (i: number): number => {
    let r = i;
    while (up[r] !== r) r = up[r]!;
    while (up[i] !== r) [up[i], i] = [r, up[i]!];
    return r;
  };
  const tie = (a: number, b: number) => (up[root(a)] = root(b));
  const bins = new Bins<number>(6 * u);
  wires.forEach((x, i) => bins.add(segBox(x), i));
  const t = 0.14 * u;
  const touched = wires.map(() => [false, false]);
  const ends = (x: Wire) => [x.a, x.b];
  // wires that end at one spot of a bar meet the bar, not each other
  const barBoxes = new Bins<Box>(8 * u);
  for (const s of syms) if (s.bar) barBoxes.add(s.box, s.box);
  const onBar = (p: P) => barBoxes.near([p[0], p[1], p[0], p[1]]).some((b) => inside(p, grow(b, 0.02 * u)));

  // The dashed boundary of a lineup crosses every feeder that leaves it. It starts and ends at
  // a corner with the next dashed side, and it carries nothing.
  const devices = new Bins<Box>(8 * u);
  for (const s of syms) devices.add(s.box, s.box);
  /** the sides, -1 or 1, to which dashes leave at this end; none where it is no corner */
  const corner = (i: number, p: P): number[] => {
    if (devices.near(grow([...p, ...p], 0.45 * u)).some((b) => gap(b, [...p, ...p]) < 0.42 * u)) return [];
    const k = wires[i]!.axis === 'h' ? 1 : 0;
    const on = bins.near(grow([...p, ...p], t)).filter((j) => j !== i);
    if (!on.every((j) => wires[j]!.dash || dist(wires[j]!.a, wires[j]!.b) < 4 * u)) return [];
    return on.filter((j) => wires[j]!.axis !== wires[i]!.axis).map((j) => Math.sign((wires[j]!.a[k]! + wires[j]!.b[k]!) / 2 - p[k]!));
  };
  const boundary = wires.map((x, i) => {
    if (!x.dash || dist(x.a, x.b) < 10 * u) return false;
    const [a, b] = [corner(i, x.a), corner(i, x.b)];
    return a.some((side) => b.includes(side));
  });
  const apart = (i: number, j: number) => boundary[i] !== boundary[j] && !(wires[i]!.dash && wires[j]!.dash);
  wires.forEach((x, i) => {
    budget.check();
    ends(x).forEach((p, e) => {
      if (onBar(p)) return;
      for (const j of bins.near(grow([p[0], p[1], p[0], p[1]], t))) {
        if (j === i) continue;
        // the short lead of a spare stops at the boundary: no open end, and no connection
        if (apart(i, j)) {
          touched[i]![e] = true;
          continue;
        }
        tie(i, j);
        touched[i]![e] = true;
        const q = wires[j]!;
        ends(q).forEach((r, f) => {
          if (dist(r, p) < 1.5 * t) touched[j]![f] = true;
        });
      }
    });
    // a crossing counts when one of the two lines was drawn in pieces that meet there
    if (x.joints.length) {
      const k = x.axis === 'h' ? 0 : 1;
      for (const z of x.joints) {
        const p: P = x.axis === 'h' ? [z, x.a[1]] : [x.a[0], z];
        for (const j of bins.near(grow([p[0], p[1], p[0], p[1]], t))) {
          const q = wires[j]!;
          if (j !== i && q.axis !== x.axis && Math.abs(q.a[k]! - z) < t && !apart(i, j)) tie(i, j);
        }
      }
    }
  });
  for (const c of shapes.dots) {
    const all = bins.near(grow([c.c[0], c.c[1], c.c[0], c.c[1]], c.r + t));
    // a dashed boundary that runs through the dot marks a place on the wire and carries nothing
    const near = all.filter((i) => !(wires[i]!.dash && all.some((j) => !wires[j]!.dash) && ends(wires[i]!).every((p) => dist(p, c.c) > 12 * u)));
    // on a bar each wire meets the bar, and a wire that runs across is taken up below
    if (!onBar(c.c)) for (let k = 1; k < near.length; k++) tie(near[0]!, near[k]!);
    for (const i of near)
      ends(wires[i]!).forEach((p, e) => {
        if (dist(p, c.c) < c.r + t) touched[i]![e] = true;
      });
  }
  links.forEach((l, m) => {
    const id = n + m;
    const zone = grow(l.box, l.what === 'chevron' ? 0.35 * u : 0.25 * u);
    for (const i of bins.near(zone)) {
      const x = wires[i]!;
      if (l.axis && l.what !== 'coil' && x.axis !== l.axis) continue;
      const inZone = ends(x).map((p) => inside(p, zone));
      if (inZone[0] || inZone[1]) {
        tie(i, id);
        inZone.forEach((v, e) => v && (touched[i]![e] = true));
      } else if (l.what === 'chevron') {
        const k = x.axis === 'h' ? 1 : 0;
        const c = (l.box[k]! + l.box[k + 2]!) / 2;
        if (Math.abs(x.a[k]! - c) < 0.2 * u) tie(i, id);
      }
    }
    // chevrons that stand next to each other, or a chevron on a coil
    links.forEach((q, j) => {
      if (j > m && gap(q.box, l.box) < 0.25 * u && (l.what === 'chevron' || q.what === 'chevron' || l.what === 'coil')) tie(id, n + j);
    });
  });

  // a wire that was cut to let another one pass goes on behind it
  // so does a wire with an unknown part in it, such as an overload relay
  const open: { i: number; e: number; p: P }[] = [];
  wires.forEach((x, i) => ends(x).forEach((p, e) => !touched[i]![e] && open.push({ i, e, p })));
  // where a curl is drawn over both ends, the wire is broken only to make room
  const marked = (p: P) => shapes.odd.some((q) => gap(q, [...p, ...p]) < 0.1 * u);
  for (const a of open) {
    if (a.e !== 1 || touched[a.i]![1]) continue;
    const x = wires[a.i]!;
    const k = x.axis === 'h' ? 0 : 1;
    const b = open.find(
      (q) =>
        q.e === 0 &&
        q.i !== a.i &&
        wires[q.i]!.axis === x.axis &&
        Math.abs(q.p[1 - k]! - a.p[1 - k]!) < t &&
        q.p[k]! > a.p[k]! &&
        q.p[k]! - a.p[k]! < (marked(a.p) && marked(q.p) ? 12 : 4.5) * u &&
        !touched[q.i]![0],
    );
    if (!b) continue;
    const zone = boxOf([a.p, b.p]);
    // a bar counts only where both ends stop well clear of it: an end at its edge is a connection
    const clear = (q: Box) => q[k]! - a.p[k]! > 0.2 * u && b.p[k]! - q[k + 2]! > 0.2 * u && q[1 - k]! < a.p[1 - k]! - 0.3 * u && q[3 - k]! > a.p[1 - k]! + 0.3 * u;
    const passes =
      barBoxes.near(zone).some(clear) ||
      [...bins.near(zone)].some(
        (j) =>
          wires[j]!.axis !== x.axis &&
          Math.min(wires[j]!.a[1 - k]!, wires[j]!.b[1 - k]!) < a.p[1 - k]! - 0.3 * u &&
          Math.max(wires[j]!.a[1 - k]!, wires[j]!.b[1 - k]!) > a.p[1 - k]! + 0.3 * u,
      );
    if (passes && b.p[k]! - a.p[k]! > 4.5 * u) continue;
    if (!passes) {
      const core: Box = x.axis === 'h' ? [zone[0] + 0.1 * u, zone[1], zone[2] - 0.1 * u, zone[3]] : [zone[0], zone[1] + 0.1 * u, zone[2], zone[3] - 0.1 * u];
      const wide: Box = x.axis === 'h' ? [zone[0], zone[1] - 1.2 * u, zone[2], zone[3] + 1.2 * u] : [zone[0] - 1.2 * u, zone[1], zone[2] + 1.2 * u, zone[3]];
      if (!shapes.odd.some((q) => hits(q, wide)) || syms.some((q) => hits(q.box, core))) continue;
    }
    tie(a.i, b.i);
    touched[a.i]![1] = true;
    touched[b.i]![0] = true;
  }

  // ---- where the wires land
  const symBins = new Bins<number>(8 * u);
  syms.forEach((s, i) => symBins.add(s.box, i));
  const land = new Map<string, Landing>();
  const reach = 0.42 * u;
  const put = (netKey: number, l: Landing) => {
    const k = `${root(netKey)}|${l.sym}|${Math.round(l.at[0] / u)}|${Math.round(l.at[1] / u)}`;
    if (!land.has(k)) land.set(k, l);
  };
  wires.forEach((x, i) => {
    budget.check();
    ends(x).forEach((p, e) => {
      let best = -1;
      let far = Infinity;
      const dir: P = e === 0 ? (x.axis === 'h' ? [-1, 0] : [0, -1]) : x.axis === 'h' ? [1, 0] : [0, 1];
      for (const j of symBins.near(grow([p[0], p[1], p[0], p[1]], reach))) {
        const s = syms[j]!;
        let g = gap(s.box, [p[0], p[1], p[0], p[1]]);
        if (s.bar) {
          if (g > 0.25 * u) continue;
        } else if (s.ends && s.axis && s.axis !== x.axis) {
          // a wire that comes from the side lands only at a terminal
          const m = Math.min(...s.ends.map((q) => dist(q, p)));
          if (m > 0.6 * u) continue;
          g += 0.2 * u;
        } else {
          const c: P = [p[0] + dir[0] * reach, p[1] + dir[1] * reach];
          // the wire must point at the symbol, or end on it
          if (g > 0.15 * u && gap(s.box, boxOf([p, c])) > 0.1 * u) continue;
        }
        if (g < far) {
          far = g;
          best = j;
        }
      }
      if (best >= 0) {
        touched[i]![e] = true;
        put(i, { sym: best, at: p, wire: i });
      }
    });
  });
  // wires that run across a bar with a dot on it
  syms.forEach((s, j) => {
    if (!s.bar) return;
    const k = s.axis === 'h' ? 0 : 1;
    for (const i of bins.near(grow(s.box, t))) {
      const x = wires[i]!;
      if (x.axis === s.axis) continue;
      const p: P = s.axis === 'h' ? [x.a[0], s.bar.a[1]] : [s.bar.a[0], x.a[1]];
      if (Math.min(...ends(x).map((q) => dist(q, p))) < 0.3 * u) continue;
      if (shapes.dots.some((c) => Math.abs(c.c[k]! - p[k]!) < 0.6 * u && Math.abs(c.c[1 - k]! - p[1 - k]!) < 0.6 * u)) put(i, { sym: j, at: p, wire: i });
    }
  });
  // a bus with a break mark in it goes on behind the mark
  for (const { i, e, p } of open) {
    if (touched[i]![e]) continue;
    const x = wires[i]!;
    const k = x.axis === 'h' ? 0 : 1;
    const dir = e === 0 ? -1 : 1;
    const j = syms.findIndex((s) => {
      if (!s.bar || s.axis !== x.axis || Math.abs(s.bar.a[1 - k]! - p[1 - k]!) > t) return false;
      const tip = dir > 0 ? Math.min(s.bar.a[k]!, s.bar.b[k]!) : Math.max(s.bar.a[k]!, s.bar.b[k]!);
      const far = (tip - p[k]!) * dir;
      return (
        far > 0 &&
        far < 4.5 * u &&
        shapes.odd.some((q) =>
          hits(
            q,
            k === 0
              ? boxOf([
                  [p[0], p[1]],
                  [tip, p[1]],
                ])
              : boxOf([
                  [p[0], p[1]],
                  [p[0], tip],
                ]),
          ),
        )
      );
    });
    if (j < 0) continue;
    touched[i]![e] = true;
    put(i, { sym: j, at: p, wire: i });
  }
  // chevrons and terminals that touch a symbol without a piece of wire between
  links.forEach((l, m) => {
    for (const j of symBins.near(grow(l.box, 0.45 * u))) {
      const s = syms[j]!;
      if (s.kind === 'aux') continue;
      if (l.axis && s.axis && !s.bar && s.axis !== l.axis) continue;
      // a plug in line with a bar sits at the end of it
      if (l.axis && s.bar && s.axis === l.axis && Math.min(gap(l.box, [...s.bar.a, ...s.bar.a]), gap(l.box, [...s.bar.b, ...s.bar.b])) > 0.45 * u) continue;
      const c: P = [(l.box[0] + l.box[2]) / 2, (l.box[1] + l.box[3]) / 2];
      const k = l.axis === 'h' ? 1 : 0;
      if (l.axis && !s.bar && (c[k] < s.box[k]! - 0.2 * u || c[k] > s.box[k + 2]! + 0.2 * u)) continue;
      if (!hits(grow(s.box, 0.45 * u), l.box)) continue;
      put(n + m, { sym: j, at: [Math.min(Math.max(c[0], s.box[0]), s.box[2]), Math.min(Math.max(c[1], s.box[1]), s.box[3])], wire: -1 });
      if (l.what === 'chevron' && (s.kind === 'breaker' || s.kind === 'switch' || s.kind === 'fuse')) s.drawout = true;
    }
  });

  // a slanted piece between two wires joins them; a leader that points from a note to a wire does not, because the note has no device
  const live = () => new Set([...land].filter(([, l]) => syms[l.sym]!.kind !== 'aux').map(([k]) => root(Number(k.split('|')[0]))));
  for (const s of shapes.slants) {
    const at = [s.a, s.b].map((p) => bins.near(grow([...p, ...p], t)).filter((i) => ends(wires[i]!).some((q) => dist(q, p) < 1.5 * t)));
    if (!at[0]!.length || !at[1]!.length) continue;
    const [i, j] = [at[0]![0]!, at[1]![0]!];
    if (root(i) === root(j)) continue;
    const has = live();
    if (!has.has(root(i)) || !has.has(root(j))) continue;
    tie(i, j);
    [s.a, s.b].forEach((p, n) => at[n]!.forEach((w) => ends(wires[w]!).forEach((q, e) => dist(q, p) < 1.5 * t && (touched[w]![e] = true))));
  }

  // an open V at the end of a wire is where a cable leaves the drawing
  const tips = new Map<number, { at: P; axis: Axis; dir: -1 | 1 }>();
  links.forEach((l, m) => {
    if (l.what !== 'chevron' || !l.axis) return;
    const k = l.axis === 'h' ? 0 : 1;
    const o = 1 - k;
    if (l.box[o + 2]! - l.box[o]! < 0.65 * u) return;
    const c = (l.box[o]! + l.box[o + 2]!) / 2;
    const at = (y: number): P => (k ? [c, y] : [y, c]);
    const busy = (y: number, dir: number) => {
      const zone = boxOf([at(y), at(y + dir * 1.2 * u)]);
      return (
        bins.near(grow(zone, 0.2 * u)).some((i) => wires[i]!.axis === l.axis && !ends(wires[i]!).every((p) => inside(p, l.box))) ||
        symBins.near(grow(zone, 0.2 * u)).length > 0 ||
        links.some((q) => q !== l && q.what === 'chevron' && hits(q.box, zone))
      );
    };
    const [lo, hi] = [busy(l.box[k]!, -1), busy(l.box[k + 2]!, 1)];
    if (lo !== hi) tips.set(m, lo ? { at: at(l.box[k + 2]!), axis: l.axis, dir: 1 } : { at: at(l.box[k]!), axis: l.axis, dir: -1 });
  });

  const nets = new Map<number, Net>();
  const net = (i: number): Net => {
    const r = root(i);
    let x = nets.get(r);
    if (!x) nets.set(r, (x = { wires: [], landings: [], loose: [], dash: false, links: [] }));
    return x;
  };
  wires.forEach((x, i) => {
    const q = net(i);
    q.wires.push(i);
    ends(x).forEach((p, e) => {
      // the next dash of a chain line follows: an outline, not an end
      const k = x.axis === 'h' ? 0 : 1;
      const dir = e === 0 ? -1 : 1;
      const goesOn = open.some(
        (o) =>
          o.i !== i &&
          o.e !== e &&
          wires[o.i]!.axis === x.axis &&
          Math.min(dist(x.a, x.b), dist(wires[o.i]!.a, wires[o.i]!.b)) < 4 * u &&
          Math.abs(o.p[1 - k]! - p[1 - k]!) < t &&
          (o.p[k]! - p[k]!) * dir > 0 &&
          (o.p[k]! - p[k]!) * dir < 1.5 * u,
      );
      if (!touched[i]![e] && !goesOn) q.loose.push({ at: p, axis: x.axis, dir: e === 0 ? -1 : 1 });
    });
  });
  links.forEach((l, m) => {
    net(n + m).links.push(l);
    const tip = tips.get(m);
    if (tip) net(n + m).loose.push(tip);
  });
  for (const [k, l] of land) net(Number(k.split('|')[0])).landings.push(l);
  for (const q of nets.values()) {
    const total = q.wires.reduce((s, i) => s + dist(wires[i]!.a, wires[i]!.b), 0);
    const dashed = q.wires.reduce((s, i) => s + (wires[i]!.dash ? dist(wires[i]!.a, wires[i]!.b) : 0), 0);
    q.dash = dashed > 0.6 * total && total > 0;
  }
  // a tie or a main in line with a bar touches the end of the bar without a wire between
  const direct: Net[] = [];
  syms.forEach((b, i) => {
    if (!b.bar) return;
    for (const p of [b.bar.a, b.bar.b])
      for (const j of symBins.near(grow([p[0], p[1], p[0], p[1]], 0.4 * u))) {
        const s = syms[j]!;
        if (s.bar || s.kind === 'aux' || s.kind === 'end' || s.axis !== b.axis || gap(s.box, [p[0], p[1], p[0], p[1]]) > 0.35 * u) continue;
        const k = b.axis === 'h' ? 0 : 1;
        if (p[1 - k]! < s.box[1 - k]! - 0.1 * u || p[1 - k]! > s.box[3 - k]! + 0.1 * u) continue;
        direct.push({ wires: [], landings: [i, j].map((sym) => ({ sym, at: p, wire: -1 })), loose: [], dash: false, links: [] });
      }
  });
  return [...nets.values(), ...direct].filter((q) => q.landings.length || q.wires.length > 1);
}
