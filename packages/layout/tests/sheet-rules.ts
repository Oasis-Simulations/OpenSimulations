/** What must hold for every sheet, and one-lines to try it on. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildModel, parseOneLine, SCHEMA_ID, SWITCHING, type Model, type OneLine, type OneLineInput, type SheetLayout } from '@openline3d/core';
import {
  cableNotes,
  DOUBT_R,
  doubtSpots,
  farBox,
  farLabels,
  farTags,
  groupTitle,
  HALF,
  inkOf,
  labelBox,
  layoutSheet,
  LINEUP,
  ownTag,
  paperOf,
  SHEET_TEXT,
  textWidth,
  titleSpot,
  withPositions,
  type FarTag,
  type PaperOptions,
} from '../src/sheet';

type Box = readonly [number, number, number, number];
type In = OneLineInput;
type Node = In['nodes'][number];
type Edge = In['edges'][number];

const EPS = 0.01;
const hit = (a: Box, b: Box) => a[0] < b[0] + b[2] - EPS && b[0] < a[0] + a[2] - EPS && a[1] < b[1] + b[3] - EPS && b[1] < a[1] + a[3] - EPS;
const holds = (a: Box, b: Box) => a[0] <= b[0] + EPS && a[1] <= b[1] + EPS && a[0] + a[2] >= b[0] + b[2] - EPS && a[1] + a[3] >= b[1] + b[3] - EPS;

const grown = ([x, y, w, h]: Box, by: number): Box => [x - by, y - by, w + 2 * by, h + 2 * by];

/** Every broken rule, in words. An empty list is a good sheet. */
export function faults(model: Model, s: SheetLayout, opt: { wiresClearOfLabels?: boolean; /** free space around letters, in sheet units */ air?: number } = {}): string[] {
  const out: string[] = [];
  const air = opt.air ?? 0;
  const nodes = Object.values(s.nodes);
  const symbols: [string, Box][] = nodes.map((n) => [n.id, n.box]);
  const labels: [string, Box][] = nodes.map((n) => [`label of ${n.id}`, labelBox(n.label)]);
  const titles: [string, Box][] = s.groups.map((g) => {
    const text = groupTitle(model, g.id);
    const at = titleSpot(s, g, text);
    return [`title of ${g.id}`, [at.x, at.y - 8.5, textWidth(text, SHEET_TEXT.header), 10]];
  });
  if (nodes.length !== model.nodes.size) out.push(`${nodes.length} symbols for ${model.nodes.size} nodes`);
  const all = [...symbols, ...labels, ...titles];
  for (let i = 0; i < all.length; i++) {
    const [a, x] = all[i]!;
    if (!x.every(Number.isFinite)) out.push(`${a} has no place`);
    if (x[0] < 0 || x[1] < 0 || x[0] + x[2] > s.w || x[1] + x[3] > s.h) out.push(`${a} is off the sheet`);
    for (let j = i + 1; j < all.length; j++) if (hit(i < symbols.length ? x : grown(x, air), all[j]![1])) out.push(`${a} overlaps ${all[j]![0]}`);
  }

  const segs: { edge: string; a: readonly [number, number]; b: readonly [number, number] }[] = [];
  if (s.wires.length !== model.edges.size) out.push(`${s.wires.length} wires for ${model.edges.size} connections`);
  for (const w of s.wires) {
    const e = model.edges.get(w.edge)!;
    if (!w.pts || w.pts.length < 2) {
      out.push(`${w.edge} has no wire`);
      continue;
    }
    const ends = [
      [e.from, w.pts[0]!],
      [e.to, w.pts[w.pts.length - 1]!],
    ] as const;
    for (const [id, p] of ends) {
      const n = s.nodes[id]!;
      const t = n.taps[w.edge];
      if (!t || t[0] !== p[0] || t[1] !== p[1]) out.push(`${w.edge} does not end on a tap of ${id}`);
      else if (!holds([n.box[0] - EPS, n.box[1] - EPS, n.box[2] + 2 * EPS, n.box[3] + 2 * EPS], [t[0], t[1], 0, 0])) out.push(`a tap of ${id} is off its symbol`);
    }
    for (let i = 1; i < w.pts.length; i++) {
      const a = w.pts[i - 1]!;
      const b = w.pts[i]!;
      if (a[0] !== b[0] && a[1] !== b[1]) out.push(`${w.edge} is not square`);
      segs.push({ edge: w.edge, a, b });
    }
  }
  const box = (a: readonly [number, number], b: readonly [number, number]): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])];
  const cuts = (q: Box, b: Box) => hit([q[0] - 0.02, q[1] - 0.02, q[2] + 0.04, q[3] + 0.04], [b[0] + 0.1, b[1] + 0.1, b[2] - 0.2, b[3] - 0.2]);
  for (const g of segs) {
    const q = box(g.a, g.b);
    for (const [id, b] of symbols) if (cuts(q, b)) out.push(`${g.edge} runs through ${id}`);
    if (opt.wiresClearOfLabels !== false) for (const [id, b] of [...labels, ...titles]) if (cuts(q, grown(b, air))) out.push(`${g.edge} runs through the ${id}`);
  }
  // wires on top of each other, unless they are tied to one terminal and so are one conductor
  const tie = new Map<string, string>();
  const find = (x: string): string => (tie.get(x) === undefined || tie.get(x) === x ? x : find(tie.get(x)!));
  for (const n of nodes) {
    const at = new Map<string, string>();
    for (const [e, t] of Object.entries(n.taps)) {
      const k = t.join();
      if (at.has(k)) tie.set(find(e), find(at.get(k)!));
      else at.set(k, e);
    }
  }
  for (let i = 0; i < segs.length; i++)
    for (let j = i + 1; j < segs.length; j++) {
      const [p, q] = [segs[i]!, segs[j]!];
      if (p.edge === q.edge || find(p.edge) === find(q.edge)) continue;
      const [a, b] = [box(p.a, p.b), box(q.a, q.b)];
      const along = (k: 0 | 1) => a[k + 2]! === 0 && b[k + 2]! === 0 && a[k]! === b[k]!;
      for (const k of [0, 1] as const) {
        const o = (1 - k) as 0 | 1;
        if (along(k) && Math.min(a[o]! + a[o + 2]!, b[o]! + b[o + 2]!) - Math.max(a[o]!, b[o]!) >= 0 && (a[o + 2]! > 0 || b[o + 2]! > 0)) out.push(`${p.edge} lies on ${q.edge}`);
      }
    }

  for (const g of s.groups) {
    for (const h of s.groups) if (g.id < h.id && hit(g.rect, h.rect)) out.push(`enclosure ${g.id} overlaps ${h.id}`);
    for (const n of nodes) {
      const mine = model.nodes.get(n.id)!.assembly === g.id;
      if (mine && !(holds(g.rect, n.box) && holds(g.rect, labelBox(n.label)))) out.push(`${n.id} sticks out of ${g.id}`);
      if (!mine && (hit(g.rect, n.box) || hit(g.rect, labelBox(n.label)))) out.push(`${n.id} is drawn inside ${g.id}`);
    }
  }
  return [...new Set(out)];
}

