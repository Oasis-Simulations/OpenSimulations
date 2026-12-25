/**
 * The diagram printed on the front of the cabinet, laid out from the model: what is above a bus
 * feeds it, what is below is fed by it, a device between two buses ties them.
 */
import type { Model } from '@openline3d/core';
import { fitText, SANS } from '@openline3d/scene-kit';
import type { Draw } from '../shared/lineup/sheet';
import { shortTag } from '../ups/head';

export interface Mimic {
  lines: { a: [number, number]; b: [number, number]; w: number; color: string }[];
  /** middle and side length of each breaker symbol */
  symbols: { id: string; x: number; y: number; s: number; color: string }[];
  labels: { text: string; x: number; y: number; w: number; h: number; turn?: boolean; bold?: boolean; left?: boolean }[];
}
const LINE = '#1f4e96';
const BYPASS = '#b9520e';

type Point = [number, number];
/** A device on its way to or from a bus. */
interface Place {
  id: string;
  /** devices between it and the bus, or the lower end of its chain where there is no bus */
  level: number;
  /** devices of one path share a column */
  column: string;
}
/** What stands over and under one bus. The band of `null` holds the chains that touch no bus. */
interface Band {
  up: Place[];
  down: Place[];
}
/** Devices in series or side by side between two buses. */
interface Tie {
  a: string;
  b: string;
  ids: string[];
  /** steps from bus `a`, and the row among the devices with as many steps */
  at: Map<string, { level: number; row: number }>;
  levels: number;
  rows: number;
}

