/**
 * The row template: gear in rows along x with aisles between them and a free aisle at both ends.
 * Row 0 stands against the north wall and faces south, row 1 faces it, row 2 stands back to back
 * with row 1, and so on. The last row stands against the south wall when it faces north.
 * Because both ends stay free, every aisle has two ways out and doors fit in the corners.
 */
import { frontNeed, gapIn, median, rearNeed, sideGap, standoff, toWorld, type Item } from './items';
import { END_AISLE, GATE_WAY, HALF_WALL, MOVE_AISLE, WALK, YARD_EDGE, YARD_SETBACK } from './rules';
import { mirrored, pareto, type Laid, type Line, type Shape, type Spot } from './shape';

/** Room in front of floor gear beyond the working space, so that people can pass and carts can turn. */
const COMFORT = 0.45;
const LEAST_DEPTH = 3;
const MAX_ROWS = 10;
const GOOD_ASPECT = 2.5;
const LONG_ASPECT = 3.4;

const lengthOf = (row: Item[]) => row.reduce((n, it, i) => n + it.w + (i ? gapIn(row[i - 1]!, it) : 0), 0);
const extended = (row: Item[], len: number, block: Item[]) => len + lengthOf(block) + (row.length ? gapIn(row[row.length - 1]!, block[0]!) : 0);

/** Split the blocks of `floor` into at most `n` runs no longer than `cap`, and put wall units where a wall is free. */
function fit(floor: Item[][], wall: Item[], n: number, cap: number): Item[][] | null {
  const rows: Item[][] = Array.from({ length: Math.max(n, 1) }, () => []);
  let r = 0;
  let len = 0;
  for (const block of floor) {
    let next = extended(rows[r]!, len, block);
    if (next > cap + 1e-6) {
      if (!rows[r]!.length || ++r >= n) return null;
      next = lengthOf(block);
      if (next > cap + 1e-6) return null;
    }
    rows[r]!.push(...block);
    len = next;
  }
  if (!wall.length) return rows;
  if (rows.length % 2 === 1) rows.push([]);
  // the south wall first, then what is left of the north wall
  const targets = [rows.length - 1, 0];
  const lens = targets.map((t) => lengthOf(rows[t]!));
  let k = 0;
  for (const it of wall) {
    let next = extended(rows[targets[k]!]!, lens[k]!, [it]);
    while (next > cap + 1e-6) {
      if (++k >= targets.length) return null;
      next = extended(rows[targets[k]!]!, lens[k]!, [it]);
    }
    rows[targets[k]!]!.push(it);
    lens[k] = next;
  }
  return rows;
}

const facesSouth = (r: number) => r % 2 === 0;
const maxOf = (items: Item[], f: (it: Item) => number) => items.reduce((n, it) => Math.max(n, f(it)), 0);

interface Stack {
  rows: Item[][];
  /** back line of each row, measured from the north edge, without extra depth */
  backs: number[];
  depth: number;
  /** aisles that may grow, as the index of the first row south of them */
  aisles: number[];
}

function stack(rows: Item[][]): Stack {
  const backs: number[] = [];
  const aisles: number[] = [];
  let z = HALF_WALL;
  rows.forEach((row, r) => {
    const last = r === rows.length - 1;
    if (facesSouth(r)) {
      if (r > 0) {
        const other = rows[r - 1]!;
        const rear = [...row, ...other].some((it) => it.spec.rearAccess);
        const both = row.some((it) => it.spec.rearAccess) && other.some((it) => it.spec.rearAccess);
        z += rear
          ? maxOf([...row, ...other], (it) => (it.spec.rearAccess ? rearNeed(it, both ? 3 : 2).depth : it.spec.clearance.rear))
          : 0.1 + maxOf([...row, ...other], (it) => it.spec.clearance.rear);
      }
      backs.push(z);
      const face = r === 0 ? maxOf(row, (it) => standoff(it) + it.d) : maxOf(row, (it) => it.d);
      z += face;
      const facing = last ? [] : rows[r + 1]!;
      const live = facing.some((it) => it.live);
      const self = row.some((it) => it.live);
      z += Math.max(
        WALK,
        maxOf(row, (it) => frontNeed(it, live ? 3 : 2).depth),
        maxOf(facing, (it) => frontNeed(it, self ? 3 : 2).depth),
      );
      if ([...row, ...facing].some((it) => !it.wall)) z += COMFORT;
      aisles.push(r + 1);
      if (last) z += HALF_WALL;
    } else {
      z += last ? maxOf(row, (it) => standoff(it) + it.d) : maxOf(row, (it) => it.d);
      backs.push(z);
      if (last) z += HALF_WALL;
    }
  });
  return { rows, backs, depth: z, aisles };
}