/** Tags for a sheet that is seen from far: they may not touch each other, a wire, a symbol or an outline. */
export function farFaults(model: Model, s: SheetLayout): string[] {
  const out: string[] = [];
  const tags = farTags(model, s);
  const things: [string, Box][] = Object.values(s.nodes).map((n) => [n.id, inkOf(n)]);
  for (const w of s.wires)
    for (let i = 1; i < w.pts.length; i++) {
      const [a, b] = [w.pts[i - 1]!, w.pts[i]!];
      things.push([w.edge, [Math.min(a[0], b[0]) - 0.5, Math.min(a[1], b[1]) - 0.5, Math.abs(a[0] - b[0]) + 1, Math.abs(a[1] - b[1]) + 1]]);
    }
  for (const id of model.nodes.keys()) if (!tags.some((t) => t.id === id)) out.push(`${id} has no tag`);
  for (const g of s.groups) if (!!ownTag(model, g.id) !== tags.some((t) => t.id === g.id)) out.push(`the tag of ${g.id} is wrong`);
  for (const t of tags) {
    const n = model.nodes.get(t.id);
    // a tag is a name: whole, and on one line
    if (t.text !== (n ? n.tag : model.assemblies.get(t.id)!.tag)) out.push(`${t.id} reads ${t.text}`);
    if (t.open !== (!!n && SWITCHING.has(n.node.type) && n.node.normal === 'open')) out.push(`${t.id} ${t.open ? 'says' : 'does not say'} N.O.`);
    const b = farBox(t);
    for (const [id, o] of things) if (hit(b, o)) out.push(`the far tag of ${t.id} touches ${id}`);
    for (const o of tags) if (o !== t && hit(b, farBox(o))) out.push(`the far tag of ${t.id} touches that of ${o.id}`);
  }
  return out;
}

