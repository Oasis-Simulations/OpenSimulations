/**
 * Wires between two rows of symbols. Each net has pins on the upper and the lower edge of the
 * channel and one horizontal run on a track. Runs of different nets never share a track where
 * they overlap, and verticals of different nets never lie on each other.
 */
export interface Net {
  /** x of each pin on the upper and the lower edge */
  top: number[];
  bot: number[];
}
export interface Routed {
  tracks: number;
  /** per net: null when it goes straight through, else its track, counted from the top. A second
   * track and the x between them when the net had to step aside. */
  at: ({ t: number; t2?: number; x?: number } | null)[];
}

interface Run {
  net: number;
  part: 0 | 1 | 2;
  top: number[];
  bot: number[];
  lo: number;
  hi: number;
}

const run = (net: number, part: Run['part'], top: number[], bot: number[]): Run => ({ net, part, top, bot, lo: Math.min(...top, ...bot), hi: Math.max(...top, ...bot) });

export function routeChannel(nets: readonly Net[], pitch = 10): Routed {
  const at: Routed['at'] = nets.map(() => null);
  let runs: Run[] = [];
  nets.forEach((n, i) => {
    if (n.top.length === 1 && n.bot.length === 1 && n.top[0] === n.bot[0]) return;
    runs.push(run(i, 0, n.top, n.bot));
  });
  if (!runs.length) return { tracks: 0, at };

  const used = new Set<number>();
  for (const n of nets) for (const x of [...n.top, ...n.bot]) used.add(x);

  let order: number[] | null = null;
  for (let guard = 0; guard <= nets.length && !order; guard++) {
    const cyc = sortRuns(runs);
    if (Array.isArray(cyc)) order = cyc;
    else {
      // two nets block each other: let one step aside through a free column
      const r = runs[cyc.stuck]!;
      const mid = Math.round((r.lo + r.hi) / 2 / 5) * 5;
      let x = mid;
      for (let k = 1; used.has(x); k++) x = mid + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (pitch / 2);
      used.add(x);
      runs = runs.flatMap((q, i) => (i === cyc.stuck ? [run(q.net, 1, q.top, [x]), run(q.net, 2, [x], q.bot)] : [q]));
    }
  }
  order ??= runs.map((_, i) => i);
  const track = new Array<number>(runs.length).fill(0);
  let tracks = 0;
  order.forEach((i, k) => {
    let t = 0;
    for (let j = 0; j < k; j++) {
      const o = order[j]!;
      if (touches(runs[o]!, runs[i]!) || mustPrecede(runs[o]!, runs[i]!)) t = Math.max(t, track[o]! + 1);
    }
    track[i] = t;
    tracks = Math.max(tracks, t + 1);
  });
  runs.forEach((r, i) => {
    if (r.part === 0) at[r.net] = { t: track[i]! };
    else if (r.part === 1) at[r.net] = { ...at[r.net]!, t: track[i]!, x: r.bot[0]! };
    else at[r.net] = { ...at[r.net]!, t2: track[i]! };
  });
  return { tracks, at };
}

const touches = (a: Run, b: Run) => a.net !== b.net && a.lo <= b.hi && b.lo <= a.hi;
/** a comes down where b goes on down: a's run must be above b's. */
const mustPrecede = (a: Run, b: Run) => (a.net === b.net && a.part === 1 && b.part === 2) || (a.net !== b.net && a.top.some((x) => b.bot.includes(x)));
const inside = (x: number, r: Run) => x > r.lo && x < r.hi;
/** crossings when a's run is above b's */
const cost = (a: Run, b: Run) => b.top.filter((x) => inside(x, a)).length + a.bot.filter((x) => inside(x, b)).length;

/** Runs from top to bottom with few crossings, or the run that is caught in a loop. */
function sortRuns(runs: readonly Run[]): number[] | { stuck: number } {
  const n = runs.length;
  const before: boolean[][] = runs.map((a) => runs.map((b) => a !== b && mustPrecede(a, b)));
  const left = new Set(runs.map((_, i) => i));
  const order: number[] = [];
  const gain = runs.map((a, i) => runs.map((b, j) => (i === j || !touches(a, b) ? 0 : cost(a, b) - cost(b, a))));
  while (left.size) {
    let best = -1;
    let bestGain = Infinity;
    for (const i of left) {
      if ([...left].some((j) => before[j]![i])) continue;
      let g = 0;
      for (const j of left) g += gain[i]![j]!;
      if (g < bestGain) {
        bestGain = g;
        best = i;
      }
    }
    if (best < 0) {
      // a splittable run in the loop: the widest gives the most room
      const cand = [...left].filter((i) => runs[i]!.part === 0).sort((a, b) => runs[b]!.hi - runs[b]!.lo - (runs[a]!.hi - runs[a]!.lo) || a - b);
      return { stuck: cand[0] ?? [...left][0]! };
    }
    left.delete(best);
    order.push(best);
  }
  // neighbours that would cross less the other way round
  for (let pass = 0; pass < 6; pass++) {
    let moved = false;
    for (let k = 1; k < n; k++) {
      const a = order[k - 1]!;
      const b = order[k]!;
      if (!before[a]![b] && gain[a]![b]! > 0) {
        order[k - 1] = b;
        order[k] = a;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return order;
}
