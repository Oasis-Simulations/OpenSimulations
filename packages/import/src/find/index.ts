/** A page of plain geometry in, a one-line document out. PDF and DXF both end here. */
import {
  DEVICE_ROLES,
  LOAD_KINDS,
  TYPE_NAMES,
  type Assembly,
  type DeviceRole,
  type Issue,
  type LoadKind,
  type NodeType,
  type OneLineEdge,
  type OneLineNode,
} from '@openline3d/core';
import { Budget, ImportError, LIMITS, plain } from '../limits';
import { boxOf, dist, gap, grow, hits, inkedShapes, joinTriangles, mid, squareCorners, squareTurns, tidy, within, type Box, type Drawing, type P, type Seg } from '../drawing';
import { asTag, cable, hint, innerTag, isFuseLink, isNote, isProse, isTypeWord, longBusLabel, read, readPast, saysStarter, tagDoubt, type Reading } from '../grammar';
import { Ids, lineupKind, markUnfed, type Draft } from '../build';
import { LINEUP, lineupTag } from '../names';
import { giveLabels, type Holder } from './labels';
import { buildGraph, fold, nameEnds, namePorts, nameServices, orient, parts, prune, tidyMeetings, type Flow, type Graph, type Vertex } from './graph';
import { takeCallouts } from './callouts';
import { nameKinds } from './kinds';
import { freeRisers, implySources, nameSources } from './sources';
import { keysOf, readInterlocks } from './interlock';
import { dropBreakSigns, dropFloors, dropLeaders, joinChains, nameByArrow, straightenWaves } from './leaders';
import { findMissed } from './missed';
import { readNotes } from './notes';
import { cutAtBars, findBars, findNets, reachDots, toWires, type Net, type Wire } from './nets';
import { findShapes, joinDashes, Page, type Enclosure, type Shapes, type Sym } from './shapes';
import { readStrokes } from '../read/strokes';
import { takeOffSheet } from './sheet';
import { letterHeight, markCables, toLines, type Line } from './words';

export interface Found {
  draft: Draft;
  notes: string[];
  /** for the bench and for tests: what was seen before it became a document */
  debug: { u: number; shapes: Shapes; syms: Sym[]; wires: Wire[]; nets: Net[]; graph: Graph; flows: Flow[]; lines: Line[]; frames: Enclosure[] };
}

/** What stands under a drawing on its sheet names the drawing. */
const TITLE = /\b(ONE|SINGLE|THREE)[- ]LINE\b(?!\s*NOTES?)|\b(RISER|WIRING)\s+DIAGRAM\b|^\W*SCALE\b/i;
const isPower = (s: Sym) => s.kind !== 'aux' && s.kind !== 'end' && s.kind !== 'box';

export async function findOneLine(d: Drawing, o: { file: string; name: string; page?: number; budget: Budget }): Promise<Found> {
  const { budget } = o;
  const drawn = readStrokes(d, () => budget.now());
  d.texts.push(...drawn);
  const all = markCables(toLines(d.texts));
  const u = letterHeight(all, d.w, d.h);
  await budget.pause();
  inkedShapes(d, u);
  joinTriangles(d);
  joinDashes(d, u, budget);
  // a stamp across the sheet (`NOT FOR CONSTRUCTION`) names nothing
  const stamp = (l: Line) => l.h > 3.5 * u && Math.abs(l.rot - 90 * Math.round(l.rot / 90)) > 8;
  const sheet = takeOffSheet(
    d,
    all.filter((l) => !stamp(l)),
    u,
  );
  const { paper, skipped } = sheet;
  straightenWaves(d, u);
  tidy(d, u);
  squareCorners(d, u);
  squareTurns(d, u, () => budget.check());
  joinChains(d, u, () => budget.check());
  dropBreakSigns(d, u, () => budget.check());
  dropLeaders(d, sheet.lines, u);
  dropFloors(d, sheet.lines, u);
  const lines = nameByArrow(d, sheet.lines, u, () => budget.check());
  await budget.pause();
  const pg = new Page(d, lines, u, () => budget.check());
  const shapes = findShapes(pg, budget);
  await budget.pause();
  if (shapes.syms.length > LIMITS.symbols)
    throw new ImportError('too-large', `This page has ${shapes.syms.length} shapes that look like symbols. The limit is ${LIMITS.symbols}. Save only the one-line and try again.`);

  const syms = [...shapes.syms];
  let wires = reachDots(toWires(shapes.wires, syms, u), shapes.dots, u);
  const bars = findBars(wires, syms, shapes, u, budget);
  const placedBars = syms.filter((s) => s.kind === 'bus' && s.placed);
  for (const s of placedBars) {
    const c = mid(s.box);
    const flat = s.box[2] - s.box[0] >= s.box[3] - s.box[1];
    s.axis = flat ? 'h' : 'v';
    s.bar = flat ? { a: [s.box[0], c[1]], b: [s.box[2], c[1]], w: 2 } : { a: [c[0], s.box[1]], b: [c[0], s.box[3]], w: 2 };
  }
  const widths = [...bars].map((i) => wires[i]!.w);
  const top = widths.length ? Math.max(...widths) : 0;
  for (const i of bars) {
    const w = wires[i]!;
    const heavy = w.w > 0.6 * top && wires.some((q, k) => !bars.has(k) && q.w < 0.65 * w.w);
    syms.push({
      kind: 'bus',
      what: heavy ? 'bar' : 'thin-bar',
      box: grow(boxOf([w.a, w.b]), Math.max(0.04 * u, w.w / 2)),
      axis: w.axis,
      sure: heavy ? 0.92 : 0.6,
      words: [],
      bar: { a: w.a, b: w.b, w: w.w },
    });
  }
  wires = cutAtBars(
    wires.filter((_, i) => !bars.has(i)),
    [...bars].map((i) => wires[i]!),
    u,
  );
  const nets = findNets(wires, shapes, syms, u, budget);
  await budget.pause();
  const graph = buildGraph(syms, nets, wires, lines, u);

  // words first go to everything that was seen, so that a meter keeps its own name
  const before = graph.v.map((v): Holder => v);
  const keys = keysOf(lines);
  const inside = new Set(syms.flatMap((s) => s.words));
  const marks = takeCallouts(
    lines.filter((l) => !inside.has(l)),
    all,
    wires,
    u,
  );
  const { cables, rest } = giveLabels(
    before,
    lines.filter((l) => !keys.has(l) && !marks.has(l) && !TITLE.test(l.s)),
    wires,
    u,
  );
  for (const [l, w] of marks) cables.set(w, [...(cables.get(w) ?? []), l.s]);
  await budget.pause();
  prune(graph, u);
  // a short bar that says it is the utility is where the drawing begins
  for (const x of graph.v)
    if (!x.gone && x.sym.bar && x.text.some((l) => hint(l.s)?.type === 'utility') && graph.links.filter((l) => graph.v[l.a] === x || graph.v[l.b] === x).length <= 1)
      x.sym = { ...x.sym, kind: 'utility', sure: 0.8, bar: undefined };
  nameSources(graph);
  const doubts = nameKinds(graph);
  nameServices(graph, rest, u);
  nameEnds(graph, u);
  const issues: Issue[] = [];
  const dropped = dropLoners(graph, issues, nets, wires, u);
  dropOtherSystems(graph, issues);
  settleBoxes(graph);
  tidyMeetings(graph);
  implySources(graph, u);
  const risers = freeRisers(graph);
  let flows = orient(graph, risers);
  flows = fold(
    graph,
    flows,
    (i) =>
      graph.v[i]!.sym.what === 'thin-bar' &&
      dist(graph.v[i]!.sym.bar!.a, graph.v[i]!.sym.bar!.b) < 16 * u &&
      !graph.v[i]!.text.some((l) => asTag(l.s).sure > 0.55 || Object.keys(read(l.s).rating).length > 0),
  );
  namePorts(graph, flows, u);
  const frames = outlines(shapes.frames, d, u);
  const { draft, notes } = toDraft(
    graph,
    flows,
    frames,
    all,
    cables,
    rest,
    u,
    o,
    issues,
    d.segs.filter((s) => s.dash),
    risers,
    dropped,
    doubts,
  );
  if (drawn.length) {
    notes.push('The letters on this page are drawn as lines, without words behind them. They were read by their shape, so check every tag and number.');
    draft.issues.push({
      severity: 'warning',
      code: 'drawn-letters',
      ids: [],
      text: `${drawn.length} words were read from the shape of pen strokes. Letters can be wrong: check tags and ratings against the drawing.`,
    });
  }
  if (skipped.length && paper.length) notes.push('The title block, notes and tables along the border were not read as equipment.');
  return { draft, notes, debug: { u, shapes, syms, wires, nets, graph, flows, lines, frames } };
}

