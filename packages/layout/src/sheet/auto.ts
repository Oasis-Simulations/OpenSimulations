/** One-line to drawing, when the document has no positions of its own. */
import type { Model, SheetGroup, SheetLayout, SheetNode, SheetWire, V2 } from '@openline3d/core';
import { routeChannel, type Net } from './channel';
import { orderPlan } from './order';
import { makePlan, type Block, type End, type Item, type Leaf, type Part, type Piece, type Plan } from './plan';
import { assignPorts, solveX, type Placed } from './solve';
import { groupTitle, HALF, halfOf, labelLines } from './symbols';
import { centred, linesWidth, TEXT, textWidth } from './text';

const MARGIN = 20;
const TRACK = 10;
const GROUP_Y = 10;

export function autoLayout(model: Model): SheetLayout {
  const p = makePlan(model);
  orderPlan(p);
  addTitles(p);
  const placed = placeX(p);
  return draw(p, placed);
}

/** Room for the enclosure text: on top of the bus label in the first row, or an item of its own. */
function addTitles(p: Plan): void {
  for (const [id, g] of p.groups) {
    const w = 5 * Math.ceil((textWidth(groupTitle(p.model, id), TEXT.header) + 6) / 5);
    const first = (b: Block): Item | undefined => {
      const k = b.kids.find((c) => (c.t === 'leaf' ? c.row === g.r0 : c.r0 <= g.r0 && c.r1 >= g.r0));
      return k?.t === 'block' ? first(k) : k;
    };
    const f = first(g);
    if (f?.t === 'leaf' && f.kind === 'note') {
      f.r = Math.max(f.r, w);
      f.up = 14;
    } else if (f?.t === 'leaf' && f.kind === 'bar' && !p.parts.get(f.node!)!.bar!.panel) {
      const bar = p.parts.get(f.node!)!.bar!;
      bar.noteW = Math.max(bar.noteW, w);
      f.up += 12;
    } else {
      const leaf: Leaf = { t: 'leaf', kind: 'note', row: g.r0, l: 0, r: w, up: 0, dn: 0, comp: g.comp, side: g.side, key: -2, seq: 0, x: g.x, parent: g };
      g.kids.unshift(leaf);
      p.leaves.push(leaf);
    }
  }
}

function placeX(p: Plan): Placed {
  // the first pass shows how far apart the feeders of each bus want to be
  sideStrings(p);
  const spans = new Map<string, number>();
  const pitch = new Map<string, number>();
  assignPorts(p, spans);
  const free = solveX(p, pitch);
  const sections: Block[] = [];
  const collect = (b: Block) => {
    if (b.kind === 'section') sections.push(b);
    for (const k of b.kids) if (k.t === 'block') collect(k);
  };
  collect(p.root);
  for (const s of sections) {
    const f = s.kids.filter((k): k is Leaf => k.t === 'leaf' && k.kind === 'node' && k.row === s.r1 && k.row > s.bar!.leaf.row);
    if (f.length < 2) continue;
    const gaps = f.slice(1).map((l, i) => free.x.get(l)! - free.x.get(f[i]!)!);
    const need = Math.max(...f.slice(1).map((l, i) => f[i]!.r + 10 + l.l));
    const wide = Math.max(...gaps);
    // even spacing, unless one branch is so wide that the whole bus would have to follow it
    const p0 = 10 * Math.ceil(need / 10);
    if (wide * (f.length - 1) <= gaps.reduce((a, b) => a + b, 0) * 1.35 + 40) pitch.set(s.id, Math.max(p0, 10 * Math.ceil(wide / 10)));
  }
  // both inputs of a UPS drop straight from their breakers
  for (const part of p.parts.values()) {
    if (part.sym !== 'ups' || part.tops.length < 2) continue;
    const from = part.tops.map((t) => p.pieces.find((q) => q.b.port === t)?.a.leaf);
    const parent = from[0]?.parent;
    const step = parent && from[1]?.parent === parent ? pitch.get(parent.id) : undefined;
    if (step && step <= 160) {
      spans.set(part.id, step * (part.tops.length - 1));
      const grow = (step * (part.tops.length - 1)) / 2 + 20 - HALF.ups[0];
      if (grow > 0) {
        part.leaf.l += grow;
        part.leaf.r += grow;
      }
    }
  }
  assignPorts(p, spans);
  return solveX(p, pitch, free);
}

