/**
 * Finds one-line symbols by their shape. Every size here is a multiple of `u`, the height of the
 * letters on the drawing, because symbols and letters are scaled together on a plot.
 *
 * Shapes follow ANSI Y32.2 / IEEE 315, with the common variants of North American drawings and a
 * few IEC 60617 ones (two circles for a transformer, a rectangle for a fuse).
 */
import type { LoadKind, NodeType } from '@openline3d/core';
import type { Budget } from '../limits';
import { Bins, boxOf, dist, gap, grow, hits, inside, join, mid, within, type Arc, type Box, type Circle, type Drawing, type Fill, type P, type Placed, type Seg } from '../drawing';
import { asTag, hint, isProse, read } from '../grammar';
import type { Line } from './words';

export type Axis = 'h' | 'v';

export interface Sym {
  /** `aux`: a meter, relay, ground, note or arrester. `end`: a terminal or arrow where the drawing stops. `box`: a box with no known meaning. */
  kind: NodeType | 'aux' | 'end' | 'box';
  what: string;
  box: Box;
  axis?: Axis;
  /** places where a wire should land; anywhere on the box when missing */
  ends?: P[];
  sure: number;
  load?: LoadKind;
  /** words inside the shape */
  words: Line[];
  drawout?: boolean;
  open?: boolean;
  /** a breaker drawn together with the contactor and the overload relay of a motor */
  starter?: boolean;
  placed?: Placed;
  bar?: { a: P; b: P; w: number } | undefined;
}

/** Something a wire runs through: a chevron, a current transformer, a small terminal, a hop. */
export interface Link {
  box: Box;
  axis?: Axis;
  what: 'chevron' | 'coil' | 'terminal' | 'hop';
}
export interface Enclosure {
  box: Box;
  dash: boolean;
}
export interface Shapes {
  syms: Sym[];
  links: Link[];
  dots: Circle[];
  /** boxes that could be the outline of a lineup */
  frames: Enclosure[];
  /** straight pieces that no symbol took */
  wires: Seg[];
  /** slanted lines, arcs and rings that nothing explains; one between two ends of a wire is a part in that wire */
  odd: Box[];
  /** slanted lines that belong to no symbol; one that joins the ends of two wires is a piece of wire */
  slants: Seg[];
}

export const lie = (s: { a: P; b: P }): Axis | null => {
  const dx = Math.abs(s.a[0] - s.b[0]),
    dy = Math.abs(s.a[1] - s.b[1]);
  if (dy <= 0.03 * dx + 0.02) return 'h';
  if (dx <= 0.03 * dy + 0.02) return 'v';
  return null;
};
const len = (s: { a: P; b: P }) => dist(s.a, s.b);
const segBox = (s: { a: P; b: P }): Box => [Math.min(s.a[0], s.b[0]), Math.min(s.a[1], s.b[1]), Math.max(s.a[0], s.b[0]), Math.max(s.a[1], s.b[1])];
const circleBox = (c: { c: P; r: number }): Box => [c.c[0] - c.r, c.c[1] - c.r, c.c[0] + c.r, c.c[1] + c.r];
const w = (b: Box) => b[2] - b[0];
const h = (b: Box) => b[3] - b[1];
const half = (a: P, b: P): P => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/**
 * Dashes that were plotted as separate short lines become one dashed line. Only runs with even
 * gaps count, so a row of symbols stays a row of symbols.
 */
export function joinDashes(d: Drawing, u: number, budget: Budget): void {
  const rows = new Map<string, number[]>();
  // the side of a box is not a dash: other lines leave from both of its ends
  const spot = (p: P) => `${Math.round((p[0] * 6) / u)},${Math.round((p[1] * 6) / u)}`;
  const upright = new Set<string>();
  const level = new Set<string>();
  for (const s of d.segs) {
    const l = lie(s);
    if (l && len(s) > 0.6 * u) for (const p of [s.a, s.b]) (l === 'h' ? level : upright).add(spot(p));
  }
  d.segs.forEach((s, i) => {
    const l = lie(s);
    if (!l || s.dash) return;
    const n = len(s);
    if (n > 14 * u || n < 0.05 * u) return;
    const cross = l === 'h' ? upright : level;
    if (n > 3 * u && cross.has(spot(s.a)) && cross.has(spot(s.b))) return;
    const k = `${l}${Math.round((l === 'h' ? s.a[1] : s.a[0]) * 5)}|${Math.round(s.w * 4)}|${s.color}`;
    const r = rows.get(k);
    if (r) r.push(i);
    else rows.set(k, [i]);
  });
  const specks = d.circles.filter((q) => q.r < 0.2 * u);
  const inGaps = (run: { i: number; s: [number, number] }[], c: 0 | 1) => {
    const o = d.segs[run[0]!.i]!.a[1 - c]!;
    const row = specks.filter((q) => Math.abs(q.c[1 - c]! - o) < 0.15 * u);
    return run.slice(1).map((r, n) => row.filter((q) => q.c[c]! > run[n]!.s[1] && q.c[c]! < r.s[0]));
  };
  /** Something is drawn in the gap from end to end: a ring, a winding, the two sides of a box. The pieces are then the wires between symbols. */
  const ringed = (a: P, b: P) => {
    const m = half(a, b);
    const g = dist(a, b);
    return d.circles.some((q) => q.r > 0.15 * u && dist(q.c, m) < 0.2 * g && Math.abs(2 * q.r - g) < 0.3 * g);
  };
  const holds = (a: P, b: P, c: 0 | 1) => {
    const m = half(a, b);
    const g = dist(a, b);
    const cross = c === 0 ? upright : level;
    return (
      g > 0.6 * u &&
      ((cross.has(spot(a)) && cross.has(spot(b))) ||
        d.circles.some((q) => q.r > 0.3 * u && dist(q.c, m) < 0.2 * g && Math.abs(2 * q.r - g) < 0.3 * g) ||
        d.arcs.some((q) => dist(q.mid, m) < g && gap(boxOf([q.p0, q.mid, q.p1]), [...m, ...m]) < 0.5 * g && dist(q.p0, q.p1) > 0.3 * u))
    );
  };
  const own = new Set<Circle>();
  const drop = new Set<number>();
  const add: Seg[] = [];
  for (const [k, ids] of rows) {
    budget.check();
    if (ids.length < 3) continue;
    const c = k[0] === 'h' ? 0 : 1;
    const span = (i: number): [number, number] => {
      const s = d.segs[i]!;
      return [Math.min(s.a[c], s.b[c]), Math.max(s.a[c], s.b[c])];
    };
    const pieces = ids.map((i) => ({ i, with: [] as number[], s: span(i) })).sort((a, b) => a.s[0] - b.s[0]);
    // two dashes that touch, at the corner where a second dashed line leaves, are one longer dash
    const usual = pieces.map((q) => q.s[1] - q.s[0]).sort((a, b) => a - b)[Math.floor(pieces.length / 2)]!;
    const list: typeof pieces = [];
    for (const q of pieces) {
      const l = list[list.length - 1];
      if (l && !l.with.length && Math.abs(q.s[0] - l.s[1]) < 0.03 * u && Math.max(l.s[1] - l.s[0], q.s[1] - q.s[0]) < 1.3 * usual) {
        l.with.push(q.i);
        l.s = [l.s[0], q.s[1]];
      } else list.push(q);
    }
    let run = [list[0]!];
    /** The short side of a dashed box: half a dash at each corner, a whole one between. */
    const side = (): boolean => {
      if (run.length !== 3) return false;
      const [p, m, q] = run.map((r) => r.s[1] - r.s[0]) as [number, number, number];
      const [g, f] = [run[1]!.s[0] - run[0]!.s[1], run[2]!.s[0] - run[1]!.s[1]];
      const o = d.segs[run[0]!.i]!.a[1 - c]!;
      const cross = c === 0 ? upright : level;
      const at = (v: number) => cross.has(spot(c === 0 ? [v, o] : [o, v]));
      return m > 1 * u && Math.abs(p - q) < 0.1 * m && p < 0.8 * m && Math.abs(g - f) < 0.1 * m && at(run[0]!.s[0]) && at(run[2]!.s[1]) && !at(run[1]!.s[0]) && !at(run[1]!.s[1]);
    };
    const close = () => {
      if (side()) {
        const s = d.segs[run[0]!.i]!;
        const o = s.a[1 - c]!;
        const [lo, hi] = [run[0]!.s[0], run[2]!.s[1]];
        run.forEach((r) => [r.i, ...r.with].forEach((i) => drop.add(i)));
        add.push({ ...s, a: c === 0 ? [lo, o] : [o, lo], b: c === 0 ? [hi, o] : [o, hi], dash: true });
      } else if (run.length >= 4) {
        const gaps = run.slice(1).map((r, n) => r.s[0] - run[n]!.s[1]);
        const sorted = [...gaps].sort((a, b) => a - b);
        const m = sorted[Math.floor(sorted.length / 2)]!;
        const even = gaps.filter((g) => Math.abs(g - m) < 0.35 * m + 0.05 * u).length;
        const lens = run.map((r) => r.s[1] - r.s[0]).sort((a, b) => a - b);
        const lm = lens[Math.floor(lens.length * 0.75)]!;
        const alike = lens.filter((x) => x > 0.6 * lm && x < 1.5 * lm).length;
        // a chain line has wide gaps with a dot in each; without the dots it must be all the more regular
        const wide = m >= 2.6 * u;
        const dots = inGaps(run, c);
        const dotted = dots.filter((q) => q.length).length > 0.6 * dots.length;
        const at = (r: { i: number }, v: number): P => (c === 0 ? [v, d.segs[r.i]!.a[1]] : [d.segs[r.i]!.a[0], v]);
        // a bus drawn from ring to ring is no dashed line, however many feeders it has
        if (run.slice(1).filter((r, n) => ringed(at(r, run[n]!.s[1]), at(r, r.s[0]))).length >= 0.5 * gaps.length) return;
        if (run.length < 9 && run.slice(1).filter((r, n) => holds(at(r, run[n]!.s[1]), at(r, r.s[0]), c)).length >= 0.5 * gaps.length) return;
        if (
          m > 0.05 * u &&
          even >= (wide ? 0.8 : 0.75) * gaps.length &&
          alike >= (wide ? 0.8 : 0.4) * run.length &&
          m < (wide ? (dotted ? 1.3 : 0.7) : 2.2) * lm &&
          (!wide || run.length >= 5)
        ) {
          const s = d.segs[run[0]!.i]!;
          const e = d.segs[run[run.length - 1]!.i]!;
          const lo = run[0]!.s[0],
            hi = run[run.length - 1]!.s[1];
          run.forEach((r) => [r.i, ...r.with].forEach((i) => drop.add(i)));
          // its dots are no junctions, also where a wire happens to cross one
          if (dotted) for (const q of dots.flat()) own.add(q);
          const o = c === 0 ? (s.a[1] + e.a[1]) / 2 : (s.a[0] + e.a[0]) / 2;
          add.push({ ...s, a: c === 0 ? [lo, o] : [o, lo], b: c === 0 ? [hi, o] : [o, hi], dash: true });
        }
      }
    };
    for (const it of list.slice(1)) {
      const last = run[run.length - 1]!.s;
      const g = it.s[0] - last[1];
      const [l0, l1] = [last[1] - last[0], it.s[1] - it.s[0]];
      const twins = l0 > 4 * u && Math.abs(l0 - l1) < 0.1 * l0;
      if (g > 0.02 * u && g < (twins ? 6 : 2.6) * u) run.push(it);
      else {
        close();
        run = [it];
      }
    }
    close();
  }
  if (add.length) d.segs = [...d.segs.filter((_, i) => !drop.has(i)), ...add];
  if (own.size) d.circles = d.circles.filter((q) => !own.has(q));
}

/** Everything on the page that can be asked for by place. */
export class Page {
  readonly u: number;
  readonly d: Drawing;
  readonly lines: Line[];
  readonly segs: Bins<number>;
  readonly arcs: Bins<number>;
  readonly circles: Bins<number>;
  readonly words: Bins<Line>;
  readonly usedSeg = new Set<number>();
  readonly usedArc = new Set<number>();
  readonly usedCircle = new Set<number>();
  readonly axis: (Axis | null)[];
  private readonly tick: () => void;
  constructor(d: Drawing, lines: Line[], u: number, tick: () => void = () => {}) {
    this.tick = tick;
    this.d = d;
    this.lines = lines;
    this.u = u;
    this.segs = new Bins(4 * u);
    this.arcs = new Bins(4 * u);
    this.circles = new Bins(4 * u);
    this.words = new Bins(6 * u);
    this.axis = d.segs.map(lie);
    d.segs.forEach((s, i) => this.segs.add(segBox(s), i));
    d.arcs.forEach((a, i) => this.arcs.add(boxOf([a.p0, a.mid, a.p1]), i));
    d.circles.forEach((c, i) => this.circles.add(circleBox(c), i));
    lines.forEach((l) => this.words.add(l.box, l));
  }
  segsIn(b: Box): number[] {
    this.tick();
    return this.segs.near(b).filter((i) => !this.usedSeg.has(i));
  }
  wordsIn(b: Box): Line[] {
    return this.words.near(b).filter((l) => inside(mid(l.box), b));
  }
  /** A line along `axis` that ends at p, or runs through it. */
  wireAt(p: P, axis: Axis, tol: number, not?: ReadonlySet<number>): number {
    const b = grow([p[0], p[1], p[0], p[1]], tol);
    let best = -1;
    let far = Infinity;
    for (const i of this.segsIn(b)) {
      if (this.axis[i] !== axis || not?.has(i)) continue;
      const s = this.d.segs[i]!;
      const g = Math.min(dist(s.a, p), dist(s.b, p), gap(segBox(s), [p[0], p[1], p[0], p[1]]) + 0.2 * tol);
      if (g < far && g <= tol * 1.5) {
        far = g;
        best = i;
      }
    }
    return best;
  }
  take(b: Box, o: { segs?: boolean; arcs?: boolean; circles?: boolean } = { segs: true, arcs: true, circles: true }): void {
    if (o.segs) for (const i of this.segsIn(b)) if (within(segBox(this.d.segs[i]!), b)) this.usedSeg.add(i);
    if (o.arcs)
      for (const i of this.arcs.near(b)) {
        const a = this.d.arcs[i]!;
        if (within(boxOf([a.p0, a.mid, a.p1]), b)) this.usedArc.add(i);
      }
    if (o.circles) for (const i of this.circles.near(b)) if (within(circleBox(this.d.circles[i]!), b)) this.usedCircle.add(i);
  }
}