/**
 * A legend shows symbols that belong to no circuit. Small groups with nothing that names or
 * feeds them are left out when the page has a real one-line, and the report says how many.
 */
function dropLoners(g: Graph, issues: Issue[], nets: readonly Net[], wires: readonly Wire[], u: number): Vertex[] {
  const dropped: Vertex[] = [];
  const reach = new Map<number, number>();
  for (const n of nets) {
    const total = n.wires.reduce((s, i) => s + dist(wires[i]!.a, wires[i]!.b), 0);
    for (const i of new Set(n.landings.map((l) => l.sym))) reach.set(i, (reach.get(i) ?? 0) + total);
  }
  const groups = parts(g).filter((p) => {
    // several devices in a space that would not hold their labels: a logo or a seal
    const box = boxOf(p.flatMap((i) => [[g.v[i]!.sym.box[0], g.v[i]!.sym.box[1]] as P, [g.v[i]!.sym.box[2], g.v[i]!.sym.box[3]] as P]));
    if (p.filter((i) => isPower(g.v[i]!.sym)).length < 2 || Math.max(box[2] - box[0], box[3] - box[1]) > 7 * u || p.some((i) => g.v[i]!.sym.placed)) return true;
    for (const i of p) g.v[i]!.gone = true;
    g.links = g.links.filter((l) => !p.includes(l.a) && !p.includes(l.b));
    return false;
  });
  const sure = (i: number) => isPower(g.v[i]!.sym) && !g.v[i]!.made && g.v[i]!.sym.sure >= 0.6 && !['load', 'utility'].includes(g.v[i]!.sym.kind);
  const real = groups.filter((p) => p.filter(sure).length >= 3);
  const gone: string[] = [];
  const tagged = (i: number) => [...g.v[i]!.sym.words, ...g.v[i]!.text].some((l) => asTag(l.s).sure > 0.75);
  const words = (i: number) => [...g.v[i]!.sym.words, ...g.v[i]!.text];
  const rated = (i: number) => words(i).some((l) => ['a', 'kva', 'kw', 'v'].some((k) => k in read(l.s).rating));
  // `SOURCE 1` over a strip is no tag of equipment; `MSB-A` is
  const coded = (i: number) => words(i).some((l) => asTag(l.s).sure > 0.8 && !/\s/.test(asTag(l.s).tag));
  for (const p of groups) {
    const gear = p.filter((i) => isPower(g.v[i]!.sym));
    const nothing = !gear.length || gear.every((i) => g.v[i]!.made);
    const wired = gear.some(
      (i) =>
        g.v[i]!.sym.sure > 0.8 &&
        g.v[i]!.sym.kind !== 'bus' &&
        (reach.get(i) ?? 0) > 10 * u &&
        (g.v[i]!.sym.what !== 'named-box' || POWER_GEAR.has(g.v[i]!.sym.kind) || tagged(i) || rated(i)),
    );
    const loner =
      !wired &&
      real.length > 0 &&
      gear.length <= 2 &&
      !(gear.length === 2 && gear.some(tagged)) &&
      !(gear.length === 1 && p.length === 1 && tagged(gear[0]!) && g.v[gear[0]!]!.sym.sure >= 0.85);
    const vague = real.length > 0 && !real.includes(p) && !p.some((i) => sure(i) && (g.v[i]!.sym.sure > 0.7 || tagged(i)));
    // Lines without a symbol, such as the strips of a terminal block, and shapes that no name and
    // no size stands with, apart from the circuit: that is a guess, and no item.
    const guess = gear.every((i) => (g.v[i]!.sym.bar || ((p.length === 1 || groups.length > 1) && g.v[i]!.sym.sure < 0.6)) && !g.v[i]!.sym.placed && !rated(i) && !coded(i));
    if (!nothing && !loner && !vague && !guess) continue;
    for (const i of p) {
      const x = g.v[i]!;
      if (!x.made) dropped.push(x);
      if (isPower(x.sym) && !x.made) gone.push(TYPE_NAMES[x.sym.kind as NodeType].toLowerCase());
      // a box nobody could name is still something the person sees on the page and not in the result
      else if (x.sym.kind === 'box' && x.sym.words.length + x.text.length) gone.push('box with text');
      x.gone = true;
    }
    g.links = g.links.filter((l) => !p.includes(l.a) && !p.includes(l.b));
  }
  if (gone.length) {
    const by = new Map<string, number>();
    gone.forEach((k) => by.set(k, (by.get(k) ?? 0) + 1));
    issues.push({
      severity: 'info',
      code: 'loose-symbols',
      ids: [],
      text: `${gone.length === 1 ? 'One symbol that connects to nothing was left out. It looks' : `${gone.length} symbols that connect to nothing were left out. They look`} like a legend or a detail: ${[...by].map(([k, n]) => `${n} ${k}`).join(', ')}.`,
    });
  }
  return dropped;
}