/** A battery string goes on the side of its UPS that has fewer wires to cross. */
function sideStrings(p: Plan): void {
  // the first side decides, the others follow its rule
  const lead = new Map<Item, Item>();
  for (const m of p.twins) for (const [a, b] of m) if (a.side === 0 && b.side !== 0) lead.set(b, a);
  const parts = [...p.parts.values()].sort((a, b) => Number(lead.has(a.leaf)) - Number(lead.has(b.leaf)));
  const right = new Map<Item, boolean>();
  for (const part of parts) {
    if (!part.string) continue;
    const width = 5 + part.string.cells.reduce((a, b) => a + b, 0);
    const sibs = part.leaf.parent.kids.filter((k) => (k.t === 'leaf' ? k.row === part.leaf.row : k.r0 <= part.leaf.row && k.r1 >= part.leaf.row));
    const i = sibs.indexOf(part.leaf);
    const lane = (k: Item | undefined) => (k?.t === 'leaf' && k.kind === 'lane' && Math.abs(k.side - part.leaf.side) < 0.5 ? 1 : 0);
    const r = lane(sibs[i + 1]);
    const l = lane(sibs[i - 1]);
    const first = right.get(lead.get(part.leaf)!);
    const toRight = first === undefined ? l > r || (l === r && i >= sibs.length / 2 && i > 0) : p.rule === 'mirror' ? !first : first;
    right.set(part.leaf, toRight);
    if (toRight) {
      part.string.dir = 'right';
      // the label goes under the string, so nothing sticks out on the side of the wires
      part.leaf.l -= width;
      part.leaf.r = Math.max(part.leaf.r, part.leaf.l + width);
      part.leaf.dn = Math.max(part.leaf.dn, 5 * Math.ceil((14 + part.lines.length * TEXT.line) / 5));
    }
  }
}

