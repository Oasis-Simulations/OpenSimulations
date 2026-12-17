/** Exact x of everything for a given order: straight wires first, then short bars and narrow blocks. */
import { GAP, type Block, type End, type Item, type Leaf, type Piece, type Plan } from './plan';
import { solveSpans, type Span } from './spans';

export const GROUP_PAD = 10;
const TAP_STEP = 20;
const LAST: ReadonlySet<string> = new Set(['emergency', 's2']);

export interface Placed {
  x: Map<Leaf, number>;
  bars: Map<string, [number, number]>;
  groups: Map<string, [number, number]>;
  /** where each piece leaves and lands */
  ends: Map<Piece, [number, number]>;
  width: number;
}

/** Give each port its offset once the order says which wire comes from the left. */
export function assignPorts(p: Plan, upsSpan: Map<string, number>): void {
  const pull = new Map<object, [number, number]>();
  for (const q of p.pieces)
    for (const [me, other] of [
      [q.a, q.b],
      [q.b, q.a],
    ] as const)
      if (me.port) {
        const s = pull.get(me.port) ?? pull.set(me.port, [0, 0]).get(me.port)!;
        s[0] += other.leaf.seq;
        s[1]++;
      }
  const mean = (o: object) => {
    const s = pull.get(o);
    return s ? s[0] / s[1] : 0;
  };
  for (const part of p.parts.values()) {
    if (part.bar) continue;
    const { tops, bots, sym } = part;
    for (const list of [tops, bots]) list.sort((a, b) => mean(a) - mean(b) || (a.key < b.key ? -1 : 1));
    if (part.orient === 'side') {
      tops.forEach((q, i) => (q.dx = i ? 35 : -35));
      continue;
    }
    if (sym === 'ats' || sym === 'sts') {
      // a transfer switch keeps both its poles, also when only one is wired
      if (tops.length === 1) tops[0]!.dx = -20;
      else {
        // and the first source is on the left of every one of them, also where that crosses two wires
        tops.sort((a, b) => Number(LAST.has(a.key)) - Number(LAST.has(b.key)));
        tops.forEach((q, i) => (q.dx = -20 + 40 * i));
      }
    } else if (sym === 'ups') {
      const s = upsSpan.get(part.id) ?? 80;
      tops.forEach((q, i) => (q.dx = tops.length === 1 ? 0 : tops.length === 2 ? -s / 2 + s * i : -s / 2 + (s / 2) * i));
    } else tops.forEach((q, i) => (q.dx = -10 * (tops.length - 1) + 20 * i));
    bots.forEach((q, i) => (q.dx = -10 * (bots.length - 1) + 20 * i));
  }
}