const OTHER_SYSTEM =
  /\b(FIRE ALARM|SMOKE|STROBE|HORN|PULL STAT\w*|DETECTORS?|FACP|NAC|ANNUNCIATOR|INITIATING|TAMPER|TELEPHONE|TEL\/DATA|SPEAKER|CCTV|CAMERA|INTERCOM|ANTENNA|GROUND(ING)? ROD|WATER PIPE|ELECTRODE|BONDING|ETHERNET|FIBER|PLC|MODEM|ROUTER)\b/i;
const POWER_GEAR: ReadonlySet<string> = new Set(['transformer', 'generator', 'ats', 'sts', 'ups', 'pdu']);

/** Fire alarm, telephone and grounding are drawn with the same lines and boxes. A part of the page that speaks only of them is no part of the plant. */
function dropOtherSystems(g: Graph, issues: Issue[]): void {
  const left: string[] = [];
  for (const p of parts(g)) {
    const own = p.map((i) => g.v[i]!).filter((x) => isPower(x.sym) && !x.made);
    if (own.length < 2 || own.some((x) => x.sym.placed || POWER_GEAR.has(x.sym.kind) || (x.sym.kind === 'utility' && x.sym.sure >= 0.5))) continue;
    const says = own.map((x) => [...x.sym.words, ...x.text].map((l) => l.s).join(' '));
    const other = says.filter((s) => OTHER_SYSTEM.test(s));
    const rated = says.filter((s) => !OTHER_SYSTEM.test(s) && ['a', 'kva', 'kw', 'v'].some((k) => k in read(s).rating));
    if (other.length < 2 || other.length <= 2 * rated.length) continue;
    left.push(...other);
    for (const i of p) g.v[i]!.gone = true;
    g.links = g.links.filter((l) => !p.includes(l.a) && !p.includes(l.b));
  }
  if (left.length)
    issues.push({
      severity: 'info',
      code: 'other-system',
      ids: [],
      text: `A part of this page shows another system, such as fire alarm, telephone or grounding, and was left out: ${plain([...new Set(left)].join('; '), 300)}.`,
    });
}

/** A box with a wire and no known word is a load when it stands at the end, and a panel when it feeds on. */
function settleBoxes(g: Graph): void {
  g.v.forEach((x, i) => {
    if (x.gone || x.sym.kind !== 'box') return;
    const text = [...x.sym.words, ...x.text].map((l) => l.s).join(' ');
    const h = text ? hint(text) : null;
    const deg = g.links.filter((l) => l.a === i || l.b === i).length;
    // a box with nothing in it but a T, between two panels of a riser
    if (deg === 2 && [...x.sym.words, ...x.text].some((l) => /^T$/.test(l.s.trim()))) {
      x.sym.kind = 'transformer';
      x.sym.sure = 0.6;
      return;
    }
    if (h && h.type !== 'breaker' && h.type !== 'switch' && h.type !== 'fuse') {
      x.sym.kind = h.type === 'bus' ? 'panel' : h.type;
      if (h.load) x.sym.load = h.load;
      x.sym.sure = 0.55;
    } else if (deg > 1) {
      x.sym.kind = 'panel';
      x.sym.sure = 0.35;
    } else {
      x.sym.kind = 'load';
      x.sym.load = 'generic';
      x.sym.sure = 0.35;
    }
  });
}

/** Boxes that can be the outline of a lineup: not the whole sheet, and not a detail. */
function outlines(frames: readonly Enclosure[], d: Drawing, u: number): Enclosure[] {
  return frames.filter((f) => (f.box[2] - f.box[0]) * (f.box[3] - f.box[1]) < 0.6 * d.w * d.h && f.box[2] - f.box[0] > 4 * u);
}

const RATED = new Set<NodeType>(['breaker', 'switch', 'fuse', 'bus', 'ats', 'sts', 'panel']);