function draw(p: Plan, placed: Placed): SheetLayout {
  const { model, parts } = p;
  // ------------------------------------------------------------ rows
  const up = new Array<number>(p.rows).fill(0);
  const dn = new Array<number>(p.rows).fill(0);
  for (const l of p.leaves) {
    if (l.kind === 'note') continue;
    up[l.row] = Math.max(up[l.row]!, l.up);
    dn[l.row] = Math.max(dn[l.row]!, l.dn);
  }
  for (const part of parts.values()) {
    const note = part.bar?.noteLeaf;
    if (note) up[note.row] = Math.max(up[note.row]!, part.lines.length * TEXT.line + note.up + 2 - dn[note.row]!);
  }
  for (let r = 0; r < p.rows; r++) {
    up[r] = 5 * Math.ceil(up[r]! / 5);
    dn[r] = 5 * Math.ceil(dn[r]! / 5);
  }

  // ------------------------------------------------------------ channels
  const start = new Array<boolean>(p.rows + 1).fill(false);
  const stop = new Array<boolean>(p.rows + 1).fill(false);
  for (const g of p.groups.values()) {
    start[g.r0] = true;
    stop[g.r1] = true;
  }
  const hop = new Map<Piece, V2[]>();
  const channels: Piece[][] = Array.from({ length: p.rows + 1 }, () => []);
  for (const q of p.pieces) channels[q.ch + 1]!.push(q);
  const rowY: number[] = [];
  let y = MARGIN;
  for (let c = 0; c <= p.rows; c++) {
    const list = channels[c]!;
    const { nets, of } = netsOf(list, placed);
    const routed = routeChannel(nets, TRACK);
    const padTop = c > 0 && stop[c - 1] ? GROUP_Y : 0;
    const padBot = start[c] ? GROUP_Y : 0;
    const quiet = c === 0 || c === p.rows ? 0 : 10;
    const lead = c === 0 ? 0 : 10;
    // the text of a cable stands below the bends, where its wire runs straight to the load
    const height = padTop + padBot + (routed.tracks ? lead + (routed.tracks - 1) * TRACK + 10 : quiet) + p.room[c]!;
    const y0 = y;
    const trackY = (t: number) => y0 + padTop + lead + t * TRACK;
    list.forEach((q) => {
      const [xa, xb] = placed.ends.get(q)!;
      const r = routed.at[of.get(q)!];
      const pts: V2[] = [];
      // only the bends: the ends are added with the symbols
      if (r) {
        if (r.t2 !== undefined && r.x !== undefined && q.a.side !== q.b.side) {
          const [ta, tb] = q.a.side === 'bot' ? [r.t, r.t2] : [r.t2, r.t];
          pts.push([xa, trackY(ta)], [r.x, trackY(ta)], [r.x, trackY(tb)], [xb, trackY(tb)]);
        } else {
          const t = r.t2 !== undefined && q.a.side === 'top' ? r.t2 : r.t;
          pts.push([xa, trackY(t)], [xb, trackY(t)]);
        }
      } else pts.push([xa, y0], [xb, y0]);
      hop.set(q, pts);
    });
    y += height;
    if (c < p.rows) {
      rowY.push(y + up[c]!);
      y += up[c]! + dn[c]!;
    }
  }
  const h = y + MARGIN;

  // ------------------------------------------------------------ symbols and labels
  const nodes: SheetLayout['nodes'] = {};
  const X = (l: Leaf) => placed.x.get(l)! + MARGIN;
  const put = (n: SheetNode) => (nodes[n.id] = n);
  for (const part of parts.values()) {
    const { leaf, sym, lines, id, bar } = part;
    const cy = rowY[leaf.row]!;
    if (bar) {
      const [a, b] = placed.bars.get(id)!;
      const hh = HALF[sym][1];
      const [x0, x1] = [a + MARGIN, b + MARGIN];
      const label: SheetNode['label'] = bar.panel
        ? { x: x1 + 6, y: centred(cy, lines.length), anchor: 'start', lines }
        : { x: x0 + 2, y: (bar.noteLeaf ? rowY[bar.noteLeaf.row]! + dn[bar.noteLeaf.row]! : cy - 5) - lines.length * TEXT.line + 9, anchor: 'start', lines };
      put({ id, symbol: sym, x: (x0 + x1) / 2, y: cy, dir: 'down', box: [x0, cy - hh, x1 - x0, 2 * hh], bar: { half: (x1 - x0) / 2, dir: 'h' }, taps: {}, label });
      continue;
    }
    const x = X(leaf);
    if (leaf.kind === 'tie') {
      const [hw, hh] = halfOf(model, id);
      put({
        id,
        symbol: sym,
        x,
        y: cy,
        dir: 'right',
        box: [x - hh, cy - hw, 2 * hh, 2 * hw],
        taps: {},
        label: { x, y: cy - 17 - (lines.length - 1) * TEXT.line, anchor: 'middle', lines },
      });
      continue;
    }
    let [hw, hh] = halfOf(model, id) as [number, number];
    if (part.orient === 'side') [hw, hh] = [hh, hw];
    if (sym === 'load' && part.tops.length > 1) [hw, hh] = [10 * part.tops.length + 5, 15];
    if (sym === 'ups' && part.tops.length > 1) hw = Math.max(hw, part.tops[part.tops.length - 1]!.dx + 20);
    const below = ((sym === 'load' || sym === 'motor') && !part.bots.length) || part.orient === 'side';
    put({
      id,
      symbol: sym,
      x,
      y: cy,
      dir: part.orient === 'side' ? 'right' : part.orient,
      box: [x - hw, cy - hh, 2 * hw, 2 * hh],
      taps: {},
      label: below
        ? { x, y: cy + hh + 13, anchor: 'middle', lines }
        : { x: x + hw + 6, y: part.string?.dir === 'right' ? cy + 24 : centred(cy, lines.length), anchor: 'start', lines },
    });
  }

  // ------------------------------------------------------------ wires
  const wires = new Map<string, V2[]>();
  const land = (me: End, x: number): V2 => {
    const n = nodes[me.part!.id]!;
    const v: V2 = [x, me.side === 'top' ? n.box[1] : n.box[1] + n.box[3]];
    return v;
  };
  for (const [edge, list] of p.route) {
    const first = list[0]!;
    const last = list[list.length - 1]!;
    const [xa] = placed.ends.get(first)!;
    const [, xb] = placed.ends.get(last)!;
    const e = model.edges.get(edge)!;
    const pts: V2[] = [];
    for (const q of list) for (const [x, yy] of hop.get(q)!) pts.push([x + MARGIN, yy]);
    const end = (me: End, x: number, head: boolean, id: string) => {
      const n = nodes[id]!;
      let tap = land(me, x + MARGIN);
      if (me.part!.orient === 'side') {
        // down to the level of the device, then in from the side
        const s = x + MARGIN < n.x ? -1 : 1;
        const corner: V2 = [x + MARGIN, n.y];
        tap = [n.x + (s * n.box[2]) / 2, n.y];
        if (head) pts.unshift(corner);
        else pts.push(corner);
      }
      if (head) pts.unshift(tap);
      else pts.push(tap);
      n.taps[edge] = tap;
    };
    end(first.a, xa, true, e.from);
    end(last.b, xb, false, e.to);
    wires.set(edge, tidy(pts));
  }
  for (const t of p.ties) {
    const line = [t.a, ...t.devices, t.b];
    const right = nodes[t.a]!.x < nodes[t.b]!.x;
    for (const d of t.devices) nodes[d]!.dir = right ? 'right' : 'left';
    t.edges.forEach((edge, i) => {
      const a = nodes[line[i]!]!;
      const b = nodes[line[i + 1]!]!;
      const s = right ? 1 : -1;
      const pa: V2 = [a.x + (s * a.box[2]) / 2, a.y];
      const pb: V2 = [b.x - (s * b.box[2]) / 2, b.y];
      a.taps[edge] = pa;
      b.taps[edge] = pb;
      wires.set(edge, [pa, pb]);
    });
  }
  for (const part of parts.values()) if (part.string) drawString(model, part, nodes, wires);

  // ------------------------------------------------------------ enclosures
  const groups: SheetGroup[] = [...p.groups.entries()].map(([id, g]) => {
    const [a, b] = placed.groups.get(id)!;
    const y0 = rowY[g.r0]! - up[g.r0]! - GROUP_Y;
    const y1 = rowY[g.r1]! + dn[g.r1]! + GROUP_Y;
    const info = model.assemblies.get(id)!;
    return { id, kind: info.kind, tag: info.tag, rect: [a + MARGIN, y0, b - a, y1 - y0] };
  });
  return finish(model, placed.width + 2 * MARGIN, h, nodes, wires, groups);
}

