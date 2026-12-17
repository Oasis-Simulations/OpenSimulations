/** One-line to drawing, when the document says where everything is. */
import type { Model, OneLineEdge, SheetGroup, SheetLayout, SheetNode, SheetSymbol, V2 } from '@openline3d/core';
import { finish, tidy } from './auto';
import { Maze, type Terminal } from './maze';
import { halfOf, labelLines, symbolOf } from './symbols';
import { centred, labelBox, linesWidth, TEXT } from './text';

type Box = [number, number, number, number];
type Dir = SheetNode['dir'];
const OUT: Readonly<Record<Dir, 0 | 1 | 2 | 3>> = { right: 0, down: 1, left: 2, up: 3 };
/** symbols that may lie on their side; the others stand up or hang down */
const TURNS: ReadonlySet<SheetSymbol> = new Set<SheetSymbol>(['breaker', 'drawout-breaker', 'switch', 'fuse', 'transformer', 'battery', 'utility', 'generator', 'load', 'motor']);
const SOURCES: ReadonlySet<SheetSymbol> = new Set<SheetSymbol>(['utility', 'generator', 'battery']);
/** room beside a symbol for its text, and between symbols on one wire */
const CLEAR_X = 46;
const CLEAR_Y = 14;
const MARGIN = 30;

export interface DrawingOptions {
  /** sheet units per unit of `pos`; worked out from the closest pair when omitted */
  scale?: number;
  /** keep every position exactly, also where symbols touch: the editor draws over a scan */
  exact?: boolean;
}

export const hasPositions = (model: Model): boolean => model.doc.nodes.every((n) => n.pos);

interface Item {
  id: string;
  sym: SheetSymbol;
  x: number;
  y: number;
  dir: Dir;
  /** half sizes as drawn */
  hw: number;
  hh: number;
  bar?: { half: number; dir: 'h' | 'v' };
}

/** Scale at which no two symbols touch, without letting one bad pair blow the sheet up. */
export function drawingScale(model: Model): number {
  const n = model.doc.nodes.filter((x) => x.pos);
  if (n.length < 2) return 1;
  const h = n.map((x) => halfOf(model, x.id));
  const worst = new Array<number>(n.length).fill(0);
  for (let i = 0; i < n.length; i++)
    for (let j = i + 1; j < n.length; j++) {
      const reach = (k: number, axis: 'h' | 'v') => (n[k]!.bar && n[k]!.bar.dir === axis ? n[k]!.bar.half : 0);
      const dx = Math.abs(n[i]!.pos!.x - n[j]!.pos!.x) - reach(i, 'h') - reach(j, 'h');
      const dy = Math.abs(n[i]!.pos!.y - n[j]!.pos!.y) - reach(i, 'v') - reach(j, 'v');
      const sx = dx > 1e-9 ? (h[i]![0] + h[j]![0] + CLEAR_X) / dx : Infinity;
      const sy = dy > 1e-9 ? (h[i]![1] + h[j]![1] + CLEAR_Y) / dy : Infinity;
      const s = Math.min(sx, sy);
      if (!Number.isFinite(s)) continue;
      worst[i] = Math.max(worst[i]!, s);
      worst[j] = Math.max(worst[j]!, s);
    }
  const sorted = worst.filter((s) => s > 0).sort((a, b) => a - b);
  if (!sorted.length) return 1;
  return Math.min(sorted[sorted.length - 1]!, 2 * sorted[Math.floor(sorted.length / 2)]!);
}

/** Longest side of the drawing area that is still worth routing, in sheet units. */
const largest = (nodes: number) => 3000 + 250 * Math.sqrt(nodes);

export function drawnLayout(model: Model, opt: DrawingOptions = {}): SheetLayout {
  const pos = model.doc.nodes.map((n) => n.pos!);
  const extent = Math.max(1e-6, ...(['x', 'y'] as const).map((k) => Math.max(...pos.map((p) => p[k])) - Math.min(...pos.map((p) => p[k]))));
  let scale = opt.scale ?? Math.min(drawingScale(model), largest(pos.length) / extent);
  let items = place(model, scale, opt);
  // a crowded corner may need more room than its closest pair says
  for (let k = 0; k < 5 && !opt.exact && crowded(items) && scale * 1.35 * extent < largest(pos.length); k++) items = place(model, (scale *= 1.35), opt);
  return wire(model, items, opt);
}