function toDraft(
  g: Graph,
  flows: Flow[],
  frames: Enclosure[],
  lines: readonly Line[],
  cables: Map<number, string[]>,
  rest: Line[],
  u: number,
  o: { file: string; name: string; page?: number },
  issues: Issue[],
  dashes: readonly Seg[],
  risers: readonly { bus: number; far: number }[],
  dropped: readonly Vertex[],
  doubts: ReadonlyMap<number, string>,
): { draft: Draft; notes: string[] } {
  const ids = new Ids();
  const live = g.v.map((_, i) => i).filter((i) => !g.v[i]!.gone);
  // reading order, so that the same drawing always gives the same ids
  live.sort((a, b) => {
    const [p, q] = [mid(g.v[a]!.sym.box), mid(g.v[b]!.sym.box)];
    return Math.round(p[1] / (3 * u)) - Math.round(q[1] / (3 * u)) || p[0] - q[0];
  });
  const table = scheduleRows(lines);
  const counts = new Map<string, number>();
  const nodes = new Map<number, OneLineNode>();
  const info = new Map<number, { drawout: boolean; volts?: number }>();

  // ---- outlines and their names
  const gear = (i: number) => ['breaker', 'bus', 'switch', 'fuse'].includes(g.v[i]!.sym.kind);
  const homes = frames
    .map((f) => {
      const all = live.filter((i) => within(g.v[i]!.sym.box, grow(f.box, 0.4 * u)));
      return { f, all, own: all.filter(gear) };
    })
    .filter(
      (h) =>
        h.own.length >= 1 &&
        (h.own.length >= 2 || h.own.some((i) => g.v[i]!.sym.kind === 'bus')) &&
        !h.all.some((i) => ['utility', 'load'].includes(g.v[i]!.sym.kind) && g.v[i]!.sym.sure > 0.5),
    )
    .sort((a, b) => (a.f.box[2] - a.f.box[0]) * (a.f.box[3] - a.f.box[1]) - (b.f.box[2] - b.f.box[0]) * (b.f.box[3] - b.f.box[1]));
  const home = new Map<number, number>();
  homes.forEach((h, n) => h.own.forEach((i) => !home.has(i) && home.set(i, n)));
  const claimed = new Set<Line>();
  const names = homes.map((h) => frameName(h.f.box, lines, g, live, u, claimed));

  const labels = new Map<number, Label & { words: Line[] }>();
  for (const i of live) {
    const { sym: s, text } = g.v[i]!;
    const words = [...s.words, ...text].filter((l) => !claimed.has(l));
    const got = readLabel(words, s.kind as NodeType, s);
    if (s.placed) fromAttributes(got, s.placed.attrs);
    if (got.tag) {
      const more = table.get(got.tag.toUpperCase());
      if (more) got.rating = { ...more.rating, ...got.rating };
    }
    labels.set(i, { ...got, words });
  }
  noSharedTags(g, live, labels);
  givePower(g, live, flows, labels);
  const places = placeTags(g, live, flows, labels);

  for (const i of live) {
    const x = g.v[i]!;
    const s = x.sym;
    const type = s.kind as NodeType;
    const { words, ...got } = labels.get(i)!;
    const place = got.tag ? undefined : places.get(i);
    const n = (counts.get(type) ?? 0) + 1;
    counts.set(type, n);
    const id = ids.make(
      got.tag ||
        place ||
        `${{ breaker: 'CB', transformer: 'T', generator: 'GEN', utility: 'UTIL', bus: 'BUS', switch: 'SW', fuse: 'FU', load: 'LOAD', panel: 'PNL', ats: 'ATS', sts: 'STS', ups: 'UPS', battery: 'BAT', pdu: 'PDU' }[type]}-${n}`,
    );
    let sure = s.sure;
    if (got.tag) sure = Math.min(1, sure + 0.04);
    else sure = Math.min(sure, 0.6);
    if (got.kind && got.kind.type !== type && got.kind.sure > 0.8 && !['bus', 'panel'].includes(got.kind.type)) sure = Math.min(sure, 0.5);
    if (x.made) sure = Math.min(sure, 0.5);
    const doubt = doubts.get(i);
    if (doubt) sure = Math.min(sure, 0.6);
    if (words.some((l) => l.drawn)) sure *= 0.9;
    const c = mid(s.box);
    const r = { ...got.rating };
    const params: Record<string, number | string | boolean> = {};
    if (type === 'breaker' && (s.starter || got.starter || /^(YES|TRUE|1)$/i.test(s.placed?.attrs.STARTER ?? ''))) params.starter = true;
    if (got.hp) {
      params.hp = got.hp;
      if (type === 'load' && r.kw === undefined) r.kw = Math.round(got.hp * 0.746 * 10) / 10;
    }
    if (type !== 'transformer' && type !== 'ups' && type !== 'pdu') delete r.vSecondary;
    if (type !== 'transformer') delete r.zPct;
    if (!RATED.has(type) && type !== 'utility' && r.frameA) delete r.frameA;
    const load = s.placed?.attrs.LOAD?.toLowerCase();
    const role = s.placed?.attrs.ROLE?.toLowerCase();
    // the words on the sheet, or the attributes of a block, for the person who checks the item
    const said = (words.length ? words.map((l) => l.s) : Object.entries(s.placed?.attrs ?? {}).flatMap(([k, v]) => (v.trim() ? [`${k}: ${v}`] : []))).join(' | ');
    const node: OneLineNode = {
      id,
      type,
      ...((got.tag || place) && (got.tag || place) !== id ? { tag: (got.tag || place)!.slice(0, 64) } : {}),
      ...(got.name ? { name: got.name.slice(0, 120) } : {}),
      ...(Object.keys(r).length ? { rating: r } : {}),
      ...(got.normal ? { normal: got.normal } : {}),
      ...(role && (DEVICE_ROLES as readonly string[]).includes(role) ? { role: role as DeviceRole } : {}),
      ...(s.placed?.attrs.ROOM ? { room: s.placed.attrs.ROOM.slice(0, 64) } : {}),
      ...(type === 'load'
        ? {
            load:
              load && (LOAD_KINDS as readonly string[]).includes(load)
                ? (load as LoadKind)
                : ((got.kind?.type === 'load' && got.kind.load && got.kind.sure > 0.5 && got.kind.load !== 'generic' ? got.kind.load : (s.load ?? 'generic')) as LoadKind),
          }
        : {}),
      ...(Object.keys(params).length ? { params } : {}),
      pos: { x: round(c[0]), y: round(c[1]) },
      ...(s.bar ? { bar: { half: Math.max(1, round(dist(s.bar.a, s.bar.b) / 2)), dir: s.axis ?? 'h' } } : {}),
      source: {
        ...(o.page ? { page: o.page } : {}),
        box: [round(s.box[0]), round(s.box[1]), round(s.box[2] - s.box[0]), round(s.box[3] - s.box[1])],
        ...(said ? { text: plain(said, 400) } : {}),
        confidence: round(sure),
      },
    };
    if (type === 'bus' && s.bar) node.pos = { x: round((s.bar.a[0] + s.bar.b[0]) / 2), y: round((s.bar.a[1] + s.bar.b[1]) / 2) };
    nodes.set(i, node);
    info.set(i, { drawout: !!s.drawout, ...(r.v ? { volts: r.v } : {}) });

    const other = got.kind && got.kind.type !== type && got.kind.sure > 0.8 ? TYPE_NAMES[got.kind.type].toLowerCase() : '';
    // a tag that the file gives as an attribute was typed as a tag
    const odd = got.tag && !s.placed?.attrs.TAG ? tagDoubt(got.tag) : null;
    if (odd) {
      node.source!.confidence = Math.min(node.source!.confidence!, 0.65);
      issues.push({ severity: 'info', code: 'doubtful-tag', ids: [id], text: `"${got.tag}" was taken as the tag of this item, but ${odd}. Check the name.` });
    }
    const why = other
      ? `its words say ${other}`
      : s.what === 'blank-end'
        ? 'a wire without a symbol or a word comes in here, and a source is missing'
        : s.what === 'wire-end'
          ? 'only the end of a wire was found, no symbol'
          : words.some((l) => l.drawn)
            ? 'its letters are drawn as lines and were read by their shape'
            : words.length
              ? 'the shape of the symbol does not say what it is, so its words decided'
              : 'its shape fits more than one symbol, and no word stands with it';

    if (x.made) issues.push({ severity: 'warning', code: 'guessed-bus', ids: [id], text: `Several wires meet here without a bus on the drawing. ${id} stands for that place.` });
    else if (doubt)
      issues.push({
        severity: 'warning',
        code: 'kind-doubt',
        ids: [id],
        text: `Check what ${got.tag || place || id} is, read as: ${TYPE_NAMES[type].toLowerCase()}. ${doubt[0]!.toUpperCase()}${doubt.slice(1)}.`,
      });
    else if (s.sure < 0.4)
      issues.push({
        severity: 'warning',
        code: 'guessed-type',
        ids: [id],
        text: `${got.tag || place || id} is not clear on the drawing: ${why}. It was read as: ${TYPE_NAMES[type].toLowerCase()}.`,
      });
    else if (sure < 0.7 && got.tag)
      issues.push({
        severity: 'info',
        code: 'low-confidence',
        ids: [id],
        text: `Check ${got.tag}, read as: ${TYPE_NAMES[type].toLowerCase()}. ${why[0]!.toUpperCase()}${why.slice(1)}.`,
      });
    if (!got.tag && !x.made)
      issues.push({
        severity: 'info',
        code: 'no-tag',
        ids: [id],
        text: `${place ?? id} has no tag on the drawing (${TYPE_NAMES[type].toLowerCase()}). The name was made here${place ? ' from its place' : ''}.`,
      });
  }

  // ---- lineups
  const assemblies: Assembly[] = [];
  const made = new Map<number, string>();
  homes.forEach((h, n) => {
    const own = h.own.filter((i) => home.get(i) === n);
    if (!own.length) return;
    const name = names[n]!;
    const bus = own.map((i) => nodes.get(i)!).find((x) => x.type === 'bus');
    const volts = name.read.rating.v ?? bus?.rating?.v ?? own.map((i) => nodes.get(i)!.rating?.v).find(Boolean);
    const kind =
      lineupKind(
        name.text,
        volts,
        own.some((i) => info.get(i)?.drawout),
      ) ?? 'switchboard';
    const told = own.map((i) => g.v[i]!.sym.placed?.attrs.LINEUP).find(Boolean);
    const tag = told || name.tag || (bus && (bus.tag ?? (/^BUS-\d+$/.test(bus.id) ? '' : bus.id))) || '';
    const id = ids.make(tag ? `${tag}` : `${LINEUP}-${n + 1}`);
    const r = name.read.rating;
    const rating = {
      ...(volts ? { v: volts } : {}),
      ...((r.a ?? bus?.rating?.a) ? { a: r.a ?? bus!.rating!.a! } : {}),
      ...((r.ka ?? bus?.rating?.ka) ? { ka: r.ka ?? bus!.rating!.ka! } : {}),
    };
    assemblies.push({ id, kind, ...lineupTag(id, tag), ...(Object.keys(rating).length ? { rating } : {}) });
    own.forEach((i) => made.set(i, id));
  });
  for (const [i, id] of made) nodes.get(i)!.in = id;

  // ---- connections
  const edgeIds = new Ids();
  const edges: OneLineEdge[] = flows
    .filter((f) => nodes.has(f.from) && nodes.has(f.to))
    .map((f) => {
      const [a, b] = [nodes.get(f.from)!, nodes.get(f.to)!];
      const text = [...new Set(f.wires.flatMap((w) => cables.get(w) ?? []))].join('; ');
      return {
        id: edgeIds.make(`${a.id.slice(0, 26)}-to-${b.id.slice(0, 26)}`),
        from: a.id,
        to: b.id,
        ...(f.port ? { port: f.port } : {}),
        ...(text ? { conductors: plain(text, 200) } : {}),
        confidence: round(Math.min(f.sure, 0.98)),
      };
    });
  const alone = markUnfed({ nodes: [...nodes.values()], edges, issues });
  const uses = new Map<string, number>();
  edges.forEach((e) => [e.from, e.to].forEach((x) => uses.set(x, (uses.get(x) ?? 0) + 1)));
  const doubted = new Set(issues.filter((x) => x.code !== 'no-tag').flatMap((x) => x.ids));
  const check = (n: OneLineNode, text: string) => {
    if (!doubted.has(n.id)) issues.push({ severity: 'info', code: 'low-confidence', ids: [n.id], text: `Check ${n.tag ?? n.id}: ${text}` });
  };
  for (const n of nodes.values()) {
    const k = uses.get(n.id) ?? 0;
    // these look right one by one, and only their place in the circuit says that something is off
    if (k > 1 && ['load', 'battery', 'generator'].includes(n.type)) check(n, `read as ${TYPE_NAMES[n.type].toLowerCase()}, but ${k} wires end on it.`);
    else if (n.type === 'bus' && !n.tag && /^BUS-\d+$/.test(n.id) && k < 3) check(n, 'a line without a name, read as a bus. It may be a wire.');
    else if (n.type === 'panel' && !n.tag && /^PNL-\d+$/.test(n.id)) check(n, 'a box without a name, read as a panel.');
    if (!k) issues.push({ severity: 'warning', code: 'not-connected', ids: [n.id], text: `${n.tag ?? n.id} is not connected to anything. Draw its connection.` });
  }
  if (![...nodes.values()].some((n) => n.type === 'utility' || n.type === 'generator'))
    issues.push({ severity: 'warning', code: 'no-source', ids: [], text: 'No utility or generator was found, so nothing will be energized. Add the source.' });
  for (const e of edges)
    if ((e.confidence ?? 1) < 0.5)
      issues.push({ severity: 'warning', code: 'guessed-connection', ids: [e.from, e.to], text: `The connection from ${e.from} to ${e.to} is a guess.` });

  const mixed = new Set<string>();
  for (const r of risers) {
    const [bus, far] = [nodes.get(r.bus), nodes.get(r.far)];
    if (!bus) continue;
    const own = [
      ...new Set(
        flows
          .filter((f) => f.from === r.bus && flows.some((q) => q.from === f.to && (q.to === r.far || !far)))
          .flatMap((f) => (nodes.get(f.to)?.type === 'breaker' ? [nodes.get(f.to)!] : [])),
      ),
    ];
    if (own.length < 3) continue;
    own.forEach((n) => mixed.add(n.id));
    issues.push({
      severity: 'warning',
      code: 'mixed-feeders',
      ids: [bus.id, ...own.map((n) => n.id), ...(far ? [far.id, ...edges.filter((e) => e.from === far.id).map((e) => e.to)] : [])],
      text: `${own.length} breakers on ${bus.tag ?? bus.id} seem to end in one place. Their wires ran together on the page, so what each one feeds is not known. Connect them by hand.`,
    });
  }

  const written = readNotes(lines);
  const locks = readInterlocks({
    devices: live.map((i) => ({ node: nodes.get(i)!, box: g.v[i]!.sym.box, tagged: !!labels.get(i)!.tag })),
    nodes: [...nodes.values()],
    edges,
    lines,
    dashes,
    notes: written.map((n) => n.text),
    u,
  });
  issues.push(...locks.issues);

  const notes: string[] = [];
  if (g.left.length) {
    notes.push(`${g.left.length} meters, relays, notes, grounds and their small parts were seen and left out.`);
    issues.push({
      severity: 'info',
      code: 'left-out',
      ids: [],
      text: `Left out as metering or control: ${plain([...new Set(g.left.map((x) => x.text).filter(Boolean))].slice(0, 40).join(', ') || `${g.left.length} parts without a name`, 380)}.`,
    });
  }
  issues.push(...findMissed({ nodes: live.map((i) => nodes.get(i)!), edges, rest: rest.filter((l) => !claimed.has(l)), dropped, said: mixed, u }));
  const orphans = rest.filter((l) => asTag(l.s).sure > 0.9 && hint(l.s) && l.s.length < 24);
  if (orphans.length)
    issues.push({
      severity: 'info',
      code: 'unplaced-tags',
      ids: [],
      text: `These names stand on the page and were not matched to a symbol: ${plain([...new Set(orphans.map((l) => l.s))].slice(0, 30).join(', '), 380)}.`,
    });

  const low = [...nodes.values()].filter((n) => (n.source?.confidence ?? 1) < 0.7).length;
  if (low) notes.push(`${low} of ${nodes.size} items were read with low confidence.`);
  const guessed = new Set(issues.filter((i) => i.code === 'guessed-type' || i.code === 'guessed-bus').flatMap((i) => i.ids)).size;
  if (guessed) notes.push(`${guessed} of them ${guessed === 1 ? 'is a guess' : 'are guesses'}: something stands there, and neither its shape nor its words say what it is.`);
  const hz = frequency(lines);
  return {
    draft: {
      name: o.name,
      file: o.file,
      tool: 'open-line-3d import',
      nodes: live.map((i) => nodes.get(i)!),
      edges,
      assemblies,
      alone,
      issues,
      interlocks: locks.interlocks,
      ...(hz ? { hz } : {}),
      ...(written.length ? { drawing: { notes: written.map((n) => n.text) } } : {}),
    },
    notes,
  };
}

