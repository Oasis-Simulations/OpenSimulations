/**
 * The data hall: rack rows front to front across cold aisles, power units and air handlers on the
 * walls at the row ends (A on one side, B on the other), so that air returns along the hot aisles.
 */
import { cornerGap, frontNeed, gapIn, median, standoff, toWorld, type Item } from './items';
import { COLD_AISLE, GEAR_AISLE, HALF_WALL, HOT_AISLE } from './rules';
import { mirrored, pareto, type Laid, type Line, type Shape, type Spot } from './shape';

const CROSS = 1.2;
/** Set on a unit that people also work on from behind. */
const behind = (it: Item) => (it.spec.rearAccess ? { rear: 2 as const } : {});
/** What a unit at a wall takes of the floor, the space behind it included. */
const reach = (it: Item) => standoff(it) + it.d;
const max = (v: number[], floor = 0) => v.reduce((a, b) => Math.max(a, b), floor);
const runOf = (items: Item[]) => items.reduce((n, it, i) => n + it.w + (i ? gapIn(items[i - 1]!, it) : 0), 0);

export function hallShapes(items: Item[], sideOf: (it: Item) => number | null): Shape[] {
  const racks = items.filter((it) => it.req.base === 'rack-row');
  const around = items.filter((it) => it.req.base !== 'rack-row');
  // air handlers go to the corners, where the outer hot aisles end; power units stand between them
  const strip = (list: Item[]) => {
    const air = list.filter((it) => it.req.base === 'crah');
    const power = list.filter((it) => it.req.base !== 'crah');
    const half = Math.ceil(air.length / 2);
    return { north: air.slice(0, half), mid: power, south: air.slice(half) };
  };
  const order = (list: Item[]) => {
    const s = strip(list);
    return [...s.north, ...s.mid, ...s.south];
  };
  const cold = max(
    racks.map((it) => frontNeed(it, 2).depth),
    COLD_AISLE,
  );
  const hot = max(
    racks.map((it) => it.spec.clearance.rear),
    HOT_AISLE,
  );
  const out: Shape[] = [];
  for (let cols = 1; cols <= Math.max(1, Math.min(racks.length, 8)); cols++) {
    const per = Math.ceil(racks.length / cols);
    const grid = Array.from({ length: cols }, (_, c) => racks.slice(c * per, (c + 1) * per));
    if (grid.some((g) => !g.length) && racks.length) continue;
    // rows of the stack: north and south edges are hot aisles, then cold and hot in turn
    const rowDepth = Array.from({ length: per }, (_, r) => max(grid.map((g) => g[r]?.d ?? 0)));
    const zs: number[] = [];
    let z = HALF_WALL + hot;
    rowDepth.forEach((d, r) => {
      if (r) z += r % 2 ? cold : hot;
      zs.push(z);
      z += d;
    });
    const stackDepth = racks.length ? z + (per % 2 ? cold : hot) + HALF_WALL : 3 + 2 * HALF_WALL;
    const colW = grid.map((g) => max(g.map((it) => it.w)));
    /** the way across the rows before a column: the middle one lies behind the double door that racks come in through */
    const cross = colW.map((_, c) => (c ? (c === Math.floor(cols / 2) ? GEAR_AISLE : CROSS) : 0));
    const rackW = [...colW, ...cross].reduce((a, b) => a + b, 0);

    // power units between the air handlers, else on the south wall, else on the south and the north wall
    for (const extra of [0, 1, 2]) {
      if (extra && around.length < 3) continue;
      const lists: [Item[], Item[]] = [[], []];
      const over: [Item[], Item[]] = [[], []];
      const run = [0, 0];
      const cap = stackDepth - 2 * HALF_WALL - 0.1;
      const hang = (it: Item) => {
        const k = sideOf(it) ?? (run[0]! <= run[1]! ? 0 : 1);
        lists[k]!.push(it);
        run[k] = runOf(order(lists[k]!));
      };
      around.filter((it) => it.req.base === 'crah').forEach(hang);
      const power = around.filter((it) => it.req.base !== 'crah');
      if (!extra) power.forEach(hang);
      else
        for (const k of [0, 1]) {
          // the power units of one side stay together
          const own = power.filter((it) => (sideOf(it) ?? 0) === k);
          if (runOf(order([...lists[k]!, ...own])) <= cap) lists[k]!.push(...own);
          else over[k]!.push(...own);
        }
      if (extra && !over[0].length && !over[1].length) continue;
      const cut = (l: Item[]) => (extra === 2 ? Math.ceil(l.length / 2) : l.length);
      /** south wall then north wall, west group then east group */
      const ends = [
        [over[0].slice(0, cut(over[0])), over[1].slice(0, cut(over[1]))],
        [over[0].slice(cut(over[0])), over[1].slice(cut(over[1]))],
      ];
      if (extra === 2 && !ends[1]!.flat().length) continue;
      const deep = lists.map((l) => max(l.map(reach)));
      const aisle = [0, 1].map((k) =>
        max(
          lists[k]!.map((it) => frontNeed(it, 2).depth),
          CROSS,
        ),
      );
      const edge = [racks.length && per % 2 ? cold : hot, hot];
      const [southDepth, northDepth] = ends.map((g, e) =>
        g.flat().length
          ? max(g.flat().map(reach)) +
            max(
              g.flat().map((it) => frontNeed(it, 2).depth),
              edge[e]!,
            ) -
            edge[e]!
          : 0,
      ) as [number, number];
      const corners = 2 * max([...lists[0], ...lists[1]].map(cornerGap), 0.05);
      const d = Math.max(stackDepth + southDepth + northDepth, max([runOf(order(lists[0])), runOf(order(lists[1]))]) + 2 * HALF_WALL + corners);
      const corner = [0, 1].map((k) => deep[k]! + aisle[k]!);
      // the middle of the north wall stays free for the doors to the corridor
      const wallRun = Math.max(
        ...ends.map(([west, east], e) => {
          const [a, b] = [west!.at(-1), east!.at(-1)];
          return a || b ? runOf(west!) + runOf(east!) + Math.max(e ? 2.6 : 0.5, a && b ? gapIn(a, b) : 0) : 0;
        }),
      );
      // units on the end walls keep out of the corners in front of the side walls
      const w = 2 * HALF_WALL + corner[0]! + corner[1]! + Math.max(rackW, racks.length ? 0 : 1, wallRun);
      out.push({
        w,
        d,
        lay: (W, D, mirror) => {
          const spots: Spot[] = [];
          const lines: Line[] = [];
          const dx = (W - w) / 2;
          const dz = northDepth + (D - southDepth - northDepth - stackDepth) / 2;
          let x = HALF_WALL + corner[0]! + dx + (w - 2 * HALF_WALL - corner[0]! - corner[1]! - rackW) / 2;
          let way = W / 2;
          grid.forEach((g, c) => {
            x += cross[c]!;
            if (cross[c] === GEAR_AISLE) way = x - GEAR_AISLE / 2;
            g.forEach((it, r) => {
              const north = r % 2 === 1;
              spots.push({ item: it, x: x + colW[c]! / 2, z: zs[r]! + dz + (north ? it.d / 2 : rowDepth[r]! - it.d / 2), quarter: north ? 2 : 0, front: 2 });
            });
            x += colW[c]!;
          });
          for (let r = 0; r < per && racks.length; r++) {
            const row = spots.filter((s) => grid.some((g) => g[r] === s.item));
            lines.push({ o: 'x', c: portAt(row, 2), a: HALF_WALL, b: W - HALF_WALL, for: row.map((s) => s.item) });
          }
          for (const k of [0, 1] as const) {
            const { north, mid, south: end } = strip(lists[k]);
            const wall: Spot[] = [];
            const put = (it: Item, at: number) =>
              wall.push({
                item: it,
                x: k ? W - HALF_WALL - standoff(it) - it.d / 2 : HALF_WALL + standoff(it) + it.d / 2,
                z: at + it.w / 2,
                quarter: k ? 3 : 1,
                front: 2,
                ...behind(it),
              });
            let a = HALF_WALL + corners / 2;
            north.forEach((it, i) => {
              a += i ? gapIn(north[i - 1]!, it) : 0;
              put(it, a);
              a += it.w;
            });
            let b = D - HALF_WALL - corners / 2;
            [...end].reverse().forEach((it, i, l) => {
              b -= (i ? gapIn(l[i - 1]!, it) : 0) + it.w;
              put(it, b);
            });
            if (mid.length) {
              const before = north.length ? gapIn(north[north.length - 1]!, mid[0]!) : 0;
              const after = end.length ? gapIn(end[0]!, mid[mid.length - 1]!) : 0;
              let m = a + before + (b - after - (a + before) - runOf(mid)) / 2;
              mid.forEach((it, i) => {
                m += i ? gapIn(mid[i - 1]!, it) : 0;
                put(it, m);
                m += it.w;
              });
            }
            spots.push(...wall);
            const c = wall.length ? portAt(wall, 0) : k ? W - HALF_WALL - 0.6 : HALF_WALL + 0.6;
            lines.push({ o: 'z', c, a: HALF_WALL, b: D - HALF_WALL, for: wall.map((s) => s.item) });
          }
          ends.forEach((groups, e) => {
            const row: Spot[] = [];
            // one side from the west corner, the other from the east corner, mirrored
            groups.forEach((own, k) => {
              const alone = !e && !groups[1 - k]!.length;
              const at0 = alone ? (W - runOf(own)) / 2 : HALF_WALL + corner[k]! + dx;
              let at = 0;
              own.forEach((it, i) => {
                at += (i ? gapIn(own[i - 1]!, it) : 0) + it.w / 2;
                row.push({
                  item: it,
                  x: k ? W - at0 - at : at0 + at,
                  z: e ? HALF_WALL + standoff(it) + it.d / 2 : D - HALF_WALL - standoff(it) - it.d / 2,
                  quarter: e ? 0 : 2,
                  front: 2,
                  ...behind(it),
                });
                at += it.w / 2;
              });
            });
            if (!row.length) return;
            spots.push(...row);
            lines.push({ o: 'x', c: portAt(row, 2), a: HALF_WALL, b: W - HALF_WALL, for: row.map((r) => r.item) });
          });
          const l: Laid = { spots, lines, doorsAt: northDepth ? [W / 2 - 1, way] : [HALF_WALL + deep[0]! + 1.15, W - HALF_WALL - deep[1]! - 1.15] };
          return mirror ? mirrored(l, W) : l;
        },
      });
    }
  }
  return pareto(out);
}

const portAt = (spots: Spot[], axis: 0 | 2) =>
  median([
    ...spots.flatMap((s) => s.item.res.ports.filter((p) => p.entry === 'top').map((p) => toWorld(p.at, s.x, s.z, s.quarter)[axis])),
    ...spots.map((s) => (axis ? s.z : s.x)),
  ]);