function place(model: Model, scale: number, opt: DrawingOptions): Map<string, Item> {
  const ids = [...model.nodes.keys()].sort();
  const near = (id: string, way: 'in' | 'out') => (way === 'in' ? model.incoming.get(id)!.map((e) => e.from) : model.outgoing.get(id)!.map((e) => e.to));
  const snap = (v: number) => (opt.exact ? v : Math.round(v / 10) * 10);
  const items = new Map<string, Item>();
  for (const id of ids) {
    const n = model.nodes.get(id)!.node;
    const sym = symbolOf(model, n);
    const [hw, hh] = halfOf(model, id);
    items.set(id, { id, sym, x: snap(n.pos!.x * scale), y: snap(n.pos!.y * scale), dir: 'down', hw, hh });
  }
  for (const it of items.values()) {
    const n = model.nodes.get(it.id)!.node;
    if (it.sym === 'bus') {
      const all = [...near(it.id, 'in'), ...near(it.id, 'out')].map((x) => items.get(x)!);
      const span = (k: 'x' | 'y') => all.reduce((m, o) => Math.max(m, Math.abs(o[k] - it[k])), 0);
      const dir = n.bar?.dir ?? (span('x') >= span('y') ? 'h' : 'v');
      const half = Math.max(20, 10 * Math.ceil((n.bar ? n.bar.half * scale : 30) / 10));
      const tapsNeeded = 5 * all.length + 10;
      const len = Math.max(half, 10 * Math.ceil(tapsNeeded / 10));
      it.bar = { half: len, dir };
      [it.hw, it.hh] = dir === 'h' ? [len, 3] : [3, len];
    } else if (it.sym === 'panel') {
      it.hw = Math.max(20, 10 * Math.ceil((5 * (near(it.id, 'in').length + near(it.id, 'out').length) + 10) / 10));
      it.bar = { half: it.hw, dir: 'h' };
    } else if (it.sym === 'load' && model.incoming.get(it.id)!.length > 1) {
      it.hw = 10 * model.incoming.get(it.id)!.length + 5;
      it.hh = 15;
    }
  }
  const toward = (from: Item, to: Item): V2 => {
    const h = to.bar?.dir === 'h' ? to.bar.half : 0;
    const v = to.bar?.dir === 'v' ? to.bar.half : 0;
    const d = (a: number, b: number, r: number) => (Math.abs(b - a) <= r ? 0 : b - a - Math.sign(b - a) * r);
    return [d(from.x, to.x, h), d(from.y, to.y, v)];
  };
  // direction only; a neighbour straight above or beside says more than one across the sheet
  const pull = (from: Item, to: Item): V2 => {
    const [dx, dy] = toward(from, to);
    const m = Math.abs(dx) + Math.abs(dy);
    if (!m) return [0, 0];
    const k = dx && dy ? 1 : 2;
    return [(k * dx) / m, (k * dy) / m];
  };
  for (const it of items.values()) {
    if (it.bar) continue;
    let vx = 0;
    let vy = 0;
    for (const o of near(it.id, 'out')) {
      const [dx, dy] = pull(it, items.get(o)!);
      vx += dx;
      vy += dy;
    }
    for (const o of near(it.id, 'in')) {
      const [dx, dy] = pull(it, items.get(o)!);
      vx -= dx;
      vy -= dy;
    }
    if (TURNS.has(it.sym) && it.hw <= 20) {
      if (Math.abs(vx) > Math.abs(vy)) {
        it.dir = vx > 0 ? 'right' : 'left';
        [it.hw, it.hh] = [it.hh, it.hw];
      } else it.dir = vy < 0 ? 'up' : 'down';
    } else if (vy < 0) it.dir = 'up';
  }
  if (!opt.exact) spread([...items.values()]);
  stretch(model, [...items.values()], near);
  return items;
}

const area = (it: Item): Box => [it.x - it.hw, it.y - it.hh, 2 * it.hw, 2 * it.hh];
function crowded(items: Map<string, Item>): boolean {
  const all = [...items.values()].map(area);
  return all.some((a, i) => all.some((b, j) => j > i && meet(a, b)));
}