/** Battery and its breaker, in line with the middle of the UPS. */
function drawString(model: Model, part: Part, nodes: SheetLayout['nodes'], wires: Map<string, V2[]>): void {
  const ups = nodes[part.id]!;
  const { ids, edges, cells, dir } = part.string!;
  const s = dir === 'left' ? -1 : 1;
  let edgeX = ups.x + (s * ups.box[2]) / 2;
  let tap: V2 = [edgeX, ups.y];
  ups.taps[edges[0]!] = tap;
  edgeX += s * 5;
  ids.forEach((id, i) => {
    const n = model.nodes.get(id)!.node;
    const sym = n.type === 'battery' ? 'battery' : n.type === 'switch' ? 'switch' : n.type === 'fuse' ? 'fuse' : 'breaker';
    const [across, along] = halfOf(model, id);
    const cell = cells[i]!;
    const x = edgeX + (s * cell) / 2;
    const lines = labelLines(model, n);
    const near: V2 = [x - s * along, ups.y];
    nodes[id] = {
      id,
      symbol: sym,
      x,
      y: ups.y,
      // power runs from the battery to the UPS
      dir: dir === 'left' ? 'right' : 'left',
      box: [x - along, ups.y - across, 2 * along, 2 * across],
      taps: { [edges[i]!]: near },
      label: { x, y: ups.y - 18 - (lines.length - 1) * TEXT.line, anchor: 'middle', lines },
    };
    wires.set(edges[i]!, [near, tap]);
    if (i + 1 < ids.length) {
      tap = [x + s * along, ups.y];
      nodes[id]!.taps[edges[i + 1]!] = tap;
    }
    edgeX += s * cell;
  });
}