/** Metres, origin at the middle of the plate, y up. */
export function mimic(model: Model, ids: readonly string[], W: number, H: number): Mimic {
  const inHere = new Set(ids);
  const tagOf = (id: string, most?: number) => shortTag(model.nodes.get(id)!.tag, most);
  const isBus = (id: string) => model.nodes.get(id)!.node.type === 'bus';
  const next = (id: string, dir: 'incoming' | 'outgoing') => model[dir].get(id)!.map((e) => (dir === 'incoming' ? e.from : e.to));
  const outside = (id: string, dir: 'incoming' | 'outgoing') => next(id, dir).filter((q) => !inHere.has(q));
  const named = (dir: 'incoming' | 'outgoing', names: readonly string[]) => `${dir === 'incoming' ? 'FROM' : 'TO'} ${names.map((q) => tagOf(q)).join(', ')}`;
  const buses = ids.filter(isBus);
  const devices = ids.filter((id) => !isBus(id));

  /** nearest bus in a direction, and how many devices lie between */
  const nearest = (id: string, dir: 'incoming' | 'outgoing') => {
    let level = [id];
    const seen = new Set(level);
    for (let n = 0; level.length; n++) {
      const after: string[] = [];
      for (const x of level)
        for (const y of next(x, dir))
          if (inHere.has(y) && !seen.has(y)) {
            seen.add(y);
            after.push(y);
          }
      const bus = after.find(isBus);
      if (bus) return { bus, n };
      level = after;
    }
    return null;
  };
  /** steps from the nearest of `starts` along the devices in `among` */
  const steps = (starts: readonly string[], among: readonly string[], dir: 'incoming' | 'outgoing') => {
    const out = new Map(starts.map((id) => [id, 0]));
    for (const [id, n] of out) for (const q of next(id, dir)) if (among.includes(q) && !out.has(q)) out.set(q, n + 1);
    return out;
  };

  const bands = new Map<string | null, Band>(buses.map((b) => [b, { up: [], down: [] }]));
  const between: { id: string; a: string; b: string }[] = [];
  const loose: string[] = [];
  for (const id of devices) {
    const below = nearest(id, 'outgoing');
    const above = nearest(id, 'incoming');
    if (below && above && below.bus !== above.bus) between.push({ id, a: above.bus, b: below.bus });
    else if (below) bands.get(below.bus)!.up.push({ id, level: below.n, column: id });
    else if (above) bands.get(above.bus)!.down.push({ id, level: above.n, column: id });
    else loose.push(id);
  }
  if (loose.length || !buses.length) {
    const ends = loose.filter((id) => outside(id, 'outgoing').length || !next(id, 'outgoing').length);
    const level = steps(ends, loose, 'incoming');
    bands.set(null, { up: loose.map((id) => ({ id, level: level.get(id) ?? 0, column: id })), down: [] });
  }
  for (const { up, down } of bands.values())
    for (const [side, dir, far] of [
      [up, 'outgoing', 'incoming'],
      [down, 'incoming', 'outgoing'],
    ] as const) {
      side.sort((p, q) => p.level - q.level);
      const taken = new Set<string>();
      for (const p of side) {
        // a device with a line of its own to the outside keeps the room beyond it free
        const to = side.find((q) => q.level < p.level && next(p.id, dir).includes(q.id) && !outside(q.id, far).length);
        if (to && !taken.has(to.id)) {
          taken.add(to.id);
          p.column = to.column;
        }
      }
    }

  // devices in one chain are one tie, and two that are not joined to each other are two
  const ties: Tie[] = [];
  const used = new Set<string>();
  for (const first of between) {
    if (used.has(first.id)) continue;
    const { a, b } = first;
    const same = between.filter((t) => t.a === a && t.b === b).map((t) => t.id);
    const chain = new Set([first.id]);
    for (const id of chain) for (const q of [...next(id, 'incoming'), ...next(id, 'outgoing')]) if (same.includes(q)) chain.add(q);
    chain.forEach((id) => used.add(id));
    const own = same.filter((id) => chain.has(id));
    const starts = own.filter((id) => next(id, 'incoming').includes(a));
    const level = steps(starts.length ? starts : [own[0]!], own, 'outgoing');
    const at: Tie['at'] = new Map();
    const filled: number[] = [];
    for (const id of own) {
      const l = level.get(id) ?? 0;
      at.set(id, { level: l, row: filled[l] ?? 0 });
      filled[l] = (filled[l] ?? 0) + 1;
    }
    ties.push({ a, b, ids: own, at, levels: filled.length, rows: Math.max(...filled.filter(Boolean)) });
  }
  for (const a of buses) for (const b of new Set(next(a, 'outgoing'))) if (inHere.has(b) && b !== a && isBus(b)) ties.push({ a, b, ids: [], at: new Map(), levels: 1, rows: 1 });

  const out: Mimic = { lines: [], symbols: [], labels: [] };
  const list = [...bands.entries()];
  const order = list.map(([bus]) => bus);
  /** the bands that a tie joins, from the left */
  const reachOf = (t: Tie) => [order.indexOf(t.a), order.indexOf(t.b)].sort((p, q) => p - q) as [number, number];
  // the breakers of a tie stand in the gap after the left one of its buses
  const wanted = list.slice(1).map((_, i) => (ties.length ? 0.07 * Math.max(1, ...ties.filter((t) => reachOf(t)[0] === i).map((t) => t.levels)) : 0));
  const inner = W - 0.03;
  // the buses keep more than half of the width, however many gaps there are
  const squeeze = Math.min(
    1,
    (inner * 0.4) /
      Math.max(
        1e-9,
        wanted.reduce((s, g) => s + g, 0),
      ),
  );
  const gaps = wanted.map((g) => g * squeeze);

  /** a bus that supplies something outside without a device has a column for that line */
  const direct = (bus: string | null) => (bus === null ? [] : outside(bus, 'outgoing'));
  const columnsOf = (side: readonly Place[]) => [...new Set(side.map((p) => p.column))].sort((a, b) => ids.indexOf(a) - ids.indexOf(b));
  const count = ([bus, b]: [string | null, Band]) => Math.max(1, columnsOf(b.up).length, columnsOf(b.down).length + (direct(bus).length ? 1 : 0));
  const total = list.reduce((s, b) => s + count(b), 0);
  const usable = inner - gaps.reduce((s, g) => s + g, 0);
  const busY = list.some(([bus, b]) => b.down.length || direct(bus).length) ? H * 0.02 : -H * 0.3;
  const bar = new Map<string | null, [number, number]>();
  const at = new Map<string, Point>();
  const sizes = new Map<string, number>();
  const outer = new Set<string>();
  let x = -W / 2 + 0.015;
  list.forEach(([bus, band], i) => {
    const bw = (usable * count([bus, band])) / total;
    // past the outermost line, however many there are
    const margin = bw * Math.min(0.06, 0.25 / count([bus, band]));
    bar.set(bus, [x + margin, x + bw - margin]);
    for (const side of ['up', 'down'] as const) {
      const places = band[side];
      const columns = columnsOf(places);
      const exits = side === 'down' ? direct(bus) : [];
      const pitch = bw / Math.max(1, columns.length + (exits.length ? 1 : 0));
      const levels = Math.max(0, ...places.map((p) => p.level)) + 1;
      const s = side === 'up' ? 1 : -1;
      const reach = (side === 'up' ? H / 2 - busY : busY + H / 2) - 0.045;
      const size = Math.min(0.036, pitch * 0.42, (reach / levels) * 0.4);
      const narrow = pitch < 0.072;
      /** a line to the edge of the plate, and what stands there */
      const leave = (from: Point, sign: number, text: string, color: string) => {
        const end = sign * (H / 2 - (narrow ? 0.05 : 0.032));
        out.lines.push({ a: from, b: [from[0], end], w: 0.0045, color });
        if (narrow) out.labels.push({ text, x: from[0], y: end + sign * 0.022, w: 0.044, h: Math.min(0.012, pitch * 0.45), turn: true });
        else out.labels.push({ text, x: from[0], y: end + sign * 0.013, w: pitch * 0.94, h: 0.0165 });
      };
      for (const p of places) {
        const px = x + pitch * (columns.indexOf(p.column) + 0.5);
        const py = busY + s * reach * ((p.level + 0.5) / levels) * 0.92;
        at.set(p.id, [px, py]);
        sizes.set(p.id, size);
        if (side === 'up') outer.add(p.id);
        const color = colorOf(model, p.id);
        out.symbols.push({ id: p.id, x: px, y: py, s: size, color });
        const [far, near] = side === 'up' ? (['incoming', 'outgoing'] as const) : (['outgoing', 'incoming'] as const);
        for (const [d, sign] of [[far, s], ...(bus === null ? ([['outgoing', -1]] as const) : [])] as const) {
          const names = outside(p.id, d);
          if (names.length) leave([px, py], sign, named(d, names), color);
        }
        // on the side of the bus there is no way out for a line, so the words tell it
        const also = bus === null ? [] : outside(p.id, near);
        const text = [tagOf(p.id, 14), ...(also.length ? [named(near, also)] : [])].join('  ');
        if (narrow) out.labels.push({ text, x: px + size / 2 + pitch * 0.2, y: py, w: reach * 0.5, h: Math.min(0.013, pitch * 0.36), turn: true, bold: true });
        else out.labels.push({ text, x: px + size / 2 + 0.006, y: py, w: pitch / 2 - size / 2 - 0.008, h: 0.018, bold: true, left: true });
      }
      if (exits.length) leave([x + pitch * (columns.length + 0.5), busY], -1, named('outgoing', exits), LINE);
    }
    if (bus !== null) {
      const [a, b] = bar.get(bus)!;
      out.lines.push({ a: [a, busY], b: [b, busY], w: 0.011, color: LINE });
      // between the end of the bus and the first line that comes down on it
      const lines = columnsOf(band.up).length;
      out.labels.push({
        text: tagOf(bus, 14),
        x: a,
        y: busY + 0.02,
        w: Math.min(0.12, lines ? Math.max(0.03, bw / lines / 2 - margin - 0.006) : (b - a) * 0.42),
        h: 0.015,
        bold: true,
        left: true,
      });
      const feeds = outside(bus, 'incoming');
      if (feeds.length) {
        out.lines.push({ a: [a + 0.01, busY], b: [a + 0.01, H / 2 - 0.032], w: 0.0045, color: LINE });
        out.labels.push({ text: named('incoming', feeds), x: a, y: H / 2 - 0.019, w: (b - a) * 0.8, h: 0.0165, left: true });
      }
    }
    x += bw + (gaps[i] ?? 0);
  });

  /** links that a tie draws itself */
  const drawn = new Set<string>();
  const link = (from: string, to: string) => `${from}\n${to}`;
  /** rows in use over each gap */
  const busy = gaps.map(() => 0);
  const rowOf = ties.map((t) => {
    const [l, r] = reachOf(t);
    // a tie to a bus further on passes over the one between
    const row = Math.max(r - l > 1 ? 1 : 0, ...busy.slice(l, r));
    busy.fill(row + t.rows, l, r);
    return row;
  });
  const rise = Math.min(0.045, (H / 2 - busY - 0.045) / Math.max(1, ...busy));
  ties.forEach((t, i) => {
    const [l, r] = reachOf(t);
    const left = bar.get(order[l]!)!;
    const right = bar.get(order[r]!)!;
    const flip = order[l] !== t.a;
    const room = bar.get(order[l + 1]!)![0] - left[1];
    const spot = (id: string): Point => {
      const { level, row } = t.at.get(id)!;
      return [left[1] + (room * ((flip ? t.levels - 1 - level : level) + 0.5)) / t.levels, busY + (rowOf[i]! + row) * rise];
    };
    /** from the end of a bus, or from a little inside it for a row above the first */
    const join = (bus: string, [px, y]: Point) => {
      const row = Math.round((y - busY) / rise);
      const [end, sign] = bus === order[l] ? [left, -1] : [right, 1];
      const inset = Math.min(0.01, (end[1] - end[0]) / 4 / Math.max(1, ...busy)) * row;
      const ex = (sign < 0 ? end[1] : end[0]) + sign * inset;
      out.lines.push({ a: [ex, y], b: [px, y], w: 0.0045, color: LINE });
      if (row) out.lines.push({ a: [ex, busY], b: [ex, y], w: 0.0045, color: LINE });
    };
    if (!t.ids.length) {
      const mid: Point = [left[1] + room / 2, busY + rowOf[i]! * rise];
      join(t.a, mid);
      join(t.b, mid);
      drawn.add(link(t.a, t.b));
    }
    const slot = room / t.levels;
    for (const id of t.ids) {
      const p = spot(id);
      at.set(id, p);
      const size = Math.min(0.026, slot * 0.6, rise * 0.6);
      sizes.set(id, size);
      if (next(id, 'incoming').includes(t.a)) {
        join(t.a, p);
        drawn.add(link(t.a, id));
      }
      if (next(id, 'outgoing').includes(t.b)) {
        join(t.b, p);
        drawn.add(link(id, t.b));
      }
      for (const q of next(id, 'outgoing')) {
        if (!t.ids.includes(q) || t.at.get(q)!.level <= t.at.get(id)!.level) continue;
        const e = spot(q);
        const mx = (p[0] + e[0]) / 2;
        const path: Point[] = e[1] === p[1] ? [p, e] : [p, [mx, p[1]], [mx, e[1]], e];
        path.slice(1).forEach((b, k) => out.lines.push({ a: path[k]!, b, w: 0.0045, color: LINE }));
        drawn.add(link(id, q));
      }
      out.symbols.push({ id, x: p[0], y: p[1], s: size, color: LINE });
      const more = (['incoming', 'outgoing'] as const).flatMap((d) => {
        const names = next(id, d).filter((q) => !inHere.has(q) || (isBus(q) && !drawn.has(d === 'incoming' ? link(q, id) : link(id, q))));
        names.forEach((q) => drawn.add(d === 'incoming' ? link(q, id) : link(id, q)));
        return names.length ? [named(d, names)] : [];
      });
      const w = t.levels > 1 ? slot * 0.94 : gaps[l]! + 0.04;
      out.labels.push({ text: [tagOf(id, 14), ...more].join('  '), x: p[0], y: p[1] + Math.min(0.023, rise * 0.52), w, h: Math.min(0.013, rise * 0.29), bold: true });
    }
  });

  // every other link, now that both of its ends have a place
  const turned: { path: Point[]; from: string; to: string; color: string }[] = [];
  for (const id of ids)
    for (const to of new Set(next(id, 'outgoing'))) {
      if (!inHere.has(to) || to === id || drawn.has(link(id, to))) continue;
      // the end that is further from the bus gives the colour
      const color = isBus(id) || (!isBus(to) && !outer.has(id)) ? colorOf(model, to) : colorOf(model, id);
      const nearBar = (bus: string, px: number) => {
        const [a, b] = bar.get(bus)!;
        return Math.min(b - (b - a) * 0.05, Math.max(a + (b - a) * 0.05, px));
      };
      const p: Point = at.get(id) ?? [nearBar(id, at.get(to)![0]), busY];
      const q: Point = at.get(to) ?? [nearBar(to, p[0]), busY];
      if (p[0] === q[0] && p[1] > q[1]) out.lines.push({ a: p, b: q, w: 0.0045, color });
      else turned.push({ path: [p, q], from: id, to, color });
    }
  /** what is one conductor: a bus, or the ends that meet between devices */
  const nets = new Map<string, string>();
  const netOf = (k: string): string => {
    const up = nets.get(k);
    return up === undefined ? k : netOf(up);
  };
  const lineEnd = (id: string) => (isBus(id) ? id : `${id}\nline`);
  const loadEnd = (id: string) => (isBus(id) ? id : `${id}\nload`);
  for (const id of ids)
    for (const to of next(id, 'outgoing'))
      if (inHere.has(to)) {
        const [m, n] = [netOf(loadEnd(id)), netOf(lineEnd(to))];
        if (m !== n) nets.set(m, n);
      }
  /** conductors that turn at the same height, each at a height of its own */
  const lanes = new Map<number, string[]>();
  const heightOf = ({ path: [p, q] }: (typeof turned)[number]) => (p![1] + q![1]) / 2;
  const key = (y: number) => Math.round(y * 1e4);
  for (const t of turned) {
    const lane = lanes.get(key(heightOf(t))) ?? [];
    const net = netOf(loadEnd(t.from));
    if (!lane.includes(net)) lane.push(net);
    lanes.set(key(heightOf(t)), lane);
  }
  for (const t of turned) {
    const [p, q] = t.path as [Point, Point];
    const lane = lanes.get(key(heightOf(t)))!;
    const shift = (lane.indexOf(netOf(loadEnd(t.from))) - (lane.length - 1) / 2) / lane.length;
    const clear = Math.max(sizes.get(t.from) ?? 0, sizes.get(t.to) ?? 0) * 0.8;
    let path: Point[];
    if (p[1] - q[1] > clear) {
      const my = heightOf(t) + shift * Math.min(0.01 * lane.length, (p[1] - q[1]) * 0.5);
      path = [p, [p[0], my], [q[0], my], q];
    } else {
      // out at the bottom of one device and in at the top of the other
      const mx = p[0] === q[0] ? p[0] - clear : (p[0] + q[0]) / 2 + shift * Math.min(0.01 * lane.length, Math.abs(p[0] - q[0]) * 0.3);
      const low = isBus(t.from) ? p[1] : p[1] - clear;
      path = [p, [p[0], low], [mx, low], [mx, q[1] + clear], [q[0], q[1] + clear], q];
    }
    path.slice(1).forEach((b, i) => out.lines.push({ a: path[i]!, b, w: 0.0045, color: t.color }));
  }
  return out;
}
const colorOf = (model: Model, id: string) => (model.nodes.get(id)!.role === 'bypass' ? BYPASS : LINE);