/** A bus without a length on the drawing reaches the devices that hang on it, as far as it is free to. */
function stretch(model: Model, items: Item[], near: (id: string, way: 'in' | 'out') => string[]): void {
  const by = new Map(items.map((i) => [i.id, i]));
  for (const it of items) {
    if (it.sym !== 'bus' || model.nodes.get(it.id)!.node.bar) continue;
    const h = it.bar!.dir === 'h';
    const all = [...near(it.id, 'in'), ...near(it.id, 'out')].map((x) => by.get(x)!);
    const want = Math.min(
      800,
      all.reduce((m, o) => Math.max(m, Math.abs(h ? o.x - it.x : o.y - it.y) + 20), 0),
    );
    const others = items.filter((o) => o !== it).map(area);
    for (let half = it.bar!.half + 10; half <= want + 9; half += 10) {
      const b: Box = h ? [it.x - half - 20, it.y - 15, 2 * half + 40, 30] : [it.x - 15, it.y - half - 20, 30, 2 * half + 40];
      if (others.some((o) => meet(b, o))) break;
      it.bar!.half = half;
      if (h) it.hw = half;
      else it.hh = half;
    }
  }
}

function wire(model: Model, items: Map<string, Item>, opt: DrawingOptions): SheetLayout {
  const ids = [...items.keys()];
  // ------------------------------------------------------------ terminals
  const box = area;
  // over a scan nothing is on a grid, and rounding would only bend straight wires
  const loose = !!opt.exact && !onGrid([...items.values()]);
  const terminal = new Map(model.links.map((l) => [l.edge.id, l.b.slice(l.b.lastIndexOf('#') + 1)]));
  const edges = [...model.edges.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  const taps = new Map<string, Terminal>();
  const K = (e: OneLineEdge, id: string) => `${e.id}|${e.from === id ? 'a' : 'b'}`;
  for (const it of items.values()) {
    const ins = edges.filter((e) => e.to === it.id);
    const outs = edges.filter((e) => e.from === it.id);
    const other = (e: OneLineEdge) => items.get(e.from === it.id ? e.to : e.from)!;
    if (it.bar) {
      const h = it.bar.dir === 'h';
      // a device in line with a bus, past its end, is tied to that end
      const ended = new Set<OneLineEdge>();
      if (it.sym === 'bus')
        for (const s of [-1, 1] as const) {
          const e = [...ins, ...outs].find((q) => {
            const o = other(q);
            const [d, x] = h ? [o.x - it.x, o.y - it.y] : [o.y - it.y, o.x - it.x];
            return Math.abs(x) < 10 && d * s > it.bar!.half + 10;
          });
          if (!e) continue;
          ended.add(e);
          taps.set(K(e, it.id), h ? { at: [it.x + s * it.hw, it.y], out: s < 0 ? 2 : 0 } : { at: [it.x, it.y + s * it.hh], out: s < 0 ? 3 : 1 });
        }
      const along = (o: Item) => (h ? o.x : o.y);
      const across = (o: Item) => (h ? o.y - it.y : o.x - it.x);
      const me = h ? it.x : it.y;
      for (const side of [-1, 1] as const) {
        const list = [...ins, ...outs]
          .filter((e) => !ended.has(e) && (across(other(e)) < 0 ? -1 : 1) === side)
          .sort((a, b) => along(other(a)) - along(other(b)) || (a.id < b.id ? -1 : 1));
        const want = list.map((e) => {
          const o = other(e);
          const c = o.bar && (h ? o.bar.dir === 'h' : o.bar.dir === 'v') ? Math.max(along(o) - o.bar.half + 10, Math.min(along(o) + o.bar.half - 10, me)) : along(o);
          return Math.max(me - it.bar!.half + 10, Math.min(me + it.bar!.half - 10, loose ? c : 10 * Math.round((c - me) / 10) + me));
        });
        // one tap each, 10 apart
        for (let i = 1; i < want.length; i++) want[i] = Math.max(want[i]!, want[i - 1]! + 10);
        for (let i = want.length - 1, top = me + it.bar.half; i >= 0; i--) want[i] = Math.min(want[i]!, top - 10 * (want.length - 1 - i));
        list.forEach((e, i) =>
          taps.set(K(e, it.id), h ? { at: [want[i]!, it.y + side * it.hh], out: side < 0 ? 3 : 1 } : { at: [it.x + side * it.hw, want[i]!], out: side < 0 ? 2 : 0 }),
        );
      }
      continue;
    }
    const f = OUT[it.dir];
    const back = ((f + 2) % 4) as 0 | 1 | 2 | 3;
    const place = (dir: 0 | 1 | 2 | 3, off: number): Terminal => ({
      out: dir,
      at: dir === 0 ? [it.x + it.hw, it.y + off] : dir === 2 ? [it.x - it.hw, it.y + off] : dir === 1 ? [it.x + off, it.y + it.hh] : [it.x + off, it.y - it.hh],
    });
    const flat = it.dir === 'left' || it.dir === 'right';
    const byPos = (a: OneLineEdge, b: OneLineEdge) => (flat ? other(a).y - other(b).y : other(a).x - other(b).x) || (a.id < b.id ? -1 : 1);
    if (SOURCES.has(it.sym)) {
      for (const e of [...ins, ...outs]) taps.set(K(e, it.id), place(f, 0));
      continue;
    }
    for (const e of outs) taps.set(K(e, it.id), place(f, 0));
    const ports = [...new Set(ins.map((e) => terminal.get(e.id)!))];
    const first = new Map(ports.map((p) => [p, ins.filter((e) => terminal.get(e.id) === p).sort(byPos)[0]!]));
    ports.sort((a, b) => byPos(first.get(a)!, first.get(b)!));
    const dc = it.sym === 'ups' ? ports.indexOf('dc') : -1;
    if (dc >= 0) {
      const e = first.get('dc')!;
      ports.splice(dc, 1);
      const side = other(e).x < it.x ? 2 : 0;
      for (const x of ins) if (terminal.get(x.id) === 'dc') taps.set(K(x, it.id), place(side, 0));
    }
    const n = ports.length;
    if (it.sym === 'ups' && n === 2) {
      // inputs under their breakers when those stand above the box
      const [l, r] = ports.map((p) => Math.max(-50, Math.min(50, 10 * Math.round((other(first.get(p)!).x - it.x) / 10))));
      if (r! - l! >= 20) {
        for (const e of ins) {
          const p = ports.indexOf(terminal.get(e.id)!);
          if (p >= 0) taps.set(K(e, it.id), place(back, p ? r! : l!));
        }
        continue;
      }
    }
    ports.forEach((p, i) => {
      const step = it.sym === 'ups' ? 80 : it.sym === 'ats' || it.sym === 'sts' ? 40 : 20;
      const off = (it.sym === 'ats' || it.sym === 'sts') && n === 1 ? -20 : (-step * (n - 1)) / 2 + step * i;
      for (const e of ins) if (terminal.get(e.id) === p) taps.set(K(e, it.id), place(back, off));
    });
  }

  // ------------------------------------------------------------ labels, then wires around them
  const boxes = [...items.values()].map(box);
  const lane = [...taps.values()].map(
    (t): Box => (t.out % 2 ? [t.at[0] - 2, t.out === 1 ? t.at[1] : t.at[1] - 20, 4, 20] : [t.out === 0 ? t.at[0] : t.at[0] - 20, t.at[1] - 2, 20, 4]),
  );
  const direct: Box[] = edges.flatMap((e): Box[] => {
    const a = taps.get(K(e, e.from))!.at;
    const b = taps.get(K(e, e.to))!.at;
    if (a[0] !== b[0] && a[1] !== b[1]) return [];
    return [[Math.min(a[0], b[0]) - 1, Math.min(a[1], b[1]) - 1, Math.abs(a[0] - b[0]) + 2, Math.abs(a[1] - b[1]) + 2]];
  });
  const nodes: SheetLayout['nodes'] = {};
  const texts: Box[] = [];
  for (const it of items.values()) {
    const lines = labelLines(model, model.nodes.get(it.id)!.node);
    const label = findSpot(it, lines, boxes, texts, lane, direct);
    texts.push(labelBox(label));
    nodes[it.id] = { id: it.id, symbol: it.sym, x: it.x, y: it.y, dir: it.dir, box: box(it), ...(it.bar ? { bar: it.bar } : {}), taps: {}, label };
  }
  const every = [...boxes, ...texts];
  const x0 = Math.min(...every.map((b) => b[0])) - 60;
  const y0 = Math.min(...every.map((b) => b[1])) - 60;
  const x1 = Math.max(...every.map((b) => b[0] + b[2])) + 60;
  const y1 = Math.max(...every.map((b) => b[1] + b[3])) + 60;
  const wires = new Map<string, V2[]>();
  const maze = !loose ? new Maze([x0, y0, x1 - x0, y1 - y0]) : null;
  if (maze) {
    for (const b of boxes) maze.block(b, 1, 4);
    for (const b of texts) maze.block(b, 2, 1);
  }
  const nets = new Map<string, number>();
  const net = (t: Terminal) => nets.get(t.at.join()) ?? nets.set(t.at.join(), nets.size + 1).get(t.at.join())!;
  const up: number[] = [];
  const find = (i: number): number => (up[i] === undefined || up[i] === i ? i : (up[i] = find(up[i]!)));
  const ends = edges.map((e) => ({ e, a: taps.get(K(e, e.from))!, b: taps.get(K(e, e.to))! }));
  for (const { a, b } of ends) up[find(net(a))] = find(net(b));
  if (maze) for (const { a, b } of ends) for (const t of [a, b]) maze.reserve(t, find(net(t)));
  const far = (p: V2, q: V2) => Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]);
  for (const { e, a, b } of [...ends].sort((p, q) => far(p.a.at, p.b.at) - far(q.a.at, q.b.at) || (p.e.id < q.e.id ? -1 : 1))) {
    const pts =
      (facing(a, b) && clearRun(a.at, b.at, boxes) ? [a.at, b.at] : null) ??
      maze?.route(a, b, find(net(a))) ??
      maze?.route(a, b, find(net(a)), true) ??
      (level(a, b) ? [a.at, b.at] : apart(a, b, boxes, [...wires.values()]));
    wires.set(e.id, tidy(pts));
    nodes[e.from]!.taps[e.id] = a.at;
    nodes[e.to]!.taps[e.id] = b.at;
  }

  // ------------------------------------------------------------ enclosures that hold only their own
  const groups: SheetGroup[] = [];
  for (const a of [...model.assemblies.values()].sort((p, q) => (p.id < q.id ? -1 : 1))) {
    const mine = ids.filter((id) => model.nodes.get(id)!.assembly === a.id);
    if (mine.length < 2) continue;
    const all = mine.flatMap((id) => [nodes[id]!.box, labelBox(nodes[id]!.label)]);
    const [l, t] = [Math.min(...all.map((b) => b[0])) - 8, Math.min(...all.map((b) => b[1])) - 18];
    const rect: Box = [l, t, Math.max(...all.map((b) => b[0] + b[2])) + 8 - l, Math.max(...all.map((b) => b[1] + b[3])) + 8 - t];
    const foreign = ids.some((id) => !mine.includes(id) && (meet(rect, nodes[id]!.box) || meet(rect, labelBox(nodes[id]!.label))));
    if (!foreign && !groups.some((g) => meet(g.rect, rect))) groups.push({ id: a.id, kind: a.kind, tag: a.tag, rect });
  }
  if (opt.exact) return finish(model, x1 - 60 + MARGIN, y1 - 60 + MARGIN, nodes, wires, groups, 'drawing');

  // move everything so that the sheet starts at 0, 0
  const reach: V2[] = [
    ...every.flatMap((b): V2[] => [
      [b[0], b[1]],
      [b[0] + b[2], b[1] + b[3]],
    ]),
    ...[...wires.values()].flat(),
    ...groups.flatMap((g): V2[] => [
      [g.rect[0], g.rect[1]],
      [g.rect[0] + g.rect[2], g.rect[1] + g.rect[3]],
    ]),
  ];
  const dx = 10 * Math.ceil((MARGIN - Math.min(...reach.map((q) => q[0]))) / 10);
  const dy = 10 * Math.ceil((MARGIN - Math.min(...reach.map((q) => q[1]))) / 10);
  const mv = (q: V2): V2 => [q[0] + dx, q[1] + dy];
  for (const n of Object.values(nodes)) {
    n.x += dx;
    n.y += dy;
    n.box = [n.box[0] + dx, n.box[1] + dy, n.box[2], n.box[3]];
    n.label = { ...n.label, x: n.label.x + dx, y: n.label.y + dy };
    for (const k of Object.keys(n.taps)) n.taps[k] = mv(n.taps[k]!);
  }
  for (const [k, pts] of wires) wires.set(k, pts.map(mv));
  for (const g of groups) g.rect = [g.rect[0] + dx, g.rect[1] + dy, g.rect[2], g.rect[3]];
  return finish(model, Math.max(...reach.map((q) => q[0])) + dx + MARGIN, Math.max(...reach.map((q) => q[1])) + dy + MARGIN, nodes, wires, groups, 'drawing');
}