/** The frequency of the plant, when the sheet names one and only one. */
function frequency(lines: readonly Line[]): 50 | 60 | null {
  const said = new Set(lines.flatMap((l) => (/HZ\b/i.test(l.s) ? [read(l.s).rating.hz] : [])).filter((x) => x === 50 || x === 60));
  return said.size === 1 ? ([...said][0] as 50 | 60) : null;
}

const SWITCHING: ReadonlySet<string> = new Set(['breaker', 'switch', 'fuse']);

/** One name on three breakers is the name of a product or a size. It goes to the description. */
function noSharedTags(g: Graph, live: readonly number[], labels: ReadonlyMap<number, Label>): void {
  const same = new Map<string, number[]>();
  for (const i of live) {
    const l = labels.get(i)!;
    const s = g.v[i]!.sym;
    if (!l.tag || s.placed?.attrs.TAG || !SWITCHING.has(s.kind)) continue;
    const k = l.tag.toUpperCase();
    same.set(k, [...(same.get(k) ?? []), i]);
  }
  for (const [tag, own] of same) {
    if (own.length < 3 && !(own.length === 2 && !/\d/.test(tag))) continue;
    for (const i of own) {
      const l = labels.get(i)!;
      l.name = plain(`${l.tag} ${l.name}`, 120);
      l.tag = '';
    }
  }
}

