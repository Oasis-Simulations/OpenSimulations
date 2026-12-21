/**
 * Takes the paper apart from the drawing: border, title block, tables, and the corners with notes
 * and a legend. A line of the title block has both ends on another line of the title block, and
 * the first of them is the border. A wire of a one-line never does that.
 */
import { grow, inside, mid, type Box, type Drawing, type P } from '../drawing';
import { lie, type Axis } from './shapes';
import type { Line } from './words';

interface Run {
  axis: Axis;
  o: number;
  lo: number;
  hi: number;
  ids: number[];
}

const PAPER =
  /\b(LEGEND|ABBREVIATIONS?|SYMBOLS?|GENERAL NOTES?|KEY ?NOTES?|NOTES|DRAWN|CHECKED|APPROVED|DESIGNED|REVISIONS?|REV|SCALE|SHEET|DWG|DRAWING NO|PROJECT|SCHEDULE|DATE|TITLE|KEY PLAN|SEAL|CONSULTANT)\b/i;

export interface Sheet {
  /** words outside the drawing areas: title block, notes, tables along the border */
  paper: Line[];
  /** words of the drawing itself */
  lines: Line[];
  /** symbols could stand in these areas, but they were not looked at */
  skipped: Box[];
}

export function takeOffSheet(d: Drawing, lines: Line[], u: number): Sheet {
  // ---- long straight lines, with pieces put together
  const rows = new Map<string, { lo: number; hi: number; o: number; i: number }[]>();
  d.segs.forEach((s, i) => {
    const axis = lie(s);
    if (!axis || s.dash) return;
    const k = axis === 'h' ? 0 : 1;
    const lo = Math.min(s.a[k], s.b[k]),
      hi = Math.max(s.a[k], s.b[k]);
    if (hi - lo < 0.5 * u) return;
    const o = s.a[1 - k]!;
    const key = `${axis}${Math.round((o * 5) / u)}`;
    const r = rows.get(key);
    if (r) r.push({ lo, hi, o, i });
    else rows.set(key, [{ lo, hi, o, i }]);
  });
  const runs: Run[] = [];
  for (const [key, list] of rows) {
    list.sort((a, b) => a.lo - b.lo);
    let cur: Run | null = null;
    for (const x of list) {
      if (cur && x.lo <= cur.hi + 0.15 * u) {
        cur.hi = Math.max(cur.hi, x.hi);
        cur.ids.push(x.i);
      } else {
        cur = { axis: key[0] as Axis, o: x.o, lo: x.lo, hi: x.hi, ids: [x.i] };
        runs.push(cur);
      }
    }
  }
  const size = (a: Axis) => (a === 'h' ? d.w : d.h);
  const across = (a: Axis) => (a === 'h' ? d.h : d.w);
  const on = new Set<Run>();
  for (const r of runs) {
    const m = 0.09 * across(r.axis);
    if (r.hi - r.lo > 0.6 * size(r.axis) && (r.o < m || r.o > across(r.axis) - m)) on.add(r);
  }
  if (on.size >= 2) {
    const t = 0.35 * u;
    const bins: Record<Axis, Run[]> = { h: runs.filter((r) => r.axis === 'h'), v: runs.filter((r) => r.axis === 'v') };
    const meets = (r: Run, end: number): Run[] => bins[r.axis === 'h' ? 'v' : 'h'].filter((q) => Math.abs(q.o - end) < t && q.lo - t < r.o && q.hi + t > r.o);
    const ends = new Map<Run, [Run[], Run[]]>();
    const at = (r: Run) => {
      let e = ends.get(r);
      if (!e) ends.set(r, (e = [meets(r, r.lo), meets(r, r.hi)]));
      return e;
    };
    const pool = runs.filter((r) => r.hi - r.lo > 1.5 * u);
    for (let again = true; again; ) {
      again = false;
      for (const r of pool) {
        if (on.has(r)) continue;
        const [a, b] = at(r);
        const fa = a.some((q) => on.has(q)),
          fb = b.some((q) => on.has(q));
        if (fa && fb) {
          on.add(r);
          again = true;
        } else if (fa || fb) {
          // two lines that make a corner and cut a piece off the sheet
          const mate = (fa ? b : a).find((q) => {
            if (on.has(q)) return false;
            const [c, e] = at(q);
            const atLow = Math.abs(q.lo - r.o) < t,
              atHigh = Math.abs(q.hi - r.o) < t;
            return (atLow && e.some((x) => on.has(x))) || (atHigh && c.some((x) => on.has(x)));
          });
          if (mate && Math.max(r.hi - r.lo, mate.hi - mate.lo) > 12 * u && Math.min(r.hi - r.lo, mate.hi - mate.lo) > 3 * u) {
            on.add(r).add(mate);
            again = true;
          }
        }
      }
    }
  }

  // ---- tables that stand free: four or more level lines of one length, closed at both ends
  const tables: Box[] = [];
  const level = new Map<string, Run[]>();
  for (const r of runs) {
    if (r.axis !== 'h' || on.has(r) || r.hi - r.lo < 8 * u) continue;
    const k = `${Math.round(r.lo / u)}|${Math.round(r.hi / u)}`;
    const q = level.get(k);
    if (q) q.push(r);
    else level.set(k, [r]);
  }
  for (const [k, own] of level) {
    const [a, b] = k.split('|').map(Number) as [number, number];
    const all = [-1, 0, 1]
      .flatMap((p) => [-1, 0, 1].flatMap((q) => level.get(`${a + p}|${b + q}`) ?? []))
      .filter((r) => Math.abs(r.lo - own[0]!.lo) < 0.5 * u && Math.abs(r.hi - own[0]!.hi) < 0.5 * u);
    all.sort((p, q) => p.o - q.o);
    const [x0, x1] = [own[0]!.lo, own[0]!.hi];
    // two tables of one width can stand above each other: the sides say where each one stops
    const joined = (p: Run, q: Run) => [x0, x1].every((x) => runs.some((r) => r.axis === 'v' && Math.abs(r.o - x) < 0.5 * u && r.lo < p.o + 0.3 * u && r.hi > q.o - 0.3 * u));
    for (let from = 0, to = 1; to <= all.length; to++) {
      if (to < all.length && joined(all[to - 1]!, all[to]!)) continue;
      const own = all.slice(from, to);
      from = to;
      if (own.length < 4) continue;
      const box: Box = [x0, own[0]!.o, x1, own[own.length - 1]!.o];
      if (lines.filter((l) => inside(mid(l.box), box)).length >= 2 * (own.length - 1)) tables.push(grow(box, 0.3 * u));
    }
  }
  // a panel schedule names itself, however its rows are drawn
  for (const l of lines) {
    if (!/\bSCHEDULE\b/i.test(l.s) || tables.some((t) => inside(mid(l.box), t))) continue;
    const c = mid(l.box);
    const sides = runs.filter((r) => r.axis === 'v' && r.lo < c[1] && r.hi > c[1] && r.hi - r.lo > 10 * u && r.hi - c[1] > 3 * (c[1] - r.lo));
    let best: Box | null = null;
    for (const a of sides)
      for (const b of sides) {
        if (a.o > l.box[0] || b.o < l.box[2] || Math.abs(a.lo - b.lo) > u || Math.abs(a.hi - b.hi) > u || b.o - a.o > 0.6 * d.w) continue;
        const box: Box = [a.o, a.lo, b.o, a.hi];
        const rows = runs.filter((r) => r.axis === 'h' && r.o > a.lo && r.o < a.hi && r.lo > a.o - u && r.hi < b.o + u && r.hi - r.lo > 0.3 * (b.o - a.o)).length;
        if (rows >= 3 && lines.filter((x) => inside(mid(x.box), box)).length >= 8 && (!best || b.o - a.o < best[2] - best[0])) best = box;
      }
    if (best) tables.push(grow(best, 0.3 * u));
  }
  const inTable = (p: P) => tables.some((t) => inside(p, t));

  // ---- the areas between those lines
  const n = 320;
  const cell = Math.max(d.w, d.h) / n;
  const W = Math.ceil(d.w / cell) + 1,
    H = Math.ceil(d.h / cell) + 1;
  const wall = new Uint8Array(W * H);
  const clampTo = (x: number, m: number) => Math.min(m - 1, Math.max(0, Math.floor(x / cell)));
  for (const r of on)
    for (let k = clampTo(r.lo, r.axis === 'h' ? W : H); k <= clampTo(r.hi, r.axis === 'h' ? W : H); k++) {
      const o = clampTo(r.o, r.axis === 'h' ? H : W);
      wall[r.axis === 'h' ? o * W + k : k * W + o] = 1;
    }
  const area = new Int32Array(W * H).fill(-1);
  const sizes: number[] = [];
  const boxes: Box[] = [];
  for (let i = 0; i < W * H; i++) {
    if (wall[i] || area[i] !== -1) continue;
    const id = sizes.length;
    let count = 0;
    const b: Box = [Infinity, Infinity, -Infinity, -Infinity];
    const stack = [i];
    area[i] = id;
    while (stack.length) {
      const k = stack.pop()!;
      count++;
      const x = k % W,
        y = (k - x) / W;
      b[0] = Math.min(b[0], x * cell);
      b[1] = Math.min(b[1], y * cell);
      b[2] = Math.max(b[2], (x + 1) * cell);
      b[3] = Math.max(b[3], (y + 1) * cell);
      if (x > 0) push(k - 1);
      if (x < W - 1) push(k + 1);
      if (y > 0) push(k - W);
      if (y < H - 1) push(k + W);
    }
    sizes.push(count);
    boxes.push(b);
    function push(k: number) {
      if (wall[k] || area[k] !== -1) return;
      area[k] = id;
      stack.push(k);
    }
  }
  const areaAt = (p: P): number => {
    const x = clampTo(p[0], W),
      y = clampTo(p[1], H);
    const k = area[y * W + x]!;
    if (k >= 0) return k;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const q = area[Math.min(H - 1, Math.max(0, y + dy)) * W + Math.min(W - 1, Math.max(0, x + dx))]!;
      if (q >= 0) return q;
    }
    return -1;
  };
  const words = new Map<number, Line[]>();
  for (const l of lines) {
    const k = areaAt(mid(l.box));
    const q = words.get(k);
    if (q) q.push(l);
    else words.set(k, [l]);
  }
  // a border with rounded corners does not close: what lies around it is then the drawing itself
  const edge = areaAt([0, 0]);
  const outer = edge >= 0 && sizes[edge]! > 0.5 * W * H && !sizes.some((q, i) => i !== edge && q > 0.25 * W * H) ? -1 : edge;
  const biggest = Math.max(0, ...sizes.filter((_, i) => i !== outer || sizes.length === 1));
  const off = new Set<number>();
  sizes.forEach((s, i) => {
    if (s === biggest || sizes.length === 1 || (i === edge && outer < 0)) return;
    const text = (words.get(i) ?? []).map((l) => l.s).join(' ');
    if (i === outer || s < 0.05 * W * H || (s < 0.35 * biggest && PAPER.test(text))) off.add(i);
  });

  const cut = new Set<number>();
  for (const r of on) r.ids.forEach((i) => cut.add(i));
  const away = (p: P) => off.has(areaAt(p));
  d.segs = d.segs.filter((s, i) => !cut.has(i) && !away([(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2]));
  d.arcs = d.arcs.filter((a) => !away(a.mid));
  d.circles = d.circles.filter((c) => !away(c.c));
  d.fills = d.fills.filter((f) => !away(mid(f.box)));
  if (tables.length) {
    d.segs = d.segs.filter((s) => !(inTable(s.a) && inTable(s.b)));
    d.arcs = d.arcs.filter((a) => !inTable(a.mid));
    d.circles = d.circles.filter((c) => !inTable(c.c));
    d.fills = d.fills.filter((f) => !inTable(mid(f.box)));
  }
  const paper = lines.filter((l) => away(mid(l.box)) || inTable(mid(l.box)));
  const gone = new Set(paper);
  return { paper, lines: lines.filter((l) => !gone.has(l)), skipped: [...off].filter((i) => i !== outer).map((i) => boxes[i]!) };
}