const meet = (a: readonly number[], b: readonly number[], gap = 0) =>
  a[0]! < b[0]! + b[2]! + gap && b[0]! < a[0]! + a[2]! + gap && a[1]! < b[1]! + b[3]! + gap && b[1]! < a[1]! + a[3]! + gap;
/** Of a few places for the cross run, the one that lies on no other wire: two wires on one line read as a bus. */
function apart(a: Terminal, b: Terminal, boxes: Box[], done: V2[][]): V2[] {
  let best = elbow(a, b);
  let least = Infinity;
  for (const f of [0.5, 0.35, 0.65, 0.2, 0.8, 0.05, 0.95]) {
    const pts = elbow(a, b, f);
    let cost = 0;
    for (let i = 1; i < pts.length; i++) {
      const [p, q] = [pts[i - 1]!, pts[i]!];
      const k = p[0] === q[0] ? 0 : 1;
      const [lo, hi] = [Math.min(p[1 - k]!, q[1 - k]!), Math.max(p[1 - k]!, q[1 - k]!)];
      for (const w of done)
        for (let j = 1; j < w.length; j++) {
          const [r, t] = [w[j - 1]!, w[j]!];
          if (r[k] !== t[k] || Math.abs(r[k]! - p[k]!) > 3) continue;
          cost += Math.max(0, Math.min(hi, Math.max(r[1 - k]!, t[1 - k]!)) - Math.max(lo, Math.min(r[1 - k]!, t[1 - k]!)));
        }
      if (i > 1 && i < pts.length - 1) for (const c of boxes) if (p[k]! > c[k]! && p[k]! < c[k]! + c[k + 2]! && lo < c[1 - k]! + c[3 - k]! && hi > c[1 - k]!) cost += 40;
    }
    if (cost < least) [least, best] = [cost, pts];
    if (!cost) break;
  }
  return best;
}
/** Meant to be one straight wire; the scan was a hair off. */
const level = (a: Terminal, b: Terminal) => a.out % 2 === b.out % 2 && Math.abs(a.at[a.out % 2 ? 0 : 1] - b.at[a.out % 2 ? 0 : 1]) < 2.5;
const onGrid = (items: Item[]) => items.every((i) => i.x % 10 === 0 && i.y % 10 === 0);