/** A power beside a breaker is that of the one load behind it: a breaker has no power of its own. */
function givePower(g: Graph, live: readonly number[], flows: readonly Flow[], labels: ReadonlyMap<number, Label>): void {
  const next = (i: number) => [...new Set(flows.filter((f) => f.from === i).map((f) => f.to))];
  for (const i of live) {
    const l = labels.get(i)!;
    if (!SWITCHING.has(g.v[i]!.sym.kind) || g.v[i]!.sym.placed || (l.rating.kw === undefined && !l.hp)) continue;
    const seen = new Set([i]);
    let to = next(i);
    while (to.length === 1 && SWITCHING.has(g.v[to[0]!]!.sym.kind) && !seen.has(to[0]!)) {
      seen.add(to[0]!);
      to = next(to[0]!);
    }
    const end = to.length === 1 && g.v[to[0]!]!.sym.kind === 'load' ? labels.get(to[0]!) : undefined;
    if (!end || end.hp || end.rating.kw !== undefined || end.rating.kva !== undefined) continue;
    if (l.rating.kw !== undefined) end.rating = { ...end.rating, kw: l.rating.kw };
    if (l.hp) end.hp = l.hp;
    l.rating = { ...l.rating };
    delete l.rating.kw;
  }
}

/** `MCC-1/3`: the third device on that bus. A name for what has none on the drawing. */
function placeTags(g: Graph, live: readonly number[], flows: readonly Flow[], labels: ReadonlyMap<number, Label>): Map<number, string> {
  const out = new Map<number, string>();
  for (const b of live) {
    const { sym } = g.v[b]!;
    const home = labels.get(b)!.tag;
    if ((sym.kind !== 'bus' && sym.kind !== 'panel') || !home || home.length > 40) continue;
    const own = [...new Set(flows.filter((f) => f.from === b && SWITCHING.has(g.v[f.to]!.sym.kind)).map((f) => f.to))];
    const k = sym.axis === 'v' ? 1 : 0;
    own.sort((p, q) => mid(g.v[p]!.sym.box)[k]! - mid(g.v[q]!.sym.box)[k]!);
    own.forEach((i, n) => !labels.get(i)!.tag && !out.has(i) && out.set(i, `${home}/${n + 1}`));
  }
  return out;
}