const portLine = (spots: Spot[], axis: 0 | 2) =>
  median(
    spots.flatMap((s) => s.item.res.ports.filter((p) => p.entry === 'top').map((p) => toWorld(p.at, s.x, s.z, s.quarter)[axis])).concat(spots.map((s) => (axis === 0 ? s.x : s.z))),
  );

/** Arrange floor units and wall units of one indoor room. Both lists are in walking order; the units of a block stay side by side. */
export function rowShapes(floor: Item[][], wall: Item[], move: boolean): Shape[] {
  const all = [...floor.flat(), ...wall];
  const beside = maxOf(all, (it) => it.spec.clearance.side);
  const ends: [number, number] = [Math.max(beside, move ? MOVE_AISLE : END_AISLE), Math.max(beside, END_AISLE)];
  // long enough for one row in any order
  const total = all.reduce((n, it) => n + it.w + Math.max(WALK, it.spec.clearance.side, 0.5), 1);
  const widest = maxOf(all, (it) => it.w);
  const out: (Shape & { rows: number })[] = [];
  const seen = new Set<string>();
  for (let n = floor.length ? 1 : 0; n <= Math.min(MAX_ROWS, floor.length); n++) {
    let lo = widest;
    let hi = total;
    while (hi - lo > 0.05) {
      const mid = (lo + hi) / 2;
      if (fit(floor, wall, n, mid)) hi = mid;
      else lo = mid;
    }
    const rows = fit(floor, wall, n, hi)!.filter((r, i, a) => r.length || i < a.length - 1);
    const mark = rows.map((r) => r.length).join('/');
    if (seen.has(mark)) continue;
    seen.add(mark);
    const st = stack(rows);
    const d = Math.max(LEAST_DEPTH, st.depth);
    const w = Math.max(...rows.map(lengthOf)) + ends[0] + ends[1] + 2 * HALF_WALL;
    out.push({ rows: rows.length, w, d, lay: (W, D, mirror) => lay(st, W, D, w, ends, mirror) });
  }
  // Two facing rows read best. More rows only when the room would get too long, fewer when it stays compact.
  const fits = out.find((s) => s.w <= GOOD_ASPECT * s.d) ?? out[out.length - 1]!;
  return pareto(out.filter((s) => s.rows === fits.rows || (s.rows < fits.rows && s.w <= LONG_ASPECT * s.d)));
}

function lay(st: Stack, W: number, D: number, w: number, ends: [number, number], mirror: boolean): Laid {
  const extra = Math.max(0, D - st.depth) / st.aisles.length;
  const x0 = HALF_WALL + ends[0] + (W - w) / 2;
  const x1 = W - HALF_WALL - ends[1] - (W - w) / 2;
  const spots: Spot[] = [];
  const lines: Line[] = [];
  st.rows.forEach((row, r) => {
    const south = facesSouth(r);
    const shift = extra * st.aisles.filter((a) => a <= r).length;
    const back = st.backs[r]! + shift;
    const wallRow = r === 0 || (!south && r === st.rows.length - 1);
    const facing = (south ? st.rows[r + 1] : st.rows[r - 1]) ?? [];
    const behind = (south ? st.rows[r - 1] : st.rows[r + 1]) ?? [];
    const front = facing.some((it) => it.live) ? 3 : 2;
    let x = south ? x0 : x1;
    const here: Spot[] = [];
    row.forEach((it, i) => {
      const gap = i ? gapIn(row[i - 1]!, it) : 0;
      x += (south ? 1 : -1) * (gap + it.w / 2);
      const off = (wallRow ? standoff(it) : 0) + it.d / 2;
      here.push({
        item: it,
        x,
        z: back + (south ? off : -off),
        quarter: south ? 0 : 2,
        front,
        ...(it.spec.rearAccess ? { rear: behind.some((b) => b.spec.rearAccess) ? 3 : 2 } : {}),
      });
      x += ((south ? 1 : -1) * it.w) / 2;
    });
    spots.push(...here);
    if (here.length) lines.push({ o: 'x', c: portLine(here, 2), a: HALF_WALL, b: W - HALF_WALL, for: row });
  });
  const doorsAt = [HALF_WALL + (x0 - HALF_WALL) / 2, W - HALF_WALL - (W - HALF_WALL - x1) / 2];
  for (const c of doorsAt) lines.push({ o: 'z', c, a: HALF_WALL, b: D - HALF_WALL });
  const l = { spots, lines, doorsAt };
  return mirror ? mirrored(l, W) : l;
}