/** The view between far and near: enlarged labels, and far tags for the others, clear of everything. */
export function bigFaults(model: Model, s: SheetLayout): string[] {
  const out: string[] = [];
  const tags = farTags(model, s);
  const { levels, scale } = farLabels(s, tags);
  for (const l of levels) out.push(...levelFaults(s, tags, l.from, new Map([...scale].filter(([id]) => l.ids.has(id)))));
  return out;
}
function levelFaults(s: SheetLayout, tags: readonly FarTag[], from: number, scale: ReadonlyMap<string, { by: number; at: readonly [number, number] }>): string[] {
  const out: string[] = [];
  const cap = 11 / from;
  const words: [string, Box][] = tags.filter((t) => !scale.has(t.id)).map((t) => [`far tag of ${t.id}`, farBox(t, Math.min(cap, t.size, s.nodes[t.id] ? cap : LINEUP))]);
  for (const [id, { by, at }] of scale) {
    const [x, y, w, h] = labelBox(s.nodes[id]!.label);
    words.push([`large label of ${id}`, [at[0] + (x - at[0]) * by, at[1] + (y - at[1]) * by, w * by, h * by]]);
    if (10 * by * from < 5.69) out.push(`the ratings of ${id} are too small to read`);
  }
  const things: [string, Box][] = Object.values(s.nodes).map((n) => [n.id, inkOf(n)]);
  for (const w of s.wires)
    for (let i = 1; i < w.pts.length; i++) {
      const [a, b] = [w.pts[i - 1]!, w.pts[i]!];
      things.push([w.edge, [Math.min(a[0], b[0]) - 0.5, Math.min(a[1], b[1]) - 0.5, Math.abs(a[0] - b[0]) + 1, Math.abs(a[1] - b[1]) + 1]]);
    }
  words.forEach(([a, x], i) => {
    for (const [b, y] of [...things, ...words.slice(i + 1)]) if (hit(x, y)) out.push(`the ${a} touches ${b}`);
  });
  return out;
}

/** Cables and marks of unchecked readings on the drawing: complete, and clear of everything. */
export function noteFaults(model: Model, s: SheetLayout): string[] {
  const out: string[] = [];
  const { notes, listed } = cableNotes(model, s);
  const seen = new Set([...notes.map((n) => n.edge), ...listed]);
  for (const e of model.edges.values()) if (!!(e.conductors || e.lengthM) !== seen.has(e.id)) out.push(`the cable of ${e.id} is ${seen.has(e.id) ? 'invented' : 'missing'}`);
  const spots = doubtSpots(model, s);
  if (spots.length !== model.unchecked.length) out.push(`${spots.length} marks for ${model.unchecked.length} readings`);
  const mine: [string, string, Box][] = [
    ...notes.map((n): [string, string, Box] => [n.edge, `the cable of ${n.edge}`, n.box]),
    ...spots.map((d): [string, string, Box] => [d.id, `the mark of ${d.id}`, [d.x - DOUBT_R, d.y - DOUBT_R, 2 * DOUBT_R, 2 * DOUBT_R]]),
  ];
  const things: [string, Box][] = Object.values(s.nodes).flatMap((n): [string, Box][] => [
    [n.id, inkOf(n)],
    [`label of ${n.id}`, labelBox(n.label)],
  ]);
  for (const g of s.groups) {
    const text = groupTitle(model, g.id);
    const at = titleSpot(s, g, text);
    things.push([`title of ${g.id}`, [at.x, at.y - 8.5, textWidth(text, SHEET_TEXT.header), 10]]);
  }
  for (const w of s.wires)
    for (let i = 1; i < w.pts.length; i++) {
      const [a, b] = [w.pts[i - 1]!, w.pts[i]!];
      things.push([w.edge, [Math.min(a[0], b[0]) - 0.5, Math.min(a[1], b[1]) - 0.5, Math.abs(a[0] - b[0]) + 1, Math.abs(a[1] - b[1]) + 1]]);
    }
  mine.forEach(([own, a, x], i) => {
    if (!holds([-10, -10, s.w + 20, s.h + 20], x)) out.push(`${a} is off the sheet`);
    for (const [b, y] of things) if (b !== own && hit(x, y)) out.push(`${a} touches ${b}`);
    for (const [, b, y] of mine.slice(i + 1)) if (hit(x, y)) out.push(`${a} touches ${b}`);
  });
  return out;
}

