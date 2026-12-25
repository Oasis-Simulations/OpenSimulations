/**
 * Rooms to a building. Rooms stand in bands from north to south; a corridor runs between each
 * pair of bands. Rooms of one band share their depth, so walls line up. Yards stand along the
 * north wall.
 */
import { toWorld, type Flow } from './items';
import type { RoomDraft } from './rooms';
import type { Shape } from './shape';
import { CORRIDOR } from './rules';

export interface Site {
  draft: RoomDraft;
  /** x0, z0, x1, z1 */
  rect: [number, number, number, number];
  shape: Shape;
  /** 0 is the north band; below 0 it is one of the places out of doors */
  band: number;
}
export const YARD = -1;
export const LOT = -2;
export const ROOF = -3;
export interface Hall {
  id: string;
  rect: [number, number, number, number];
  /** bands north and south of it */
  bands: [number, number];
}
export interface Building {
  sites: Site[];
  corridors: Hall[];
  /** outline of the indoor part; null when everything stands outdoors */
  shell: [number, number, number, number] | null;
}

/** How much wider than needed a room may get to line up with its neighbours. */
const SPARE = 1.5;

/** Least width of a set of rooms at each depth, narrowest last. */
interface Curve {
  ds: number[];
  ws: number[];
  /** floor of rooms that are deeper than they need to be */
  idle: number[];
}
const best = (r: RoomDraft, d: number): Shape | undefined => r.shapes.reduce<Shape | undefined>((b, s) => (s.d <= d + 1e-6 && (!b || s.w < b.w) ? s : b), undefined);

function curveOf(rooms: RoomDraft[]): Curve {
  const floor = Math.max(...rooms.map((r) => Math.min(...r.shapes.map((s) => s.d))));
  const ds = [...new Set(rooms.flatMap((r) => r.shapes.map((s) => s.d)))].filter((d) => d >= floor - 1e-6).sort((a, b) => a - b);
  const out: Curve = { ds: [], ws: [], idle: [] };
  let last = Infinity;
  for (const d of ds) {
    const w = rooms.reduce((n, r) => n + best(r, d)!.w, 0);
    if (w < last - 1e-6) {
      out.ds.push(d);
      out.ws.push(w);
      out.idle.push(rooms.reduce((n, r) => n + (d - best(r, d)!.d) * best(r, d)!.w, 0));
      last = w;
    }
  }
  return out;
}

const OUTSIDE = new Set(['mv', 'elec', 'ups', 'battery']);

function arrange(rooms: RoomDraft[], pairs: number): { cost: number; bands: RoomDraft[][]; depths: number[] } {
  const nBands = pairs === 0 ? 1 : pairs * 2;
  const memo = new Map<string, Curve>();
  const curve = (rs: RoomDraft[]) => {
    const k = rs.map((r) => r.id).join('|');
    return memo.get(k) ?? memo.set(k, curveOf(rs)).get(k)!;
  };
  const price = (at: number[]) => {
    const bands = Array.from({ length: nBands }, (_, b) => rooms.filter((_r, i) => at[i] === b));
    const curves = bands.map((b) => (b.length ? curve(b) : null));
    const widths = [...new Set(curves.flatMap((c) => c?.ws ?? []))].sort((a, b) => a - b);
    const step = Math.max(1, Math.floor(widths.length / 40));
    // electrical rooms want the yard side; a room elsewhere costs a little
    const off = rooms.reduce((n, r, i) => n + (!pairs || OUTSIDE.has(r.job) === (at[i]! === 0) ? 0 : OUTSIDE.has(r.job) ? 5 : 1), 0);
    let win = { cost: Infinity, bands, depths: [] as number[] };
    for (let i = 0; i < widths.length; i += step) {
      const W = widths[i]!;
      const pick = curves.map((c) => (c ? c.ws.findIndex((w) => w <= W + 1e-6) : -2));
      if (pick.includes(-1)) continue;
      const depths = curves.map((c, b) => (c ? c.ds[pick[b]!]! : 0));
      const H = depths.reduce((a, b) => a + b, 0) + pairs * CORRIDOR;
      // ground beside a short band is lost but not built; floor of a room that is too deep is built for nothing
      const lost = curves.reduce((n, c, b) => n + (c ? Math.max(0, W - c.ws[pick[b]!]! - SPARE * bands[b]!.length) * depths[b]! : 0), 0);
      const idle = curves.reduce((n, c, b) => n + (c ? c.idle[pick[b]!]! : 0), 0);
      const aspect = Math.max(W / H, H / W);
      const cost = (W * H - 0.3 * lost + idle) * (1 + 0.3 * Math.max(0, aspect - 1.7)) * (1 + 0.05 * off);
      if (cost < win.cost - 1e-6) win = { cost, bands, depths };
    }
    return win;
  };
  // start with electrical rooms north and the rest south, spread by width when there are more bands
  const load = Array.from({ length: nBands }, () => 0);
  const at = rooms.map((r) => {
    let b = 0;
    if (pairs && !OUTSIDE.has(r.job)) b = load.slice(1).indexOf(Math.min(...load.slice(1))) + 1;
    load[b]! += Math.min(...r.shapes.map((s) => s.w));
    return b;
  });
  let win = price(at);
  for (let pass = 0; pass < 6 && nBands > 1; pass++) {
    let move: [number, number] | null = null;
    for (let i = 0; i < rooms.length; i++) {
      const was = at[i]!;
      for (let b = 0; b < nBands; b++) {
        if (b === was) continue;
        at[i] = b;
        const p = price(at);
        if (p.cost < win.cost * 0.999) {
          win = p;
          move = [i, b];
        }
      }
      at[i] = was;
    }
    if (!move) break;
    at[move[0]] = move[1];
  }
  return win;
}