/** Relay and meter names that stand in a circle or a small box. */
const METER =
  /^(A|V|W|PQ|PQM|KW|KWH|KWHR?|WH|WHM|AM|VM|AS|VS|PF|DM|DMM|EPM|PM|MFM|MM|CT|PT|VT|R|T|S|SS|GF|GFI|ST|SPD|TVSS|LA|SA|F|L|TB|J|N|X|P|K\d?|E|D|B|C|H|HOA|\d{2}[A-Z]{0,3}(\/\d{2}[A-Z]{0,3})*|\d{2}\/\d{2}[A-Z]*|LSIG?|RTD|TS|CPT|\d)$/i;
const BREAKER_NUMBER = /^(52(-?[A-Z0-9]{1,4})?|CB|ACB|VCB|BKR|252|152)$/i;

interface Rect {
  box: Box;
  dash: boolean;
  segs: number[];
}

interface Side {
  o: number;
  lo: number;
  hi: number;
  dash: boolean;
  ids: number[];
  /** where the two pieces of a line in pieces meet */
  joint?: number;
}

/** Every level or upright line, and besides them the lines that were drawn in pieces: a box is often begun where its wire lands. */
function sidesOf(pg: Page, axis: Axis): Side[] {
  const { d, u } = pg;
  const k = axis === 'h' ? 0 : 1;
  const rows = new Map<number, Side[]>();
  const out: Side[] = [];
  d.segs.forEach((s, i) => {
    if (pg.axis[i] !== axis) return;
    const one: Side = { o: s.a[1 - k]!, lo: Math.min(s.a[k]!, s.b[k]!), hi: Math.max(s.a[k]!, s.b[k]!), dash: !!s.dash, ids: [i] };
    out.push(one);
    if (len(s) < 0.4 * u) return;
    const r = Math.round((one.o * 20) / u);
    const l = rows.get(r);
    if (l) l.push(one);
    else rows.set(r, [one]);
  });
  for (const row of rows.values()) {
    row.sort((p, q) => p.lo - q.lo);
    for (let i = 0; i + 1 < row.length; i++) {
      const [p, q] = [row[i]!, row[i + 1]!];
      if (p.dash || q.dash || Math.abs(q.lo - p.hi) > 0.05 * u || Math.abs(d.segs[p.ids[0]!]!.w - d.segs[q.ids[0]!]!.w) > 0.05 * u) continue;
      out.push({ o: p.o, lo: p.lo, hi: q.hi, dash: false, ids: [...p.ids, ...q.ids], joint: p.hi });
    }
  }
  return out;
}

/** Four-sided boxes, drawn in one go or as four separate lines. */
function rects(pg: Page, budget: Budget): Rect[] {
  const { d, u } = pg;
  const out: Rect[] = [];
  const seen = new Set<string>();
  const put = (box: Box, dash: boolean, segs: number[]) => {
    if (w(box) < 0.35 * u || h(box) < 0.35 * u) return;
    const k = box.map((x) => Math.round((x * 3) / u)).join();
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ box, dash, segs });
  };
  const paths = new Map<number, number[]>();
  d.segs.forEach((s, i) => {
    if (!pg.axis[i]) return;
    const l = paths.get(s.path);
    if (l) l.push(i);
    else paths.set(s.path, [i]);
  });
  for (const ids of paths.values()) {
    if (ids.length < 4 || ids.length > 5) continue;
    const box = boxOf(ids.flatMap((i) => [d.segs[i]!.a, d.segs[i]!.b]));
    const total = ids.reduce((t, i) => t + len(d.segs[i]!), 0);
    const edge = ids.every((i) => {
      const s = d.segs[i]!;
      const t = 0.1 * u;
      return pg.axis[i] === 'h' ? Math.min(Math.abs(s.a[1] - box[1]), Math.abs(s.a[1] - box[3])) < t : Math.min(Math.abs(s.a[0] - box[0]), Math.abs(s.a[0] - box[2])) < t;
    });
    if (edge && Math.abs(total - 2 * (w(box) + h(box))) < 0.06 * total) put(box, d.segs[ids[0]!]!.dash, ids);
  }
  // four lines: two level ones of one length above each other, and an upright at both ends
  const t = 0.22 * u;
  const sides = { h: sidesOf(pg, 'h'), v: sidesOf(pg, 'v') };
  const level = new Map<string, Side[]>();
  for (const s of sides.h) {
    if (s.hi - s.lo < 0.5 * u) continue;
    const k = `${Math.round(s.lo / u)},${Math.round(s.hi / u)}`;
    const l = level.get(k);
    if (l) l.push(s);
    else level.set(k, [s]);
  }
  const uprights = new Bins<Side>(8 * u);
  for (const s of sides.v) uprights.add([s.o, s.lo, s.o, s.hi], s);
  const upright = (x: number, y0: number, y1: number): Side | undefined =>
    uprights.near([x - t, (y0 + y1) / 2 - t, x + t, (y0 + y1) / 2 + t]).find((s) => Math.abs(s.o - x) <= t && s.lo < y0 + t && s.hi > y1 - t);
  for (const [k, own] of level) {
    budget.check();
    const [a, b] = k.split(',').map(Number) as [number, number];
    const others: Side[] = [];
    for (const p of [a - 1, a, a + 1]) for (const q of [b - 1, b, b + 1]) others.push(...(level.get(`${p},${q}`) ?? []));
    if (others.length > 200) continue;
    for (const s of own) {
      const under = others.filter((q) => q.o > s.o + 0.3 * u && Math.abs(q.lo - s.lo) < t && Math.abs(q.hi - s.hi) < t).sort((p, q) => p.o - q.o);
      const slim = s.hi - s.lo < 2.7 * u;
      for (const q of under.slice(0, slim ? 3 : 2)) {
        const [l, r] = [upright(s.lo, s.o, q.o), upright(s.hi, s.o, q.o)];
        if (l && r) {
          // two boxes side by side make a wide one too, but then a wall goes in from where the pieces meet
          const wall = ([s, q, l, r] as Side[]).some((x, n) => {
            if (x.joint === undefined) return false;
            if (slim || q.o - s.o < 2 * u) return true;
            const p: P = n < 2 ? [x.joint, x.o] : [x.o, x.joint];
            const box: Box = [s.lo + 0.3 * u, s.o + 0.3 * u, s.hi - 0.3 * u, q.o - 0.3 * u];
            return pg.segs.near(grow([...p, ...p], 0.15 * u)).some((i) => pg.axis[i] && !x.ids.includes(i) && hits(segBox(d.segs[i]!), box));
          });
          if (wall) continue;
          put([s.lo, s.o, s.hi, q.o], s.dash && q.dash, [...s.ids, ...q.ids, ...l.ids, ...r.ids]);
          // the caps of a fuse make small cells of their own; the whole fuse is wanted too
          if (!slim) break;
        }
      }
    }
  }
  return out;
}

/** Closed rings of slanted lines: diamonds, hexagons, triangles. */
function rings(pg: Page): { box: Box; n: number; segs: number[] }[] {
  const { d, u } = pg;
  const key = (p: P) => `${Math.round((p[0] * 8) / u)},${Math.round((p[1] * 8) / u)}`;
  const at = new Map<string, number[]>();
  const pool: number[] = [];
  d.segs.forEach((s, i) => {
    const l = len(s);
    if (l < 0.25 * u || l > 6 * u || pg.usedSeg.has(i)) return;
    if (pg.axis[i] && l > 4.5 * u) return;
    pool.push(i);
    for (const p of [s.a, s.b]) {
      const k = key(p);
      const q = at.get(k);
      if (q) q.push(i);
      else at.set(k, [i]);
    }
  });
  const out: { box: Box; n: number; segs: number[] }[] = [];
  const done = new Set<number>();
  for (const i of pool) {
    if (pg.axis[i] || done.has(i)) continue;
    const s = d.segs[i]!;
    const ids = [i];
    let tip = key(s.b);
    const home = key(s.a);
    while (tip !== home && ids.length < 9) {
      const last = ids[ids.length - 1]!;
      let next = (at.get(tip) ?? []).filter((k) => k !== last && !ids.includes(k));
      if (next.length > 1) next = next.filter((k) => !pg.axis[k] || d.segs[k]!.path === s.path);
      if (next.length !== 1) break;
      const q = d.segs[next[0]!]!;
      ids.push(next[0]!);
      tip = key(q.a) === tip ? key(q.b) : key(q.a);
    }
    if (tip !== home || ids.length < 3 || ids.length > 8) continue;
    const ls = ids.map((k) => len(d.segs[k]!));
    if (Math.max(...ls) > 2.6 * Math.min(...ls)) continue;
    ids.forEach((k) => done.add(k));
    out.push({ box: boxOf(ids.flatMap((k) => [d.segs[k]!.a, d.segs[k]!.b])), n: ids.length, segs: ids });
  }
  return out;
}

interface Coil {
  box: Box;
  axis: Axis;
  n: number;
  arcs: number[];
  segs: number[];
}

/** Windings: a row of half circles, or a zigzag. */
function coils(pg: Page): Coil[] {
  const { d, u } = pg;
  const out: Coil[] = [];
  const ok = (a: Arc) => a.r > 0.12 * u && a.r < 2.4 * u && a.sweep > 1.5 && a.sweep < 4.6;
  const used = new Set<number>();
  d.arcs.forEach((a, i) => {
    if (!ok(a) || used.has(i) || pg.usedArc.has(i)) return;
    const row = [i];
    used.add(i);
    for (let grew = true; grew; ) {
      grew = false;
      for (const end of [row[0]!, row[row.length - 1]!]) {
        const e = d.arcs[end]!;
        for (const j of pg.arcs.near(grow(circleBox(e), 0.6 * e.r))) {
          const b = d.arcs[j]!;
          if (used.has(j) || !ok(b) || b.r > 1.35 * e.r || b.r < e.r / 1.35) continue;
          const cd = dist(b.c, e.c);
          const touch = Math.min(dist(b.p0, e.p0), dist(b.p0, e.p1), dist(b.p1, e.p0), dist(b.p1, e.p1));
          if (cd < 1.1 * e.r || cd > 2.7 * e.r || touch > 0.5 * e.r) continue;
          const l = lie({ a: b.c, b: e.c });
          if (!l) continue;
          // both must bulge to the same side of the row
          const k = l === 'h' ? 1 : 0;
          if (Math.sign(b.mid[k]! - b.c[k]!) !== Math.sign(e.mid[k]! - e.c[k]!)) continue;
          if (row.length > 1 && lie({ a: d.arcs[row[0]!]!.c, b: b.c }) !== l) continue;
          used.add(j);
          if (end === row[0]) row.unshift(j);
          else row.push(j);
          grew = true;
          break;
        }
        if (grew) break;
      }
    }
    if (row.length < 2) {
      used.delete(i);
      return;
    }
    const axis = lie({ a: d.arcs[row[0]!]!.c, b: d.arcs[row[row.length - 1]!]!.c }) ?? 'h';
    out.push({ box: boxOf(row.flatMap((k) => [d.arcs[k]!.p0, d.arcs[k]!.mid, d.arcs[k]!.p1])), axis, n: row.length, arcs: row, segs: [] });
  });

  // zigzags
  const key = (p: P) => `${Math.round((p[0] * 10) / u)},${Math.round((p[1] * 10) / u)}`;
  const at = new Map<string, number[]>();
  const slant: number[] = [];
  d.segs.forEach((s, i) => {
    const l = len(s);
    if (pg.axis[i] || l < 0.2 * u || l > 3 * u || pg.usedSeg.has(i) || s.dash) return;
    slant.push(i);
    for (const p of [s.a, s.b]) {
      const q = at.get(key(p));
      if (q) q.push(i);
      else at.set(key(p), [i]);
    }
  });
  const seen = new Set<number>();
  for (const i of slant) {
    if (seen.has(i)) continue;
    const pts: P[] = [d.segs[i]!.a, d.segs[i]!.b];
    const ids = [i];
    seen.add(i);
    for (const end of [1, 0])
      for (;;) {
        const tip = end ? pts[pts.length - 1]! : pts[0]!;
        const all = at.get(key(tip)) ?? [];
        const next = all.filter((k) => !seen.has(k));
        if (all.length !== 2 || next.length !== 1 || ids.length > 30) break;
        const s = d.segs[next[0]!]!;
        const far = key(s.a) === key(tip) ? s.b : s.a;
        seen.add(next[0]!);
        ids.push(next[0]!);
        if (end) pts.push(far);
        else pts.unshift(far);
      }
    if (ids.length < 4) continue;
    const box = boxOf(pts);
    const axis: Axis = w(box) >= h(box) ? 'h' : 'v';
    const [c, o] = axis === 'h' ? [0, 1] : [1, 0];
    let turns = 0,
      back = 0;
    for (let k = 1; k < pts.length; k++) {
      if (k > 1 && Math.sign(pts[k]![o]! - pts[k - 1]![o]!) !== Math.sign(pts[k - 1]![o]! - pts[k - 2]![o]!)) turns++;
      if (Math.sign(pts[k]![c]! - pts[k - 1]![c]!) !== Math.sign(pts[pts.length - 1]![c]! - pts[0]![c]!)) back++;
    }
    if (turns < 3 || back > 0) continue;
    out.push({ box, axis, n: Math.floor((turns + 1) / 2), arcs: [], segs: ids });
  }
  return out;
}