/** Legend, notes and title block: every word inside the border, clear of every line, symbol and other word. */
export function paperFaults(model: Model, s: SheetLayout, opt: PaperOptions): string[] {
  const p = paperOf(model, s, opt);
  const out: string[] = [];
  const words: [string, Box][] = [];
  const lines: Box[] = [];
  for (const i of p.ink) {
    // what stands on the drawing itself has rules of its own, in noteFaults
    if ((i.t === 'text' || i.t === 'rule') && i.on) continue;
    if (i.t === 'text') words.push([i.s, [i.x, i.y - i.size * 0.74, textWidth(i.s, i.size) / 1.08, i.size * 0.94]]);
    else if (i.t === 'tone') words.push([i.tone, [i.x, i.y - 4, 40, 8]]);
    else if (i.t === 'mark' && i.doubt) words.push(['doubt', [i.x - DOUBT_R, i.y - DOUBT_R, 2 * DOUBT_R, 2 * DOUBT_R]]);
    else if (i.t === 'mark') words.push(['mark', [i.x, i.y, 60, 13]]);
    else if (i.t === 'glyph') words.push([i.glyph, [i.x - HALF[i.glyph][0] * i.k, i.y - HALF[i.glyph][1] * i.k, 2 * HALF[i.glyph][0] * i.k, 2 * HALF[i.glyph][1] * i.k]]);
    else
      for (let k = 1; k < i.pts.length; k++)
        lines.push([
          Math.min(i.pts[k - 1]![0], i.pts[k]![0]),
          Math.min(i.pts[k - 1]![1], i.pts[k]![1]),
          Math.abs(i.pts[k]![0] - i.pts[k - 1]![0]),
          Math.abs(i.pts[k]![1] - i.pts[k - 1]![1]),
        ]);
  }
  if (!holds(p.inner, p.area)) out.push('the drawing is larger than the paper');
  if (hit(p.area, p.strip)) out.push('the strip covers the drawing');
  words.forEach(([a, x], i) => {
    if (!holds(p.strip, x)) out.push(`"${a}" runs over the border`);
    for (const l of lines) if (hit(grown(l, 0.6), x)) out.push(`"${a}" is struck through`);
    for (const [b, y] of words.slice(i + 1)) if (hit(x, y)) out.push(`"${a}" overlaps "${b}"`);
  });
  return out;
}

/** How often two wires cross that are not one conductor. */
export function crossings(s: SheetLayout): number {
  let c = 0;
  const segs = s.wires.flatMap((w) => w.pts.slice(1).map((b, i) => ({ e: w.edge, a: w.pts[i]!, b })));
  for (const p of segs)
    for (const q of segs) {
      if (p.a[1] !== p.b[1] || q.a[0] !== q.b[0] || p.e === q.e) continue;
      const within = (v: number, a: number, b: number) => v > Math.min(a, b) + EPS && v < Math.max(a, b) - EPS;
      if (within(q.a[0], p.a[0], p.b[0]) && within(p.a[1], q.a[1], q.b[1])) c++;
    }
  return c;
}

/**
 * One rule for a whole side: in every row the items of side B stand in the order of their
 * counterparts on side A, or in every row in the opposite one. Null when neither holds.
 */
export function sideRule(s: SheetLayout, other: (id: string) => string | null): 'twin' | 'mirror' | null {
  const pairs = Object.keys(s.nodes).flatMap((a) => {
    const b = other(a);
    return b ? [[s.nodes[a]!, s.nodes[b]!] as const] : [];
  });
  let [same, turned] = [true, true];
  for (const [a, b] of pairs)
    for (const [c, d] of pairs) {
      if (a.y !== c.y || a.x >= c.x) continue;
      if (b.x < d.x) turned = false;
      else same = false;
    }
  return same ? 'twin' : turned ? 'mirror' : null;
}

export const modelOf = (input: unknown): Model => {
  const r = parseOneLine(input);
  if (!r.ok) throw new Error(r.issues.map((i) => i.text).join('; '));
  return buildModel(r.doc);
};
export const sample = (id: string): OneLine => JSON.parse(readFileSync(fileURLToPath(new URL(`../../../samples/${id}.json`, import.meta.url)), 'utf8')) as OneLine;
export const SAMPLES = ['data-hall-2n', 'commercial-service', 'industrial-mv', 'server-room'] as const;

/** One-lines of the kinds that an engineer brings along: made up, no plant of anybody. */
export const DOCUMENTS = ['block-redundant', 'three-transfer-switches', 'small-panel', 'two-substations', 'chargers', 'fifty-hertz'] as const;
export const document = (id: string): OneLine => JSON.parse(readFileSync(fileURLToPath(new URL(`./documents/${id}.json`, import.meta.url)), 'utf8')) as OneLine;

const CABLES = ['4 sets 4#600 kcmil, 1#4/0 G', '3#12, 1#12 G, 3/4 in C', '2 sets 3-1/C 500 kcmil + 1/0 G'];
/** The same one-line with a cable on every connection outside the lineups, and every fourth reading in doubt. */
export function annotated(doc: In): In {
  const home = new Map(doc.nodes.map((n) => [n.id, n.in]));
  return {
    ...doc,
    nodes: doc.nodes.map((n, i) => (i % 4 ? n : { ...n, source: { confidence: 0.4 } })),
    edges: doc.edges.map((e, i) => ({
      ...e,
      ...(home.get(e.from) && home.get(e.from) === home.get(e.to) ? {} : { conductors: CABLES[i % 3]!, lengthM: [12, 38.5, 120][i % 3]! }),
      ...(i % 5 ? {} : { confidence: 0.5 }),
    })),
  };
}

