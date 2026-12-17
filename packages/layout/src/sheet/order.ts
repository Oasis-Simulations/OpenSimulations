/**
 * Left to right order. One order per block holds for all its rows, so an enclosure is always one
 * piece and two enclosures can never interleave. The search is a fixed number of steps: the same
 * document gives the same drawing.
 */
import { GAP, type Block, type Item, type Leaf, type Piece, type Plan } from './plan';

const rowsOf = (k: Item): [number, number] => (k.t === 'leaf' ? [k.row, k.row] : [k.r0, k.r1]);
const share = (a: Item, b: Item) => rowsOf(a)[0] <= rowsOf(b)[1] && rowsOf(b)[0] <= rowsOf(a)[1];

const FIRST: Readonly<Record<string, readonly [string, string]>> = { ats: ['normal', 'emergency'], sts: ['s1', 's2'], ups: ['input', 'bypass'] };

export function orderPlan(p: Plan): void {
  const { root, pieces, leaves } = p;
  const blocks: Block[] = [];
  const collect = (b: Block) => {
    blocks.push(b);
    for (const k of b.kids) if (k.t === 'block') collect(k);
  };
  collect(root);
  const byChannel: Piece[][] = [];
  for (const q of pieces) (byChannel[q.ch + 1] ??= []).push(q);
  const groups = [...p.groups.values()];

  // ------------------------------------------------------------ first order: by side, then along the wires
  const adj = new Map<Leaf, Leaf[]>();
  for (const q of pieces) {
    (adj.get(q.a.leaf) ?? adj.set(q.a.leaf, []).get(q.a.leaf)!).push(q.b.leaf);
    (adj.get(q.b.leaf) ?? adj.set(q.b.leaf, []).get(q.b.leaf)!).push(q.a.leaf);
  }
  const found = new Map<Leaf, number>();
  const starts = [...leaves].sort((a, b) => a.comp - b.comp || a.side - b.side || a.row - b.row || a.key - b.key);
  for (const s of starts) {
    if (found.has(s)) continue;
    const stack = [s];
    while (stack.length) {
      const v = stack.pop()!;
      if (found.has(v)) continue;
      found.set(v, found.size);
      const list = (adj.get(v) ?? []).filter((u) => !found.has(u)).sort((a, b) => b.key - a.key);
      stack.push(...list);
    }
  }
  const first = (k: Item): number => (k.t === 'leaf' ? (found.get(k) ?? 1e9) : Math.min(...k.kids.map(first)));
  const cmpFixed = (a: Item, b: Item) => a.comp - b.comp || sideCmp(a, b);
  for (const b of blocks) {
    if (b.kind === 'chain') continue;
    if (b.kind === 'section') b.kids.sort((x, y) => x.key - y.key);
    else {
      const f = new Map(b.kids.map((k) => [k, first(k)]));
      b.kids.sort((x, y) => cmpFixed(x, y) || f.get(x)! - f.get(y)! || x.key - y.key);
    }
  }
  for (const b of blocks) if (b.kind === 'chain' && b.kids[0]!.side > b.kids[b.kids.length - 1]!.side) b.kids.reverse();

  // ------------------------------------------------------------ what a reader expects from left to right
  // items of one kind that hang on the same thing go by their tags; the others follow what feeds them
  const supply = (id: string) => (p.model.incoming.get(id) ?? []).map((e) => e.from).sort();
  const alike: { kids: Item[]; w: number }[] = [];
  for (const b of blocks) {
    const by = new Map<string, Item[]>();
    const add = (name: string, k: Item) => (by.get(name) ?? by.set(name, []).get(name)!).push(k);
    for (const k of b.kids) {
      if (k.t === 'leaf' && k.kind !== 'node' && k.kind !== 'bar') continue;
      const [r0, r1] = rowsOf(k);
      const board = k.t === 'leaf' ? undefined : k.kind === 'section' ? k.id : p.model.assemblies.get(k.id)?.buses[0];
      const lead = board === undefined ? undefined : p.first.get(board);
      if (lead !== undefined) add(`first ${lead}`, k);
      else if (k.t === 'leaf') {
        const from = b.kind === 'section' ? '' : supply(k.node!).join();
        if (from || b.kind === 'section' || !p.model.outgoing.get(k.node!)!.length) add(`${r0} ${p.parts.get(k.node!)!.sym} ${from}`, k);
      } else if (k.kind === 'section') add(`${r0} ${r1} ${supply(k.id).join()}`, k);
    }
    // board 1 left of board 2 is worth a crossing: a reader takes the first board for the first one
    for (const [name, kids] of by) if (kids.length > 1) alike.push({ kids, w: name.startsWith('first') ? 2.4 : 0.95 });
  }
  // the first input of a transfer switch or a UPS is on the left
  const poles: [Leaf, Leaf][] = [];
  for (const part of p.parts.values()) {
    if (part.sym !== 'ats' && part.sym !== 'sts' && part.sym !== 'ups') continue;
    const at = (key: string) => pieces.find((q) => q.b.leaf === part.leaf && q.b.port?.key === key)?.a.leaf;
    const [a, b] = FIRST[part.sym]!.map(at);
    if (a && b) poles.push([a, b]);
  }

  // ------------------------------------------------------------ measure
  const right = new Float64Array(p.rows);
  let wide = 0;
  const pack = (b: Block, rev: boolean) => {
    const n = b.kids.length;
    for (let i = 0; i < n; i++) {
      const k = b.kids[rev ? n - 1 - i : i]!;
      if (k.t === 'leaf') {
        const l = rev ? k.r : k.l;
        const r = rev ? k.l : k.r;
        const x = right[k.row]! + GAP + l;
        put(k, x, rev);
        right[k.row] = x + r;
      } else {
        let s = 0;
        for (let r = k.r0; r <= k.r1; r++) s = Math.max(s, right[r]!);
        for (let r = k.r0; r <= k.r1; r++) right[r] = s;
        pack(k, rev);
        let e = 0;
        for (let r = k.r0; r <= k.r1; r++) e = Math.max(e, right[r]!);
        for (let r = k.r0; r <= k.r1; r++) right[r] = e;
        put(k, (s + e) / 2, rev);
      }
    }
  };
  const put = (k: Item, x: number, rev: boolean) => {
    // halfway between the drawing pushed to the left and the one pushed to the right
    k.x = rev ? (k.x + wide - x) / 2 : x;
  };
  const measure = () => {
    let n = 0;
    const number = (b: Block) => {
      b.s0 = n;
      for (const k of b.kids)
        if (k.t === 'leaf') k.seq = n++;
        else number(k);
      b.s1 = n - 1;
    };
    number(root);
    right.fill(0);
    pack(root, false);
    wide = Math.max(...right);
    right.fill(0);
    pack(root, true);
  };
  const upper = (q: Piece) => (q.a.side === 'bot' ? q.a.leaf : q.b.leaf);
  const lower = (q: Piece) => (q.a.side === 'bot' ? q.b.leaf : q.a.leaf);
  // what never changes while the order does, because the cost is asked for hundreds of times
  const channels = byChannel.flatMap((list, i) => {
    const through = list.filter((q) => q.a.side !== q.b.side);
    if (!through.length) return [];
    const ch = i - 1;
    return [
      {
        up: through.map(upper),
        low: through.map(lower),
        t: new Int32Array(through.length),
        b: new Int32Array(through.length),
        past: groups.filter((g) => g.r0 <= ch && g.r1 >= ch + 1),
      },
    ];
  });
  const cost = (): number => {
    measure();
    let c = 0;
    for (const { up, low, t, b, past } of channels) {
      const n = up.length;
      for (let x = 0; x < n; x++) {
        t[x] = up[x]!.seq;
        b[x] = low[x]!.seq;
      }
      for (let x = 1; x < n; x++) {
        const [tx, bx] = [t[x]!, b[x]!];
        for (let y = 0; y < x; y++) if ((tx - t[y]!) * (bx - b[y]!) < 0) c++;
      }
      for (const g of past) for (let x = 0; x < n; x++) if ((t[x]! < g.s0 && b[x]! > g.s1) || (t[x]! > g.s1 && b[x]! < g.s0)) c += 6;
    }
    let len = 0;
    for (const q of pieces) len += Math.abs(q.a.leaf.x - q.b.leaf.x);
    // the order of the tags: less than one crossing, more than the wire that it costs
    let odd = 0;
    for (const { kids: f, w } of alike) {
      let inv = 0;
      for (let i = 1; i < f.length; i++) for (let j = 0; j < i; j++) if ((f[i]!.x - f[j]!.x) * (f[i]!.key - f[j]!.key) < 0) inv++;
      // neighbours out of order are what a reader stumbles over
      let breaks = 0;
      if (inv) {
        const row = [...f].sort((a, b) => a.x - b.x);
        for (let i = 1; i < row.length; i++) if (row[i]!.key < row[i - 1]!.key) breaks++;
      }
      odd += (w / 2) * (inv / ((f.length * (f.length - 1)) / 2) + breaks / (f.length - 1));
    }
    for (const [a, b] of poles) if (a.seq > b.seq) odd += 0.5;
    return c + len / 4000 + odd;
  };

  // ------------------------------------------------------------ sweeps, keep the best
  const save = () => blocks.map((b) => [...b.kids]);
  const load = (s: Item[][]) => blocks.forEach((b, i) => (b.kids = s[i]!.slice()));
  let best = cost();
  let kept = save();
  const pulls = new Map<Item, [number, number]>();
  const pullUp = (k: Item, from: Leaf, to: Leaf) => {
    // each enclosing item feels the wires that leave it
    let cur: Item | null = k;
    while (cur && cur.parent) {
      if (cur.t === 'block' && holds(cur, to)) break;
      const s = pulls.get(cur) ?? pulls.set(cur, [0, 0]).get(cur)!;
      s[0] += to.x - from.x;
      s[1]++;
      cur = cur.parent;
    }
  };
  const holds = (b: Block, l: Leaf) => l.seq >= b.s0 && l.seq <= b.s1;
  for (let it = 0; it < 14; it++) {
    pulls.clear();
    for (const q of pieces) {
      pullUp(q.a.leaf, q.a.leaf, q.b.leaf);
      pullUp(q.b.leaf, q.b.leaf, q.a.leaf);
    }
    const want = (k: Item) => {
      const s = pulls.get(k);
      return k.x + (s ? s[0] / s[1] : 0);
    };
    for (const b of blocks) {
      if (b.kind === 'chain') {
        if (cmpFixed(b.kids[0]!, b.kids[b.kids.length - 1]!) === 0 && want(b.kids[0]!) > want(b.kids[b.kids.length - 1]!)) b.kids.reverse();
        continue;
      }
      const w = new Map(b.kids.map((k) => [k, Math.round(want(k))]));
      b.kids.sort((x, y) => (b.kind === 'section' ? noteFirst(x, y) : cmpFixed(x, y)) || w.get(x)! - w.get(y)! || x.key - y.key);
    }
    const c = cost();
    if (c < best - 1e-6) {
      best = c;
      kept = save();
    }
  }
  load(kept);

  const mirror = (b: Block) => {
    b.kids.reverse();
    if (b.kind === 'section') b.kids.sort(noteFirst);
    for (const k of b.kids) if (k.t === 'block') mirror(k);
  };
  // what hangs below a row follows it: a swap of two boards alone only moves the crossing down
  const feeds = new Map<Item, Set<Leaf>>();
  for (const q of pieces) {
    const [u, d] = q.a.leaf.row < q.b.leaf.row ? [q.a.leaf, q.b.leaf] : [q.b.leaf, q.a.leaf];
    if (u.row === d.row) continue;
    for (let k: Item | null = d; k?.parent; k = k.parent) {
      if (rowsOf(k)[0] !== d.row) break;
      (feeds.get(k) ?? feeds.set(k, new Set()).get(k)!).add(u);
    }
  }
  const follow = (row: number) => {
    for (let r = row + 1; r < p.rows; r++) {
      measure();
      for (const b of blocks) {
        if (b.kind === 'chain') continue;
        const mine = b.kids.flatMap((k, i) => (rowsOf(k)[0] === r && feeds.has(k) ? [i] : []));
        if (mine.length < 2) continue;
        const x = new Map(mine.map((i) => [b.kids[i]!, [...feeds.get(b.kids[i]!)!].reduce((a, u) => a + u.seq, 0) / feeds.get(b.kids[i]!)!.size]));
        const sorted = [...x.keys()].sort((k, o) => (b.kind === 'section' ? 0 : cmpFixed(k, o)) || x.get(k)! - x.get(o)! || k.key - o.key);
        mine.forEach((i, n) => (b.kids[i] = sorted[n]!));
      }
    }
  };
  let trips = 60;
  /** Small moves while they help. `after` puts a change on one side onto the others. */
  const improve = (budget: number, move: (b: Block) => boolean, stays: (k: Item) => boolean, after: () => void) => {
    const attempt = (apply: () => void): boolean => {
      if (budget-- <= 0) return false;
      const was = save();
      apply();
      after();
      const c = cost();
      if (c < best - 1e-6) {
        best = c;
        return true;
      }
      load(was);
      return false;
    };
    for (let pass = 0; pass < 4 && budget > 0; pass++) {
      let moved = false;
      // an item that stands apart from its neighbours by tag goes straight to them, however far that is
      for (const { kids: f } of alike) {
        const b = f[0]!.parent!;
        if (f.length < 3 || !move(b)) continue;
        for (const k of [...f].sort((x, y) => x.key - y.key)) {
          if (stays(k)) continue;
          const row = b.kids.filter((o) => f.includes(o));
          const [i, n] = [row.indexOf(k), f.filter((o) => o.key < k.key).length];
          if (i === n) continue;
          const to = row[n]!;
          const go = () => {
            const at = b.kids.indexOf(to);
            b.kids.splice(b.kids.indexOf(k), 1);
            b.kids.splice(at, 0, k);
          };
          if (
            attempt(() => {
              go();
              follow(rowsOf(k)[0]);
            }) ||
            attempt(go)
          )
            moved = true;
        }
      }
      for (const b of blocks) {
        if (!move(b)) continue;
        if (b.kind !== 'root' && b.kids.length > 1 && attempt(() => mirror(b))) moved = true;
        if (b.kind === 'chain') continue;
        for (let i = 0; i < b.kids.length; i++) {
          const k = b.kids[i]!;
          if ((k.t === 'leaf' && (k.kind === 'bar' || k.kind === 'note')) || stays(k)) continue;
          let j = i + 1;
          while (j < b.kids.length && !share(k, b.kids[j]!)) j++;
          const o = b.kids[j];
          if (!o || (b.kind !== 'section' && cmpFixed(k, o) !== 0)) continue;
          if (
            attempt(() => {
              b.kids.splice(i, 1);
              b.kids.splice(j, 0, k);
            }) ||
            attempt(() => {
              b.kids.splice(j, 1);
              b.kids.splice(i, 0, o);
            }) ||
            (trips-- > 0 &&
              attempt(() => {
                b.kids.splice(j, 1);
                b.kids.splice(i, 0, o);
                follow(rowsOf(o)[0]);
              }))
          )
            moved = true;
        }
      }
      if (!moved) break;
    }
  };
  const budget = Math.min(900, Math.floor(160000 / (leaves.length + pieces.length)));
  // two starts: what the wires want, and the order of the tags from the sources down
  const anyway = [() => true, () => false, () => undefined] as const;
  const wired = kept;
  improve(Math.ceil(budget / 2), ...anyway);
  const one = { best, kids: save() };
  load(wired);
  for (const b of blocks)
    if (b.kind === 'chain') {
      if (cmpFixed(b.kids[0]!, b.kids[b.kids.length - 1]!) === 0 && b.kids[0]!.key > b.kids[b.kids.length - 1]!.key) b.kids.reverse();
    } else b.kids.sort((x, y) => (b.kind === 'section' ? noteFirst(x, y) : cmpFixed(x, y)) || x.key - y.key);
  follow(-1);
  best = cost();
  trips = 60;
  improve(Math.ceil(budget / 2), ...anyway);
  if (one.best <= best) load(one.kids);
  best = cost();

  // ------------------------------------------------------------ one rule for the whole of a side
  if (p.twins.length) {
    const found = save();
    // which side leads matters only for where the search starts
    const own = (k: Item, m: Map<Item, Item>) => m.has(k) && Number.isInteger(k.side);
    let least = Infinity;
    let winner = found;
    const rules = p.twins.length > 1 ? (['twin'] as const) : (['twin', 'mirror'] as const);
    for (const rule of rules)
      for (const lead of [false, true]) {
        load(found);
        const follows = new Set<Item>();
        for (const m of p.twins) for (const k of m.keys()) if (Number.isInteger(k.side) && k.side !== 0) follows.add(k);
        const sync = (from0: boolean) => {
          for (const m of p.twins) {
            const isTarget = (k: Item) => own(k, m) && (k.side === 0) !== from0;
            const isSource = (k: Item) => own(k, m) && (k.side === 0) === from0;
            const put = (into: Block, list: Item[]) => {
              const want = list.map((k) => m.get(k)!).filter((k) => k.parent === into);
              if (rule === 'mirror') want.reverse();
              const slots = into.kids.flatMap((k, i) => (isTarget(k) ? [i] : []));
              if (slots.length === want.length) slots.forEach((i, n) => (into.kids[i] = want[n]!));
              if (into.kind === 'section') into.kids.sort(noteFirst);
            };
            for (const b of blocks) {
              const other = m.get(b) as Block | undefined;
              if (!other) put(b, b.kids.filter(isSource));
              else if (isSource(b)) put(other, b.kids.filter(isSource));
            }
          }
        };
        if (lead && p.twins.length > 1) break;
        sync(!lead);
        best = cost();
        improve(
          Math.ceil(budget / 3),
          (b) => !follows.has(b),
          (k) => follows.has(k),
          () => sync(true),
        );
        if (best < least - 1e-6) {
          least = best;
          winner = save();
          p.rule = rule;
        }
      }
    load(winner);
  }
  cost();
}

/** A rounded side keeps items that belong to one system together. */
function sideCmp(a: Item, b: Item): number {
  return Math.sign(Math.round(a.side * 8) - Math.round(b.side * 8));
}
const noteFirst = (x: Item, y: Item) => Number(y.t === 'leaf' && y.kind === 'note') - Number(x.t === 'leaf' && x.kind === 'note');