export function findShapes(pg: Page, budget: Budget): Shapes {
  const { d, u } = pg;
  const syms: Sym[] = [];
  const links: Link[] = [];
  const free = (b: Box, s: readonly Sym[] = syms) => !s.some((x) => hits(x.box, b) && inside(mid(b), x.box));

  // ---------------------------------------------------------------- named blocks
  for (const p of d.placed) {
    const t = p.attrs.TYPE || p.name;
    const known = blockKind(t, p);
    if (!known) continue;
    syms.push({ kind: known.type, what: 'block', box: p.box, sure: known.sure, words: pg.wordsIn(p.box), placed: p, ...(known.load ? { load: known.load } : {}) });
  }

  // ---------------------------------------------------------------- small rings that were drawn with a few straight pieces
  for (const r of rings(pg)) {
    const [bw, bh] = [w(r.box), h(r.box)];
    if (r.n < 7 || Math.max(bw, bh) > 1.6 * u || Math.abs(bw - bh) > 0.15 * bw || pg.wordsIn(r.box).length) continue;
    r.segs.forEach((i) => pg.usedSeg.add(i));
    const c: Circle = { c: mid(r.box), r: (bw + bh) / 4, w: d.segs[r.segs[0]!]!.w, dash: false, color: d.segs[r.segs[0]!]!.color, filled: false };
    pg.circles.add(circleBox(c), d.circles.push(c) - 1);
  }

  // a small ring that the pen closed with a blot is one arc of nearly a full turn; one that is all ink is a dot, and stays out
  d.arcs.forEach((a, i) => {
    if (a.sweep < 5 || a.r > 0.8 * u || a.r < 1.3 * a.w || dist(a.p0, a.p1) > 1.1 * a.r) return;
    pg.usedArc.add(i);
    const c: Circle = { c: a.c, r: a.r, w: a.w, dash: false, color: a.color, filled: false };
    pg.circles.add(circleBox(c), d.circles.push(c) - 1);
  });

  // ---------------------------------------------------------------- dots
  const dots: Circle[] = [];
  const bridges: Seg[] = [];
  /** a small ring that the pen all but fills, where a level and an upright line meet and no blade starts */
  const inked = (c: Circle, i: number) => {
    if (
      c.r > 0.45 * u ||
      !(c.r <= 1.15 * c.w || pg.circles.near(grow([...c.c, ...c.c], c.r)).some((j) => j !== i && d.circles[j]!.r < 0.5 * c.r && dist(d.circles[j]!.c, c.c) < 0.3 * c.r))
    )
      return false;
    const ways = new Set<Axis>();
    for (const j of pg.segs.near(grow([...c.c, ...c.c], 1.3 * c.r))) {
      const s = d.segs[j]!;
      const lies = pg.axis[j];
      if (dist(s.a, s.b) < 2.5 * c.r || (lies ? gap(segBox(s), [...c.c, ...c.c]) : Math.min(dist(s.a, c.c), dist(s.b, c.c))) > 1.3 * c.r) continue;
      if (!lies) return false;
      ways.add(lies);
    }
    return ways.size === 2;
  };
  /** a ball at the end of one wire with a motor or a pump written under it is that machine, no junction */
  const machine = (c: Circle): Line[] | null => {
    if (!c.filled || c.r < 0.45 * u || c.r > 2 * u) return null;
    // the lead points at the middle; strokes along the rim are the feet of the machine
    const leads = pg.segs.near(grow(circleBox(c), 0.1 * u)).filter((j) => {
      const q = d.segs[j]!;
      const k = pg.axis[j] === 'h' ? 1 : 0;
      return pg.axis[j] && len(q) > 1.5 * c.r && Math.abs(q.a[k]! - c.c[k]!) < 0.4 * c.r;
    });
    if (leads.length !== 1 || Math.min(dist(d.segs[leads[0]!]!.a, c.c), dist(d.segs[leads[0]!]!.b, c.c)) > 1.2 * c.r) return null;
    const words = pg.wordsIn(grow(circleBox(c), 5 * u)).filter((l) => hint(l.s)?.type === 'load' && ['motor', 'pump', 'fan', 'chiller'].includes(hint(l.s)!.load ?? ''));
    return words.length ? words : null;
  };
  d.circles.forEach((c, i) => {
    const what = machine(c);
    if (what) {
      const box = circleBox(c);
      syms.push({ kind: 'load', what: 'ball', box, sure: 0.6, words: [], load: hint(what[0]!.s)!.load });
      d.circles.forEach((q, j) => dist(q.c, c.c) < 0.3 * c.r && Math.abs(q.r - c.r) < 0.3 * c.r && pg.usedCircle.add(j));
      pg.take(grow(box, 0.05 * u));
      return;
    }
    if (pg.usedCircle.has(i)) return;
    if ((c.filled && c.r <= 0.75 * u) || inked(c, i)) {
      dots.push(c);
      pg.usedCircle.add(i);
    }
  });

  // ---------------------------------------------------------------- boxes
  const pageArea = d.w * d.h;
  const all = rects(pg, budget).filter((r) => w(r.box) * h(r.box) < 0.55 * pageArea);
  all.sort((a, b) => w(a.box) * h(a.box) - w(b.box) * h(b.box));
  const boxBins = new Bins<Rect>(8 * u);
  all.forEach((r) => boxBins.add(r.box, r));
  const table = cellsOfTables(all, boxBins, u);
  for (const t of tableAreas(table, u)) for (const i of pg.segsIn(t)) if (pg.axis[i] && within(segBox(d.segs[i]!), t)) pg.usedSeg.add(i);
  /** words in a box that are not in a smaller box inside it */
  const own = (r: Rect): Line[] => {
    const smaller = boxBins.near(r.box).filter((q) => q !== r && within(q.box, grow(r.box, 0.1 * u)) && w(q.box) * h(q.box) < 0.9 * w(r.box) * h(r.box));
    return pg.wordsIn(r.box).filter((l) => !smaller.some((q) => inside(mid(l.box), q.box)));
  };
  const take = (r: Rect) => {
    r.segs.forEach((i) => pg.usedSeg.add(i));
  };

  // boxes that say what they are: ATS, UPS, PDU, panel
  for (const part of all) {
    budget.check();
    // `PANEL` over a line across the box and `A` under it: the name stands in both halves
    const r =
      boxBins.near(part.box).find(
        (q) =>
          q !== part &&
          !q.dash &&
          h(q.box) > 1.2 * h(part.box) &&
          h(q.box) < 6 * h(part.box) &&
          Math.abs(q.box[0] - part.box[0]) < 0.6 * u &&
          Math.abs(q.box[2] - part.box[2]) < 0.6 * u &&
          Math.abs(q.box[1] - part.box[1]) < 0.3 * u &&
          /^(PANEL|PNL|SWBD|MCC|SWITCHBOARD|TRANSFORMER|XFMR)\.?$/i.test(
            own(part)
              .map((l) => l.s)
              .join(' '),
          ) &&
          pg.wordsIn(q.box).length <= 6,
      ) ?? part;
    if (r !== part) r.segs = [...r.segs, ...part.segs];
    if (table.has(r) || w(r.box) < 1.6 * u || h(r.box) < 1.2 * u || w(r.box) > 60 * u || h(r.box) > 60 * u) continue;
    if (!free(r.box)) continue;
    const words = r === part ? own(r) : pg.wordsIn(r.box);
    const text = words.map((l) => l.s).join(' ');
    // a transfer switch drawn as contacts, with N and E at the two that bring power
    if (
      words.length <= 8 &&
      Math.max(w(r.box), h(r.box)) < 26 * u &&
      words.some((l) => /^(N|NORM(AL)?)$/i.test(l.s)) &&
      words.some((l) => /^(E|EM|EMERG(ENCY)?|S|STANDBY)$/i.test(l.s))
    ) {
      const contacts = pg.circles.near(r.box).filter((i) => inside(d.circles[i]!.c, r.box) && d.circles[i]!.r < 0.9 * u).length;
      if (contacts >= 3) {
        take(r);
        pg.take(grow(r.box, 0.05 * u));
        syms.push({ kind: 'ats', what: 'contacts', box: r.box, sure: 0.75, words: [] });
        continue;
      }
    }
    if (!text || text.length > 160) continue;
    if (/\b(GROUND|GRD|GND|NEUT(RAL)?)\.?\s+BUS\b/i.test(text) && h(r.box) < 5 * u) {
      take(r);
      syms.push({ kind: 'aux', what: 'ground-bus', box: r.box, sure: 0.8, words });
      continue;
    }
    // a terminal bar for ground or neutral, or the disconnect of the neutral
    if (/^(G|GND|GRD|GROUND|NEUT(RAL)?|S ?[/]? ?N|SN)$/i.test(text) && Math.max(w(r.box), h(r.box)) < 6 * u) {
      take(r);
      syms.push({ kind: 'aux', what: 'ground-bus', box: r.box, sure: 0.7, words });
      continue;
    }
    // a case with a row of device numbers in it is a protection relay, whatever its title says
    const numbers = pg.wordsIn(r.box).flatMap((l) => (/^[\dA-Z/, &-]+$/.test(l.s) ? l.s.split(/[, &]+/) : []));
    if (numbers.filter((t) => /^\d{2}[A-Z]{0,2}(\/\d{2}[A-Z]?)*$/.test(t)).length >= 3 && !r.dash && !holdsGear(pg, r.box)) {
      take(r);
      pg.take(grow(r.box, 0.05 * u));
      syms.push({ kind: 'aux', what: 'relays', box: r.box, sure: 0.8, words: pg.wordsIn(r.box) });
      continue;
    }
    const k = hint(text);
    if (!k || k.sure < 0.7) continue;
    if (!['ats', 'sts', 'ups', 'pdu', 'battery', 'panel', 'generator', 'utility', 'load', 'bus', 'transformer'].includes(k.type)) continue;
    const large = w(r.box) > 26 * u || h(r.box) > 26 * u;
    const lineup = k.type === 'bus' || k.type === 'panel';
    // in a DXF the gear inside is blocks, which are symbols already and no longer lines
    const gear = holdsGear(pg, r.box) || syms.some((s) => s.placed && s.kind !== 'aux' && within(s.box, r.box));
    if ((r.dash || large || lineup) && gear) continue;
    if (r.dash && large) continue;
    take(r);
    pg.take(grow(r.box, 0.05 * u));
    syms.push({ kind: k.type === 'bus' ? 'panel' : k.type, what: 'named-box', box: r.box, sure: r.dash ? 0.6 : 0.85, words, ...(k.load ? { load: k.load } : {}) });
  }

  // ---------------------------------------------------------------- rings
  for (const r of rings(pg)) {
    if (!free(r.box)) continue;
    const words = pg.wordsIn(r.box);
    const wide = w(r.box),
      tall = h(r.box);
    if (r.n >= 5 && Math.abs(wide - tall) < 0.35 * Math.max(wide, tall)) {
      r.segs.forEach((i) => pg.usedSeg.add(i));
      syms.push({ kind: 'aux', what: 'keyed-note', box: r.box, sure: 0.9, words });
    } else if (r.n === 4 && Math.abs(wide - tall) < 0.3 * wide && r.segs.every((i) => !pg.axis[i])) {
      const inner = grow(r.box, 0.02 * u);
      const marks = pg.segsIn(inner).filter((i) => !r.segs.includes(i) && within(segBox(d.segs[i]!), inner) && len(d.segs[i]!) < 0.8 * wide);
      if (wide > 1.8 * u && marks.length >= 2) {
        pg.take(inner);
        const c = mid(r.box);
        syms.push({
          kind: 'sts',
          what: 'static-switch',
          box: r.box,
          sure: 0.65,
          words,
          ends: [
            [r.box[0], c[1]],
            [r.box[2], c[1]],
            [c[0], r.box[1]],
            [c[0], r.box[3]],
          ],
        });
      } else if (!words.length && wide < 3 * u) {
        r.segs.forEach((i) => pg.usedSeg.add(i));
        syms.push({ kind: 'end', what: 'terminal', box: r.box, sure: 0.6, words });
      } else if (words.length) {
        r.segs.forEach((i) => pg.usedSeg.add(i));
        syms.push({ kind: 'aux', what: 'note', box: r.box, sure: 0.7, words });
      }
    } else if (r.n === 3 && wide < 4.6 * u && tall < 4.6 * u) {
      const flat = r.segs.filter((i) => pg.axis[i]).length;
      if (flat !== 1) continue;
      r.segs.forEach((i) => pg.usedSeg.add(i));
      syms.push({ kind: 'end', what: 'arrow', box: r.box, sure: 0.5, words });
    }
  }
  for (const f of d.fills) {
    if (f.pts.length === 3 && Math.max(w(f.box), h(f.box)) < 4 * u && Math.min(w(f.box), h(f.box)) < 2 * u && w(f.box) > 0.15 * u && free(f.box) && headOfWire(pg, f))
      syms.push({ kind: 'end', what: 'arrowhead', box: f.box, sure: 0.5, words: [] });
  }

  // ---------------------------------------------------------------- windings and transformers
  const rows = coils(pg);
  const paired = new Set<Coil>();
  for (const a of rows) {
    if (paired.has(a)) continue;
    let best: Coil | null = null;
    let near = Infinity;
    for (const b of rows) {
      if (b === a || paired.has(b) || b.axis !== a.axis) continue;
      const [c, o] = a.axis === 'h' ? [0, 1] : [1, 0];
      const over = Math.min(a.box[c + 2]!, b.box[c + 2]!) - Math.max(a.box[c]!, b.box[c]!);
      const least = Math.min(a.box[c + 2]! - a.box[c]!, b.box[c + 2]! - b.box[c]!);
      const g = Math.max(a.box[o]!, b.box[o]!) - Math.min(a.box[o + 2]!, b.box[o + 2]!);
      if (over < 0.6 * least || g > 3 * u || g < -0.7 * least) continue;
      const off = Math.abs(mid(a.box)[o]! - mid(b.box)[o]!);
      if (off < 0.1 * u) continue;
      if (off < near) {
        near = off;
        best = b;
      }
    }
    if (!best) continue;
    paired.add(a).add(best);
    const box = join(a.box, best.box);
    for (const r of [a, best]) {
      r.arcs.forEach((i) => pg.usedArc.add(i));
      r.segs.forEach((i) => pg.usedSeg.add(i));
    }
    // core lines between the windings
    for (const i of pg.segsIn(grow(box, 0.4 * u))) {
      const s = d.segs[i]!;
      if (pg.axis[i] === a.axis && within(segBox(s), grow(box, 0.4 * u))) pg.usedSeg.add(i);
    }
    const c = mid(box);
    const axis: Axis = a.axis === 'h' ? 'v' : 'h';
    syms.push({
      kind: 'transformer',
      what: 'windings',
      box,
      axis,
      ends:
        axis === 'v'
          ? [
              [c[0], box[1]],
              [c[0], box[3]],
            ]
          : [
              [box[0], c[1]],
              [box[2], c[1]],
            ],
      sure: Math.min(a.n, best.n) >= 3 ? 0.9 : 0.75,
      words: [],
    });
  }
  for (const r of rows) {
    if (paired.has(r)) continue;
    r.arcs.forEach((i) => pg.usedArc.add(i));
    if (r.arcs.length) links.push({ box: r.box, axis: r.axis, what: 'coil' });
  }

  // ---------------------------------------------------------------- circles
  const rounds = d.circles.map((c, i) => ({ c, i })).filter(({ c, i }) => !c.filled && !pg.usedCircle.has(i));
  const terminals: { c: Circle; i: number }[] = [];
  for (const o of rounds) {
    const { c, i } = o;
    if (pg.usedCircle.has(i)) continue;
    const box = circleBox(c);
    const words = pg.wordsIn(box);
    if (c.r <= 1.1 * u && !words.length && !pg.arcs.near(box).some((k) => within(boxOf([d.arcs[k]!.p0, d.arcs[k]!.mid, d.arcs[k]!.p1]), box))) {
      terminals.push(o);
      continue;
    }
    if (c.r > 9 * u || !free(box)) continue;
    // two rings that overlap are a transformer in the IEC style
    const twin = rounds.find((q) => q.i !== i && !pg.usedCircle.has(q.i) && Math.abs(q.c.r - c.r) < 0.15 * c.r && dist(q.c.c, c.c) > 0.5 * c.r && dist(q.c.c, c.c) < 1.75 * c.r);
    if (twin && !words.length) {
      const axis = lie({ a: c.c, b: twin.c.c });
      if (axis) {
        pg.usedCircle.add(i).add(twin.i);
        const b = join(box, circleBox(twin.c));
        const m = mid(b);
        const big = c.r > 0.9 * u;
        syms.push({
          kind: 'transformer',
          what: 'two-circles',
          box: b,
          axis,
          ends:
            axis === 'v'
              ? [
                  [m[0], b[1]],
                  [m[0], b[3]],
                ]
              : [
                  [b[0], m[1]],
                  [b[2], m[1]],
                ],
          sure: big ? 0.85 : 0.55,
          words: [],
        });
        continue;
      }
    }
    pg.usedCircle.add(i);
    for (const q of rounds) if (q.i !== i && dist(q.c.c, c.c) < 0.15 * c.r && q.c.r < c.r) pg.usedCircle.add(q.i);
    const text = [...words]
      .sort((a, b) => a.box[1] - b.box[1])
      .map((l) => l.s)
      .join(' ')
      .trim();
    const up = text.toUpperCase();
    const sine = pg.arcs.near(box).filter((k) => within(boxOf([d.arcs[k]!.p0, d.arcs[k]!.mid, d.arcs[k]!.p1]), box));
    const add = (kind: Sym['kind'], what: string, sure: number, load?: LoadKind) => syms.push({ kind, what, box, sure, words, ...(load ? { load } : {}) });
    const inner = pg.segsIn(box).filter((k) => within(segBox(d.segs[k]!), grow(box, 0.1 * c.r)));
    const rated = read(text);
    pg.take(grow(box, 0.05 * c.r));
    if (/^(~|=)?\s*(G|GEN|EG|DG|GS|GENERATOR)([- ]*(#|NO\.?)? ?\d*|\s*[13]?\s*~)$/.test(up) || /\bGEN(ERATOR|SET)?\b/.test(up)) add('generator', 'g-circle', 0.93);
    else if (/^(U|UTIL|UTILITY)$/.test(up)) add('utility', 'u-circle', 0.93);
    // `M 3~` is how motors are marked after IEC 60617
    else if (/^(M|M-?\d+|M\s*[13]?\s*(~|PH|Ø))$/.test(up)) add('load', 'm-circle', 0.8, 'motor');
    else if (/^(P|EF|SF|RF|CWP|HWP|CHWP|PUMP|FAN|MTR)[- ]?\d{1,3}[A-Z]?$/.test(up)) add('load', 'hp-circle', 0.65, 'motor');
    else if (hint(up)?.type === 'generator' && c.r > 1.5 * u) add('generator', 'g-circle', 0.75);
    else if (/^[#_X]+\s*HP$/.test(up)) add('load', 'hp-circle', 0.7, 'motor');
    else if (/^\d+(\.\d+)?([/]\d+)?\s*(HP|KW)?$/.test(up) && (/HP|KW/.test(up) || c.r > 1.5 * u) && !/^(24|25|27|32|46|47|49|50|51|52|59|63|67|79|81|86|87)$/.test(up))
      add('load', 'hp-circle', /HP|KW/.test(up) ? 0.85 : 0.55, 'motor');
    else if (rated.hp || rated.rating.kw) add('load', 'hp-circle', rated.hp ? 0.85 : 0.6, 'motor');
    else if (/^(AC|~|V~|[13]~)$/.test(up)) add('utility', 'ac-circle', 0.6);
    else if (!text && crossed(pg, box, inner)) add('load', 'lamp', 0.75, 'lighting');
    else if (!text && sine.length >= 2 && c.r > 1.2 * u) add('utility', 'sine-circle', 0.7);
    else if (!text && (c.r > 1.6 * u || (c.r > 1.1 * u && inner.length >= 2))) add('box', 'circle', 0.3);
    else add('aux', METER.test(up) ? 'meter' : 'circle', 0.7);
  }

  // ---------------------------------------------------------------- three contacts and one blade: a transfer switch
  const moved = new Set<Circle>();
  // where the name of one stands beside them, the contacts can be dots and the blade can be in pieces
  const transfer = pg.lines.filter((l) => /^(\(\w+\)\s*)?(ATS|MTS|TRANSFER SW)/i.test(l.s) && !isProse(l.s));
  const contacts = transfer.length
    ? [
        ...terminals,
        ...d.circles
          .map((c, i) => ({ c, i }))
          .filter(
            ({ c, i }) => c.filled && c.r > 0.1 * u && c.r < 0.6 * u && (!pg.usedCircle.has(i) || dots.includes(c)) && transfer.some((l) => gap(l.box, circleBox(c)) < 9 * u),
          ),
      ]
    : terminals;
  for (const t of contacts)
    for (const q of contacts) {
      const axis = lie({ a: t.c.c, b: q.c.c });
      const D = dist(t.c.c, q.c.c);
      const k = axis === 'h' ? 0 : 1;
      if (t === q || !axis || q.c.c[k] < t.c.c[k] || D < 1.2 * u || D > 10 * u || Math.abs(q.c.r - t.c.r) > 0.2 * t.c.r || moved.has(t.c) || moved.has(q.c)) continue;
      const m = half(t.c.c, q.c.c);
      const third = contacts.find((x) => {
        const [along, off] = [Math.abs(x.c.c[k] - m[k]), Math.abs(x.c.c[1 - k]! - m[1 - k]!)];
        return x !== t && x !== q && !moved.has(x.c) && Math.abs(x.c.r - t.c.r) < 0.2 * t.c.r && along < 0.3 * D && off > 0.4 * D && off < 1.3 * D;
      });
      if (!third) continue;
      const box = [t, q, third].map((x) => circleBox(x.c)).reduce(join);
      const r = t.c.r + 0.35 * u;
      const blade = pg.segsIn(box).filter((n) => {
        const s = d.segs[n]!;
        return (
          !pg.axis[n] && len(s) > 0.5 * D && len(s) < 1.6 * D && within(segBox(s), grow(box, 0.4 * u)) && [t, q, third].some((x) => dist(x.c.c, s.a) < r || dist(x.c.c, s.b) < r)
        );
      });
      const arc = pg.arcs.near(box).some((n) => !pg.usedArc.has(n) && dist(d.arcs[n]!.p0, d.arcs[n]!.p1) > 0.4 * D);
      const named = transfer.some((l) => gap(l.box, box) < 5 * u);
      if (blade.length === 0 && named) {
        // the blade in pieces: each lies slanted between the contacts
        blade.push(...pg.segsIn(box).filter((n) => !pg.axis[n] && len(d.segs[n]!) < 1.6 * D && within(segBox(d.segs[n]!), grow(box, 0.4 * u))));
        if (!blade.length) continue;
      } else if (blade.length !== 1 || t.c.filled) {
        if (!named || !blade.length) continue;
      }
      if (arc || !free(box)) continue;
      blade.forEach((n) => pg.usedSeg.add(n));
      for (const x of [t, q, third]) {
        moved.add(x.c);
        pg.usedCircle.add(x.i);
      }
      syms.push({ kind: 'ats', what: 'three-contacts', box, sure: 0.7, words: [] });
    }
  for (let i = terminals.length - 1; i >= 0; i--) if (moved.has(terminals[i]!.c)) terminals.splice(i, 1);
  for (let i = dots.length - 1; i >= 0; i--) if (moved.has(dots[i]!)) dots.splice(i, 1);

  // ---------------------------------------------------------------- two terminals: breaker or switch
  const pairs: { a: number; b: number; axis: Axis; d: number; kind: 'breaker' | 'switch'; sure: number; box: Box; seg?: number; arc?: number }[] = [];
  terminals.forEach((t, i) => {
    for (let j = 0; j < terminals.length; j++) {
      if (j === i) continue;
      const q = terminals[j]!;
      const axis = lie({ a: t.c.c, b: q.c.c }) ?? (Math.abs(t.c.c[0] - q.c.c[0]) < 0.3 * u ? 'v' : Math.abs(t.c.c[1] - q.c.c[1]) < 0.3 * u ? 'h' : null);
      const D = dist(t.c.c, q.c.c);
      if (!axis || D < 0.9 * u || D > 10 * u || q.c.r > 1.4 * t.c.r || t.c.r > 1.4 * q.c.r) continue;
      const k = axis === 'h' ? 0 : 1;
      if (q.c.c[k] < t.c.c[k]) continue;
      const o = 1 - k;
      const zone = grow(join(circleBox(t.c), circleBox(q.c)), 0.05 * u);
      const wide: Box = axis === 'v' ? [zone[0] - 0.9 * D, zone[1], zone[2] + 0.9 * D, zone[3]] : [zone[0], zone[1] - 0.9 * D, zone[2], zone[3] + 0.9 * D];
      let found = false;
      for (const n of pg.arcs.near(wide)) {
        const a = d.arcs[n]!;
        if (pg.usedArc.has(n)) continue;
        const ax = lie({ a: a.p0, b: a.p1 });
        const chord = dist(a.p0, a.p1);
        const c = half(a.p0, a.p1);
        const m = half(t.c.c, q.c.c);
        if ((ax ?? axis) !== axis || chord < 0.4 * D || chord > 1.25 * D || Math.abs(c[k]! - m[k]!) > 0.25 * D || Math.abs(c[o]! - m[o]!) > 0.7 * D) continue;
        pairs.push({ a: i, b: j, axis, d: D, kind: 'breaker', sure: 0.92, box: join(zone, boxOf([a.p0, a.mid, a.p1])), arc: n });
        found = true;
        break;
      }
      if (found) continue;
      for (const n of pg.segsIn(wide)) {
        const s = d.segs[n]!;
        if (pg.axis[n]) continue;
        const l = len(s);
        if (l < 0.5 * D || l > 1.6 * D) continue;
        const r = t.c.r + 0.35 * u;
        const foot = [t.c.c, q.c.c].find((e) => dist(e, s.a) < r || dist(e, s.b) < r);
        if (!foot) continue;
        const tip = dist(foot, s.a) < dist(foot, s.b) ? s.b : s.a;
        const to = foot === t.c.c ? q.c.c : t.c.c;
        // the blade must lean towards the other terminal, not away from it
        if ((tip[k]! - foot[k]!) * (to[k]! - foot[k]!) < 0.35 * D * D) continue;
        pairs.push({ a: i, b: j, axis, d: D, kind: 'switch', sure: 0.88, box: join(zone, segBox(s)), seg: n });
        break;
      }
    }
  });
  pairs.sort((p, q) => p.d / p.sure - q.d / q.sure);
  const gone = new Set<number>();
  for (const p of pairs) {
    if (gone.has(p.a) || gone.has(p.b)) continue;
    const [t, q] = [terminals[p.a]!, terminals[p.b]!];
    if (!free(p.box)) continue;
    if (terminals.some((x, n) => n !== p.a && n !== p.b && !gone.has(n) && inside(x.c.c, join([...t.c.c, ...t.c.c], [...q.c.c, ...q.c.c])))) continue;
    gone.add(p.a).add(p.b);
    pg.usedCircle.add(t.i).add(q.i);
    if (p.seg !== undefined) pg.usedSeg.add(p.seg);
    if (p.arc !== undefined) pg.usedArc.add(p.arc);
    syms.push({
      kind: p.kind,
      what: p.kind === 'breaker' ? 'arc-and-terminals' : 'blade',
      box: p.box,
      axis: p.axis,
      ends: [t.c.c, q.c.c],
      sure: p.sure,
      words: [],
      ...(p.kind === 'switch' ? { open: true } : {}),
    });
  }
  // two rings with a wire to each and none between them: a device, even where its blade is not understood
  terminals.forEach((t, i) => {
    for (let j = 0; j < terminals.length && !gone.has(i); j++) {
      const q = terminals[j]!;
      const D = dist(t.c.c, q.c.c);
      const axis = lie({ a: t.c.c, b: q.c.c });
      if (j === i || gone.has(j) || !axis || D < 1.2 * u || D > 4 * u || Math.abs(q.c.r - t.c.r) > 0.1 * t.c.r) continue;
      const k = axis === 'h' ? 0 : 1;
      if (q.c.c[k] < t.c.c[k]) continue;
      const pt = (y: number): P => (k ? [t.c.c[0], y] : [y, t.c.c[1]]);
      const [lo, hi] = [t.c.c[k] - t.c.r, q.c.c[k] + q.c.r];
      const leads = [pt(lo), pt(hi)].map((p) => pg.wireAt(p, axis, 0.2 * u));
      const box = grow(join(circleBox(t.c), circleBox(q.c)), 0.05 * u);
      const between = pg.segsIn(boxOf([t.c.c, q.c.c])).some((n) => !leads.includes(n));
      // a ring with a branch to the side marks a tap, not a contact
      if ([t, q].some((r) => pg.segsIn(circleBox(r.c)).some((n) => pg.axis[n] && pg.axis[n] !== axis && len(d.segs[n]!) > 0.8 * u))) continue;
      if (leads.some((n) => n < 0) || leads[0] === leads[1] || between || !free(box)) continue;
      const beside: Box = grow(box, 4 * u);
      const sized = pg.wordsIn(beside).some((l) => read(l.s).rating.a !== undefined);
      gone.add(i).add(j);
      pg.usedCircle.add(t.i).add(q.i);
      pg.take(box);
      syms.push({ kind: sized ? 'breaker' : 'switch', what: 'open-gap', box, axis, ends: [t.c.c, q.c.c], sure: sized ? 0.5 : 0.38, words: [] });
    }
  });
  terminals.forEach((t, n) => {
    if (gone.has(n)) return;
    pg.usedCircle.add(t.i);
    const sides = (['h', 'v'] as Axis[]).flatMap((x) => {
      const k = x === 'h' ? 0 : 1;
      const ws = [-1, 1].map((s) => pg.wireAt(k ? [t.c.c[0], t.c.c[1] + s * t.c.r] : [t.c.c[0] + s * t.c.r, t.c.c[1]], x, 0.12 * u));
      return ws.every((i) => i >= 0) ? [{ x, w: d.segs[ws[0]!]!.w }] : [];
    });
    if (t.c.r > 0.75 * u) syms.push({ kind: 'aux', what: 'circle', box: circleBox(t.c), sure: 0.5, words: [] });
    // an open ring in the middle of a line is a junction: the line runs on through it
    else if (sides.length) {
      dots.push(t.c);
      const [x, y] = t.c.c;
      // where two lines meet in the ring, the heavier one is the bus; the others end at it
      for (const s of sides
        .slice()
        .sort((p, q) => q.w - p.w)
        .slice(0, 1))
        bridges.push({ a: s.x === 'h' ? [x - t.c.r, y] : [x, y - t.c.r], b: s.x === 'h' ? [x + t.c.r, y] : [x, y + t.c.r], w: s.w, dash: false, color: 0, path: -1 });
    } else links.push({ box: circleBox(t.c), what: 'terminal' });
  });

  // ---------------------------------------------------------------- an arc over a gap in a wire
  d.arcs.forEach((a, i) => {
    if (pg.usedArc.has(i)) return;
    const axis = lie({ a: a.p0, b: a.p1 });
    const chord = dist(a.p0, a.p1);
    if (!axis || a.sweep < 0.7 || a.sweep > 3.5 || chord < 0.45 * u || chord > 6 * u) return;
    const k = axis === 'h' ? 0 : 1;
    const [lo, hi] = a.p0[k] < a.p1[k] ? [a.p0, a.p1] : [a.p1, a.p0];
    const near = (p: P, dir: -1 | 1): P | null => {
      // the arc can be wider than the gap it stands over
      const inner = Math.max(0.5 * u, 0.42 * chord);
      for (const n of pg.segsIn(grow([p[0], p[1], p[0], p[1]], Math.max(0.75 * u, inner)))) {
        const s = d.segs[n]!;
        if (pg.axis[n] !== axis || len(s) < 0.4 * u) continue;
        const [e, f] = s.a[k] < s.b[k] ? [s.a, s.b] : [s.b, s.a];
        const tip = dir < 0 ? f : e;
        const past = (p[k]! - tip[k]!) * dir;
        if (past < inner && past > -0.5 * u && Math.abs(tip[1 - k]! - p[1 - k]!) < 0.75 * u) return tip;
      }
      return null;
    };
    const p = near(lo, -1),
      q = near(hi, 1);
    if (!p || !q || Math.abs(p[1 - k]! - q[1 - k]!) > 0.2 * u || q[k]! - p[k]! < 0.1 * u) return;
    const over = pg.segsIn(boxOf([p, q])).some((n) => {
      const s = d.segs[n]!;
      return pg.axis[n] && pg.axis[n] !== axis && Math.min(s.a[1 - k]!, s.b[1 - k]!) < p[1 - k]! - 0.3 * u && Math.max(s.a[1 - k]!, s.b[1 - k]!) > p[1 - k]! + 0.3 * u;
    });
    pg.usedArc.add(i);
    const box = boxOf([p, q, a.p0, a.p1, a.mid]);
    if (over && chord < 2 * u) {
      links.push({ box: boxOf([p, q]), axis, what: 'hop' });
      return;
    }
    if (!free(box)) return;
    syms.push({ kind: 'breaker', what: 'arc', box, axis, ends: [p, q], sure: chord > 0.9 * u ? 0.72 : 0.5, words: [] });
  });

  /** the wires on both sides are power lines, not the thin leads of a meter circuit */
  const leadsOn = (b: Box, axis: Axis) => {
    const c = mid(b);
    const k = axis === 'h' ? 0 : 1;
    const ws = [b[k]!, b[k + 2]!].map((v) => pg.wireAt(k ? [c[0], v] : [v, c[1]], axis, 0.45 * u));
    return ws.every((i) => i >= 0 && d.segs[i]!.w >= heavyFrom);
  };
  const inkOf = d.segs
    .filter((s) => !s.dash && lie(s) && len(s) > 2 * u)
    .map((s) => s.w)
    .sort((a, b) => a - b);
  const heavyFrom = 0.8 * (inkOf[Math.floor(0.5 * inkOf.length)] ?? 0);

  // ---------------------------------------------------------------- small boxes on a wire
  for (const r of all) {
    budget.check();
    if (table.has(r) || r.dash || !free(r.box)) continue;
    const [bw, bh] = [w(r.box), h(r.box)];
    const long = Math.max(bw, bh),
      short = Math.min(bw, bh);
    if (long > 6.5 * u) continue;
    // a fuse with caps: the box between the two cap lines is a part of it
    const capped = (q: Rect): boolean => {
      if (q === r || q.dash || !within(r.box, grow(q.box, 0.08 * u))) return false;
      const [qw, qh] = [w(q.box), h(q.box)];
      const slim = qh > qw ? [bw, qw, bh, qh] : [bh, qh, bw, qw];
      return Math.abs(slim[0]! - slim[1]!) < 0.1 * u && slim[2]! < 0.92 * slim[3]! && slim[3]! >= 1.3 * slim[1]! && slim[3]! < 6.5 * u && slim[1]! < 2.7 * u;
    };
    /** a line across near each of the two short sides */
    const caps = () => {
      const k = bw > bh ? 0 : 1;
      const zone = r.box;
      const cross = pg.segs.near(zone).filter((j) => {
        const s = d.segs[j]!;
        return pg.axis[j] === (k ? 'h' : 'v') && !r.segs.includes(j) && Math.abs(dist(s.a, s.b) - short) < 0.15 * u && within(segBox(s), grow(zone, 0.1 * u));
      });
      const near = (side: number) => cross.some((j) => Math.abs(d.segs[j]!.a[k]! - side) > 0.1 * u && Math.abs(d.segs[j]!.a[k]! - side) < 0.3 * long);
      return near(zone[k]!) && near(zone[k + 2]!);
    };
    if (!pg.wordsIn(r.box).length && boxBins.near(r.box).some(capped)) continue;
    const skip = new Set(r.segs);
    const c = mid(r.box);
    const tol = (long / short >= 1.3 && short < 1.6 * u && long > 1.2 * u ? 0.75 : 0.45) * u;
    const at = (p: P, a: Axis) => pg.wireAt(p, a, tol, skip) >= 0;
    const top = at([c[0], r.box[1]], 'v'),
      bottom = at([c[0], r.box[3]], 'v'),
      left = at([r.box[0], c[1]], 'h'),
      right = at([r.box[2], c[1]], 'h');
    const words = pg.wordsIn(r.box);
    const text = words
      .map((l) => l.s)
      .join('')
      .replace(/\s/g, '');
    const v = top && bottom,
      hz = left && right;
    const axis: Axis = v && (!hz || bh >= bw) ? 'v' : 'h';
    const through = v || hz;
    const endsOn = (x: Axis): P[] =>
      x === 'v'
        ? [
            [c[0], r.box[1]],
            [c[0], r.box[3]],
          ]
        : [
            [r.box[0], c[1]],
            [r.box[2], c[1]],
          ];
    const ends = endsOn(axis);
    const way: Axis = through ? axis : top || bottom ? 'v' : 'h';
    const push = (kind: Sym['kind'], what: string, sure: number, more: Partial<Sym> = {}) => {
      take(r);
      pg.take(grow(r.box, 0.03 * u));
      syms.push({ kind, what, box: r.box, sure, words, ...more });
    };
    // a wire that goes in and ends there belongs to a symbol in a case; the case is not a symbol itself
    const core = grow(r.box, -0.25 * u);
    const enters = pg.segsIn(core).some((i) => pg.axis[i] && !r.segs.includes(i) && inside(d.segs[i]!.a, core) !== inside(d.segs[i]!.b, core) && len(d.segs[i]!) > 0.8 * u);
    // a box with a cross or one slanted stroke in it is a breaker in many offices outside North America
    if (!words.length && short > 0.9 * u && long / short < 3 && (top || bottom || left || right)) {
      const marks = pg.segsIn(r.box).filter((i) => !r.segs.includes(i) && within(segBox(d.segs[i]!), grow(r.box, 0.05 * u)));
      const cross = crossed(pg, r.box, marks);
      const slash = !enters && marks.length === 1 && !pg.axis[marks[0]!] && len(d.segs[marks[0]!]!) > 0.6 * short;
      if (cross || slash) {
        push('breaker', cross ? 'crossed-box' : 'slashed-box', (cross ? 0.85 : 0.72) - (through ? 0 : 0.15), { axis: way, ends: endsOn(way) });
        for (let i = links.length - 1; i >= 0; i--) if (within(links[i]!.box, r.box)) links.splice(i, 1);
        continue;
      }
    }
    // two holes side by side are a socket outlet; one ring in the middle is the coil of a device in that wire
    if (!words.length && short > 1 * u && long / short < 2.5 && (top || bottom || left || right)) {
      const holes = links.filter((l) => l.what === 'terminal' && within(l.box, r.box));
      const o = top || bottom ? 1 : 0;
      const across = holes.length === 2 && Math.abs(mid(holes[0]!.box)[o]! - mid(holes[1]!.box)[o]!) < 0.1 * u;
      const one = holes.length === 1 && through && dist(mid(holes[0]!.box), c) < 0.15 * u;
      if (across || one) {
        for (const l of holes) links.splice(links.indexOf(l), 1);
        if (across) push('load', 'socket', 0.6, { load: 'generic' });
        else push('breaker', 'ring-box', 0.45, { axis, ends });
        continue;
      }
    }
    if (!words.length && short > 1.2 * u && cellsIn(pg, r)) {
      push('battery', 'boxed-cells', 0.75, through ? { axis, ends } : {});
      continue;
    }
    const rated = words.length ? read(words.map((l) => l.s).join(' ')) : null;
    if (rated && (rated.hp || rated.rating.kw) && (top || bottom || left || right)) {
      push('load', 'rated-box', 0.7, { load: rated.hp ? 'motor' : 'generic' });
      continue;
    }
    if (long / short >= 1.3 && !text && (short < 2 * u || (short < 2.7 * u && caps()))) {
      const along = bw > bh ? hz : v;
      if (along)
        push('fuse', 'fuse', 0.72, {
          axis: bw > bh ? 'h' : 'v',
          ends:
            bw > bh
              ? [
                  [r.box[0], c[1]],
                  [r.box[2], c[1]],
                ]
              : [
                  [c[0], r.box[1]],
                  [c[0], r.box[3]],
                ],
        });
      continue;
    }
    if (long / short < 1.3) {
      const filled = pg.arcs.near(r.box).some((i) => within(boxOf([d.arcs[i]!.p0, d.arcs[i]!.mid, d.arcs[i]!.p1]), grow(r.box, 0.05 * u)));
      if (BREAKER_NUMBER.test(text)) push('breaker', 'square', through ? 0.92 : 0.6, { axis, ends });
      else if (!text && !filled && !enters && long >= 0.7 * u && through) push('breaker', 'square', 0.62, { axis, ends });
      else if (!text && long < 2.2 * u && (top || bottom || left || right)) push('end', 'terminal', 0.6);
      // offices that draw a breaker as a square put its letter or number in it
      else if (/^([A-F]|\d{1,2})$/.test(text) && !/^(2[1-9]|32|4[06-9]|5[0-9]|6[0-9]|7[0-9]|8[1-7])$/.test(text) && through && !enters && leadsOn(r.box, axis))
        push('breaker', 'lettered-square', 0.55, { axis, ends });
      else if (METER.test(text)) push('aux', 'meter', 0.7);
      continue;
    }
    if (METER.test(text) && long < (text.length > 1 ? 6 : 4) * u) push('aux', 'meter', 0.6);
  }

  // where breakers are drawn with an arc, an empty square on a wire is a terminal
  if (syms.filter((s) => s.what === 'arc-and-terminals').length >= 2)
    for (let i = syms.length - 1; i >= 0; i--) {
      const s = syms[i]!;
      if (s.what !== 'square' || s.words.length) continue;
      syms.splice(i, 1);
      links.push({ box: s.box, what: 'terminal' });
    }

  // ---------------------------------------------------------------- chevrons
  const key = (p: P) => `${Math.round((p[0] * 8) / u)},${Math.round((p[1] * 8) / u)}`;
  const tips = new Map<string, number[]>();
  d.segs.forEach((s, i) => {
    if (pg.usedSeg.has(i) || pg.axis[i] || s.dash) return;
    const l = len(s);
    if (l < 0.2 * u || l > 4 * u) return;
    for (const p of [s.a, s.b]) {
      const q = tips.get(key(p));
      if (q) q.push(i);
      else tips.set(key(p), [i]);
    }
  });
  const vees: { tip: P; back: P; box: Box; axis: Axis; segs: number[] }[] = [];
  for (const ids of tips.values()) {
    if (ids.length !== 2) continue;
    const [s, t] = [d.segs[ids[0]!]!, d.segs[ids[1]!]!];
    const tip = [s.a, s.b].reduce((p, q) => (Math.min(dist(p, t.a), dist(p, t.b)) < Math.min(dist(q, t.a), dist(q, t.b)) ? p : q));
    const e = tip === s.a ? s.b : s.a;
    const f = dist(t.a, tip) < dist(t.b, tip) ? t.b : t.a;
    if (Math.abs(len(s) - len(t)) > 0.3 * len(s)) continue;
    const back = half(e, f);
    // small arrowheads come with rounded corners, so the axis has some room
    const [dx, dy] = [Math.abs(tip[0] - back[0]), Math.abs(tip[1] - back[1])];
    const axis: Axis | null = dy < 0.15 * dx ? 'h' : dx < 0.15 * dy ? 'v' : null;
    if (!axis || dist(tip, back) < 0.15 * u) continue;
    vees.push({ tip, back, box: boxOf([tip, e, f]), axis, segs: ids });
  }
  const vBins = new Bins<number>(3 * u);
  vees.forEach((v, i) => vBins.add(v.box, i));
  const vUsed = new Set<number>();
  vees.forEach((v, i) => {
    if (vUsed.has(i)) return;
    const group = [i];
    vUsed.add(i);
    let box = v.box;
    for (let grew = true; grew; ) {
      grew = false;
      for (const j of vBins.near(grow(box, 0.9 * u))) {
        const q = vees[j]!;
        if (vUsed.has(j) || q.axis !== v.axis) continue;
        const o = v.axis === 'v' ? 0 : 1;
        if (Math.abs(q.tip[o]! - v.tip[o]!) > 0.2 * u) continue;
        vUsed.add(j);
        group.push(j);
        box = join(box, q.box);
        grew = true;
      }
    }
    const c = mid(box);
    const [p, q]: [P, P] =
      v.axis === 'v'
        ? [
            [c[0], box[1]],
            [c[0], box[3]],
          ]
        : [
            [box[0], c[1]],
            [box[2], c[1]],
          ];
    const own = new Set(group.flatMap((g) => vees[g]!.segs));
    if (pg.wireAt(p, v.axis, 0.7 * u, own) < 0 && pg.wireAt(q, v.axis, 0.7 * u, own) < 0 && !syms.some((s) => gap(s.box, box) < 0.5 * u)) return;
    own.forEach((n) => pg.usedSeg.add(n));
    links.push({ box, axis: v.axis, what: 'chevron' });
  });

  // breakers have numbers of their own. The same number in several boxes is the key to a list of feeders
  const keyed = syms.filter((s) => s.what === 'lettered-square' && /^\d+$/.test(s.words.map((l) => l.s).join('')));
  const keys = new Set(keyed.map((s) => s.words.map((l) => l.s).join('')));
  if (keyed.length >= 3 && keys.size < 0.75 * keyed.length)
    for (const s of keyed) {
      Object.assign(s, { kind: 'aux', what: 'keyed-note', sure: 0.8 });
      delete s.axis;
      delete s.ends;
    }

  // ---------------------------------------------------------------- a plug-in place: chevrons on both sides of a gap
  const vs = links.filter((l) => l.what === 'chevron');
  // an M between two plugs is not a motor: it is the operator of a drawout breaker
  for (const s of syms) {
    if (s.what !== 'm-circle') continue;
    const c = mid(s.box);
    for (const axis of ['v', 'h'] as Axis[]) {
      const k = axis === 'h' ? 0 : 1;
      const line = vs.filter((l) => l.axis === axis && Math.abs(mid(l.box)[1 - k]! - c[1 - k]!) < 0.8 * u && gap(l.box, s.box) < 2.2 * u);
      const [p, q] = [line.find((l) => mid(l.box)[k]! < c[k]!), line.find((l) => mid(l.box)[k]! > c[k]!)];
      if (!p || !q) continue;
      const pt = (y: number): P => (k ? [mid(p.box)[0], y] : [y, mid(p.box)[1]]);
      Object.assign(s, {
        kind: 'breaker',
        what: 'operated',
        axis,
        box: join(s.box, boxOf([pt(p.box[k + 2]!), pt(q.box[k]!)])),
        ends: [pt(p.box[k + 2]!), pt(q.box[k]!)],
        sure: 0.75,
        drawout: true,
      });
      delete s.load;
      break;
    }
  }
  for (const p of vs) {
    const k = p.axis === 'h' ? 0 : 1;
    const c = mid(p.box);
    const q = vs
      .filter((x) => x !== p && x.axis === p.axis && x.box[k]! > p.box[k + 2]! && Math.abs(mid(x.box)[1 - k]! - c[1 - k]!) < 0.25 * u && x.box[k]! - p.box[k + 2]! < 6 * u)
      .sort((x, y) => x.box[k]! - y.box[k]!)[0];
    if (!q) continue;
    const [lo, hi] = [p.box[k + 2]!, q.box[k]!];
    const pt = (y: number): P => (k ? [c[0], y] : [y, c[1]]);
    const gapBox = boxOf([pt(lo), pt(hi)]);
    if (hi - lo < 0.5 * u || syms.some((s) => hits(s.box, grow(gapBox, 0.2 * u)))) continue;
    // a wire between them means two separate plugs
    const over = (i: number) => Math.min(hi, Math.max(d.segs[i]!.a[k]!, d.segs[i]!.b[k]!)) - Math.max(lo, Math.min(d.segs[i]!.a[k]!, d.segs[i]!.b[k]!));
    if (pg.segs.near(grow(gapBox, 0.25 * u)).some((i) => pg.axis[i] === p.axis && Math.abs(d.segs[i]!.a[1 - k]! - c[1 - k]!) < 0.25 * u && over(i) > 0.5 * (hi - lo))) continue;
    const arc = pg.arcs
      .near(grow(gapBox, 1.2 * u))
      .find((i) => !pg.usedArc.has(i) && lie({ a: d.arcs[i]!.p0, b: d.arcs[i]!.p1 }) === p.axis && dist(d.arcs[i]!.p0, d.arcs[i]!.p1) > 0.5 * (hi - lo));
    if (arc !== undefined) pg.usedArc.add(arc);
    const box = arc === undefined ? grow(gapBox, 0.3 * u) : boxOf([pt(lo), pt(hi), d.arcs[arc]!.p0, d.arcs[arc]!.mid, d.arcs[arc]!.p1]);
    syms.push({
      kind: 'breaker',
      what: arc === undefined ? 'empty-place' : 'arc-and-plugs',
      box,
      axis: p.axis!,
      ends: [pt(lo), pt(hi)],
      sure: arc === undefined ? 0.45 : 0.85,
      words: [],
      drawout: true,
    });
  }

  // ---------------------------------------------------------------- a panel drawn as a ladder: even rungs across the end of a wire
  ladders(pg, syms, free);

  // ---------------------------------------------------------------- plates: battery, ground, contact
  plates(pg, syms, free, all);

  // ---------------------------------------------------------------- a blade on a wire without terminals
  d.segs.forEach((s, i) => {
    if (pg.usedSeg.has(i) || pg.axis[i] || s.dash) return;
    const l = len(s);
    if (l < 0.8 * u || l > 5 * u) return;
    for (const [foot, tip] of [
      [s.a, s.b],
      [s.b, s.a],
    ] as [P, P][]) {
      const dx = tip[0] - foot[0],
        dy = tip[1] - foot[1];
      const axis: Axis = Math.abs(dy) > Math.abs(dx) ? 'v' : 'h';
      const k = axis === 'h' ? 0 : 1;
      if (Math.abs([dx, dy][k]!) < 1.25 * Math.abs([dx, dy][1 - k]!)) continue;
      const a = pg.wireAt(foot, axis, 0.15 * u);
      if (a < 0) continue;
      const w1 = d.segs[a]!;
      if (Math.min(dist(w1.a, foot), dist(w1.b, foot)) > 0.15 * u || len(w1) < 0.3 * u) continue;
      const to: P = axis === 'v' ? [foot[0], tip[1]] : [tip[0], foot[1]];
      const b = pg.wireAt(to, axis, 0.5 * u, new Set([a]));
      if (b < 0) continue;
      const w2 = d.segs[b]!;
      const end = dist(w2.a, to) < dist(w2.b, to) ? w2.a : w2.b;
      if (dist(end, to) > 0.6 * u || Math.abs(end[1 - k]! - foot[1 - k]!) > 0.25 * u) continue;
      const box = boxOf([s.a, s.b, end]);
      if (!free(box)) continue;
      pg.usedSeg.add(i);
      // a small cross on the fixed contact makes it a breaker (IEC 60617)
      const spot = grow([...end, ...end], 0.8 * u);
      const cross = pg.segsIn(spot).filter((n) => !pg.axis[n] && within(segBox(d.segs[n]!), spot) && dist(half(d.segs[n]!.a, d.segs[n]!.b), end) < 0.15 * u);
      if (cross.length === 2) {
        cross.forEach((n) => pg.usedSeg.add(n));
        syms.push({ kind: 'breaker', what: 'crossed-blade', box, axis, ends: [foot, end], sure: 0.85, words: [] });
        return;
      }
      syms.push({ kind: 'switch', what: 'blade', box, axis, ends: [foot, end], sure: 0.65, words: [], open: true });
      return;
    }
  });

  // an arrow that points into a breaker or a relay is a trip or close signal; power has no arrow there
  for (const s of syms) {
    if (s.what !== 'arrowhead' || !syms.some((q) => (['breaker', 'switch'].includes(q.kind) || q.what === 'meter' || q.what === 'relays') && gap(q.box, s.box) < 0.25 * u))
      continue;
    s.kind = 'aux';
    s.what = 'signal';
  }

  dropCrowds(syms, u);

  // a small box drawn tight around one symbol is part of it, and the wires end on the box
  for (const r of all) {
    if (table.has(r) || Math.max(w(r.box), h(r.box)) > 8 * u) continue;
    const touching = syms.filter((s) => hits(s.box, r.box));
    const s = touching[0];
    if (touching.length !== 1 || !s || s.placed || s.what === 'named-box' || !['transformer', 'switch', 'fuse', 'sts', 'battery'].includes(s.kind) || !within(s.box, r.box))
      continue;
    if (w(r.box) * h(r.box) > 5 * w(s.box) * h(s.box) || within(r.box, grow(s.box, 0.1 * u)) || own(r).length > 2) continue;
    take(r);
    s.box = r.box;
    delete s.axis;
    delete s.ends;
  }

  // ---------------------------------------------------------------- other boxes with a wire
  const frames: Enclosure[] = [];
  for (const r of all) {
    budget.check();
    if (table.has(r)) continue;
    const inner = syms.filter((s) => s.kind !== 'aux' && s.kind !== 'end' && s.box !== r.box && within(s.box, grow(r.box, 0.3 * u)));
    if (boardInCase(pg, r, inner, own(r))) {
      for (const s of inner) syms.splice(syms.indexOf(s), 1);
      take(r);
      pg.take(grow(r.box, 0.05 * u));
      syms.push({ kind: 'panel', what: 'breakers-in-box', box: r.box, sure: 0.75, words: [] });
      continue;
    }
    if (inner.length >= 1 && w(r.box) > 5 * u && h(r.box) > 3 * u) {
      r.segs.forEach((i) => pg.usedSeg.add(i));
      frames.push({ box: r.box, dash: r.dash });
      continue;
    }
    // a small case around a switch and its fuse is no wire either
    if (inner.some((s) => within(s.box, r.box) && w(s.box) < 0.8 * w(r.box) && h(s.box) < 0.8 * h(r.box))) {
      take(r);
      continue;
    }
    // a dashed outline around one bar with a lug at its end is a panel without a main breaker
    if (r.dash && !inner.length && w(r.box) > 3 * u && h(r.box) > 3 * u && w(r.box) < 40 * u && h(r.box) < 40 * u) {
      const lugs = [
        ...syms.filter((s) => s.kind === 'end' && s.what === 'terminal' && within(s.box, r.box)).map((s) => s.box),
        ...links.filter((l) => l.what === 'terminal' && within(l.box, r.box)).map((l) => l.box),
      ];
      const bars = pg.segsIn(r.box).filter((i) => {
        const s = d.segs[i]!;
        return (
          pg.axis[i] &&
          !s.dash &&
          within(segBox(s), grow(r.box, -0.5 * u)) &&
          len(s) > 0.5 * (pg.axis[i] === 'h' ? w(r.box) : h(r.box)) &&
          lugs.some((b) => gap(b, segBox(s)) < 0.3 * u)
        );
      });
      if (bars.length === 1) {
        for (let i = syms.length - 1; i >= 0; i--) if (lugs.includes(syms[i]!.box)) syms.splice(i, 1);
        for (let i = links.length - 1; i >= 0; i--) if (lugs.includes(links[i]!.box)) links.splice(i, 1);
        take(r);
        pg.take(grow(r.box, 0.05 * u));
        syms.push({ kind: 'panel', what: 'bar-in-outline', box: r.box, sure: 0.7, words: own(r) });
        continue;
      }
    }
    if (r.dash || !free(r.box) || w(r.box) < 1.2 * u || h(r.box) < 1 * u || w(r.box) > 45 * u || h(r.box) > 45 * u) continue;
    if (syms.some((s) => within(r.box, grow(s.box, 0.1 * u))) || (w(r.box) < 3 * u && links.some((l) => l.what === 'terminal' && within(l.box, grow(r.box, 0.1 * u))))) {
      take(r);
      continue;
    }
    const words = own(r);
    const text = words.map((l) => l.s).join(' ');
    if (text.length > 200) continue;
    // a panel drawn as its case with the bus in it: the feeder goes through the wall to the end of a heavy bar
    if (!inner.length && Math.max(w(r.box), h(r.box)) < 22 * u && words.length > 0) {
      const hold = grow(r.box, -0.1 * u);
      const bus = pg.segsIn(r.box).filter((i) => {
        const s = d.segs[i]!;
        return pg.axis[i] && !r.segs.includes(i) && within(segBox(s), hold) && s.w > 1.4 * d.segs[r.segs[0]!]!.w && len(s) > 0.5 * (pg.axis[i] === 'h' ? w(r.box) : h(r.box));
      });
      const leads = pg.segsIn(r.box).flatMap((i) => {
        const s = d.segs[i]!;
        const [a, b] = [inside(s.a, hold), inside(s.b, hold)];
        const tip = a ? s.a : s.b;
        return pg.axis[i] && a !== b && bus.length === 1 && gap(segBox(d.segs[bus[0]!]!), [...tip, ...tip]) < 0.3 * u ? [{ s, a }] : [];
      });
      if (leads.length) {
        // the wire ends at the wall, like that of every other box
        for (const { s, a } of leads) {
          const tip = a ? s.a : s.b;
          const wall: P = [Math.min(Math.max(tip[0], r.box[0]), r.box[2]), Math.min(Math.max(tip[1], r.box[1]), r.box[3])];
          const k = s.a[0] === s.b[0] || Math.abs(s.a[0] - s.b[0]) < Math.abs(s.a[1] - s.b[1]) ? 1 : 0;
          const far = a ? s.b : s.a;
          wall[k] = far[k] < r.box[k] ? r.box[k] : r.box[k + 2]!;
          if (a) s.a = wall;
          else s.b = wall;
        }
        take(r);
        pg.take(grow(r.box, 0.03 * u));
        syms.push({ kind: 'panel', what: 'bar-in-box', box: r.box, sure: 0.8, words });
        continue;
      }
    }
    if (!landsOn(pg, r)) continue;
    const k = text ? hint(text) : null;
    take(r);
    pg.take(grow(r.box, 0.03 * u));
    // a surge protector in a small box of its own, inside a larger one with a name: the board that it is built into
    const guard = pg.wordsIn(r.box).filter((l) => /^(SPD|TVSS)$/i.test(l.s) && !words.includes(l));
    if (guard.length === 1 && !k && words.length === 1 && /^[A-Z][A-Z0-9-]{0,7}$/.test(words[0]!.s)) {
      syms.push({ kind: 'panel', what: 'box', box: r.box, sure: 0.6, words });
      continue;
    }
    // a stack of relays in one case
    const marks = pg.wordsIn(r.box);
    if (marks.length >= 2 && marks.every((l) => METER.test(l.s))) {
      syms.push({ kind: 'aux', what: 'relays', box: r.box, sure: 0.8, words: marks });
      continue;
    }
    syms.push({
      kind: k && k.type !== 'bus' && k.type !== 'breaker' && k.type !== 'switch' && k.type !== 'fuse' ? k.type : 'box',
      what: 'box',
      box: r.box,
      sure: k ? 0.5 : 0.3,
      words,
      ...(k?.load ? { load: k.load } : {}),
    });
  }
  openContacts(pg, syms);
  starters(pg, syms, links);
  // dashed outlines around gear that no other rule asked about
  const wires: Seg[] = [];
  d.segs.forEach((s, i) => {
    if (!pg.usedSeg.has(i) && pg.axis[i]) wires.push(s);
  });
  wires.push(...bridges);
  // a leftover arc still carries its wire on: jumps, and coils of an odd shape
  d.arcs.forEach((a, i) => {
    if (pg.usedArc.has(i) || dist(a.p0, a.p1) > 4 * u) return;
    const ax = lie({ a: a.p0, b: a.p1 });
    if (ax) links.push({ box: boxOf([a.p0, a.p1]), axis: ax, what: 'hop' });
  });
  const odd: Box[] = [];
  d.segs.forEach((s, i) => !pg.usedSeg.has(i) && !pg.axis[i] && len(s) < 4 * u && odd.push(segBox(s)));
  d.arcs.forEach((a, i) => !pg.usedArc.has(i) && a.r < 3 * u && odd.push(boxOf([a.p0, a.mid, a.p1])));
  const slants = d.segs.filter((s, i) => !pg.usedSeg.has(i) && !pg.axis[i] && len(s) > 1.2 * u);
  return { syms, links, dots, frames, wires, odd, slants };
}

/** how far behind its breaker a contactor stands */
const REACH = 7;

/**
 * Two plates across the wire behind a breaker, further apart than those of a small contact: the
 * contactor of a motor starter. Plates at this distance mean something only in this place.
 */
function openContacts(pg: Page, syms: Sym[]): void {
  const { d, u } = pg;
  for (const cb of syms.filter((s) => s.kind === 'breaker' && s.axis && s.ends && !s.placed)) {
    const k = cb.axis === 'h' ? 0 : 1;
    const x = cb.ends![0]![1 - k]!;
    for (const dir of [1, -1]) {
      const foot = cb.ends![dir > 0 ? 1 : 0]![k]!;
      const plate = d.segs.flatMap((s, i) => {
        const far = (s.a[k]! - foot) * dir;
        const across = pg.axis[i] && pg.axis[i] !== cb.axis && !pg.usedSeg.has(i) && !s.dash;
        return across && far > 0.2 * u && far < 10 * u && len(s) > 1.2 * u && len(s) < 4 * u && Math.abs(half(s.a, s.b)[1 - k]! - x) < 0.15 * u ? [{ s, i, far }] : [];
      }); // prettier-ignore
      plate.sort((a, b) => a.far - b.far);
      const [p, q] = plate;
      if (!p || !q || plate.length > 2 || p.far > REACH * u || q.far - p.far < 0.5 * u || q.far - p.far > 2.2 * u || Math.abs(len(p.s) - len(q.s)) > 0.15 * len(p.s)) continue;
      const box = boxOf([p.s.a, p.s.b, q.s.a, q.s.b]);
      const ends = [box[k]!, box[k + 2]!].map((y): P => (k ? [x, y] : [y, x]));
      const own = new Set([p.i, q.i]);
      // a wire on both sides and none between them
      if (ends.some((e) => pg.wireAt(e, cb.axis!, 0.3 * u, own) < 0) || pg.wireAt(mid(box), cb.axis!, 0.2 * u, own) >= 0) continue;
      if (syms.some((s) => s !== cb && hits(s.box, box))) continue;
      // without the relay behind it, this can be one of two ways side by side, such as a bypass
      const behind = (b: Box) => (dir > 0 ? b[k]! - box[k + 2]! : box[k]! - b[k + 2]!);
      if (!hooks(pg, cb.axis!, x).some((q) => behind(q.box) > -0.1 * u && behind(q.box) < 3 * u)) continue;
      own.forEach((i) => pg.usedSeg.add(i));
      syms.push({ kind: 'switch', what: 'contacts', box, axis: cb.axis!, ends, sure: 0.45, words: [] });
    }
  }
}

/** The thermal element of an overload relay, drawn as two hooks that face away from each other in the line of the wire. */
function hooks(pg: Page, axis: Axis, x: number): { box: Box; arcs: number[] }[] {
  const { d, u } = pg;
  const k = axis === 'h' ? 0 : 1;
  const on = (p: P) => Math.abs(p[1 - k]! - x) < 0.15 * u;
  const own = d.arcs.flatMap((a, i) => {
    const tip = on(a.p0) !== on(a.p1) ? (on(a.p0) ? a.p0 : a.p1) : null;
    return tip && !pg.usedArc.has(i) && a.r < 2 * u && a.sweep > 2 ? [{ i, a, tip, back: tip === a.p0 ? a.p1 : a.p0 }] : [];
  });
  const out: { box: Box; arcs: number[] }[] = [];
  for (const p of own)
    for (const q of own) {
      if (p === q || Math.abs(p.a.r - q.a.r) > 0.15 * p.a.r || q.tip[k]! - p.tip[k]! < 2 * p.a.r || q.tip[k]! - p.tip[k]! > 7 * p.a.r) continue;
      // each opens to the other side of the wire
      if ((p.back[1 - k]! - x) * (q.back[1 - k]! - x) >= 0 || dist(p.back, q.back) > 1.5 * p.a.r + u) continue;
      out.push({ box: boxOf([p.tip, q.tip]), arcs: [p.i, q.i] });
    }
  return out;
}

/**
 * Breaker, two contacts face to face, and the heaters of an overload relay in one line make a
 * combination starter. It is one device with one tag, so it stays one item.
 */
function starters(pg: Page, syms: Sym[], links: Link[]): void {
  const { d, u } = pg;
  for (const c of syms.filter((s) => s.what === 'contacts')) {
    const k = c.axis === 'h' ? 0 : 1;
    const x = mid(c.box)[1 - k]!;
    const inLine = (b: Box) => Math.abs(mid(b)[1 - k]! - x) < 0.3 * u;
    for (const dir of [1, -1]) {
      /** how far a box begins behind another one, seen from the breaker */
      const after = (a: Box, b: Box) => (dir > 0 ? b[k]! - a[k + 2]! : a[k]! - b[k + 2]!);
      const cb = syms.find((s) => {
        if (s.kind !== 'breaker' || s.axis !== c.axis || !s.ends) return false;
        const g = after(boxOf(s.ends), c.box);
        return Math.abs(s.ends[0]![1 - k]! - x) < 0.3 * u && g > 0 && g < REACH * u;
      });
      if (!cb) continue;
      const heaters: { box: Box; arcs?: number[] }[] = [
        ...d.arcs.flatMap((a, i) => {
          const chord = boxOf([a.p0, a.p1]);
          return !pg.usedArc.has(i) && lie({ a: a.p0, b: a.p1 }) === c.axis && dist(a.p0, a.p1) < 2.5 * u && inLine(chord) ? [{ box: chord, arcs: [i] }] : [];
        }),
        ...hooks(pg, c.axis!, x),
        ...links.filter((l) => l.what === 'coil' && l.axis === c.axis && inLine(l.box)).map((l) => ({ box: l.box })),
      ];
      let end = c.box;
      const found: typeof heaters = [];
      for (;;) {
        const next = heaters.filter((h) => !found.includes(h) && after(end, h.box) > -0.1 * u && after(end, h.box) < (found.length ? 0.3 : 3) * u)[0];
        if (!next) break;
        found.push(next);
        end = next.box;
      }
      if (!found.length) continue;
      found.forEach((h) => h.arcs?.forEach((i) => pg.usedArc.add(i)));
      const foot = cb.ends![dir > 0 ? 0 : 1]!;
      const tip: P = k ? [x, dir > 0 ? end[3] : end[1]] : [dir > 0 ? end[2] : end[0], x];
      cb.box = [cb.box, c.box, ...found.map((h) => h.box)].reduce(join);
      cb.ends = dir > 0 ? [foot, tip] : [tip, foot];
      cb.starter = true;
      const own = grow(cb.box, 0.02 * u);
      for (const i of pg.segsIn(own)) if (within(segBox(d.segs[i]!), own)) pg.usedSeg.add(i);
      syms.splice(syms.indexOf(c), 1);
      for (const h of found) {
        const n = links.findIndex((l) => l.box === h.box);
        if (n >= 0) links.splice(n, 1);
      }
      break;
    }
  }
}

/**
 * Logos, seals and hatched pictures give heaps of tiny marks on top of each other. Symbols of a
 * one-line keep a distance, because they need room for their labels.
 */
function dropCrowds(syms: Sym[], u: number): void {
  const small = (s: Sym) => !s.placed && !s.words.length && Math.max(w(s.box), h(s.box)) < 1.6 * u;
  const bad = new Set<Sym>();
  for (const s of syms) {
    if (!small(s)) continue;
    const near = syms.filter((q) => q !== s && small(q) && gap(q.box, s.box) < 0.6 * u);
    if (near.length >= 4) [s, ...near].forEach((q) => bad.add(q));
  }
  for (let again = bad.size > 0; again; ) {
    again = false;
    for (const s of syms)
      if (!bad.has(s) && !s.placed && !s.words.length && Math.max(w(s.box), h(s.box)) < 3 * u && [...bad].filter((q) => gap(q.box, s.box) < 0.3 * u).length >= 2) {
        bad.add(s);
        again = true;
      }
  }
  for (let i = syms.length - 1; i >= 0; i--) if (bad.has(syms[i]!)) syms.splice(i, 1);
}

/**
 * A panel drawn as a small case with three or more breakers in it. They have no name and no size, and no
 * wire leaves the case, so they are part of the symbol and no items of their own.
 */
function boardInCase(pg: Page, r: Rect, inner: readonly Sym[], words: readonly Line[]): boolean {
  const { d, u } = pg;
  if (r.dash || words.length || inner.length < 3 || w(r.box) > 9 * u || h(r.box) > 14 * u) return false;
  if (!inner.every((s) => ['breaker', 'switch', 'fuse'].includes(s.kind) && !s.placed && !s.words.length && within(s.box, r.box))) return false;
  const hold = grow(r.box, 0.3 * u);
  const core = grow(r.box, -0.3 * u);
  const through = pg.segsIn(r.box).some((i) => {
    const s = d.segs[i]!;
    return !r.segs.includes(i) && pg.axis[i] && [s.a, s.b].some((p) => !inside(p, hold)) && hits(segBox(s), core);
  });
  return !through && landsOn(pg, r);
}

/** Two slanted lines that cross in the middle of a shape and reach most of the way to its corners. */
function crossed(pg: Page, b: Box, inner: readonly number[]): boolean {
  if (inner.length !== 2 || inner.some((i) => pg.axis[i])) return false;
  const [s, t] = [pg.d.segs[inner[0]!]!, pg.d.segs[inner[1]!]!];
  const slope = (q: Seg) => Math.sign((q.b[0] - q.a[0]) * (q.b[1] - q.a[1]));
  const least = 0.6 * Math.max(w(b), h(b));
  return slope(s) !== slope(t) && [s, t].every((q) => len(q) > least && dist(half(q.a, q.b), mid(b)) < 0.15 * least);
}

/** An arrowhead counts when a level or upright line runs into its back. */
function headOfWire(pg: Page, f: Fill): boolean {
  const [a, b, c] = f.pts as [P, P, P];
  for (const [tip, p, q] of [
    [a, b, c],
    [b, a, c],
    [c, a, b],
  ] as [P, P, P][]) {
    const back = half(p, q);
    const axis = lie({ a: tip, b: back }) ?? (Math.abs(tip[0] - back[0]) < 0.1 * dist(tip, back) ? 'v' : Math.abs(tip[1] - back[1]) < 0.1 * dist(tip, back) ? 'h' : null);
    if (axis && dist(tip, p) > 0.8 * dist(p, q) && pg.wireAt(back, axis, 0.3 * pg.u) >= 0) return true;
  }
  return false;
}

/** Does a box hold breakers, switches or a long bar? Then it is the outline of a lineup. */
function holdsGear(pg: Page, b: Box): boolean {
  const { d, u } = pg;
  let n = 0;
  for (const i of pg.circles.near(b)) if (!d.circles[i]!.filled && d.circles[i]!.r <= 0.7 * u && inside(d.circles[i]!.c, b)) n++;
  for (const i of pg.arcs.near(b)) if (inside(d.arcs[i]!.mid, b)) n++;
  let bars = 0;
  for (const i of pg.segsIn(b)) {
    const s = d.segs[i]!;
    if (pg.axis[i] && inside(half(s.a, s.b), grow(b, -0.3 * u)) && len(s) > 4 * u) bars++;
  }
  return n >= 6 || bars >= 5;
}

/** Boxes that share full sides with several others are the cells of a table. */
function cellsOfTables(all: readonly Rect[], bins: Bins<Rect>, u: number): Set<Rect> {
  const out = new Set<Rect>();
  const t = 0.25 * u;
  const same = (a: number, b: number) => Math.abs(a - b) < t;
  for (const r of all) {
    let n = 0;
    for (const q of bins.near(grow(r.box, t))) {
      if (q === r) continue;
      const [a, b] = [r.box, q.box];
      const side = (same(a[2], b[0]) || same(a[0], b[2])) && (same(a[1], b[1]) || same(a[3], b[3]));
      const stack = (same(a[3], b[1]) || same(a[1], b[3])) && (same(a[0], b[0]) || same(a[2], b[2]));
      if (side || stack) n++;
    }
    if (n >= 2) out.add(r);
  }
  // a table needs a good number of cells; two or three boxes side by side are gear
  const seen = new Set<Rect>();
  for (const r of [...out]) {
    if (seen.has(r)) continue;
    const group: Rect[] = [];
    const stack = [r];
    seen.add(r);
    while (stack.length) {
      const x = stack.pop()!;
      group.push(x);
      for (const q of bins.near(grow(x.box, t)))
        if (out.has(q) && !seen.has(q)) {
          seen.add(q);
          stack.push(q);
        }
    }
    if (group.length < 6) group.forEach((g) => out.delete(g));
  }
  return out;
}

/** The outline of each table: cells that touch, joined. */
function tableAreas(cells: ReadonlySet<Rect>, u: number): Box[] {
  let out = [...cells].map((c) => grow(c.box, 0.15 * u));
  for (let again = true; again; ) {
    again = false;
    const next: Box[] = [];
    for (const b of out) {
      const i = next.findIndex((q) => hits(q, b));
      if (i < 0) next.push(b);
      else {
        next[i] = join(next[i]!, b);
        again = true;
      }
    }
    out = next;
  }
  return out;
}

/** Does any wire end on the outline of this box from outside? */
function landsOn(pg: Page, r: Rect): boolean {
  const { d, u } = pg;
  const t = 0.3 * u;
  const skip = new Set(r.segs);
  for (const i of pg.segsIn(grow(r.box, t))) {
    if (skip.has(i) || !pg.axis[i]) continue;
    const s = d.segs[i]!;
    if (len(s) < 0.6 * u) continue;
    for (const [p, q] of [
      [s.a, s.b],
      [s.b, s.a],
    ] as [P, P][]) {
      if (inside(q, grow(r.box, t))) continue;
      const onSide =
        pg.axis[i] === 'v'
          ? Math.min(Math.abs(p[1] - r.box[1]), Math.abs(p[1] - r.box[3])) < t && p[0] > r.box[0] + t && p[0] < r.box[2] - t
          : Math.min(Math.abs(p[0] - r.box[0]), Math.abs(p[0] - r.box[2])) < t && p[1] > r.box[1] + t && p[1] < r.box[3] - t;
      if (onSide) return true;
    }
  }
  return false;
}

/** Four or more even rungs with an upright line through their middle stand for the breakers of a panel. */
function ladders(pg: Page, syms: Sym[], free: (b: Box) => boolean): void {
  const { d, u } = pg;
  const rows = new Map<string, number[]>();
  d.segs.forEach((s, i) => {
    const l = len(s);
    if (pg.usedSeg.has(i) || pg.axis[i] !== 'h' || s.dash || l < 3 * u || l > 14 * u) return;
    const k = `${Math.round((half(s.a, s.b)[0] * 4) / u)},${Math.round((l * 4) / u)}`;
    const q = rows.get(k);
    if (q) q.push(i);
    else rows.set(k, [i]);
  });
  for (const ids of rows.values()) {
    if (ids.length < 4 || ids.length > 30) continue;
    ids.sort((a, b) => d.segs[a]!.a[1] - d.segs[b]!.a[1]);
    const ys = ids.map((i) => d.segs[i]!.a[1]);
    const step = (ys[ys.length - 1]! - ys[0]!) / (ys.length - 1);
    if (step < 0.6 * u || step > 4 * u || ys.some((y, n) => Math.abs(y - ys[0]! - n * step) > 0.15 * step)) continue;
    const box = boxOf(ids.flatMap((i) => [d.segs[i]!.a, d.segs[i]!.b]));
    const x = mid(box)[0];
    const spine = pg
      .segsIn(box)
      .filter(
        (i) =>
          pg.axis[i] === 'v' &&
          Math.abs(d.segs[i]!.a[0] - x) < 0.25 * u &&
          Math.min(d.segs[i]!.a[1], d.segs[i]!.b[1]) < box[1] - 0.2 * u &&
          Math.max(d.segs[i]!.a[1], d.segs[i]!.b[1]) > ys[ys.length - 2]!,
      );
    // the sides of a table stand at the ends of the rungs, not in the middle
    const sides = pg
      .segsIn(box)
      .filter((i) => pg.axis[i] === 'v' && Math.min(Math.abs(d.segs[i]!.a[0] - box[0]), Math.abs(d.segs[i]!.a[0] - box[2])) < 0.2 * u && len(d.segs[i]!) > 0.8 * (box[3] - box[1]));
    if (spine.length !== 1 || sides.length || !free(box)) continue;
    ids.forEach((i) => pg.usedSeg.add(i));
    syms.push({ kind: 'panel', what: 'ladder', box, sure: 0.6, words: [] });
  }
}

/** A long and a short plate next to each other inside a box: a battery cell. */
function cellsIn(pg: Page, r: Rect): boolean {
  const { d, u } = pg;
  const own = pg.segsIn(r.box).filter((i) => pg.axis[i] && !r.segs.includes(i) && within(segBox(d.segs[i]!), grow(r.box, -0.1 * u)) && len(d.segs[i]!) > 0.4 * u);
  return own.some((i) => {
    const k = pg.axis[i] === 'h' ? 0 : 1;
    const m = half(d.segs[i]!.a, d.segs[i]!.b);
    return own.some((j) => {
      if (pg.axis[j] !== pg.axis[i] || len(d.segs[j]!) < 1.5 * len(d.segs[i]!)) return false;
      const q = half(d.segs[j]!.a, d.segs[j]!.b);
      const off = Math.abs(q[1 - k]! - m[1 - k]!);
      return (
        Math.abs(q[k]! - m[k]!) < 0.12 * u &&
        off > 0.1 * u &&
        off < 0.9 * u &&
        [i, j].every((n) => own.some((t) => pg.axis[t] !== pg.axis[i] && gap(segBox(d.segs[t]!), segBox(d.segs[n]!)) < 0.1 * u))
      );
    });
  });
}

/** The piece of wire at a plate ends inside the case of the battery. */
function leadInside(pg: Page, p: P, axis: Axis, own: ReadonlySet<number>, box: Box): boolean {
  const i = pg.wireAt(p, axis, 0.3 * pg.u, own);
  return i >= 0 && within(segBox(pg.d.segs[i]!), grow(box, -0.1 * pg.u));
}

/** Rows of short parallel lines across a wire: battery cells, ground, a pair of contacts. */
function plates(pg: Page, syms: Sym[], free: (b: Box) => boolean, boxes: readonly Rect[]): void {
  const { d, u } = pg;
  const done = new Set<number>();
  for (const across of ['h', 'v'] as Axis[]) {
    const c = across === 'h' ? 0 : 1;
    const o = 1 - c;
    const list = d.segs
      .map((s, i) => ({ s, i, m: half(s.a, s.b), l: len(s) }))
      .filter((x) => pg.axis[x.i] === across && !pg.usedSeg.has(x.i) && !x.s.dash && x.l > 0.12 * u && x.l < 4 * u)
      .sort((a, b) => a.m[c]! - b.m[c]! || a.m[o]! - b.m[o]!);
    const bins = new Bins<number>(3 * u);
    list.forEach((x, n) => bins.add(segBox(x.s), n));
    const wire: Axis = across === 'h' ? 'v' : 'h';
    list.forEach((x, n) => {
      if (done.has(x.i)) return;
      const row = [n];
      // 14 is the most that means anything; a hatch has thousands
      for (let grew = true; grew && row.length < 60; ) {
        grew = false;
        const b = boxOf(row.flatMap((k) => [list[k]!.s.a, list[k]!.s.b]));
        for (const k of bins.near(across === 'h' ? [b[0], b[1] - 0.9 * u, b[2], b[3] + 0.9 * u] : [b[0] - 0.9 * u, b[1], b[2] + 0.9 * u, b[3]])) {
          if (row.includes(k) || done.has(list[k]!.i) || Math.abs(list[k]!.m[c]! - x.m[c]!) > 0.12 * u) continue;
          row.push(k);
          grew = true;
        }
      }
      if (row.length < 2 || row.length > 14) return;
      row.sort((p, q) => list[p]!.m[o]! - list[q]!.m[o]!);
      const ls = row.map((k) => list[k]!.l);
      const box = boxOf(row.flatMap((k) => [list[k]!.s.a, list[k]!.s.b]));
      const [lo, hi] = [box[o]!, box[o + 2]!];
      const cx = x.m[c]!;
      const pt = (y: number): P => (across === 'h' ? [cx, y] : [y, cx]);
      const own = new Set(row.map((k) => list[k]!.i));
      const above = pg.wireAt(pt(lo), wire, 0.3 * u, own) >= 0,
        below = pg.wireAt(pt(hi), wire, 0.3 * u, own) >= 0;
      if ((!above && !below) || !free(box)) return;
      const take = () =>
        row.forEach((k) => {
          done.add(list[k]!.i);
          pg.usedSeg.add(list[k]!.i);
        });
      const rising = ls.every((l, k) => k === 0 || l > ls[k - 1]! * 1.08),
        falling = ls.every((l, k) => k === 0 || l < ls[k - 1]! / 1.08);
      let swaps = 0;
      for (let k = 2; k < ls.length; k++) if (Math.sign(ls[k]! - ls[k - 1]!) !== Math.sign(ls[k - 1]! - ls[k - 2]!)) swaps++;
      if (row.length >= 4 && swaps >= row.length - 2 && Math.max(...ls) > 1.25 * Math.min(...ls) && Math.max(...ls) > 0.5 * u) {
        take();
        syms.push({ kind: 'battery', what: 'cells', box, axis: wire, ends: [pt(lo), pt(hi)], sure: 0.88, words: [] });
      } else if (row.length >= 3 && (rising || falling) && above !== below) {
        take();
        syms.push({ kind: 'aux', what: 'ground', box, axis: wire, sure: 0.9, words: [] });
      } else if (
        (row.length === 2 || row.length === 4) &&
        (above || below) &&
        Math.max(...ls) > 1.5 * Math.min(...ls) &&
        Math.max(...ls) < 2.6 * Math.min(...ls) &&
        (pg.wordsIn(grow(box, 1.5 * u)).some((l) => /^[+]( ?[-−–])?$/.test(l.s)) ||
          (row.length === 2 && above && below && boxes.some((r) => Math.max(w(r.box), h(r.box)) < 5 * u && [lo, hi].every((y) => leadInside(pg, pt(y), wire, own, r.box)))))
      ) {
        take();
        syms.push({ kind: 'battery', what: 'cells', box, axis: wire, ...(above && below ? { ends: [pt(lo), pt(hi)] } : {}), sure: 0.75, words: [] });
      } else if (row.length === 2 && above && below && Math.abs(ls[0]! - ls[1]!) < 0.15 * ls[0]! && ls[0]! > 0.6 * u && hi - lo < 1.4 * u && hi - lo > 0.15 * u) {
        const between = pg
          .segsIn(boxOf([pt(lo), pt(hi)]))
          .some(
            (i) =>
              pg.axis[i] === wire &&
              !own.has(i) &&
              len(d.segs[i]!) > hi - lo &&
              Math.min(d.segs[i]!.a[o]!, d.segs[i]!.b[o]!) < lo - 0.05 * u &&
              Math.max(d.segs[i]!.a[o]!, d.segs[i]!.b[o]!) > hi + 0.05 * u,
          );
        // a lead can be drawn in pieces
        const reach = [pt(lo), pt(hi)].map((p, side) => {
          const seen = new Set(own);
          let tip = p;
          for (let n = 0; n < 5; n++) {
            const i = pg.wireAt(tip, wire, n ? 0.1 * u : 0.3 * u, seen);
            if (i < 0) break;
            seen.add(i);
            const s = d.segs[i]!;
            tip = s.a[o]! > s.b[o]! === (side === 1) ? s.a : s.b;
          }
          return (tip[o]! - p[o]!) * (side ? 1 : -1);
        });
        const lead = Math.max(...reach) > 0.8 * u && Math.min(...reach) > 0.5 * u;
        // the tails of a current transformer look like two plates
        const tails = pg.arcs.near(grow(box, 0.3 * u)).some((i) => lie({ a: d.arcs[i]!.p0, b: d.arcs[i]!.p1 }) === wire);
        const square =
          hi - lo > 0.6 * ls[0]! && boxes.some((r) => Math.abs(r.box[o]! - lo) < 0.05 * u && Math.abs(r.box[o + 2]! - hi) < 0.05 * u && Math.abs(r.box[c]! - box[c]!) < 0.1 * u);
        if (between || !lead || tails || square) return;
        take();
        syms.push({ kind: 'switch', what: 'contacts', box, axis: wire, ends: [pt(lo), pt(hi)], sure: 0.45, words: [] });
      }
    });
  }
}

/** What a CAD block stands for, by its TYPE attribute or its name. */
export function blockKind(name: string, p: Placed): { type: NodeType; sure: number; load?: LoadKind } | null {
  const s = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
  const exact: Record<string, NodeType> = {
    UTILITY: 'utility',
    GENERATOR: 'generator',
    TRANSFORMER: 'transformer',
    BUS: 'bus',
    BREAKER: 'breaker',
    SWITCH: 'switch',
    FUSE: 'fuse',
    ATS: 'ats',
    STS: 'sts',
    UPS: 'ups',
    BATTERY: 'battery',
    PDU: 'pdu',
    PANEL: 'panel',
    LOAD: 'load',
    MOTOR: 'load',
  };
  const last = s.replace(/^OL3D /, '');
  if (exact[last]) return { type: exact[last], sure: 0.98, ...(last === 'MOTOR' ? { load: 'motor' as const } : {}) };
  if (s === 'DRAWOUT BREAKER' || last === 'DRAWOUT BREAKER') return { type: 'breaker', sure: 0.98 };
  if (/\b(TITLE|TITLEBLOCK|BORDER|NORTH|LOGO|NOTE|KEYNOTE|REV|LEGEND|TAG|ARROW|SEAL|STAMP|DIM)\b/.test(s)) return null;
  const words = `${s} ${Object.values(p.attrs).join(' ')}`;
  const byName = hint(s) ?? (/\bCB\b|\bBRK\b|\bBREAKER\w*|\bACB\d*|\bVCB\d*|\bMCCB\d*/.test(s) ? { type: 'breaker' as const, sure: 0.85 } : null);
  if (byName) return { ...byName, sure: Math.min(0.9, byName.sure) };
  const tag = Object.values(p.attrs)
    .map(asTag)
    .sort((a, b) => b.sure - a.sure)[0];
  const byAttr = tag && tag.sure > 0.5 ? hint(tag.tag) : null;
  if (byAttr && Object.keys(read(words).rating).length) return { ...byAttr, sure: 0.6 };
  return null;
}
