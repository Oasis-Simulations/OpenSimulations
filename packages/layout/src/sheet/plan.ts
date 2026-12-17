/**
 * What the drawing is made of, before anything has a place: ranks from source to load, ties,
 * battery strings, bus sections, enclosures, and lanes for wires that pass a row.
 */
import { byTag, SWITCHING, type Model, type OneLineEdge, type SheetSymbol } from '@openline3d/core';
import { HALF, halfOf, isBar, labelLines, symbolOf } from './symbols';
import { cableRoom } from './notes';
import { solveSpans, type Span } from './spans';
import { linesWidth, TEXT } from './text';
import { matchItems, matchSides } from './twins';

export type Side = 'top' | 'bot';

/** Something with a place in one row. `l` and `r` are its extents from its x, `up` and `dn` from its y. */
export interface Leaf {
  t: 'leaf';
  kind: 'node' | 'lane' | 'bar' | 'note' | 'tie';
  row: number;
  l: number;
  r: number;
  up: number;
  dn: number;
  node?: string;
  comp: number;
  side: number;
  key: number;
  seq: number;
  x: number;
  parent: Block;
}
export interface Block {
  t: 'block';
  kind: 'root' | 'group' | 'chain' | 'section';
  id: string;
  kids: Item[];
  r0: number;
  r1: number;
  comp: number;
  side: number;
  key: number;
  s0: number;
  s1: number;
  x: number;
  parent: Block | null;
  bar?: Bar;
}
export type Item = Leaf | Block;

export interface Bar {
  id: string;
  leaf: Leaf;
  section: Block;
  /** text block that sits on the left end of a bus, or beside the right end of a panel */
  noteW: number;
  noteLines: number;
  noteLeaf: Leaf | null;
  panel: boolean;
}

export interface Port {
  key: string;
  edges: string[];
  dx: number;
}
export interface Part {
  id: string;
  sym: SheetSymbol;
  leaf: Leaf;
  /** 'up': supply enters from below. 'side': lies flat with both ends reached from above. */
  orient: 'down' | 'up' | 'side';
  tops: Port[];
  bots: Port[];
  lines: string[];
  labelW: number;
  bar?: Bar;
  /** battery string beside a UPS, nearest item first */
  string?: { ids: string[]; edges: string[]; cells: number[]; dir: 'left' | 'right' };
}

export interface End {
  leaf: Leaf;
  side: Side;
  /** port of a part, or undefined on a bar or a lane */
  port?: Port;
  part?: Part;
}
/** One hop of a wire through one channel (the space under row `ch`). */
export interface Piece {
  edge: string;
  ch: number;
  a: End;
  b: End;
}
export interface Plan {
  model: Model;
  root: Block;
  leaves: Leaf[];
  parts: Map<string, Part>;
  pieces: Piece[];
  /** pieces of each edge, from its supply end */
  route: Map<string, Piece[]>;
  groups: Map<string, Block>;
  /** horizontal ties: devices between two bars, from the left bar in document direction */
  ties: { devices: string[]; edges: string[]; a: string; b: string }[];
  rows: number;
  /** more height for the channel above each row, for the text of the cables that end there */
  room: number[];
  /** the first bus after a source, with a number that is the same for all that are fed in the same way */
  first: Map<string, number>;
  /** items of each side that answer to items of the first side, and back; empty when no side repeats another */
  twins: Map<Item, Item>[];
  /** how the other sides follow the first: in the same order or in the opposite one */
  rule: 'twin' | 'mirror' | null;
}

export const GAP = 10;
/** what a drafter puts on one line across the sheet */
const LEVEL: ReadonlySet<string> = new Set(['transformer', 'bus', 'ups', 'ats', 'sts', 'pdu']);