export function solveX(p: Plan, pitch: Map<string, number>, start?: Placed): Placed {
  const spans: Span[] = [];
  const guess: number[] = [];
  const add = (x: number) => guess.push(x) - 1;
  const L = new Map<Block, number>();
  const R = new Map<Block, number>();
  const V = new Map<Leaf, [number, number]>();
  const barV = new Map<string, [number, number]>();
  const st = (l: Leaf) => start?.x.get(l) ?? l.x;

  const make = (b: Block) => {
    L.set(b, add(b.x));
    R.set(b, add(b.x));
    const run = b.kind === 'section' ? pitch.get(b.id) : undefined;
    let lead: number | null = null;
    let k = 0;
    for (const c of b.kids) {
      if (c.t === 'block') make(c);
      else if (c.kind === 'bar') {
        const bl = add(st(c));
        barV.set(c.node!, [bl, add(st(c))]);
        V.set(c, [bl, 0]);
      } else if (c.kind === 'note' && b.bar) continue;
      else if (c.kind === 'note') V.set(c, [L.get(b)!, GROUP_PAD]);
      else if (run && c.kind === 'node' && c.row === b.r1 && c.row > b.bar!.leaf.row) {
        if (lead === null) lead = add(st(c));
        V.set(c, [lead, run * k++]);
      } else V.set(c, [add(st(c)), 0]);
    }
    if (b.bar?.noteLeaf) V.set(b.bar.noteLeaf, [barV.get(b.bar.id)![0], 0]);
  };
  make(p.root);
  const min = (a: number, ao: number, b: number, bo: number, d: number, w = 0) => {
    if (a !== b) spans.push({ a, b, min: d + ao - bo, w });
  };

  const left = (k: Item): [number, number] => {
    if (k.t === 'block') return [L.get(k)!, 0];
    const [v, o] = V.get(k)!;
    return [v, o - k.l];
  };
  const rightOf = (k: Item): [number, number] => {
    if (k.t === 'block') return [R.get(k)!, 0];
    if (k.kind === 'bar') {
      const bar = p.parts.get(k.node!)!.bar!;
      return [barV.get(bar.id)![1], bar.panel ? bar.noteW + 6 : 0];
    }
    const [v, o] = V.get(k)!;
    return [v, o + k.r];
  };
  const gap = (a: Item, b: Item) => {
    const g = a.t === 'block' && a.kind === 'group' ? 1 : 0;
    const h = b.t === 'block' && b.kind === 'group' ? 1 : 0;
    const apart = a.comp !== b.comp || Math.abs(a.side - b.side) >= 0.9 ? 20 : 0;
    return GAP + (g || h ? 10 : 0) + apart;
  };
  const visit = (b: Block) => {
    const pad = b.kind === 'group' ? GROUP_PAD : 0;
    min(L.get(b)!, 0, R.get(b)!, 0, 2 * pad, 1);
    for (let row = b.r0; row <= b.r1; row++) {
      let prev: Item | null = null;
      for (const k of b.kids) {
        if (k.t === 'leaf' ? k.row !== row : row < k.r0 || row > k.r1) continue;
        const [v, o] = left(k);
        if (!prev) min(L.get(b)!, 0, v, o, pad);
        else {
          const [pv, po] = rightOf(prev);
          min(pv, po, v, o, gap(prev, k));
        }
        prev = k;
      }
      if (prev) {
        const [v, o] = rightOf(prev);
        min(v, o, R.get(b)!, 0, pad);
      }
    }
    for (const k of b.kids) if (k.t === 'block') visit(k);
  };
  visit(p.root);

  // where wires land; on a bar the tap follows the wire
  const ends = new Map<Piece, [[number, number], [number, number]]>();
  const helper = new Map<Piece, number>();
  const taps = new Map<string, { v: [number, number]; seq: number; own: boolean }[]>();
  for (const q of p.pieces) {
    const pos = (me: End, other: End): [number, number] => {
      if (!me.part?.bar) {
        const [v, o] = V.get(me.leaf)!;
        return [v, o + (me.port?.dx ?? 0)];
      }
      const bar = me.part.bar;
      const own = other.leaf.parent === bar.section;
      const v: [number, number] = own ? [V.get(other.leaf)![0], V.get(other.leaf)![1] + (other.port?.dx ?? 0)] : [add(other.leaf.x), 0];
      const key = `${bar.id}|${me.side}`;
      (taps.get(key) ?? taps.set(key, []).get(key)!).push({ v, seq: other.leaf.seq + (other.port?.dx ?? 0) / 1000, own });
      return v;
    };
    const a = pos(q.a, q.b);
    const b = pos(q.b, q.a);
    ends.set(q, [a, b]);
    if (a[0] === b[0]) continue;
    // |a - b| as a point that lies left of both
    const lane = q.a.leaf.kind === 'lane' && q.b.leaf.kind === 'lane';
    const cross = Math.abs(q.a.leaf.side - q.b.leaf.side) > 0.2;
    // a wire from one system to the other bends anyway; it must not pull its own system apart
    const jog = Math.abs((start?.ends.get(q)?.[0] ?? 0) - (start?.ends.get(q)?.[1] ?? 0));
    // a short jog looks like a slip of the pen: of two equal drawings take the one where it moved into a long run
    const w = q.a.side === q.b.side || cross ? 1 : lane ? 12 : jog > 0 && jog < 30 ? 11 : 8;
    const z = add(Math.min(guess[a[0]]! + a[1], guess[b[0]]! + b[1]));
    helper.set(q, z);
    min(z, 0, a[0], a[1], 0, w);
    min(z, 0, b[0], b[1], 0, w);
  }
  for (const [id, [bl, br]] of barV) {
    const bar = p.parts.get(id)!.bar!;
    // stronger than the wires to the other system, which must not stretch the bar
    min(bl, 0, br, 0, bar.panel ? 40 : 60, 4);
    if (!bar.panel) min(bl, 0, br, 0, bar.noteW + 6);
    for (const s of ['top', 'bot'] as const) {
      const list = (taps.get(`${id}|${s}`) ?? []).sort((x, y) => x.seq - y.seq);
      list.forEach((t, i) => {
        const edge = bar.panel ? 15 : 10;
        min(bl, 0, t.v[0], t.v[1], s === 'top' && !bar.panel && !bar.noteLeaf ? bar.noteW + 8 : edge);
        min(t.v[0], t.v[1], br, 0, edge);
        const q = list[i - 1];
        if (q && !(q.own && t.own)) min(q.v[0], q.v[1], t.v[0], t.v[1], TAP_STEP);
      });
    }
  }

  const sol = solveSpans(guess.length, spans, guess);
  const base = sol[L.get(p.root)!]!;
  const at = ([v, o]: [number, number]) => sol[v]! + o - base;

  centre(p, V, barV, ends, helper, spans, sol);

  const out: Placed = { x: new Map(), bars: new Map(), groups: new Map(), ends: new Map(), width: sol[R.get(p.root)!]! - base };
  for (const [l, v] of V) out.x.set(l, at(v));
  for (const [id, [a, b]] of barV) out.bars.set(id, [at([a, 0]), at([b, 0])]);
  for (const [id, g] of p.groups) out.groups.set(id, [at([L.get(g)!, 0]), at([R.get(g)!, 0])]);
  for (const [q, [a, b]] of ends) out.ends.set(q, [at(a), at(b)]);
  return out;
}