export const drawMimic =
  (m: Mimic, W: number, H: number): Draw =>
  (g, pw, ph) => {
    const k = pw / W;
    const X = (x: number) => (x + W / 2) * k;
    const Y = (y: number) => (H / 2 - y) * k;
    g.fillStyle = '#eceded';
    g.fillRect(0, 0, pw, ph);
    g.strokeStyle = '#5a6064';
    g.lineWidth = k * 0.001;
    g.strokeRect(k * 0.003, k * 0.003, pw - k * 0.006, ph - k * 0.006);
    g.lineCap = 'butt';
    for (const l of m.lines) {
      g.strokeStyle = l.color;
      g.lineWidth = l.w * k;
      g.beginPath();
      g.moveTo(X(l.a[0]), Y(l.a[1]));
      g.lineTo(X(l.b[0]), Y(l.b[1]));
      g.stroke();
    }
    for (const s of m.symbols) {
      g.fillStyle = '#ffffff';
      g.strokeStyle = s.color;
      g.lineWidth = Math.min(0.0025, s.s * 0.12) * k;
      g.fillRect(X(s.x - s.s / 2), Y(s.y + s.s / 2), s.s * k, s.s * k);
      g.strokeRect(X(s.x - s.s / 2), Y(s.y + s.s / 2), s.s * k, s.s * k);
    }
    g.fillStyle = '#15181b';
    g.textBaseline = 'middle';
    for (const t of m.labels) {
      g.save();
      g.translate(X(t.x), Y(t.y));
      if (t.turn) g.rotate(-Math.PI / 2);
      g.textAlign = t.left ? 'left' : 'center';
      fitText(g, t.text, 0, 0, t.w * k, t.h * k, t.bold ? 800 : 600, SANS);
      g.restore();
    }
  };