export function makePlan(model: Model): Plan {
  const ids = [...model.nodes.keys()].sort((a, b) => byTag(model.nodes.get(a)!.tag, model.nodes.get(b)!.tag) || (a < b ? -1 : 1));
  const keyOf = new Map(ids.map((id, i) => [id, i]));
  const K = (id: string) => keyOf.get(id)!;
  const edges = [...model.edges.values()].sort((a, b) => K(a.from) - K(b.from) || K(a.to) - K(b.to) || (a.id < b.id ? -1 : 1));
  const terminal = new Map(model.links.map((l) => [l.edge.id, l.b.slice(l.b.lastIndexOf('#') + 1)]));
  const ins = new Map<string, OneLineEdge[]>(ids.map((i) => [i, []]));
  const outs = new Map<string, OneLineEdge[]>(ids.map((i) => [i, []]));
  for (const e of edges) {
    outs.get(e.from)!.push(e);
    ins.get(e.to)!.push(e);
  }
  const info = (id: string) => model.nodes.get(id)!;
  const type = (id: string) => info(id).node.type;
  const asm = (id: string) => info(id).assembly;
  const through = (id: string) => SWITCHING.has(type(id)) && ins.get(id)!.length === 1 && outs.get(id)!.length === 1;
  const sym = new Map(ids.map((id) => [id, symbolOf(model, info(id).node)]));

  // ---------------------------------------------------------------- battery strings beside their UPS
  const hidden = new Set<string>();
  const offRank = new Set<string>();
  const strings = new Map<string, { ids: string[]; edges: string[] }>();
  for (const b of ids) {
    if (type(b) !== 'battery' || ins.get(b)!.length || outs.get(b)!.length !== 1) continue;
    const chain = [b];
    const run = [outs.get(b)![0]!];
    let at = run[0]!.to;
    while (through(at) && chain.length < 3) {
      chain.push(at);
      run.push(outs.get(at)![0]!);
      at = run[run.length - 1]!.to;
    }
    if (type(at) !== 'ups' || strings.has(at) || terminal.get(run[run.length - 1]!.id) !== 'dc' || chain.some((c) => asm(c) !== asm(at))) continue;
    strings.set(at, { ids: chain.reverse(), edges: run.reverse().map((e) => e.id) });
    for (const c of chain) hidden.add(c);
    for (const e of run) offRank.add(e.id);
  }

  // ---------------------------------------------------------------- ties between buses
  interface Tie {
    a: string;
    b: string;
    devices: string[];
    edges: string[];
    flat: boolean;
  }
  const ties: Tie[] = [];
  const inTie = new Set<string>();
  for (const a of ids) {
    if (type(a) !== 'bus') continue;
    for (const e0 of outs.get(a)!) {
      const devices: string[] = [];
      const run = [e0];
      let at = e0.to;
      while (through(at) && devices.length < 4 && !inTie.has(at)) {
        devices.push(at);
        run.push(outs.get(at)![0]!);
        at = run[run.length - 1]!.to;
      }
      if (type(at) !== 'bus' || at === a || !devices.some((d) => info(d).role === 'tie')) continue;
      // a bus that has no other supply is a downstream bus, not the other half of a tie
      if (ins.get(at)!.length < 2 || !ins.get(a)!.length) continue;
      if (reaches(a, at, new Set(devices))) continue;
      ties.push({ a, b: at, devices, edges: run.map((e) => e.id), flat: false });
      devices.forEach((d) => inTie.add(d));
    }
  }
  function reaches(from: string, to: string, without: Set<string>): boolean {
    const seen = new Set([from]);
    const stack = [from];
    while (stack.length)
      for (const e of outs.get(stack.pop()!)!) {
        if (without.has(e.to) || inTie.has(e.to) || seen.has(e.to)) continue;
        if (e.to === to) return true;
        seen.add(e.to);
        stack.push(e.to);
      }
    return false;
  }
  const cls = new Map(ids.map((i) => [i, i]));
  const find = (i: string): string => (cls.get(i) === i ? i : find(cls.get(i)!));
  const degree = new Map<string, number>();
  for (const t of ties) {
    const same = [t.a, t.b, ...t.devices].every((x) => asm(x) === asm(t.a));
    const deg = (x: string) => degree.get(x) ?? 0;
    if (!same || deg(t.a) > 1 || deg(t.b) > 1 || find(t.a) === find(t.b)) continue;
    t.flat = true;
    degree.set(t.a, deg(t.a) + 1);
    degree.set(t.b, deg(t.b) + 1);
    for (const x of [t.b, ...t.devices]) cls.set(find(x), find(t.a));
  }
  const orient = new Map<string, Part['orient']>();

  // ---------------------------------------------------------------- ranks
  const vis = ids.filter((i) => !hidden.has(i));
  const order: { a: string; b: string; w: number }[] = [];
  for (const t of ties) {
    t.edges.forEach((e) => offRank.add(e));
    if (t.flat) continue;
    const last = t.devices[t.devices.length - 1]!;
    order.push({ a: t.a, b: t.devices[0]!, w: 8 }, { a: t.b, b: last, w: 8 });
    if (t.devices.length === 1) orient.set(last, 'side');
    else {
      orient.set(last, 'up');
      for (let i = 1; i < t.devices.length - 1; i++) order.push({ a: t.devices[i - 1]!, b: t.devices[i]!, w: 8 });
    }
  }
  for (const e of edges) if (!offRank.has(e.id)) order.push({ a: e.from, b: e.to, w: asm(e.from) && asm(e.from) === asm(e.to) ? 8 : 2 });
  const isSource = (id: string) => type(id) === 'utility' || type(id) === 'generator';
  /** The classes of `cls` as points 1, 2, 3 and what holds between them, from source to load. */
  const constraints = () => {
    const classes = [...new Set(vis.map(find))];
    const ci = new Map(classes.map((c, i) => [c, i + 1]));
    const C = (id: string) => ci.get(find(id))!;
    // drop what closes a loop: that wire will run back up beside the rows
    const next: { b: number; w: number }[][] = Array.from({ length: classes.length + 1 }, () => []);
    for (const o of order) if (C(o.a) !== C(o.b)) next[C(o.a)]!.push({ b: C(o.b), w: o.w });
    const spans: Span[] = classes.map((_, i) => ({ a: 0, b: i + 1, min: 0, w: 0 }));
    const mark = new Uint8Array(classes.length + 1);
    /** every point after all that it feeds */
    const done: number[] = [];
    const visit = (s: number) => {
      const stack: [number, number][] = [[s, 0]];
      mark[s] = 1;
      while (stack.length) {
        const top = stack[stack.length - 1]!;
        const o = next[top[0]]![top[1]++];
        if (!o) {
          mark[top[0]] = 2;
          done.push(top[0]);
          stack.pop();
        } else if (mark[o.b] !== 1) {
          spans.push({ a: top[0], b: o.b, min: 1, w: o.w });
          if (!mark[o.b]) {
            mark[o.b] = 1;
            stack.push([o.b, 0]);
          }
        }
      }
    };
    for (const id of [...vis.filter(isSource), ...vis.filter((i) => !ins.get(i)!.length), ...vis]) if (!mark[C(id)]) visit(C(id));
    return { n: classes.length + 1, spans, C, done: done.reverse() };
  };
  // boards, transformers and UPS that are fed in the same way stand at one height, whatever hangs below them
  const plain = constraints();
  const look = new Array<string>(plain.n).fill('');
  for (const id of vis) {
    const r = info(id).node.rating;
    look[plain.C(id)] += `${type(id)}${type(id) === 'bus' ? ` ${r?.v ?? ''}` : type(id) === 'transformer' ? ` ${r?.v ?? ''} ${r?.vSecondary ?? ''}` : ''};`;
  }
  const above: Set<number>[] = Array.from({ length: plain.n }, () => new Set());
  for (const s of plain.spans) if (s.a) above[s.b]!.add(s.a);
  const names = new Map<string, number>();
  const fed = new Array<number>(plain.n).fill(0);
  for (const c of plain.done) {
    // sources stand where the first thing that they feed wants them
    const from = [...above[c]!].map((a) => fed[a]!);
    const name = `${look[c]}<${[...new Set(from)].sort((x, y) => x - y).join()}`;
    fed[c] = names.get(name) ?? names.set(name, names.size + 1).get(name)!;
  }
  const boards = new Map<string, number>();
  const past = new Uint8Array(plain.n);
  const holdsBus = new Uint8Array(plain.n);
  for (const id of vis) if (type(id) === 'bus') holdsBus[plain.C(id)] = 1;
  for (const c of plain.done) past[c] = [...above[c]!].some((a) => past[a] || holdsBus[a]) ? 1 : 0;
  for (const id of vis) if (type(id) === 'bus' && !past[plain.C(id)] && above[plain.C(id)]!.size) boards.set(id, fed[plain.C(id)]!);
  const first = new Map<number, string>();
  for (const id of vis) {
    if (!LEVEL.has(type(id)) || !above[plain.C(id)]!.size) continue;
    const k = fed[plain.C(id)]!;
    const lead = first.get(k);
    if (lead === undefined) first.set(k, id);
    else if (find(id) !== find(lead)) cls.set(find(id), find(lead));
  }
  const level = constraints();
  const { C } = level;
  const rankC = solveSpans(level.n, level.spans);

  // connected parts of the plant are laid side by side; loose items go below, eight to a row
  const compOf = new Map<string, number>();
  let comps = 0;
  const loose: string[] = [];
  const near = (id: string) => [...ins.get(id)!.map((e) => e.from), ...outs.get(id)!.map((e) => e.to)];
  const bySource = [...vis].sort((a, b) => Number(isSource(b)) - Number(isSource(a)) || K(a) - K(b));
  for (const s of bySource) {
    if (compOf.has(s)) continue;
    if (!near(s).length) {
      loose.push(s);
      continue;
    }
    const stack = [s];
    compOf.set(s, comps);
    while (stack.length)
      for (const y of near(stack.pop()!))
        if (!compOf.has(y)) {
          compOf.set(y, comps);
          stack.push(y);
        }
    comps++;
  }
  const rank = new Map<string, number>();
  const least = new Array<number>(comps).fill(Infinity);
  for (const id of vis) if (compOf.has(id)) least[compOf.get(id)!] = Math.min(least[compOf.get(id)!]!, rankC[C(id)]!);
  let deep = -1;
  for (const id of vis)
    if (compOf.has(id)) {
      const r = rankC[C(id)]! - least[compOf.get(id)!]!;
      rank.set(id, r);
      deep = Math.max(deep, r);
    }
  const PER_ROW = Math.max(8, Math.ceil(Math.sqrt(loose.length) * 1.4));
  loose.forEach((id, i) => {
    rank.set(id, deep + 1 + Math.floor(i / PER_ROW));
    compOf.set(id, comps);
  });

  // ---------------------------------------------------------------- sides
  // only what the document says: what the model infers for a lineup can depend on the order in the file
  const asmSide = new Map(model.doc.assemblies.map((a) => [a.id, a.side]));
  const said = (id: string) => info(id).node.side ?? asmSide.get(info(id).node.in ?? '');
  const sideNames = [...new Set(vis.map(said).filter((s): s is string => !!s))].sort(byTag);
  const side = new Map<string, number>();
  for (const id of vis) if (said(id)) side.set(id, sideNames.indexOf(said(id)!));
  for (let pass = 0; pass < 40; pass++) {
    const found: [string, number][] = [];
    for (const id of vis) {
      if (side.has(id)) continue;
      const k = near(id)
        .map((x) => side.get(x))
        .filter((x): x is number => x !== undefined);
      if (k.length) found.push([id, k.reduce((a, b) => a + b, 0) / k.length]);
    }
    if (!found.length) break;
    for (const [id, k] of found) side.set(id, k);
  }

  // ---------------------------------------------------------------- blocks and leaves
  const block = (kind: Block['kind'], id: string, parent: Block | null, key: number): Block => ({
    t: 'block',
    kind,
    id,
    kids: [],
    r0: Infinity,
    r1: -Infinity,
    comp: 0,
    side: 0,
    key,
    s0: 0,
    s1: 0,
    x: 0,
    parent,
  });
  const root = block('root', '', null, 0);
  const leaves: Leaf[] = [];
  const leaf = (kind: Leaf['kind'], row: number, parent: Block, box: [number, number, number, number], of: { node?: string; key: number; comp: number; side: number }): Leaf => {
    const x: Leaf = { t: 'leaf', kind, row, l: box[0], r: box[1], up: box[2], dn: box[3], seq: 0, x: 0, parent, ...of };
    parent.kids.push(x);
    leaves.push(x);
    return x;
  };
  const membersOf = new Map<string, string[]>();
  for (const id of vis) {
    const a = asm(id);
    if (a) (membersOf.get(a) ?? membersOf.set(a, []).get(a)!).push(id);
  }
  const groups = new Map<string, Block>();
  const homeOf = (id: string): Block => {
    const a = asm(id);
    if (!a || membersOf.get(a)!.length < 2) return root;
    let g = groups.get(a);
    if (!g) {
      g = block('group', a, root, K(id));
      groups.set(a, g);
      root.kids.push(g);
    }
    return g;
  };
  for (const id of vis) homeOf(id);

  const chainOf = new Map<string, Block>();
  const parts = new Map<string, Part>();
  const at = (id: string) => ({ node: id, key: K(id), comp: compOf.get(id)!, side: side.get(id) ?? 0 });
  const makePart = (id: string, parent: Block): Part => {
    const s = sym.get(id)!;
    const o = orient.get(id) ?? 'down';
    const lines = labelLines(model, info(id).node);
    const labelW = Math.ceil(linesWidth(lines));
    let [hw, hh] = halfOf(model, id) as [number, number];
    const tall = (lines.length * TEXT.line) / 2;
    const below = (s === 'load' || s === 'motor') && !outs.get(id)!.length;
    const feeds = ins.get(id)!.length;
    if (s === 'load' && feeds > 1) [hw, hh] = [10 * feeds + 5, 15];
    let box: [number, number, number, number];
    const string = strings.get(id);
    let cells: number[] = [];
    if (o === 'side') box = [Math.max(40, labelW / 2 + 5), Math.max(40, labelW / 2 + 5), 10, 14 + lines.length * TEXT.line];
    else if (below) box = [Math.max(hw, labelW / 2), Math.max(hw, labelW / 2), hh, hh + 4 + lines.length * TEXT.line];
    else box = [hw, hw + 6 + labelW, Math.max(hh, tall), Math.max(hh, tall)];
    if (string) {
      cells = string.ids.map((c) => 10 * Math.ceil((Math.max(type(c) === 'battery' ? 30 : 50, linesWidth(labelLines(model, info(c).node)) + 12) + 0.01) / 10));
      box[0] += 5 + cells.reduce((a, b) => a + b, 0);
      box[2] = Math.max(box[2], 14 + 3 * TEXT.line);
    }
    box = box.map((v) => 5 * Math.ceil(v / 5 - 1e-6)) as typeof box;
    const p: Part = { id, sym: s, leaf: leaf('node', rank.get(id)!, parent, box, at(id)), orient: o, tops: [], bots: [], lines, labelW };
    if (string) p.string = { ...string, cells, dir: 'left' };
    parts.set(id, p);
    return p;
  };

  const taken = new Set<string>();
  const flat = ties.filter((t) => t.flat);
  const tieDevice = new Set(flat.flatMap((t) => t.devices));
  const bars = vis.filter((i) => isBar(sym.get(i)!));
  const makeSection = (id: string, parent: Block) => {
    const panel = sym.get(id) === 'panel';
    const s = block('section', id, parent, K(id));
    s.comp = compOf.get(id)!;
    s.side = side.get(id) ?? 0;
    parent.kids.push(s);
    const r = rank.get(id)!;
    const lines = labelLines(model, info(id).node);
    const labelW = Math.ceil(linesWidth(lines));
    const mine = (x: string, row: number) => rank.get(x) === row && !taken.has(x) && !tieDevice.has(x) && !isBar(sym.get(x)!) && !hidden.has(x);
    const mains = ins
      .get(id)!
      .map((e) => e.from)
      .filter((x) => mine(x, r - 1) && asm(x) && asm(x) === asm(id) && parent.kind !== 'root' && orient.get(x) !== 'up' && orient.get(x) !== 'side');
    const feeders = [
      ...outs
        .get(id)!
        .map((e) => e.to)
        .filter((x) => mine(x, r + 1) && orient.get(x) !== 'up' && (panel && !asm(id) ? !asm(x) && ins.get(x)!.length === 1 : asm(x) === asm(id) && parent.kind !== 'root')),
      ...ins
        .get(id)!
        .map((e) => e.from)
        .filter((x) => orient.get(x) === 'up' && mine(x, r + 1) && asm(x) === asm(id) && parent.kind !== 'root'),
    ];
    const members = [...new Set([...mains, ...feeders])].sort((a, b) => K(a) - K(b));
    members.forEach((m) => taken.add(m));
    const hh = HALF[sym.get(id)!][1];
    const barLeaf = leaf('bar', r, s, [0, 0, hh, hh], at(id));
    const bar: Bar = { id, leaf: barLeaf, section: s, noteW: labelW + 4, noteLines: lines.length, noteLeaf: null, panel };
    s.bar = bar;
    if (panel) barLeaf.up = barLeaf.dn = Math.max(hh, 5 * Math.ceil((lines.length * TEXT.line) / 10));
    else if (mains.length) bar.noteLeaf = leaf('note', r - 1, s, [0, 5 * Math.ceil((labelW + 4) / 5), 0, 0], { key: -1, comp: s.comp, side: s.side });
    else barLeaf.up = 5 + lines.length * TEXT.line;
    parts.set(id, { id, sym: sym.get(id)!, leaf: barLeaf, orient: 'down', tops: [], bots: [], lines, labelW, bar });
    for (const m of members) makePart(m, s);
    return s;
  };

  // buses joined by flat ties, in line
  const links = new Map<string, Tie[]>();
  for (const t of flat) for (const x of [t.a, t.b]) (links.get(x) ?? links.set(x, []).get(x)!).push(t);
  for (const id of bars) {
    if (parts.has(id)) continue;
    const mineTies = links.get(id) ?? [];
    if (mineTies.length !== 1) continue;
    const parent = homeOf(id);
    const c = block('chain', id, parent, K(id));
    c.comp = compOf.get(id)!;
    parent.kids.push(c);
    let cur = id;
    let from: Tie | null = null;
    for (;;) {
      chainOf.set(cur, c);
      makeSection(cur, c);
      const t: Tie | undefined = links.get(cur)!.find((x) => x !== from);
      if (!t) break;
      const devices = t.a === cur ? t.devices : [...t.devices].reverse();
      for (const d of devices) {
        const lines = labelLines(model, info(d).node);
        const labelW = Math.ceil(linesWidth(lines));
        const half = 5 * Math.ceil(Math.max(halfOf(model, d)[1] + 5, labelW / 2 + 4) / 5);
        const lf = leaf('tie', rank.get(d)!, c, [half, half, 14 + lines.length * TEXT.line, 10], at(d));
        parts.set(d, { id: d, sym: sym.get(d)!, leaf: lf, orient: 'down', tops: [], bots: [], lines, labelW });
      }
      from = t;
      cur = t.a === cur ? t.b : t.a;
    }
  }
  for (const id of bars) if (!parts.has(id)) makeSection(id, homeOf(id));
  for (const id of vis) if (!parts.has(id)) makePart(id, homeOf(id));

  const span = (b: Block) => {
    for (const k of b.kids) {
      if (k.t === 'block') span(k);
      b.r0 = Math.min(b.r0, k.t === 'leaf' ? k.row : k.r0);
      b.r1 = Math.max(b.r1, k.t === 'leaf' ? k.row : k.r1);
    }
    if (b.kind !== 'root' && b.kids.length) {
      b.comp = b.kids[0]!.comp;
      b.side = b.kids.reduce((a, k) => a + k.side, 0) / b.kids.length;
    }
  };
  span(root);

  // ---------------------------------------------------------------- ports, lanes and pieces
  const pieces: Piece[] = [];
  const route = new Map<string, Piece[]>();
  const port = (p: Part, s: Side, key: string, edge: string): Port => {
    const list = s === 'top' ? p.tops : p.bots;
    let q = list.find((x) => x.key === key);
    if (!q) list.push((q = { key, edges: [], dx: 0 }));
    q.edges.push(edge);
    return q;
  };
  const endOf = (e: OneLineEdge, id: string, isFrom: boolean, other: string): End => {
    const p = parts.get(id)!;
    if (p.bar) {
      const d = rank.get(other)! - rank.get(id)!;
      return { leaf: p.leaf, side: d < 0 ? 'top' : 'bot', part: p };
    }
    const key = isFrom ? 'out' : terminal.get(e.id)!;
    const source = type(id) === 'utility' || type(id) === 'generator' || type(id) === 'battery';
    const s: Side = p.orient === 'side' ? 'top' : source ? 'bot' : isFrom === (p.orient === 'down') ? 'bot' : 'top';
    return { leaf: p.leaf, side: s, part: p, port: port(p, s, source ? 'out' : key, e.id) };
  };
  for (const e of edges) {
    if (strings.size && hidden.has(e.from)) continue;
    if (flat.some((t) => t.edges.includes(e.id))) continue;
    const a = endOf(e, e.from, true, e.to);
    const b = endOf(e, e.to, false, e.from);
    const ca = a.side === 'bot' ? a.leaf.row : a.leaf.row - 1;
    const cb = b.side === 'bot' ? b.leaf.row : b.leaf.row - 1;
    const list: Piece[] = [];
    let prev = a;
    const down = ca <= cb;
    const home = (row: number): Block => {
      for (const id of [e.from, e.to]) {
        const g = asm(id) ? groups.get(asm(id)!) : undefined;
        if (g && row >= g.r0 && row <= g.r1) return g;
      }
      return root;
    };
    const n = Math.abs(cb - ca);
    for (let i = 0; i < n; i++) {
      const row = down ? ca + 1 + i : ca - i;
      const f = (i + 1) / (n + 1);
      const lane = leaf('lane', row, home(row), [0, 0, 0, 0], { key: K(e.from) + K(e.to) / 1e5, comp: a.leaf.comp, side: a.leaf.side * (1 - f) + b.leaf.side * f });
      list.push({ edge: e.id, ch: down ? row - 1 : row, a: prev, b: { leaf: lane, side: down ? 'top' : 'bot' } });
      prev = { leaf: lane, side: down ? 'bot' : 'top' };
    }
    list.push({ edge: e.id, ch: cb, a: prev, b });
    pieces.push(...list);
    route.set(e.id, list);
  }
  // ---------------------------------------------------------------- room for the cables beside their wires
  const room = new Array<number>(Math.max(...leaves.map((l) => l.row)) + 2).fill(0);
  for (const [edge, list] of route) {
    const need = cableRoom(model, edge);
    if (!need) continue;
    const last = list[list.length - 1]!;
    room[last.ch + 1] = Math.max(room[last.ch + 1]!, need.h);
    const { part, leaf: l } = last.b;
    if (part?.bar) {
      if (part.bar.panel) part.bar.noteW = Math.max(part.bar.noteW, need.w);
      continue;
    }
    // the wire of the first input has its text on the left, that of the last one on the right
    const ports = part?.tops ?? [];
    const i = ports.indexOf(last.b.port!);
    const out = 5 * Math.ceil((need.w + (ports.length > 1 ? 20 : 0)) / 5);
    const either = part?.sym === 'ups' && ports.length > 1;
    if (i === ports.length - 1 || either) l.r = Math.max(l.r, out);
    if ((i === 0 && ports.length > 1) || either) l.l = Math.max(l.l, out);
  }
  const twins: Plan['twins'] = [];
  for (let k = 1; k < sideNames.length; k++) {
    const pairs = matchSides(model, vis, side, k);
    const items = pairs && matchItems(pairs, leaves, pieces, model);
    if (items) twins.push(items);
  }
  return {
    model,
    root,
    leaves,
    parts,
    pieces,
    route,
    groups,
    ties: flat.map((t) => ({ devices: t.devices, edges: t.edges, a: t.a, b: t.b })),
    first: boards,
    room,
    rows: Math.max(...leaves.map((l) => l.row)) + 1,
    twins,
    rule: null,
  };
}