/** Small builder: `n` adds a node, `run` connects ids in order. */
export class Draft {
  nodes: Node[] = [];
  edges: Edge[] = [];
  assemblies: NonNullable<In['assemblies']> = [];
  n(id: string, type: Node['type'], rest: Partial<Node> = {}): string {
    this.nodes.push({ id, type, ...rest });
    return id;
  }
  run(...ids: string[]): this {
    for (let i = 1; i < ids.length; i++) {
      const [to, port] = ids[i]!.split(':') as [string, Edge['port']?];
      const from = ids[i - 1]!.split(':')[0]!;
      this.edges.push({ id: `e${this.edges.length}`, from, to, ...(port ? { port } : {}) });
    }
    return this;
  }
  doc(id = 'draft'): In {
    return { schema: SCHEMA_ID, id, name: id, assemblies: this.assemblies, nodes: this.nodes, edges: this.edges };
  }
}

export function radial(loads: number, named = false): In {
  const s = new Draft();
  if (named) s.assemblies.push({ id: 'SWBD', kind: 'switchboard' });
  const home = named ? { in: 'SWBD' } : {};
  s.n('U', 'utility', { rating: { v: 480 } });
  s.n('M', 'breaker', { rating: { a: 2000 }, ...home });
  s.n('B', 'bus', { rating: { a: 2000, v: 480 }, ...home });
  s.run('U', 'M', 'B');
  for (let i = 1; i <= loads; i++) {
    s.n(`F${i}`, 'breaker', { rating: { a: 100, poles: 3 }, ...home });
    s.n(`L${i}`, 'load', { rating: { kw: 20 } });
    s.run('B', `F${i}`, `L${i}`);
  }
  return s.doc(`radial-${loads}`);
}

export function twoN(ups: number): In {
  const s = new Draft();
  for (const S of ['A', 'B']) {
    const side = { side: S };
    const t = (x: string) => `${x}-${S}`;
    s.n(t('U'), 'utility', { ...side, rating: { v: 13800 } });
    s.n(t('T'), 'transformer', { ...side, rating: { v: 13800, vSecondary: 480, kva: 2500 } });
    s.n(t('G'), 'generator', { ...side, rating: { v: 480, kw: 2000 } });
    s.n(t('GB'), 'breaker', { ...side });
    s.n(t('ATS'), 'ats', { ...side, rating: { a: 3000 } });
    s.assemblies.push({ id: t('IN'), kind: 'switchboard', side: S }, { id: t('OUT'), kind: 'switchboard', side: S });
    s.n(t('IB'), 'bus', { in: t('IN'), rating: { a: 3000, v: 480 } });
    s.n(t('OB'), 'bus', { in: t('OUT'), rating: { a: 3000, v: 480 } });
    s.run(t('U'), t('T'), `${t('ATS')}:normal`)
      .run(t('G'), t('GB'), `${t('ATS')}:emergency`)
      .run(t('ATS'), t('IB'));
    for (let i = 1; i <= ups; i++) {
      const k = (x: string) => `${x}${i}-${S}`;
      s.n(k('UI'), 'breaker', { in: t('IN'), rating: { a: 1200 } });
      s.n(k('UB'), 'breaker', { in: t('IN'), rating: { a: 1200 } });
      s.n(k('UPS'), 'ups', { rating: { kva: 750, v: 480 } });
      s.n(k('BAT'), 'battery');
      s.n(k('BB'), 'breaker', { rating: { a: 1600 } });
      s.n(k('UO'), 'breaker', { in: t('OUT'), rating: { a: 1200 } });
      s.run(t('IB'), k('UI'), `${k('UPS')}:input`)
        .run(t('IB'), k('UB'), `${k('UPS')}:bypass`)
        .run(k('BAT'), k('BB'), `${k('UPS')}:dc`)
        .run(k('UPS'), k('UO'), t('OB'));
      s.n(k('PB'), 'breaker', { in: t('OUT'), rating: { a: 400 } });
      s.n(k('PDU'), 'pdu', { rating: { kva: 300, v: 480, vSecondary: 415 } });
      s.run(t('OB'), k('PB'), k('PDU'));
    }
  }
  for (let i = 1; i <= ups; i++) {
    s.n(`RACK${i}`, 'load', { load: 'rack-row', rating: { kw: 200 } });
    s.run(`PDU${i}-A`, `RACK${i}:feedA`).run(`PDU${i}-B`, `RACK${i}:feedB`);
  }
  return s.doc(`2n-${ups}`);
}

