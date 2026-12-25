/** The lines that trays may follow, and the shortest way over them. Pure. */

/** The price of a turn, in metres of straight run. */
const TURN = 1.5;

export interface PLine {
  id: number;
  o: 'x' | 'z';
  c: number;
  a: number;
  b: number;
  side: string | null;
  room: string | null;
  /** lowest and highest c that keeps a tray off the walls */
  min: number;
  max: number;
}
export interface Leg {
  line: PLine;
  from: number;
  to: number;
}

/** Shortest way over the crossings of the pathway lines, with a price on every turn. */
export function makeGrid(lines: PLine[]) {
  interface Node {
    x: PLine;
    z: PLine;
  }
  const nodes: Node[] = [];
  const on = new Map<number, number[]>(lines.map((l) => [l.id, []]));
  for (const x of lines)
    for (const z of lines) {
      if (x.o !== 'x' || z.o !== 'z') continue;
      if (z.c < x.a - 1e-6 || z.c > x.b + 1e-6 || x.c < z.a - 1e-6 || x.c > z.b + 1e-6) continue;
      on.get(x.id)!.push(nodes.length);
      on.get(z.id)!.push(nodes.length);
      nodes.push({ x, z });
    }
  const posOn = (n: Node, l: PLine) => (l.o === 'x' ? n.z.c : n.x.c);
  for (const l of lines) on.get(l.id)!.sort((p, q) => posOn(nodes[p]!, l) - posOn(nodes[q]!, l));

  const path = (from: PLine, a: number, to: PLine, b: number, side: string | null): Leg[] | null => {
    if (from === to) return [{ line: from, from: a, to: b }];
    const open = (l: PLine) => !l.side || l.side === side || l.room === from.room || l.room === to.room;
    // state: crossing and the direction of travel (0 along x, 1 along z)
    const cost = new Float64Array(nodes.length * 2).fill(Infinity);
    const back = new Int32Array(nodes.length * 2).fill(-1);
    const done = new Uint8Array(nodes.length * 2);
    const dir = (l: PLine) => (l.o === 'x' ? 0 : 1);
    for (const n of on.get(from.id)!) cost[n * 2 + dir(from)] = Math.abs(posOn(nodes[n]!, from) - a);
    let win = Infinity;
    let end = -1;
    for (;;) {
      let s = -1;
      for (let i = 0; i < cost.length; i++) if (!done[i] && cost[i]! < Infinity && (s < 0 || cost[i]! < cost[s]!)) s = i;
      if (s < 0 || cost[s]! >= win) break;
      done[s] = 1;
      const n = nodes[s >> 1]!;
      if (n.x === to || n.z === to) {
        const c = cost[s]! + Math.abs(posOn(n, to) - b) + (dir(to) === (s & 1) ? 0 : TURN);
        if (c < win - 1e-9) {
          win = c;
          end = s;
        }
      }
      for (const l of [n.x, n.z]) {
        if (!open(l)) continue;
        const list = on.get(l.id)!;
        const i = list.indexOf(s >> 1);
        for (const k of [i - 1, i + 1]) {
          const m = list[k];
          if (m === undefined) continue;
          const t = m * 2 + dir(l);
          const c = cost[s]! + Math.abs(posOn(nodes[m]!, l) - posOn(n, l)) + (dir(l) === (s & 1) ? 0 : TURN);
          if (c < cost[t]! - 1e-9) {
            cost[t] = c;
            back[t] = s;
          }
        }
      }
    }
    if (end < 0) return null;
    const chain: number[] = [];
    for (let s = end; s >= 0; s = back[s]!) chain.unshift(s);
    const legs: Leg[] = [{ line: from, from: a, to: a }];
    const extend = (l: PLine, p: number, q: number) => {
      const last = legs[legs.length - 1]!;
      if (last.line === l) last.to = q;
      else legs.push({ line: l, from: p, to: q });
    };
    extend(from, a, posOn(nodes[chain[0]! >> 1]!, from));
    for (let i = 1; i < chain.length; i++) {
      const p = nodes[chain[i - 1]! >> 1]!;
      const q = nodes[chain[i]! >> 1]!;
      const l = (chain[i]! & 1) === 0 ? q.x : q.z;
      extend(l, posOn(p, l), posOn(q, l));
    }
    const last = nodes[end >> 1]!;
    extend(to, posOn(last, to), b);
    return legs;
  };
  return { path };
}