/** Push symbols that still touch apart. Items only ever move right or down, so this comes to rest. */
function spread(items: Item[]): void {
  for (let pass = 0; pass < 400; pass++) {
    let moved = false;
    for (let i = 0; i < items.length; i++)
      for (let j = i + 1; j < items.length; j++) {
        const [a, b] = [items[i]!, items[j]!];
        const px = a.hw + b.hw + 20 - Math.abs(a.x - b.x);
        const py = a.hh + b.hh + (a.x === b.x ? 14 : 20) - Math.abs(a.y - b.y);
        if (px <= 0 || py <= 0) continue;
        moved = true;
        if (px < py) (b.x >= a.x ? b : a).x += 10 * Math.ceil(px / 10);
        else (b.y >= a.y ? b : a).y += 10 * Math.ceil(py / 10);
      }
    if (!moved) return;
  }
}

function findSpot(it: Item, lines: string[], boxes: Box[], texts: Box[], lane: Box[], direct: Box[]): SheetNode['label'] {
  const h = lines.length * TEXT.line;
  const w = linesWidth(lines);
  const right = (y: number): SheetNode['label'] => ({ x: it.x + it.hw + 6, y, anchor: 'start', lines });
  const left = (y: number): SheetNode['label'] => ({ x: it.x - it.hw - 6, y, anchor: 'end', lines });
  const mid = centred(it.y, lines.length);
  const above = it.y - it.hh - 5 - h + 9;
  const below = it.y + it.hh + 13;
  const over: SheetNode['label'] = { x: it.x, y: above, anchor: 'middle', lines };
  const under: SheetNode['label'] = { x: it.x, y: below, anchor: 'middle', lines };
  const list: SheetNode['label'][] = [];
  if (it.sym === 'bus') {
    if (it.bar!.dir === 'h') {
      const l = it.x - it.hw + 2;
      const r = it.x + it.hw - 2;
      list.push(
        { x: l, y: above, anchor: 'start', lines },
        { x: r, y: above, anchor: 'end', lines },
        right(mid),
        left(mid),
        { x: l, y: below, anchor: 'start', lines },
        { x: r, y: below, anchor: 'end', lines },
      );
      for (let x = it.x - it.hw + 20; x + w < it.x + it.hw; x += 20) list.push({ x, y: above, anchor: 'start', lines });
    } else list.push(over, under, right(it.y - it.hh + 9), left(it.y - it.hh + 9), right(mid), left(mid));
  } else if (it.dir === 'left' || it.dir === 'right') list.push(over, under, right(mid), left(mid));
  else if ((it.sym === 'load' || it.sym === 'motor') && it.dir === 'down') list.push(under, right(mid), left(mid), over);
  else list.push(right(mid), left(mid), under, over);
  // further out, when all near places are taken
  for (const d of [14, 28, 42]) list.push(right(mid + d), right(mid - d), left(mid + d), left(mid - d));
  let best = list[0]!;
  let least = Infinity;
  list.forEach((l, i) => {
    const b = labelBox(l);
    let c = i * 0.5;
    for (const o of boxes) if (meet(b, o, 1)) c += 100;
    for (const o of texts) if (meet(b, o, 1)) c += 80;
    for (const o of lane) if (meet(b, o)) c += 20;
    for (const o of direct) if (meet(b, o)) c += 30;
    if (c < least) {
      least = c;
      best = l;
    }
  });
  return best;
}