/** Buses in a row with a tie between neighbours, and between the last and the first when `ring` is set. */
export function mainTieMain(buses: number, opt: { ring?: boolean; lineups?: boolean; twoBreakers?: boolean } = {}): In {
  const s = new Draft();
  const home = (i: number) => (opt.lineups ? `SG${i}` : 'SG');
  for (let i = 1; i <= buses; i++) {
    if (i === 1 || opt.lineups) s.assemblies.push({ id: home(i), kind: 'lv-switchgear' });
    s.n(`U${i}`, 'utility', { rating: { v: 480 } });
    s.n(`M${i}`, 'breaker', { in: home(i), role: 'main', rating: { a: 3000 } });
    s.n(`B${i}`, 'bus', { in: home(i), rating: { a: 3000, v: 480 } });
    s.run(`U${i}`, `M${i}`, `B${i}`);
    for (const k of [1, 2]) {
      s.n(`F${i}${k}`, 'breaker', { in: home(i), rating: { a: 800 } });
      s.n(`L${i}${k}`, 'load', { rating: { kw: 90 } });
      s.run(`B${i}`, `F${i}${k}`, `L${i}${k}`);
    }
  }
  const last = opt.ring ? buses : buses - 1;
  for (let i = 1; i <= last; i++) {
    const j = (i % buses) + 1;
    const t = { role: 'tie' as const, normal: 'open' as const, rating: { a: 3000 } };
    s.n(`T${i}a`, 'breaker', { in: home(i), ...t });
    if (opt.twoBreakers) s.n(`T${i}b`, 'breaker', { in: home(j), ...t });
    s.run(`B${i}`, `T${i}a`, ...(opt.twoBreakers ? [`T${i}b`] : []), `B${j}`);
  }
  return s.doc('mtm');
}

/** Six sets on one bus, two sections of seven feeders with a tie, and one small panel: what reviewers drew first. */
export function sixSets(): In {
  const s = new Draft();
  s.assemblies.push({ id: 'PSG', kind: 'paralleling-switchgear' });
  s.n('PBUS', 'bus', { in: 'PSG', rating: { v: 480, a: 6000, ka: 100, phases: 3, wires: 4 } });
  for (let i = 1; i <= 6; i++) {
    s.n(`GEN-${i}`, 'generator', { rating: { kw: 750, kva: 938, v: 480 } });
    s.n(`52-G${i}`, 'breaker', { in: 'PSG', role: 'generator', rating: { a: 1200, poles: 3 } });
    s.run(`GEN-${i}`, `52-G${i}`, 'PBUS');
  }
  for (let i = 1; i <= 4; i++) {
    s.n(`52-D${i}`, 'breaker', { in: 'PSG', rating: { a: 1600, poles: 3 } });
    s.n(`DB-${i}`, 'load', { load: i === 3 ? 'chiller' : 'generic', rating: { kw: 700, v: 480 } });
    s.run('PBUS', `52-D${i}`, `DB-${i}`);
  }
  return s.doc('six-sets');
}
export function fourteenFeeders(): In {
  const s = new Draft();
  s.assemblies.push({ id: 'SWGR', kind: 'lv-switchgear' });
  for (const b of [1, 2]) {
    s.n(`UTIL-${b}`, 'utility', { rating: { v: 13800, ka: 20, phases: 3, wires: 3 } });
    s.n(`TX-${b}`, 'transformer', { rating: { v: 13800, vSecondary: 480, kva: 2500, zPct: 5.75, phases: 3, wires: 4 } });
    s.n(`52-M${b}`, 'breaker', { in: 'SWGR', role: 'main', rating: { a: 4000, poles: 3 } });
    s.n(`BUS-${b}`, 'bus', { in: 'SWGR', rating: { v: 480, a: 4000, ka: 65, phases: 3, wires: 4 } });
    s.run(`UTIL-${b}`, `TX-${b}`, `52-M${b}`, `BUS-${b}`);
    for (let i = 1; i <= 7; i++) {
      s.n(`52-F${b}${i}`, 'breaker', { in: 'SWGR', ...(i === 7 ? { name: 'Spare', normal: 'open' as const } : {}), rating: { a: 800, poles: 3 } });
      s.run(`BUS-${b}`, `52-F${b}${i}`);
      if (i === 7) continue;
      s.n(`LOAD-${b}${i}`, 'load', { load: i % 3 ? 'generic' : 'pump', rating: { kw: 150, v: 480 } });
      s.run(`52-F${b}${i}`, `LOAD-${b}${i}`);
    }
  }
  s.n('52-T', 'breaker', { in: 'SWGR', role: 'tie', normal: 'open', rating: { a: 4000, poles: 3 } });
  s.run('BUS-1', '52-T', 'BUS-2');
  return s.doc('fourteen-feeders');
}
export function onePanel(): In {
  const s = new Draft();
  s.assemblies.push({ id: 'LP', kind: 'panelboard' });
  s.n('UTIL', 'utility', { rating: { v: 208, ka: 14, phases: 3, wires: 4 } });
  s.n('LP-M', 'breaker', { in: 'LP', role: 'main', rating: { a: 225, poles: 3 } });
  s.n('LP-BUS', 'bus', { in: 'LP', rating: { v: 208, a: 225 } });
  s.n('LP-1', 'breaker', { in: 'LP', rating: { a: 60, poles: 3 } });
  s.n('P-1', 'load', { load: 'pump', rating: { kw: 7.5, v: 208 } });
  s.run('UTIL', 'LP-M', 'LP-BUS', 'LP-1', 'P-1');
  return s.doc('one-panel');
}