const round = (x: number) => Math.round(x * 100) / 100;

interface Label {
  tag: string;
  name: string;
  rating: Reading['rating'];
  hp?: number;
  normal?: 'open' | 'closed';
  kind: ReturnType<typeof hint>;
  /** the words say that it starts a motor */
  starter?: boolean;
}

function readLabel(words: readonly Line[], type: NodeType, s: Sym): Label {
  const out: Label = { tag: '', name: '', rating: {}, kind: null };
  let best = 0.3;
  const names: string[] = [];
  const text = words.flatMap((l) => (l.cable ? [] : [l.s])).join(' ');
  out.kind = text ? hint(text) : null;
  words.forEach((l, n) => {
    if (l.cable) return;
    const r = readPast(l.s);
    let t = asTag(l.s);
    // on a breaker MCP is a motor circuit protector, and elsewhere it can be a panel
    const only = isTypeWord(t.tag) || (type === 'fuse' && isFuseLink(t.tag)) || (type === 'breaker' && /^H?MCP$/i.test(t.tag));
    if (only) t = { tag: t.tag, sure: 0 };
    if (type === 'breaker' && saysStarter(l.s)) out.starter = true;
    if (t.sure < 0.8 && innerTag(l.s)) t = { tag: innerTag(l.s), sure: 0.75 };
    const isType = /^(ATS|STS|UPS|PDU|MTS|RPP|G|M|GEN|U|52|PNL|PANEL|SWBD|MCC|N|E|S|S1|S2|IN|BYP|DC|A|B|1|2)$/i.test(l.s);
    let sure = isType ? Math.min(t.sure, 0.31) : t.sure;
    const h = hint(t.tag);
    if (h && sure > 0.3) sure += h.type === type ? 0.12 : h.type === 'bus' && s.bar ? 0.12 : -0.05;
    // the first line of a label is the name in most drawings
    if (n === 0 && sure > 0.1 && r.share < 0.5) sure += 0.04;
    if (sure > best) {
      if (out.tag) names.push(out.tag);
      best = sure;
      out.tag = t.tag;
      // the words around a tag inside a longer text are its description
      if (l.s.length > t.tag.length + 6 && r.share < 0.5) names.push(l.s);
    } else if (r.share < 0.5 && !isType && !cable(l.s) && /[A-Za-z]{2}/.test(l.s)) names.push(l.s);
    for (const [k, v] of Object.entries(r.rating)) if ((out.rating as Record<string, number>)[k] === undefined) (out.rating as Record<string, number>)[k] = v as number;
    if (r.hp && !out.hp) out.hp = r.hp;
    if (r.normal && !out.normal) out.normal = r.normal;
  });
  const long = s.bar && !out.tag ? words.map((l) => longBusLabel(l.s)).find(Boolean) : null;
  if (long) {
    out.tag = long.tag;
    names.splice(0, names.length, ...words.filter((l) => longBusLabel(l.s)).map((l) => l.s.split(':')[0]!));
  }
  // `Main bus 1` is a name without a tag's shape. On top of the ratings it is still what the drawing calls the item.
  const head = words.find((l) => !l.cable)?.s ?? '';
  if (
    !out.tag &&
    hint(head)?.type === type &&
    head.length > 1 &&
    head.length <= 24 &&
    read(head).share < 0.3 &&
    !cable(head) &&
    /[A-Za-z]{2}/.test(head) &&
    !isProse(head) &&
    !isTypeWord(head) &&
    !isNote(head) &&
    !/^(SPARE|SPACE|FUTURE|EXISTING|NEW|TYP\w*|NOTE\w*|BUS|PANEL)\b\W*$/i.test(head)
  ) {
    out.tag = head;
    const at = names.indexOf(head);
    if (at >= 0) names.splice(at, 1);
  }
  // two voltages on two lines: `13.8 kV` over `480 V`
  if (type === 'transformer' && out.rating.v && !out.rating.vSecondary) {
    const all = [...new Set(words.map((l) => read(l.s).rating.v).filter((v): v is number => !!v))];
    if (all.length === 2) {
      out.rating.v = all[0]!;
      out.rating.vSecondary = all[1]!;
    }
  }
  // `P-101` says pump more plainly than the M in its circle says motor
  const own = out.tag ? hint(out.tag) : null;
  if (type === 'load' && own?.type === 'load' && own.load && own.sure >= 0.6 && (!out.kind || out.kind.type !== 'load' || out.kind.load === 'motor' || out.kind.load === 'generic'))
    out.kind = own;
  out.name = plain(names.join(' '), 120);
  return out;
}

/** Attributes of a CAD block, by the names that drafters use. */
function fromAttributes(l: Label, a: Record<string, string>): void {
  const get = (...k: string[]) => k.map((x) => a[x]).find((x) => x && x.trim());
  const tag = get('TAG', 'TAG1', 'TAGNAME', 'NAME', 'ID', 'DESIGNATION', 'EQUIPMENT', 'NO', 'NUMBER', 'MARK');
  if (tag) l.tag = plain(tag, 64);
  const name = get('DESC', 'DESC1', 'DESCRIPTION', 'TITLE') ?? (get('TAG', 'TAG1', 'TAGNAME') ? get('NAME') : undefined);
  if (name) l.name = plain(name, 120);
  const second = read(get('VSEC', 'VSECONDARY', 'SECONDARY', 'SEC_VOLTAGE') ?? '').rating.v;
  if (second) l.rating.vSecondary = second;
  for (const [k, v] of Object.entries(a)) {
    if (/^(TAG|TAG1|TAGNAME|ID|NAME|DESC\w*|TITLE|TYPE|LINEUP|ROOM|LOAD|ROLE|VSEC\w*|SEC\w*)$/.test(k)) continue;
    const unit =
      /^(V|VOLT\w*|KV)$/.test(k) && /^[\d.]+$/.test(v)
        ? k === 'KV'
          ? 'KV'
          : 'V'
        : /^(A|AMP\w*)$/.test(k) && /^[\d.]+$/.test(v)
          ? 'A'
          : /^KVA$/.test(k) && /^[\d.]+$/.test(v)
            ? 'KVA'
            : /^KW$/.test(k) && /^[\d.]+$/.test(v)
              ? 'KW'
              : k === 'PF' && /^[\d.]+$/.test(v)
                ? 'PF'
                : '';
    const r = read(`${v} ${unit}`);
    l.rating = { ...r.rating, ...l.rating };
    if (r.normal) l.normal = r.normal;
  }
}