/** Two terminals that look at each other along one line. */
const facing = (a: Terminal, b: Terminal) =>
  (a.at[0] === b.at[0] && ((a.out === 1 && b.out === 3 && a.at[1] <= b.at[1]) || (a.out === 3 && b.out === 1 && a.at[1] >= b.at[1]))) ||
  (a.at[1] === b.at[1] && ((a.out === 0 && b.out === 2 && a.at[0] <= b.at[0]) || (a.out === 2 && b.out === 0 && a.at[0] >= b.at[0])));
function clearRun(a: V2, b: V2, boxes: Box[]): boolean {
  const r: Box = [Math.min(a[0], b[0]) + 0.5, Math.min(a[1], b[1]) + 0.5, Math.max(0, Math.abs(a[0] - b[0]) - 1), Math.max(0, Math.abs(a[1] - b[1]) - 1)];
  return !boxes.some((o) => meet(r, o));
}

/** Square corners without looking at obstacles: for positions off the grid and for walls on all sides. */
export function elbow(a: Terminal, b: Terminal, f = 0.5): V2[] {
  const go = (t: Terminal): V2 => [t.at[0] + [10, 0, -10, 0][t.out]!, t.at[1] + [0, 10, 0, -10][t.out]!];
  const [p, q] = [go(a), go(b)];
  const mid: V2[] =
    a.out % 2
      ? b.out % 2
        ? [
            [p[0], p[1] + (q[1] - p[1]) * f],
            [q[0], p[1] + (q[1] - p[1]) * f],
          ]
        : [[p[0], q[1]]]
      : b.out % 2
        ? [[q[0], p[1]]]
        : [
            [p[0] + (q[0] - p[0]) * f, p[1]],
            [p[0] + (q[0] - p[0]) * f, q[1]],
          ];
  return [a.at, p, ...mid, q, b.at];
}

/** The document with the positions of a finished sheet, so that it can be edited from there. */
export function withPositions<D extends { nodes: Model['doc']['nodes'] }>(doc: D, layout: SheetLayout): D {
  return {
    ...doc,
    nodes: doc.nodes.map((n) => {
      const s = layout.nodes[n.id];
      if (!s) return n;
      return { ...n, pos: { x: s.x, y: s.y }, ...(s.bar && n.type === 'bus' ? { bar: s.bar } : {}) };
    }),
  };
}