/** A plant such as people draw: sources, a lineup, a tie now and then, transfer switches, panels, starters, every kind of load. */
export function plant(seed: number): In {
  let x = seed * 7919 + 101;
  const next = (n: number) => (x = (x * 1103515245 + 12345) % 2147483648) % n;
  const s = new Draft();
  const lv = { v: 480, ...(next(3) ? { phases: 3 as const, wires: 4 as const } : {}) };
  const count = 1 + next(3);
  const loads = ['pump', 'chiller', 'lighting', 'generic', 'crah'] as const;
  const cb = (id: string, home: string | undefined, a: number) => {
    const spare = !next(9);
    s.n(id, 'breaker', {
      ...(home ? { in: home } : {}),
      ...(spare ? { name: 'Spare', normal: 'open' as const } : {}),
      rating: { a, poles: 3, ...(next(4) ? {} : { frameA: a * 2 }) },
    });
    return !spare;
  };
  for (let i = 1; i <= count; i++) {
    const home = `SWGR-${i}`;
    s.assemblies.push({ id: home, kind: (['lv-switchgear', 'switchboard', 'mcc'] as const)[next(3)]! });
    s.n(`UTIL-${i}`, 'utility', { rating: { v: 13800, ka: 20, phases: 3, wires: 3 } });
    s.n(`T-${i}`, 'transformer', { rating: { v: 13800, vSecondary: 480, kva: 1500, zPct: 5.75, phases: 3, wires: 4 } });
    s.n(`52-M${i}`, 'breaker', { in: home, role: 'main', rating: { a: 3000, poles: 3 } });
    s.n(`MAIN BUS ${i}`, 'bus', { in: home, rating: { ...lv, a: 3000, ka: 65 } });
    s.run(`UTIL-${i}`, `T-${i}`, `52-M${i}`, `MAIN BUS ${i}`);
    if (i > 1 && next(3)) {
      s.n(`52-T${i}`, 'breaker', { in: home, role: 'tie', normal: 'open', rating: { a: 3000, poles: 3 } });
      s.run(`MAIN BUS ${i - 1}`, `52-T${i}`, `MAIN BUS ${i}`);
    }
    for (let k = 1, n = 2 + next(8); k <= n; k++) {
      const f = `52-F${i}${k}`;
      if (!cb(f, home, 100 * (1 + next(12)))) {
        s.run(`MAIN BUS ${i}`, f);
        continue;
      }
      s.run(`MAIN BUS ${i}`, f);
      const kind = next(5);
      if (kind === 0) {
        s.n(`LP-${i}${k}`, 'panel', { rating: { a: 225, v: 480 } });
        s.run(f, `LP-${i}${k}`);
        for (let q = 1, m = 1 + next(4); q <= m; q++) {
          s.n(`L-${i}${k}${q}`, 'load', { load: loads[next(5)]!, rating: { kw: 5 + next(60), v: 480 } });
          s.run(`LP-${i}${k}`, `L-${i}${k}${q}`);
        }
      } else if (kind === 1) {
        const mcc = `MCC-${i}${k}`;
        s.assemblies.push({ id: mcc, kind: 'mcc' });
        s.n(`${mcc}-BUS`, 'bus', { in: mcc, tag: next(2) ? mcc : `${mcc} BUS`, rating: { ...lv, a: 800, ka: 65 } });
        s.run(f, `${mcc}-BUS`);
        for (let q = 1, m = 1 + next(4); q <= m; q++) {
          s.n(`MC-${i}${k}${q}`, 'breaker', { in: mcc, params: { starter: true }, rating: { a: 150, poles: 3 } });
          s.n(`P-${i}${k}${q}`, 'load', { load: 'pump', rating: { kw: 75, v: 480 } });
          s.run(`${mcc}-BUS`, `MC-${i}${k}${q}`, `P-${i}${k}${q}`);
        }
      } else if (kind === 2 && i === 1) {
        s.n(`GEN-${k}`, 'generator', { rating: { kw: 500, kva: 625, ...lv } });
        s.n(`ATS-${k}`, 'ats', { rating: { a: 800, v: 480 } });
        s.n(`EP-${k}`, 'load', { load: 'generic', rating: { kw: 120, v: 480 } });
        s.run(f, `ATS-${k}:normal`).run(`GEN-${k}`, `ATS-${k}:emergency`).run(`ATS-${k}`, `EP-${k}`);
      } else {
        s.n(`LOAD-${i}${k}`, 'load', { load: loads[next(5)]!, rating: { kw: 10 + next(300), v: 480 } });
        s.run(f, `LOAD-${i}${k}`);
      }
    }
  }
  return s.doc(`plant-${seed}`);
}