/** Null when the units of the roof need more room than the building has above it. */
export function compose(drafts: RoomDraft[], flow: Flow): Building | null {
  const indoor = drafts.filter((r) => !r.outdoor);
  const yards = drafts.filter((r) => r.outdoor && r.job !== 'roof' && r.job !== 'parking');
  const sites: Site[] = [];
  const corridors: Hall[] = [];
  let shell: Building['shell'] = null;

  if (indoor.length) {
    const options = indoor.length <= 2 ? [0] : indoor.length <= 6 ? [1] : [1, 2, 3];
    const plan = options.map((p) => ({ p, ...arrange(indoor, p) })).reduce((a, b) => (b.cost < a.cost * 0.97 ? b : a));
    const widthOf = (b: number) => plan.bands[b]!.reduce((n, r) => n + best(r, plan.depths[b]!)!.w, 0);
    const W = Math.max(...plan.bands.map((b, i) => (b.length ? widthOf(i) : 0)));
    const even = indoor.some((r) => r.mirror);
    let z = 0;
    plan.bands.forEach((band, b) => {
      const need = band.length ? widthOf(b) : 0;
      const spare = band.length ? Math.min(SPARE, (W - need) / band.length) : 0;
      const used = need + spare * band.length;
      let x = even ? (W - used) / 2 : 0;
      for (const r of band) {
        const shape = best(r, plan.depths[b]!)!;
        const w = shape.w + spare;
        sites.push({ draft: r, shape, band: b, rect: [x, z, x + w, z + plan.depths[b]!] });
        x += w;
      }
      z += plan.depths[b]!;
      if (plan.p && b % 2 === 0) {
        corridors.push({ id: corridors.length ? `corridor-${corridors.length + 1}` : 'corridor', rect: [0, z, W, z + CORRIDOR], bands: [b, b + 1] });
        z += CORRIDOR;
      }
    });
    shell = [0, 0, W, z];
  }

  if (yards.length) placeYards(yards, sites, shell, flow);
  for (const r of drafts) if (r.job === 'parking') placeLot(r, sites, shell);
  for (const r of drafts) if (r.job === 'roof' && !placeRoof(r, sites, shell!, flow)) return null;
  return { sites, corridors, shell };
}

/** Yards along the north wall, each as close as possible to the rooms it feeds. */
function placeYards(yards: RoomDraft[], sites: Site[], shell: Building['shell'], flow: Flow) {
  const W = shell ? shell[2] : 0;
  const c = curveOf(yards);
  let pick = 0;
  for (let i = 1; i < c.ds.length; i++) if (c.ds[i]! * Math.max(W * 1.05, c.ws[i]!) < c.ds[pick]! * Math.max(W * 1.05, c.ws[pick]!) - 1e-6) pick = i;
  const D = c.ds[pick]!;
  const home = new Map(sites.flatMap((s) => s.draft.items.map((it) => [it.key, s] as const)));
  /** middle of the rooms that the yard feeds, through other yards when needed */
  const wantOf = (y: RoomDraft) => {
    const xs: number[] = [];
    const seen = new Set<string>();
    const stack = y.items.map((it) => it.key);
    while (stack.length) {
      const k = stack.pop()!;
      if (seen.has(k)) continue;
      seen.add(k);
      const s = home.get(k);
      if (s) xs.push((s.rect[0] + s.rect[2]) / 2);
      else stack.push(...flow.down.get(k)!, ...(y.items.some((it) => it.key === k) ? [...flow.up.get(k)!].filter((u) => home.has(u)) : []));
    }
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : W / 2;
  };
  const side = (y: RoomDraft) => (y.mirror ? 1 : 0);
  const list = yards
    .map((y) => ({ y, want: wantOf(y), w: best(y, D)!.w }))
    .sort(
      (a, b) =>
        (Math.abs(a.want - b.want) > 0.5 ? a.want - b.want : 0) ||
        side(a.y) - side(b.y) ||
        (a.y.mirror ? -1 : 1) * ((a.y.job === 'utility' ? 0 : 1) - (b.y.job === 'utility' ? 0 : 1)) ||
        (a.y.id < b.y.id ? -1 : 1),
    );
  const total = list.reduce((n, l) => n + l.w, 0);
  // fences line up with the corners of the building when the difference is small
  const spare = shell && total < W ? Math.min((W - total) / list.length, 2.5) : 0;
  const widths = list.map((l) => l.w + spare);
  const sum = widths.reduce((a, b) => a + b, 0);
  const lo = Math.min(0, (W - sum) / 2);
  const hi = Math.max(W, lo + sum);
  const xs: number[] = [];
  list.forEach((l, i) => xs.push(Math.max(i ? xs[i - 1]! + widths[i - 1]! : lo, l.want - widths[i]! / 2)));
  for (let i = xs.length - 1; i >= 0; i--) {
    xs[i] = Math.min(xs[i]!, (i + 1 < xs.length ? xs[i + 1]! : hi) - widths[i]!);
    // no slivers of ground between two fences or beside a corner
    const right = i + 1 < xs.length ? xs[i + 1]! : W;
    const gap = right - xs[i]! - widths[i]!;
    if (gap > 0 && gap < 2 && (i + 1 < xs.length || gap < 1)) xs[i]! += gap;
  }
  list.forEach((l, i) => {
    const x = xs[i]!;
    sites.push({ draft: l.y, shape: best(l.y, D)!, band: YARD, rect: [x, -D, x + widths[i]!, 0] });
  });
}