function netsOf(list: readonly Piece[], placed: Placed): { nets: Net[]; of: Map<Piece, number> } {
  // wires that share a terminal are one net and may share a run
  const owner = new Map<object, number>();
  const up: number[] = [];
  const find = (i: number): number => (up[i] === i ? i : (up[i] = find(up[i]!)));
  const id = new Map<Piece, number>();
  for (const q of list) {
    const me = up.push(up.length) - 1;
    id.set(q, me);
    for (const e of [q.a, q.b]) {
      if (!e.port) continue;
      const o = owner.get(e.port);
      if (o === undefined) owner.set(e.port, me);
      else up[find(me)] = find(o);
    }
  }
  const index = new Map<number, number>();
  const nets: Net[] = [];
  const of = new Map<Piece, number>();
  for (const q of list) {
    const r = find(id.get(q)!);
    let k = index.get(r);
    if (k === undefined) {
      index.set(r, (k = nets.length));
      nets.push({ top: [], bot: [] });
    }
    of.set(q, k);
    const [xa, xb] = placed.ends.get(q)!;
    for (const [e, x] of [
      [q.a, xa],
      [q.b, xb],
    ] as const) {
      const pins = e.side === 'bot' ? nets[k]!.top : nets[k]!.bot;
      if (!pins.includes(x)) pins.push(x);
    }
  }
  return { nets, of };
}

/** Drop repeated points and points on a straight line. */
export function tidy(pts: readonly V2[]): V2[] {
  const out: V2[] = [];
  for (const q of pts) {
    const a = out[out.length - 1];
    if (a && a[0] === q[0] && a[1] === q[1]) continue;
    const b = out[out.length - 2];
    if (a && b && ((a[0] === b[0] && a[0] === q[0]) || (a[1] === b[1] && a[1] === q[1]))) out[out.length - 1] = q;
    else out.push(q);
  }
  return out;
}

/** Keys in document order, whole numbers, and nothing left of the sheet. */
export function finish(
  model: Model,
  w: number,
  h: number,
  nodes: SheetLayout['nodes'],
  wires: Map<string, V2[]>,
  groups: SheetGroup[],
  source: SheetLayout['source'] = 'auto',
): SheetLayout {
  // a name can be wider than the symbols under it
  let over = 0;
  for (const n of Object.values(nodes)) if (n.label.anchor === 'start') over = Math.max(over, n.label.x + linesWidth(n.label.lines) + MARGIN / 2 - w);
  const ids = [...model.nodes.keys()].sort();
  const list: SheetWire[] = [...model.edges.keys()].sort().map((edge) => ({ edge, pts: wires.get(edge)! }));
  return {
    w: Math.ceil(w + over),
    h: Math.ceil(h),
    nodes: Object.fromEntries(ids.map((id) => [id, nodes[id]!])),
    wires: list,
    groups: [...groups].sort((a, b) => (a.id < b.id ? -1 : 1)),
    source,
  };
}