/** A long generator stands with its end to the building: the radiator blows away from it, the breaker end is near it. */
const turned = (it: Item) => it.w > 1.5 * it.d && it.w > 5;
const across = (it: Item) => (turned(it) ? it.d : it.w);
const along = (it: Item) => (turned(it) ? it.w : it.d);
const yardGap = (a: Item, b: Item) => {
  // a turned unit faces its neighbour, so the space between them is its working space
  const need = (it: Item) => (turned(it) ? Math.max(frontNeed(it, 2).depth, it.spec.clearance.rear, YARD_EDGE) : it.spec.clearance.side);
  return Math.max(turned(a) || turned(b) ? 0 : sideGap(a, b), need(a), need(b), 1);
};
const yardLength = (row: Item[]) => row.reduce((n, it, i) => n + across(it) + (i ? yardGap(row[i - 1]!, it) : 0), 0);

/**
 * A pole stands this share of its height away from the building, so that a person in the yard can step
 * back far enough to see it from its foot to its top, and its lines are clear of the roof.
 */
const POLE_AWAY = 0.7;
const awayOf = (it: Item) => (it.req.base === 'utility-service' && it.h > 6 ? it.h * POLE_AWAY : 0);

/** Outdoor units in ranks. The building is to the south. */
export function yardShapes(ranks: Item[][]): Shape[] {
  const most = Math.max(...ranks.map((r) => r.length));
  const out: Shape[] = [];
  const ahead = (it: Item) => (turned(it) ? it.spec.clearance.side : frontNeed(it, 2).depth);
  const behind = (it: Item) => (turned(it) ? it.spec.clearance.side : it.spec.clearance.rear);
  const beside = (it: Item) => (turned(it) ? Math.max(frontNeed(it, 2).depth, it.spec.clearance.rear) : it.spec.clearance.side);
  // transformers stand side by side; only a long line of generators goes in two ranks or more
  const least = ranks.flat().some(turned) ? 1 : Math.min(most, 5);
  for (let per = least; per <= most; per++) {
    const rows = ranks.flatMap((r) => Array.from({ length: Math.ceil(r.length / per) }, (_, i) => r.slice(i * per, (i + 1) * per))).filter((r) => r.length);
    const gaps = rows.map((row, r) => (r === 0 ? Math.max(GATE_WAY, maxOf(row, behind)) : Math.max(1.2, maxOf(rows[r - 1]!, ahead), maxOf(row, behind))));
    const last = rows[rows.length - 1]!;
    const setback = Math.max(YARD_SETBACK, maxOf(last, ahead) + 0.2, maxOf(last, awayOf));
    // poles stand in the first rank; what is still missing between them and the building goes right before them
    if (rows.length > 1) {
      const there = rows.slice(1).reduce((n, row, r) => n + gaps[r + 1]! + maxOf(row, along), setback);
      gaps[1]! += Math.max(0, maxOf(rows[0]!, awayOf) - there);
    }
    const d = rows.reduce((n, row, r) => n + gaps[r]! + maxOf(row, along), 0) + setback;
    const w = Math.max(...rows.map((row) => yardLength(row) + 2 * Math.max(YARD_EDGE, maxOf(row, beside))));
    out.push({
      w,
      d,
      lay: (W, D) => {
        const spots: Spot[] = [];
        // spare depth goes behind the first rank when it is the only one, else after it, so the rest stays near the building
        const spare = D - d;
        let z = rows.length > 1 ? 0 : spare;
        rows.forEach((row, r) => {
          z += gaps[r]! + (r === 1 ? spare : 0);
          const deep = maxOf(row, along);
          let x = (W - yardLength(row)) / 2;
          row.forEach((it, i) => {
            x += (i ? yardGap(row[i - 1]!, it) : 0) + across(it) / 2;
            spots.push({ item: it, x, z: z + deep - along(it) / 2, quarter: turned(it) ? 1 : 0, front: 2 });
            x += across(it) / 2;
          });
          z += deep;
        });
        return { spots, lines: [], doorsAt: [W / 2] };
      },
    });
  }
  return pareto(out);
}