/** Clear ground between the building or a fence and the parking bays, wide enough for the walk and a door. */
const PASSAGE = 1.2;
/** Bays beside the building, clear of the yards. */
function placeLot(lot: RoomDraft, sites: Site[], shell: Building['shell']) {
  const shape = lot.shapes[0]!;
  const x = Math.max(shell?.[2] ?? 0, ...sites.map((s) => s.rect[2])) + (sites.length ? PASSAGE : 0);
  const z = shell?.[3] ?? 0;
  sites.push({ draft: lot, shape, band: LOT, rect: [x, z - shape.d, x + shape.w, z] });
}

/** Width of a strip that holds next to nothing. */
const STRIP = 3;
/**
 * The strip lies on the north wall, over the gear that feeds it, where its pipes meet no wall below.
 * False when no arrangement of it stays on the building.
 */
function placeRoof(roof: RoomDraft, sites: Site[], shell: NonNullable<Building['shell']>, flow: Flow): boolean {
  const room = shell[2] - 0.4;
  const wide = (s: Shape) => Math.max(s.w, Math.min(STRIP, room));
  const shape = roof.shapes.filter((s) => s.w <= room && s.d <= shell[3]).sort((a, b) => a.d - b.d || wide(a) - wide(b))[0];
  if (!shape) return false;
  const w = wide(shape);
  const own = new Set(roof.items.map((it) => it.key));
  const feeds = new Set(roof.items.flatMap((it) => [...flow.up.get(it.key)!]).filter((k) => !own.has(k)));
  const from = sites.filter((s) => s.band >= 0 && s.draft.items.some((it) => feeds.has(it.key))).map((s) => (s.rect[0] + s.rect[2]) / 2);
  const mid = from.length ? from.reduce((a, b) => a + b, 0) / from.length : shell[2] / 2;
  const walls = sites.filter((s) => s.band >= 0).flatMap((s) => [s.rect[0], s.rect[2]]);
  const pipes = shape.lay(w, shape.d, false).spots.flatMap((s) => s.item.res.ports.map((p) => toWorld(p.at, s.x, s.z, s.quarter)[0]));
  // from above the strip would lie before tall gear at the north wall
  const tall = sites
    .filter((s) => s.band === 0)
    .flatMap((s) => {
      const [x0, z0, x1, z1] = s.rect;
      return s.shape
        .lay(x1 - x0, z1 - z0, s.draft.mirror)
        .spots.filter((p) => p.item.h > 1.5 && p.z < shape.d)
        .map((p) => [x0 + p.x - (p.quarter % 2 ? p.item.d : p.item.w) / 2, x0 + p.x + (p.quarter % 2 ? p.item.d : p.item.w) / 2] as const);
    });
  const hi = Math.max(0.2, shell[2] - w - 0.2);
  let win = { x: 0.2, cost: Infinity };
  for (let x = 0.2; x <= hi + 1e-6; x += 0.1) {
    const over = tall.reduce((n, [a, b]) => n + Math.max(0, Math.min(b, x + w) - Math.max(a, x)), 0);
    const cost = Math.abs(x + w / 2 - mid) + 1.6 * over + 5 * pipes.filter((p) => walls.some((w) => Math.abs(w - x - p) < 0.25)).length;
    if (cost < win.cost - 1e-9) win = { x, cost };
  }
  sites.push({ draft: roof, shape, band: ROOF, rect: [win.x, 0, win.x + w, shape.d] });
  return true;
}