/**
 * The solver finds one of many drawings of equal cost. Of these a drafter takes the one where a
 * main stands over the middle of its bus, and a load with two feeds hangs midway between them.
 */
function centre(
  p: Plan,
  V: Map<Leaf, [number, number]>,
  barV: Map<string, [number, number]>,
  ends: Map<Piece, [[number, number], [number, number]]>,
  helper: Map<Piece, number>,
  spans: Span[],
  sol: number[],
): void {
  const up = new Int32Array(sol.length).map((_, i) => i);
  const find = (i: number): number => (up[i] === i ? i : (up[i] = find(up[i]!)));
  const across = (q: Piece) => Math.abs(q.a.leaf.side - q.b.leaf.side) > 0.2;
  for (const [q, [a, b]] of ends)
    if (!across(q) && sol[a[0]]! + a[1] === sol[b[0]]! + b[1]) {
      up[find(a[0])] = find(b[0]);
      if (helper.has(q)) up[find(helper.get(q)!)] = find(b[0]);
    }
  const barOf = new Map<number, [number, number]>();
  for (const v of barV.values()) for (const x of v) barOf.set(find(x), v);
  const byRoot = new Map<number, number[]>();
  for (let i = 0; i < sol.length; i++) (byRoot.get(find(i)) ?? byRoot.set(find(i), []).get(find(i))!).push(i);

  interface Bend {
    /** end inside the set, end outside, helper point */
    me: [number, number];
    other: [number, number];
    z: number | undefined;
    w: number;
  }
  const bends = new Map<number, Bend[]>();
  const weight = new Map(spans.map((s) => [s.a, s.w]));
  for (const [q, [a, b]] of ends) {
    if (find(a[0]) === find(b[0])) continue;
    const z = helper.get(q);
    const w = z === undefined ? 1 : weight.get(z)!;
    for (const [me, other] of [
      [a, b],
      [b, a],
    ] as const)
      (bends.get(find(me[0])) ?? bends.set(find(me[0]), []).get(find(me[0]))!).push({ me, other, z, w });
  }
  const spanBy = new Map<number, Span[]>();
  for (const s of spans) {
    if (find(s.a) === find(s.b)) continue;
    for (const v of [find(s.a), find(s.b)]) (spanBy.get(v) ?? spanBy.set(v, []).get(v)!).push(s);
  }
  const over = new Map<number, [number, number]>();
  for (const part of p.parts.values()) {
    if (!part.bar) continue;
    const own = p.pieces.filter((q) => (q.a.leaf === part.leaf && q.a.side === 'top') || (q.b.leaf === part.leaf && q.b.side === 'top'));
    if (own.length === 1) over.set(find(ends.get(own[0]!)![0][0]), barV.get(part.id)!);
  }
  // a tie hangs halfway between the ends of its two bars
  const ties = new Map<number, [[number, number], [number, number], [number, number]]>();
  for (const [l, v] of V) {
    if (l.kind !== 'tie') continue;
    const kids = l.parent.kids;
    const i = kids.indexOf(l);
    const [a, b] = [kids[i - 1], kids[i + 1]] as const;
    if (!a || !b) continue;
    const edge = (k: Item, end: 0 | 1): [number, number] => (k.t === 'block' ? [barV.get(k.bar!.id)![end], 0] : [V.get(k)![0], (end ? 1 : -1) * k.r]);
    ties.set(find(v[0]), [edge(a, 1), edge(b, 0), v]);
  }
  const helpers = new Set(helper.values());
  const sets = [...byRoot.keys()].filter((r) => !barOf.has(r) && !(byRoot.get(r)!.length === 1 && helpers.has(byRoot.get(r)![0]!)));
  for (let pass = 0; pass < 6; pass++) {
    let moved = false;
    for (const r of pass % 2 ? [...sets].reverse() : sets) {
      const members = byRoot.get(r)!;
      const list = bends.get(r) ?? [];
      let want: number;
      let lo = -Infinity;
      let hi = Infinity;
      const tie = ties.get(r);
      if (tie) want = (sol[tie[0][0]]! + tie[0][1] + sol[tie[1][0]]! + tie[1][1]) / 2 - sol[tie[2][0]]! - tie[2][1];
      else if (!list.length) {
        const bar = over.get(r);
        if (!bar) continue;
        const main = ends.get(p.pieces.find((q) => find(ends.get(q)![0][0]) === r && (q.a.part?.bar || q.b.part?.bar))!)!;
        want = (sol[bar[0]]! + sol[bar[1]]!) / 2 - sol[main[0][0]]! - main[0][1];
      } else {
        let pull = 0;
        let sum = 0;
        for (const b of list) {
          const d = sol[b.other[0]]! + b.other[1] - sol[b.me[0]]! - b.me[1];
          pull += Math.sign(d) * b.w;
          sum += d;
          if (d > 0) hi = Math.min(hi, d);
          else lo = Math.max(lo, d);
        }
        if (list.length === 2 && list[0]!.w === list[1]!.w) {
          // anywhere between two equal wires costs the same
          const d = list.map((b) => sol[b.other[0]]! + b.other[1] - sol[b.me[0]]! - b.me[1]);
          lo = Math.min(0, ...d);
          hi = Math.max(0, ...d);
        } else if (pull !== 0 || lo === -Infinity || hi === Infinity) continue;
        want = sum / list.length;
      }
      const loose = new Set(list.map((b) => b.z));
      for (const s of spanBy.get(r) ?? []) {
        if (loose.has(s.a)) continue;
        const k = sol[s.b]! - sol[s.a]! - s.min;
        if (find(s.a) === r) hi = Math.min(hi, k);
        else lo = Math.max(lo, -k);
      }
      const d = Math.max(Math.ceil(lo / 5) * 5, Math.min(Math.floor(hi / 5) * 5, Math.round(want / 10) * 10));
      if (!d || !Number.isFinite(d)) continue;
      for (const i of members) sol[i]! += d;
      for (const b of list) if (b.z !== undefined) sol[b.z] = Math.min(sol[b.me[0]]! + b.me[1], sol[b.other[0]]! + b.other[1]);
      moved = true;
    }
    if (!moved) break;
  }
}