/** Rows of a table on the sheet that start with a tag and go on with ratings. */
function scheduleRows(lines: readonly Line[]): Map<string, Reading> {
  const out = new Map<string, Reading>();
  const flat = lines.filter((l) => l.rot < 4 || l.rot > 356).sort((a, b) => a.box[1] - b.box[1]);
  const tags = flat.filter((l) => asTag(l.s).sure > 0.9);
  for (const t of tags) {
    const c = mid(t.box)[1];
    const row = flat.filter((l) => l !== t && Math.abs(mid(l.box)[1] - c) < 0.6 * t.h && l.box[0] > t.box[2] && l.box[0] - t.box[2] < 60 * t.h).sort((a, b) => a.box[0] - b.box[0]);
    if (row.length < 3) continue;
    const r = read(
      row
        .slice(0, 8)
        .map((l) => l.s)
        .join(' ; '),
    );
    const k = asTag(t.s).tag.toUpperCase();
    if (Object.keys(r.rating).length >= 1 && !out.has(k)) out.set(k, r);
  }
  return out;
}

const KIND_WORDS =
  /\b(MV|LV|HV|LOW|MEDIUM|HIGH|MAIN|VOLTAGE|SWITCHGEAR|SWGR|SWITCHBOARD|SWBD|MOTOR|CONTROL|CENTER|CENTRE|MCC|PANELBOARD|PANEL|BYPASS|CABINET|PARALLELING|GEAR|LINEUP|INDOOR|OUTDOOR|NEMA)\b/gi;

/** The name of a lineup stands just inside its outline, or right over it. */
function frameName(b: Box, lines: readonly Line[], g: Graph, live: readonly number[], u: number, claimed: Set<Line>): { tag: string; text: string; read: Reading } {
  const top: Box = [b[0] - 1 * u, b[1] - 2.6 * u, b[2] + 1 * u, b[1] + 4.5 * u];
  const foot: Box = [b[0] - 1 * u, b[3] - 3.5 * u, b[2] + 1 * u, b[3] + 2.6 * u];
  const taken = new Set<Line>();
  const onBus = new Set<Line>();
  // Words that already belong to a device do not name the lineup. Those of the bus do when they
  // say what the lineup is, and then the bus keeps them as well.
  // A title in the corner of the outline is the name of the lineup, also when it went to the
  // generator that stands over the outline.
  const title = (l: Line, i: number) => !!lineupKind(l.s) && within(l.box, grow(b, 0.3 * u)) && l.box[0] - b[0] < 3 * u && !within(g.v[i]!.sym.box, b);
  for (const i of live)
    for (const l of [...g.v[i]!.sym.words, ...g.v[i]!.text])
      if (g.v[i]!.sym.kind === 'bus') onBus.add(l);
      else if (!title(l, i)) taken.add(l);
  const score = (l: Line): number => {
    if (taken.has(l) || claimed.has(l)) return -1;
    const t = asTag(l.s);
    const h = hint(l.s);
    const r = read(l.s);
    let s = (h && (h.type === 'bus' || h.type === 'panel') ? 2 : 0) + (t.sure > 0.55 ? 1 : 0) + (l.h > 1.15 * u ? 0.7 : 0) + (lineupKind(l.s) ? 1 : 0);
    if (r.share > 0.9) s = 0;
    if (onBus.has(l) && !lineupKind(l.s)) s -= 1;
    const corner = Math.min(Math.abs(l.box[0] - b[0]), Math.abs(l.box[2] - b[2]));
    if (corner < 3 * u) s += 0.8;
    if (hits(l.box, foot) && !hits(l.box, top)) s -= 0.4;
    return s;
  };
  const near = lines.filter((l) => (hits(l.box, top) || hits(l.box, foot)) && l.s.length < 70 && (l.rot < 4 || l.rot > 356));
  const best = near.map((l) => ({ l, s: score(l) })).sort((p, q) => q.s - p.s)[0];
  if (!best || best.s < 1.6) return { tag: '', text: '', read: read('') };
  if (!onBus.has(best.l)) claimed.add(best.l);
  const group = near.filter((l) => l !== best.l && !taken.has(l) && gap(l.box, best.l.box) < 0.9 * best.l.h && Math.abs(l.box[0] - best.l.box[0]) < 6 * u);
  const text = [best.l.s, ...group.map((l) => l.s)].join(' ');
  // `MSB-A  LOW-VOLTAGE SWITCHGEAR`: the tag is the first word that looks like one
  const whole = asTag(best.l.s);
  const first = best.l.s
    .split(/\s{1,}|,/)
    .map(asTag)
    .find((t) => t.sure > 0.8);
  const rest = best.l.s.replace(KIND_WORDS, ' ').replace(/[^A-Za-z0-9]+/g, '');
  const tag = !rest
    ? ''
    : whole.sure > 0.8
      ? whole.tag
      : (first?.tag ??
        (whole.sure > 0.5 && !lineupKind(best.l.s)
          ? whole.tag
          : best.l.s
              .replace(KIND_WORDS, ' ')
              .replace(/\s+/g, ' ')
              // `MVS 25 kA, 3PH, 3W`: what the lineup is rated for stands behind its name
              .replace(/\s\d[\d.,/]*\s?(K?V|K?A|KAIC|K?VA|MVA|KW|PH|P|W|HZ)\b.*$/i, '')
              .replace(/^[-,. ]+|[-,. ]+$/g, '')
              .slice(0, 30)));
  return { tag, text, read: read(text) };
}
