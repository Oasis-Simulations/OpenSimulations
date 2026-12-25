/** Conductors side by side in a tray, and the trays that come out of it. Pure. */
import type { RoomPlan } from '@openline3d/core';
import type { Leg, PLine } from './pathways';
import { r3 } from './rules';

const PITCH = 0.09;
const BESIDE = 0.06;
const WIDTHS = [0.15, 0.3, 0.45, 0.6, 0.75, 0.9];

/**
 * Give every conductor its own place across the tray, and turn used stretches into tray segments.
 * Trays of different sides over the same line hang next to each other, not one above the other.
 */
export function assignLanes(jobs: { edge: string; side: string | null }[], legs: Map<string, Leg[]>, levelOf: (s: string | null) => number, sides: string[], pitch = PITCH) {
  interface Use {
    edge: string;
    lo: number;
    hi: number;
    lane: number;
  }
  const uses = new Map<number, { line: PLine; bySide: Map<string, Use[]> }>();
  for (const j of jobs)
    for (const l of legs.get(j.edge) ?? []) {
      const g = uses.get(l.line.id) ?? uses.set(l.line.id, { line: l.line, bySide: new Map() }).get(l.line.id)!;
      const s = j.side ?? '';
      const list = g.bySide.get(s) ?? g.bySide.set(s, []).get(s)!;
      const lo = Math.min(l.from, l.to);
      const hi = Math.max(l.from, l.to);
      const old = list.find((u) => u.edge === j.edge);
      if (old) {
        old.lo = Math.min(old.lo, lo);
        old.hi = Math.max(old.hi, hi);
      } else list.push({ edge: j.edge, lo, hi, lane: 0 });
    }
  const place = new Map<string, number>();
  const trays: RoomPlan['trays'] = [];
  for (const g of uses.values()) {
    const line = g.line;
    const groups = sides
      .filter((s) => g.bySide.has(s))
      .map((s) => {
        const list = g.bySide.get(s)!.sort((p, q) => p.lo - q.lo || q.hi - p.hi || (p.edge < q.edge ? -1 : 1));
        const ends: number[] = [];
        for (const u of list) {
          let lane = ends.findIndex((e) => e < u.lo - 0.1);
          if (lane < 0) lane = ends.length;
          ends[lane] = u.hi;
          u.lane = lane;
        }
        const n = ends.length;
        const width = WIDTHS.find((w) => w >= n * pitch + 0.05) ?? 0.9;
        return { side: s, list, n, width, pitch: Math.min(pitch, (width - 0.06) / n) };
      });
    const total = groups.reduce((n, x) => n + x.width, 0) + BESIDE * (groups.length - 1);
    const room = line.max - line.min;
    const squeeze = Math.min(1, room / total);
    let c = Math.min(Math.max(line.c - (total * squeeze) / 2, line.min), line.max - total * squeeze);
    for (const x of groups) {
      const width = x.width * squeeze;
      const mid = c + width / 2;
      c += width + BESIDE * squeeze;
      for (const u of x.list) place.set(`${line.id}|${u.edge}`, mid + (u.lane - (x.n - 1) / 2) * x.pitch * squeeze);
      const y = r3(levelOf(x.side || null) - 0.05);
      let run: [number, number] | null = null;
      const flush = () => {
        if (run && run[1] - run[0] > 0.2) {
          const [a, b] = run;
          const w = r3(width);
          trays.push(line.o === 'x' ? { a: [r3(a), y, r3(mid)], b: [r3(b), y, r3(mid)], width: w } : { a: [r3(mid), y, r3(a)], b: [r3(mid), y, r3(b)], width: w });
        }
        run = null;
      };
      for (const u of x.list) {
        if (run && u.lo <= run[1] + 0.3) run[1] = Math.max(run[1], u.hi);
        else {
          flush();
          run = [u.lo, u.hi];
        }
      }
      flush();
    }
  }
  trays.sort((p, q) => p.a[1] - q.a[1] || p.a[2] - q.a[2] || p.a[0] - q.a[0] || p.b[0] - q.b[0] || p.b[2] - q.b[2]);
  return { trays: mergeTrays(trays), at: (l: PLine, edge: string) => place.get(`${l.id}|${edge}`)! };
}

/** Two pathways that happen to share a line become one tray. The list is sorted by height, then place. */
function mergeTrays(trays: RoomPlan['trays']): RoomPlan['trays'] {
  const out: RoomPlan['trays'] = [];
  for (const t of trays) {
    const alongX = t.a[2] === t.b[2];
    const [k, c] = alongX ? ([0, 2] as const) : ([2, 0] as const);
    const u = out.find(
      (o) => (o.a[2] === o.b[2]) === alongX && o.a[1] === t.a[1] && Math.abs(o.a[c] - t.a[c]) < 0.01 && Math.min(o.b[k], t.b[k]) - Math.max(o.a[k], t.a[k]) > -0.05,
    );
    if (!u) out.push({ a: [...t.a], b: [...t.b], width: t.width });
    else {
      u.a[k] = Math.min(u.a[k], t.a[k]);
      u.b[k] = Math.max(u.b[k], t.b[k]);
      u.width = Math.max(u.width, t.width);
    }
  }
  return out;
}