/** A tree of panels and loads with about `size` nodes. */
export function large(size: number): In {
  const s = new Draft();
  s.n('U', 'utility', { rating: { v: 480 } });
  s.n('MAIN', 'bus', { rating: { a: 4000, v: 480 } });
  s.run('U', 'MAIN');
  for (let i = 1; s.nodes.length < size; i++) {
    s.n(`CB${i}`, 'breaker', { rating: { a: 400 } });
    s.n(`T${i}`, 'transformer', { rating: { v: 480, vSecondary: 208, kva: 75 } });
    s.n(`P${i}`, 'panel', { rating: { a: 225 } });
    s.run('MAIN', `CB${i}`, `T${i}`, `P${i}`);
    for (let k = 1; k <= 3 + (i % 5) && s.nodes.length < size; k++) {
      s.n(`L${i}.${k}`, 'load', { rating: { kw: 5 } });
      s.run(`P${i}`, `L${i}.${k}`);
    }
  }
  return s.doc(`large-${size}`);
}

/** The same document with its lists in another order. */
export function shuffled(d: In, seed: number): In {
  let s = seed;
  const next = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  const mix = <T>(a: readonly T[]) =>
    [...a]
      .map((v) => [next(), v] as const)
      .sort((x, y) => x[0] - y[0])
      .map((x) => x[1]);
  return { ...d, nodes: mix(d.nodes), edges: mix(d.edges), assemblies: mix(d.assemblies ?? []) };
}
/** Any graph at all: random types, random connections, loops included. */
export function tangle(seed: number, size: number): In {
  let x = seed * 7919 + 17;
  const next = (n: number) => (x = (x * 1103515245 + 12345) % 2147483648) % n;
  const types: Node['type'][] = [
    'utility',
    'generator',
    'transformer',
    'bus',
    'breaker',
    'breaker',
    'breaker',
    'switch',
    'ats',
    'sts',
    'ups',
    'battery',
    'pdu',
    'panel',
    'load',
    'load',
    'bus',
  ];
  const s = new Draft();
  s.assemblies.push({ id: 'X', kind: 'switchboard' }, { id: 'Y', kind: 'mcc' });
  for (let i = 0; i < size; i++) {
    const type = types[next(types.length)]!;
    const home = type === 'bus' || type === 'breaker' ? [{}, {}, { in: 'X' }, { in: 'Y' }][next(4)]! : {};
    s.n(`N${i}`, type, { ...home, ...(next(4) ? {} : { side: 'AB'[next(2)] }), ...(type === 'breaker' && !next(4) ? { normal: 'open' as const } : {}) });
  }
  const m = Math.floor(size * 1.2);
  for (let i = 0; i < m; i++) {
    const a = next(size);
    const b = next(size);
    if (a !== b) s.run(`N${a}`, `N${b}`);
  }
  return s.doc(`tangle-${seed}`);
}

/** A document with positions, in units of its own, as an importer would give. */
export function drawn(doc: In, unit: number): In {
  const m = modelOf(doc);
  const d = withPositions(m.doc, layoutSheet(m));
  return {
    ...d,
    nodes: d.nodes.map((n) => ({ ...n, pos: { x: n.pos!.x * unit + 3, y: n.pos!.y * unit - 7 }, ...(n.bar ? { bar: { ...n.bar, half: n.bar.half * unit } } : {}) })),
  };
}
/** Positions that make no sense, some of them on top of each other. */
export function scattered(doc: In, seed: number): In {
  let x = seed * 31 + 7;
  const next = (n: number) => (x = (x * 1103515245 + 12345) % 2147483648) % n;
  return { ...doc, nodes: doc.nodes.map((n) => ({ ...n, pos: { x: next(20) * 3 - 10, y: next(20) * 3 } })) };
}
