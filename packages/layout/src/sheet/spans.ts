/**
 * Minimise sum of w * (x[b] - x[a]) subject to x[b] - x[a] >= min, by network simplex. Used for
 * the rank of every item and for its x. With whole-number inputs the answer is on the same grid,
 * which is why wires come out straight instead of almost straight.
 */
export interface Span {
  a: number;
  b: number;
  min: number;
  w: number;
}

export function solveSpans(n: number, spans: readonly Span[], start?: ArrayLike<number>): number[] {
  if (!n) return [];
  const x = new Array<number>(n).fill(0);
  if (start) for (let i = 0; i < n; i++) x[i] = start[i] ?? 0;
  // drop weaker duplicates, keep their weight
  const m = spans.length;
  const pull = new Array<number>(n).fill(0);
  const out: number[][] = Array.from({ length: n }, () => []);
  const inc: number[][] = Array.from({ length: n }, () => []);
  for (let e = 0; e < m; e++) {
    const s = spans[e]!;
    pull[s.b]! += s.w;
    pull[s.a]! -= s.w;
    out[s.a]!.push(e);
    inc[s.b]!.push(e);
  }
  const slack = (e: number) => x[spans[e]!.b]! - x[spans[e]!.a]! - spans[e]!.min;

  // feasible start: push right until nothing is violated
  const queue: number[] = Array.from({ length: n }, (_, i) => i);
  const queued = new Uint8Array(n).fill(1);
  const visits = new Int32Array(n);
  for (let h = 0; h < queue.length; h++) {
    const v = queue[h]!;
    queued[v] = 0;
    if (++visits[v]! > n + 1) throw new Error('The drawing constraints contradict each other');
    for (const e of out[v]!) {
      const s = spans[e]!;
      if (x[s.b]! < x[v]! + s.min) {
        x[s.b] = x[v]! + s.min;
        if (!queued[s.b]) {
          queued[s.b] = 1;
          queue.push(s.b);
        }
      }
    }
  }

  // tight spanning tree
  const inTree = new Uint8Array(n);
  const isTree = new Uint8Array(m);
  const parentEdge = new Int32Array(n).fill(-1);
  const members: number[] = [];
  const grow = (from: number) => {
    const stack = [from];
    inTree[from] = 1;
    members.push(from);
    while (stack.length) {
      const v = stack.pop()!;
      for (const list of [out[v]!, inc[v]!])
        for (const e of list) {
          const u = spans[e]!.a === v ? spans[e]!.b : spans[e]!.a;
          if (inTree[u] || slack(e) !== 0) continue;
          inTree[u] = 1;
          isTree[e] = 1;
          members.push(u);
          stack.push(u);
        }
    }
  };
  grow(0);
  while (members.length < n) {
    let best = -1;
    let bestSlack = Infinity;
    for (let e = 0; e < m; e++) {
      const s = spans[e]!;
      if (inTree[s.a] === inTree[s.b]) continue;
      const k = slack(e);
      if (k < bestSlack) {
        bestSlack = k;
        best = e;
      }
    }
    if (best < 0) throw new Error('The drawing constraints are not connected');
    const s = spans[best]!;
    const d = inTree[s.a] ? bestSlack : -bestSlack;
    for (const v of members) x[v]! += d;
    const next = inTree[s.a] ? s.b : s.a;
    isTree[best] = 1;
    grow(next);
  }

  // pivots
  const order = new Int32Array(n);
  const first = new Int32Array(n);
  const last = new Int32Array(n);
  const sum = new Float64Array(n);
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (let e = 0; e < m; e++)
    if (isTree[e]) {
      adj[spans[e]!.a]!.push(e);
      adj[spans[e]!.b]!.push(e);
    }
  const stack: number[] = [];
  const walk = () => {
    let k = 0;
    parentEdge[0] = -1;
    stack.length = 0;
    stack.push(0);
    while (stack.length) {
      const v = stack.pop()!;
      order[k] = v;
      first[v] = k++;
      last[v] = first[v]!;
      sum[v] = pull[v]!;
      for (const e of adj[v]!) {
        if (e === parentEdge[v]) continue;
        const u = spans[e]!.a === v ? spans[e]!.b : spans[e]!.a;
        parentEdge[u] = e;
        stack.push(u);
      }
    }
    for (let i = n - 1; i > 0; i--) {
      const v = order[i]!;
      const s = spans[parentEdge[v]!]!;
      const p = s.a === v ? s.b : s.a;
      sum[p]! += sum[v]!;
      if (last[v]! > last[p]!) last[p] = last[v]!;
    }
  };
  let idle = 0;
  for (let it = 0; it < 12 * n + 200; it++) {
    walk();
    let leave = -1;
    let worst = -1e-9;
    for (let v = 0; v < n; v++) {
      const e = parentEdge[v]!;
      if (e < 0) continue;
      const f = spans[e]!.b === v ? sum[v]! : -sum[v]!;
      if (f < worst) {
        worst = f;
        leave = v;
        // after a run of moves that gain nothing, take the first one: that cannot cycle for long
        if (idle > 60) break;
      }
    }
    if (leave < 0) break;
    const e = parentEdge[leave]!;
    const headIsSub = spans[e]!.b === leave;
    const lo = first[leave]!;
    const hi = last[leave]!;
    const inSub = (v: number) => first[v]! >= lo && first[v]! <= hi;
    let enter = -1;
    let least = Infinity;
    for (let i = 0; i < m; i++) {
      const s = spans[i]!;
      if (isTree[i]) continue;
      // the new edge must cross the cut the other way
      if (headIsSub ? inSub(s.a) && !inSub(s.b) : !inSub(s.a) && inSub(s.b)) {
        const k = slack(i);
        if (k < least) {
          least = k;
          enter = i;
        }
      }
    }
    if (enter < 0) break;
    if (least) {
      const d = headIsSub ? least : -least;
      for (let i = lo; i <= hi; i++) x[order[i]!]! += d;
      idle = 0;
    } else idle++;
    isTree[e] = 0;
    isTree[enter] = 1;
    for (const v of [spans[e]!.a, spans[e]!.b]) adj[v]!.splice(adj[v]!.indexOf(e), 1);
    adj[spans[enter]!.a]!.push(enter);
    adj[spans[enter]!.b]!.push(enter);
  }
  const base = Math.min(...x);
  return x.map((v) => v - base);
}
