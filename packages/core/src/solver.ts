/**
 * Energization. Given switch positions and source states, work out what is live, from which
 * source, in which direction and roughly at what load.
 *
 * What it is: connectivity through closed devices, transformers and running UPS inverters, with
 * a radial load estimate. What it is not: a fault, arc flash or coordination study, and not a
 * test for the absence of voltage. A result of `dead` means "no modelled source reaches this
 * point", never "safe to touch".
 *
 * Unknown. Another system may not know a position or a state, and then nobody knows either what an
 * automatic device did because of it: those are in `unsure`. The network is solved for the least
 * that is certain (every such device open, every such source off) and for the most that is possible
 * (everything closed and on). More closed devices and more sources never make a point dead, so
 * whatever the plant really does lies between the two. Live in the least is live, dead in the most
 * is dead, and the rest is `unknown`.
 *
 * Not drawn. Where no source can be reached even with every device closed, the drawing leaves the
 * source out. That is a fact about the drawing and not about the equipment, so it is `unknown`.
 */
import { SWITCHING, T, terminalNode, type Model, type NodeInfo } from './model';

export type SwitchPos = 'closed' | 'open' | 'tripped' | 'racked-out';
export type UpsMode = 'inverter' | 'battery' | 'bypass' | 'off';

/** The electrical facts the solver needs. The plant makes this from its device states. */
export interface ElectricalState {
  /** breakers, switches and fuses; missing means the normal position */
  switches: Record<string, SwitchPos>;
  /** utilities and generators that hold voltage at their terminals */
  sources: Record<string, boolean>;
  /** sources whose voltage is still too low to work with, such as a generator that runs up: live all the same */
  weak?: readonly string[];
  /** connected input of a transfer switch: a port name, or null while open */
  transfer: Record<string, string | null>;
  ups: Record<string, UpsMode>;
  /** loads in kW; missing means the rated load */
  loads: Record<string, number>;
  /** batteries with charge left; missing means charged */
  batteries: Record<string, boolean>;
  /** extra UPS input for recharge, kW */
  chargeKw?: Record<string, number>;
  /** share of the load, 0 to 1, that a UPS on inverter takes from its input while it walks in; the battery gives the rest. Missing means all. */
  walkIn?: Record<string, number>;
  /** UPS of which nobody knows what they take from their inputs, beside those in `unsure`: whether they charge, for example */
  drawUnsure?: readonly string[];
  /** what to take for a part of the plant whose source is not drawn; missing means that nobody knows */
  undrawn?: 'live' | 'dead';
  /** solve for the moment in which a UPS or a static switch changes over: neither of them lets its output go while it has something else to take */
  ride?: boolean;
  /** switching devices whose position nobody knows now; `switches` has the last known one */
  unknownPositions?: readonly string[];
  /** items of any kind of which nobody knows whether they are live */
  unknownNodes?: readonly string[];
  /**
   * Devices and sources of any kind for which `switches`, `sources`, `transfer` and `ups` say only what
   * they do if everything is still as it was last known. They may have done something else.
   */
  unsure?: readonly string[];
  /** batteries, by themselves or in a UPS, that may be charged and may be empty */
  chargeUnsure?: readonly string[];
  /** UPS set to run on their bypass while that is live */
  onBypass?: readonly string[];
  /** items that the other system calls dead and that are shown live all the same, with what makes them live in the model */
  disputed?: readonly string[];
  /** items that the other system calls energized although nothing explained it, before the model gave up what it took for granted */
  against?: readonly string[];
  /** what another system says about an item. `energized` makes it a source where the model finds none. */
  reported?: Readonly<Record<string, 'energized' | 'dead'>>;
  /**
   * Items in `reported` whose word may be older than what just happened here: they were energized a moment
   * ago, when the plant had a source for them itself. Without one, they may be live and may be dead.
   */
  oldWords?: readonly string[];
  /** devices that moved, the last one first; names the device that joined two sources */
  moved?: readonly string[];
}

/**
 * energized: a source reaches it in the normal direction.
 * backfed:   live all through, but a source reaches it only from the load side.
 * split:     one side of the device is live for certain and the other is not, such as an open breaker
 *            with a live line side. `terminals` says which side, and whether power reaches it backwards.
 * unknown:   no side is live for certain, and at least one may be.
 * dead:      no modelled source reaches it.
 */
export type Status = 'energized' | 'backfed' | 'split' | 'dead' | 'unknown';
export type EnergyStatus = Status;

export interface TerminalState {
  /** not dead: live, or possibly live when `unknown` is set. Code that asks only for `live` never takes unknown for dead. */
  live: boolean;
  /** it depends on a position or a state that nobody knows */
  unknown: boolean;
  /** reached only against the normal direction */
  reverse: boolean;
  /** what makes it live for certain; empty when unknown */
  sources: string[];
  /** nominal volts when live, else 0 */
  v: number;
}

export interface NodeSolution {
  id: string;
  status: Status;
  /** by terminal name: `line`, `load`, `bus`, `normal`, `feedA`, `dc` ... */
  terminals: Record<string, TerminalState>;
  sources: string[];
  kw: number;
  kva: number;
  /** 0 also when no voltage tells it: see `ampsKnown` */
  amps: number;
  /** false when there is power and no voltage in the document to work the current out from: show no number then */
  ampsKnown: boolean;
  /** percent of the node's rating, or null when it has none, or when it is in amperes and the current is not known */
  pct: number | null;
  /** false when the power cannot be told: no rating in the document, or it depends on something unknown. Show no number then. */
  loadKnown: boolean;
  /** false when a part of the load has no power in the document: what is shown would be too little */
  rated: boolean;
  /** 1 supply to load, -1 the other way, 0 no flow */
  flow: 1 | -1 | 0;
  /** on a UPS: what it finds at its inputs, leaving out what it feeds itself. null: not known. */
  senses?: UpsSenses;
}
export interface UpsSenses {
  input: boolean | null;
  bypass: boolean | null;
  /** a charged battery is connected */
  battery: boolean | null;
}

export interface EdgeSolution {
  id: string;
  live: boolean;
  status: 'energized' | 'backfed' | 'dead' | 'unknown';
  sources: string[];
  v: number;
  kw: number;
  /** false when nobody can tell the power of what it feeds, or when a part of that has none in the document */
  kwKnown: boolean;
  /** 0 also when no voltage tells it */
  amps: number;
  flow: 1 | -1 | 0;
}

export type FindingCode =
  | 'backfeed-source'
  | 'parallel-sources'
  | 'inverter-parallel'
  | 'open-both-live'
  | 'load-lost'
  | 'load-one-feed'
  | 'overload'
  | 'ups-on-battery'
  | 'ups-on-bypass'
  | 'ups-off-live'
  | 'utility-lost'
  | 'ats-on-emergency'
  | 'sts-one-source'
  | 'feed-conflict'
  | 'state-unknown'
  | 'source-not-drawn'
  // from the plant
  | 'interlock-broken'
  | 'not-in-auto'
  | 'generator-failed';

export interface Finding {
  code: FindingCode;
  severity: 'critical' | 'warning' | 'info';
  ids: string[];
  text: string;
}

export interface Solution {
  nodes: Record<string, NodeSolution>;
  edges: Record<string, EdgeSolution>;
  findings: Finding[];
  /** items that are a source here only because another system reports them energized */
  reported: string[];
  /** items from which no source can be reached even with every device closed */
  undrawn: string[];
}

/** Assumed where the document gives none: 0.95 for mixed building loads, 0.99 for the rectifier of a double-conversion UPS. */
export const DEFAULT_PF = 0.95;
const UPS_INPUT_PF = 0.99;
const UPS_EFF = 0.96;
/** a source that nobody can name: behind an item with an unknown state, or one of the two inputs of a device that may stand on either; never leaves this file */
const MAYBE = '\0';
const isName = (source: string) => !source.startsWith(MAYBE);
/** up to this many sources that meet, every pair gets a finding of its own */
const PAIRS_UP_TO = 4;
/** What takes its power from one of several inputs. The word of another system about it is about its output. */
const CHOOSES: ReadonlySet<string> = new Set(['ats', 'sts', 'ups']);
const kvarPerKw = (pf: number) => Math.tan(Math.acos(Math.min(1, pf)));

/** Rated power of a load in kW, from its kW, its kVA or its amperes, or null when the document gives none of them. */
export function ratedLoadKw(info: NodeInfo): number | null {
  const r = info.node.rating;
  if (r?.kw) return r.kw;
  const { pf } = loadPf(info);
  if (r?.kva) return r.kva * pf;
  if (r?.a && info.vaLine) return ((r.a * info.vaLine) / 1000) * pf;
  return null;
}
/** Power factor of a load, and whether the document gives it. */
function loadPf(info: NodeInfo): { pf: number; given: boolean } {
  const r = info.node.rating;
  if (r?.pf) return { pf: r.pf, given: true };
  if (r?.kw && r.kva && r.kva >= r.kw) return { pf: r.kw / r.kva, given: true };
  // a resistive load bank, which is what the word means without a power factor beside it
  if (info.node.load === 'load-bank') return { pf: 1, given: false };
  return { pf: DEFAULT_PF, given: false };
}

export function normalElectrical(model: Model): ElectricalState {
  const s: ElectricalState = { switches: {}, sources: {}, transfer: {}, ups: {}, loads: {}, batteries: {} };
  for (const info of model.nodes.values()) {
    const { node } = info;
    if (SWITCHING.has(node.type)) s.switches[node.id] = node.normal ?? 'closed';
    else if (node.type === 'utility') s.sources[node.id] = true;
    else if (node.type === 'generator') s.sources[node.id] = false;
    else if (node.type === 'ats') s.transfer[node.id] = 'normal';
    else if (node.type === 'sts') s.transfer[node.id] = 's1';
    else if (node.type === 'ups') s.ups[node.id] = 'inverter';
    else if (node.type === 'battery') s.batteries[node.id] = true;
    else if (node.type === 'load') s.loads[node.id] = ratedLoadKw(info) ?? 0;
  }
  return s;
}

// ------------------------------------------------------------------ what never changes for a model

interface Arc {
  to: number;
  /** walking this arc goes against the normal direction */
  reverse: boolean;
  /** the switching device, the transfer switch or the bypass of a UPS that this arc runs through */
  dev?: string;
  /** through the rectifier and the inverter of a UPS: carries load, but the output is a source of its own */
  ups?: boolean;
}
interface Topology {
  names: string[];
  index: Map<string, number>;
  /** the connections between the nodes */
  fixed: Arc[][];
  /** terminals on the battery side of a UPS */
  dc: Uint8Array;
  upsIds: string[];
  /** static transfer switches */
  staticIds: string[];
  switching: string[];
  /** UPS with a bypass supply of its own, and with a battery drawn beside it */
  ownBypass: Set<string>;
  drawnBattery: Set<string>;
  /** terminals that no source can reach, whatever is closed */
  undrawn: number[];
  /** whether power from the output of one device can come to another, by `from|to`; filled when somebody asks */
  feeds: Map<string, boolean>;
}
const topologies = new WeakMap<Model, Topology>();
const isTie = (model: Model, id: string) => model.nodes.get(id)!.role === 'tie';

function topologyOf(model: Model): Topology {
  const known = topologies.get(model);
  if (known) return known;
  const index = new Map<string, number>();
  const names: string[] = [];
  for (const ts of model.terminals.values())
    for (const t of ts) {
      index.set(t, names.length);
      names.push(t);
    }
  const fixed: Arc[][] = names.map(() => []);
  const ownBypass = new Set<string>();
  const drawnBattery = new Set<string>();
  for (const l of model.links) {
    join(fixed, index.get(l.a)!, index.get(l.b)!, !(isTie(model, l.edge.from) || isTie(model, l.edge.to)));
    if (model.nodes.get(l.edge.to)!.node.type !== 'ups') continue;
    if (l.b.endsWith('#bypass')) ownBypass.add(l.edge.to);
    if (l.b.endsWith('#dc')) drawnBattery.add(l.edge.to);
  }
  const upsIds: string[] = [];
  const switching: string[] = [];
  const dc = new Uint8Array(names.length);
  const queue: number[] = [];
  for (const { node } of model.nodes.values()) {
    if (node.type === 'ups') {
      upsIds.push(node.id);
      queue.push(index.get(T(node.id, 'dc'))!);
    } else if (node.type === 'battery') queue.push(index.get(T(node.id, 'out'))!);
    else if (SWITCHING.has(node.type)) switching.push(node.id);
  }
  for (const i of queue) dc[i] = 1;
  while (queue.length) {
    const i = queue.pop()!;
    const id = terminalNode(names[i]!);
    const next = fixed[i]!.map((a) => a.to);
    if (SWITCHING.has(model.nodes.get(id)!.node.type)) next.push(index.get(T(id, names[i]!.endsWith('#line') ? 'load' : 'line'))!);
    for (const j of next)
      if (!dc[j]) {
        dc[j] = 1;
        queue.push(j);
      }
  }
  const staticIds = [...model.nodes.values()].filter((x) => x.node.type === 'sts').map((x) => x.node.id);
  const topo: Topology = {
    names,
    index,
    fixed,
    dc,
    upsIds,
    staticIds,
    switching,
    ownBypass,
    drawnBattery,
    undrawn: withoutSource(model, names, index, fixed, drawnBattery),
    feeds: new Map(),
  };
  topologies.set(model, topo);
  return topo;
}
function join(arcs: Arc[][], i: number, j: number, oneDirectional: boolean, dev?: string) {
  arcs[i]!.push({ to: j, reverse: false, dev });
  arcs[j]!.push({ to: i, reverse: oneDirectional, dev });
}

/**
 * Whether power from the output of a UPS or a static switch `a` can come to `b` in any position of any device, in any direction,
 * without going through either of them. Where `b` is a UPS: to one of its inputs.
 */
function canFeed(model: Model, topo: Topology, a: string, b: string): boolean {
  const key = `${a}|${b}`;
  const known = topo.feeds.get(key);
  if (known !== undefined) return known;
  const { index, names, fixed } = topo;
  const at = (id: string, end: string) => index.get(T(id, end))!;
  const seen = new Uint8Array(names.length);
  const queue = [at(a, 'load')];
  const ends = model.nodes.get(b)!.node.type === 'ups' ? ['input', 'bypass'].map((k) => at(b, k)) : model.terminals.get(b)!.map((t) => index.get(t)!);
  while (queue.length) {
    const i = queue.pop()!;
    if (seen[i]) continue;
    seen[i] = 1;
    for (const x of fixed[i]!) queue.push(x.to);
    const { node } = model.nodes.get(terminalNode(names[i]!))!;
    if (node.id === a || node.id === b || node.type === 'load') continue;
    for (const t of model.terminals.get(node.id)!) if (!t.endsWith('#dc')) queue.push(index.get(t)!);
  }
  const found = ends.some((i) => seen[i]);
  topo.feeds.set(key, found);
  return found;
}

/**
 * The terminals that stay without a source when every device is closed. A transfer switch and a UPS
 * join their inputs to the output, one at a time: power gets back out of an input only when the
 * output has a source of its own beyond this device.
 */
function withoutSource(model: Model, names: string[], index: Map<string, number>, fixed: Arc[][], drawnBattery: Set<string>): number[] {
  const at = (id: string, end: string) => index.get(T(id, end))!;
  const arcs: { to: number; by?: string }[][] = fixed.map((a) => a.map(({ to }) => ({ to })));
  const both = (i: number, j: number) => {
    arcs[i]!.push({ to: j });
    arcs[j]!.push({ to: i });
  };
  const starts: number[] = [];
  let choosers: { id: string; inputs: number[]; out: number }[] = [];
  for (const { node } of model.nodes.values()) {
    const id = node.id;
    if (SWITCHING.has(node.type) || node.type === 'transformer' || node.type === 'pdu') both(at(id, 'line'), at(id, 'load'));
    else if (node.type === 'utility' || node.type === 'generator' || node.type === 'battery') starts.push(at(id, 'out'));
    else if (node.type === 'ats' || node.type === 'sts' || node.type === 'ups') {
      const inputs = (node.type === 'ats' ? ['normal', 'emergency'] : node.type === 'sts' ? ['s1', 's2'] : ['input', 'bypass']).map((k) => at(id, k));
      const out = at(id, 'load');
      for (const i of inputs) arcs[i]!.push({ to: out, by: id });
      if (node.type === 'ups') {
        arcs[at(id, 'dc')]!.push({ to: out, by: id });
        arcs[at(id, 'input')]!.push({ to: at(id, 'dc') });
        if (!drawnBattery.has(id)) starts.push(at(id, 'dc'));
        // without a bypass supply of its own the bypass runs from the input
        if (!fixed[at(id, 'bypass')]!.length) starts.push(at(id, 'bypass'));
      }
      choosers.push({ id, inputs, out });
    }
  }
  const flood = (without?: string) => {
    const seen = new Uint8Array(names.length);
    const queue = [...starts];
    for (const i of queue) seen[i] = 1;
    while (queue.length)
      for (const a of arcs[queue.pop()!]!) {
        if (seen[a.to] || (without && a.by === without)) continue;
        seen[a.to] = 1;
        queue.push(a.to);
      }
    return seen;
  };
  let seen = flood();
  for (let moved = true; moved && seen.includes(0); ) {
    moved = false;
    for (const c of choosers) {
      if (c.inputs.every((i) => seen[i]) || !seen[c.out] || !flood(c.id)[c.out]) continue;
      for (const i of c.inputs) arcs[c.out]!.push({ to: i, by: c.id });
      choosers = choosers.filter((x) => x !== c);
      seen = flood();
      moved = true;
    }
  }
  return names.flatMap((_, i) => (seen[i] ? [] : [i]));
}

// ------------------------------------------------------------------ one pass over the network

interface Feeder {
  i: number;
  /** through the rectifier and the inverter of a UPS */
  ups: boolean;
}
/** One answer for one set of facts, with nothing unknown in it. */
interface Pass {
  arcs: Arc[][];
  /** per terminal: source id, and whether every path from it runs backwards */
  reach: Map<string, boolean>[];
  /** utilities and generators that are on */
  raw: string[];
  /** reported items that had to become a source */
  reported: string[];
  /** items that the other system calls energized, and for which nothing but that word speaks here */
  bare: string[];
  /** terminals where power may end */
  blocked: Uint8Array;
  /** the source comes to this terminal by another way than through the bypass of `self` */
  without(self: string, source: string, terminal: number): boolean;
  /** where each source stands */
  startOf: Map<string, number>;
  senses: Map<string, { input: boolean; bypass: boolean; battery: boolean }>;
  /** static switches that change over: the source they stand on is gone and the other one is good */
  flipped: readonly string[];
  /** a source at this terminal is certainly there and strong enough to work with */
  able(i: number): boolean;
  /** the same, and it does not come backwards from the load side */
  ahead(i: number): boolean;
  /** the same as `able`, where the source is not a word of the other system about an item that `self` may itself be feeding */
  proven(i: number, self: string): boolean;
  /**
   * The supply at this terminal of `self` was there without a break. A word of the other system that an item
   * is energized says that it is so now. It may have been gone for an instant, and that is enough for a UPS
   * or a static switch to move.
   */
  steady(i: number, self: string): boolean;
  dist: Float64Array;
  kw: Float64Array;
  kvar: Float64Array;
  /** the part of `kvar` that rests on a power factor in the document */
  kvarGiven: Float64Array;
  /** 1 where a part of the load has no power in the document */
  blank: Uint8Array;
  /** reached terminals, the farthest from a source first */
  order: readonly number[];
  /** the terminals from which each one takes its load */
  parents: readonly (readonly Feeder[])[];
  arcKw: Map<string, number>;
  arcKva: Map<string, number>;
}

/**
 * `known`: everything as it was last known. `least`: only what is certain. `most`: everything that is possible.
 * The most needs the least, to see which UPS has no reason to go to its bypass.
 */
type Extent = 'known' | 'least' | 'most';
interface Hints {
  /** for `most` */
  least?: Pass;
  /** for `known`: the words of the other system that need no source which the model does not have */
  most?: Pass;
  flipped?: readonly string[];
  /** for `most`: words without any other explanation. They are sources that the model does not have, and may stand anywhere beyond a transfer switch. */
  alone?: readonly string[];
}

function pass(model: Model, topo: Topology, st: ElectricalState, extent: Extent, hints: Hints = {}): Pass {
  const { least, most, flipped = [], alone } = hints;
  const { index, names } = topo;
  const n = names.length;
  const at = (id: string, end: string) => index.get(T(id, end))!;
  const known = extent === 'known';
  const best = extent === 'most';
  const none: ReadonlySet<string> = new Set();
  const unsure: ReadonlySet<string> = known ? none : new Set(st.unsure ?? []);
  const unknownPos = known ? none : new Set(st.unknownPositions ?? []);
  const unknown = known ? none : new Set(st.unknownNodes ?? []);
  const doubtful: ReadonlySet<string> = known ? new Set([...(st.unsure ?? []), ...(st.unknownPositions ?? [])]) : none;
  const weak = new Set((st.weak ?? []).filter((id) => !unsure.has(id)));
  const bypassed = new Set(st.onBypass ?? []);
  const arcs: Arc[][] = topo.fixed.map((a) => a.slice());
  const closed = (id: string) => (unknownPos.has(id) || unsure.has(id) ? best : (st.switches[id] ?? model.nodes.get(id)!.node.normal ?? 'closed') === 'closed');
  const modeOf = (id: string): UpsMode => (unknown.has(id) ? 'off' : (st.ups[id] ?? 'inverter'));
  const bypassOf = (id: string) => at(id, topo.ownBypass.has(id) ? 'bypass' : 'input');
  const charged = (id: string): boolean => (!known && st.chargeUnsure?.includes(id) ? best : (st.batteries[id] ?? true));
  /** Power that comes to an item of unknown state may end there: only what gets to its supply side is certain. */
  const blocked = new Uint8Array(n);
  if (extent === 'least')
    for (const id of unknown) {
      const type = model.nodes.get(id)!.node.type;
      if (SWITCHING.has(type)) continue;
      const ends = model.terminals.get(id)!;
      for (const t of ends.length > 1 && type !== 'load' ? [T(id, 'load')] : ends) blocked[index.get(t)!] = 1;
    }
  // the other system calls these dead: nothing else counts as live because of them
  if (extent === 'least') for (const id of st.disputed ?? []) for (const t of model.terminals.get(id)!) if (!t.endsWith('#dc')) blocked[index.get(t)!] = 1;
  /** devices that may stand on any of their inputs */
  const choosers: { id: string; inputs: number[]; out: number }[] = [];

  for (const { node } of model.nodes.values()) {
    const id = node.id;
    if (SWITCHING.has(node.type)) {
      if (closed(id)) join(arcs, at(id, 'line'), at(id, 'load'), !isTie(model, id), id);
    } else if (node.type === 'transformer' || node.type === 'pdu') join(arcs, at(id, 'line'), at(id, 'load'), true);
    else if (node.type === 'ats' || node.type === 'sts') {
      const ends = node.type === 'ats' ? ['normal', 'emergency'] : ['s1', 's2'];
      if (unknown.has(id) || unsure.has(id) || (extent === 'least' && flipped.includes(id))) {
        if (best) choosers.push({ id, inputs: ends.map((k) => at(id, k)), out: at(id, 'load') });
        continue;
      }
      const p = st.transfer[id] === undefined ? ends[0]! : st.transfer[id];
      if (p) join(arcs, at(id, p), at(id, 'load'), true, id);
    } else if (node.type === 'ups') {
      if (unsure.has(id)) {
        const s = least?.senses.get(id);
        if (best && (bypassed.has(id) || !(s?.input || s?.battery))) choosers.push({ id, inputs: [bypassOf(id)], out: at(id, 'load') });
      } else if (modeOf(id) === 'bypass') join(arcs, bypassOf(id), at(id, 'load'), true, id);
    }
  }
  if (choosers.length) openChoosers(model, topo, st, arcs, choosers, unknown, alone ?? []);

  // ---------------------------------------------------------------- reach
  const reach: Map<string, boolean>[] = Array.from({ length: n }, () => new Map());
  const startOf = new Map<string, number>();
  /** every place where a source stands: a UPS has two, and what nobody knows may stand anywhere */
  const startsOf = new Map<string, number[]>();
  /**
   * `source|terminal` where the word of the other system that an item is energized gets only by going
   * backwards. What supplies that item is not known, so a device before it may not count on it: the
   * item may well be live because that very device has moved.
   */
  const loose = new Set<string>();
  /** per terminal: the last source that came here, by its number, and whether it came backwards. With many sources this is far quicker than to ask `reach`. */
  const lastHere = new Int32Array(n);
  const cameBack = new Uint8Array(n);
  let turn = 0;
  /** Forward paths first, so a terminal with any normal path is not called backfed. */
  const spread = (source: string, starts: number[], neverBackwards = false, stops: ReadonlySet<string> = none) => {
    const again = startOf.has(source);
    startOf.set(source, starts[0]!);
    startsOf.set(source, [...(startsOf.get(source) ?? []), ...starts]);
    turn++;
    const come = (i: number, back: boolean) => {
      lastHere[i] = turn;
      cameBack[i] = back ? 1 : 0;
      reach[i]!.set(source, back);
      queue.push(i);
    };
    const queue: number[] = [];
    for (const i of starts) if (!blocked[i] && lastHere[i] !== turn && !(again && reach[i]!.has(source))) come(i, false);
    for (const backwards of [false, true])
      for (let k = 0; k < queue.length; k++) {
        const i = queue[k]!;
        const rev = cameBack[i] === 1;
        for (const a of arcs[i]!) {
          if ((a.reverse && !backwards) || lastHere[a.to] === turn || blocked[a.to] || (again && reach[a.to]!.has(source))) continue;
          if (a.reverse && a.dev && stops.has(a.dev)) continue;
          come(a.to, !neverBackwards && (rev || a.reverse));
          if (neverBackwards && (backwards || loose.has(`${source}|${i}`))) loose.add(`${source}|${a.to}`);
        }
      }
  };

  const raw: string[] = [];
  const seeds: number[] = [];
  const maybe: number[] = [];
  for (const { node } of model.nodes.values()) {
    const id = node.id;
    if (node.type === 'utility' || node.type === 'generator') {
      if (unknown.has(id) || unsure.has(id) ? best : (st.sources[id] ?? node.type === 'utility')) {
        raw.push(id);
        seeds.push(at(id, 'out'));
        spread(id, [at(id, 'out')]);
      }
    } else if (node.type === 'battery') spread(id, [at(id, 'out')]);
    else if (unknown.has(id) && best) for (const t of model.terminals.get(id)!) maybe.push(index.get(t)!);
    // A battery holds voltage whatever its charge, also one inside the UPS cabinet.
    if (node.type === 'ups' && !topo.drawnBattery.has(id)) spread(id, [at(id, 'dc')]);
  }
  const byDepth = Object.keys(st.reported ?? {})
    .filter((id) => st.reported![id] === 'energized' && model.nodes.has(id))
    .sort((a, b) => model.nodes.get(a)!.depth - model.nodes.get(b)!.depth || (a < b ? -1 : 1));
  const reported: string[] = [];
  const bare: string[] = [];
  /** the terminals that a report of "energized" speaks of; a device that is open, or a load with two cords, leaves one of them open to doubt */
  const spokenOf = (id: string): { sure: number[]; doubt: number[]; asks: number[] } => {
    const all = model.terminals.get(id)!.map((t) => index.get(t)!);
    const type = model.nodes.get(id)!.node.type;
    if (SWITCHING.has(type)) return closed(id) ? { sure: [all[0]!], doubt: [], asks: all } : { sure: [], doubt: all, asks: all };
    if (CHOOSES.has(type)) return { sure: [at(id, 'load')], doubt: [], asks: [at(id, 'load')] };
    if (all.length > 1 && type === 'load') return { sure: [], doubt: all, asks: all };
    return { sure: [all[0]!], doubt: [], asks: all };
  };

  const counts = (source: string, i: number): boolean => !weak.has(source) && !(extent === 'least' && loose.has(`${source}|${i}`));
  const able = (i: number): boolean => [...reach[i]!.keys()].some((s) => counts(s, i));
  const ahead = (i: number): boolean => able(i) && [...reach[i]!].some(([s, back]) => !back && counts(s, i));
  /** what the other system calls energized may be energized by `self`, and then it proves nothing to `self` */
  const mayBeOwn = (source: string, self: string): boolean => !best && reported.includes(source) && model.terminals.get(source)!.some((t) => ownReach(self)[index.get(t)!]);
  /** Terminals where power from the output of this device may be now: through everything but a device that certainly stands open. */
  const ownReach = (self: string): Uint8Array => {
    const done = reachOfOwn.get(self);
    if (done) return done;
    const seen = new Uint8Array(n);
    const queue = [at(self, 'load')];
    while (queue.length) {
      const i = queue.pop()!;
      if (seen[i]) continue;
      seen[i] = 1;
      for (const x of topo.fixed[i]!) queue.push(x.to);
      const { node } = model.nodes.get(terminalNode(names[i]!))!;
      if (node.id === self || node.type === 'load') continue;
      if (SWITCHING.has(node.type) && !unsure.has(node.id) && !unknownPos.has(node.id) && !doubtful.has(node.id) && !closed(node.id)) continue;
      for (const t of model.terminals.get(node.id)!) if (!t.endsWith('#dc')) queue.push(index.get(t)!);
    }
    reachOfOwn.set(self, seen);
    return seen;
  };
  const reachOfOwn = new Map<string, Uint8Array>();
  const proven = (i: number, self: string): boolean => [...reach[i]!.keys()].some((s) => counts(s, i) && !mayBeOwn(s, self));

  // ---------------------------------------------------------------- UPS
  const running = new Set<string>();
  /** UPS whose bypass opened in this pass, because its supply is gone. What came through it before is still in `reach`. */
  const letGo = new Set<string>();
  const ready = (id: string): boolean =>
    topo.drawnBattery.has(id) ? [...reach[at(id, 'dc')]!.keys()].some((s) => model.nodes.get(s)?.node.type === 'battery' && charged(s)) : charged(id);
  /** The source comes to this terminal by another way than through `self`: for a UPS, through its bypass. Else the UPS would go off its bypass for a supply that is gone when it does. */
  const without = (self: string, source: string, terminal: number): boolean => {
    if (topo.upsIds.includes(self) && !letGo.has(self) && !arcs[bypassOf(self)]!.some((a) => a.dev === self)) return true;
    const seen = new Uint8Array(n);
    const queue = (startsOf.get(source) ?? []).filter((i) => !blocked[i]);
    while (queue.length) {
      const i = queue.pop()!;
      if (i === terminal) return true;
      if (seen[i]) continue;
      seen[i] = 1;
      for (const a of arcs[i]!) if (a.dev !== self && !a.ups && !blocked[a.to]) queue.push(a.to);
    }
    return false;
  };
  /** Good supply at a terminal of `self`, other than what `self` feeds into it, directly or by way of another UPS. */
  const supplied = (terminal: number, self: string, seen: Set<string> = new Set([self]), noWord = false): boolean => {
    for (const s of reach[terminal]!.keys()) {
      if (seen.has(s) || !counts(s, terminal) || !without(self, s, terminal) || (noWord && reported.includes(s))) continue;
      if (!isName(s) && s !== MAYBE) {
        if (noWord) continue;
        // some input of a device that may stand on either, or the supply of a bypass: it must not come from `self`
        const by = s.slice(MAYBE.length);
        if (topo.upsIds.includes(by) ? by !== self && !(canFeed(model, topo, self, by) && canFeed(model, topo, by, self)) : !canFeed(model, topo, self, self)) return true;
        continue;
      }
      if (mayBeOwn(s, self)) continue;
      if (!running.has(s) || (unsure.has(s) ? best : modeOf(s) === 'battery')) return true;
      // one that is on its battery, or goes to it without a break. Two that feed each other prove nothing.
      if ((unsure.has(s) || st.ride) && ready(s) && !(canFeed(model, topo, self, s) && canFeed(model, topo, s, self))) return true;
      seen.add(s);
      if (supplied(at(s, 'input'), self, seen, noWord) || ((unsure.has(s) || st.ride) && supplied(bypassOf(s), self, seen, noWord))) return true;
    }
    return false;
  };
  const steady = (i: number, self: string): boolean => {
    if (!reported.length) return true;
    if (topo.upsIds.includes(self)) return supplied(i, self, new Set([self]), true);
    return [...reach[i]!.keys()].some(
      (s) => isName(s) && counts(s, i) && !reported.includes(s) && (!running.has(s) || ready(s) || supplied(at(s, 'input'), s, new Set([s]), true)),
    );
  };
  /** Whether a UPS gives power at its output, and whether that has a name: its own, or that of whatever feeds the bypass. */
  const gives = (id: string, input: boolean): 'itself' | 'someone' | null => {
    const mode = modeOf(id);
    // `most`: whatever it does, it may give power
    if (unknown.has(id)) return 'itself';
    if (unsure.has(id)) {
      if (input || ready(id)) return bypassed.has(id) && !best ? 'someone' : 'itself';
      return !best && supplied(bypassOf(id), id) ? 'someone' : null;
    }
    if ((mode === 'inverter' && input) || (mode === 'battery' && ready(id))) return 'itself';
    // between losing one supply and taking the next there is no break
    if (st.ride && mode !== 'bypass' && (input || ready(id) || supplied(bypassOf(id), id))) return 'itself';
    return null;
  };
  /** `last`: every source is in, so a bypass without power is gone */
  const settleUps = (last = false) => {
    for (let changed = true; changed; ) {
      changed = false;
      for (const id of topo.upsIds) {
        const mode = modeOf(id);
        // one that runs on its battery may get its input from a UPS that starts after it
        const powered = reach[at(id, 'dc')]!.has(id) || reach[at(id, 'dc')]!.has(MAYBE + id);
        // one that is off and in doubt may still be off
        if (!best && (unknown.has(id) || mode === 'off')) continue;
        if (mode === 'off' && !unknown.has(id) && !unsure.has(id)) continue;
        if (running.has(id) && powered) continue;
        const input = supplied(at(id, 'input'), id);
        // the rectifier keeps the DC link up, also while the load is on the static bypass, and whoever feeds the input
        if (reach[at(id, 'input')]!.size && !powered) spread(unsure.has(id) && !best ? MAYBE + id : id, [at(id, 'dc')]);
        if (running.has(id)) continue;
        const how = gives(id, input);
        if (!how) continue;
        running.add(id);
        const out = at(id, 'load');
        spread(how === 'itself' ? id : MAYBE + id, [out]);
        if (how === 'itself') startOf.set(id, out);
        else seeds.push(out);
        changed = true;
      }
      // it takes whichever input is good, and one of them certainly is
      if (extent === 'least')
        for (const id of either) {
          const out = at(id, 'load');
          if (reach[out]!.has(MAYBE + id) || !['s1', 's2'].some((k) => able(at(id, k)))) continue;
          spread(MAYBE + id, [out]);
          seeds.push(out);
          changed = true;
        }
      if (changed || !st.ride || !last) continue;
      // a bypass that is gone: the inverter takes over without a break
      for (const id of topo.upsIds) {
        if (modeOf(id) !== 'bypass' || running.has(id) || unsure.has(id) || unknown.has(id) || supplied(bypassOf(id), id)) continue;
        if (!supplied(at(id, 'input'), id) && !ready(id)) continue;
        running.add(id);
        letGo.add(id);
        // its bypass opens, so that the inverter does not feed back into the dead supply
        for (const i of [bypassOf(id), at(id, 'load')]) arcs[i] = arcs[i]!.filter((a) => a.dev !== id);
        // its bypass may still be there: then it is live from that, and not from the inverter
        spread(extent === 'least' ? MAYBE + id : id, [at(id, 'load')]);
        if (extent !== 'least') startOf.set(id, at(id, 'load'));
        changed = true;
      }
    }
  };
  /** static switches that may stand on either input */
  const either = [...unsure, ...(extent === 'least' ? flipped : [])].filter((id) => !unknown.has(id) && model.nodes.get(id)?.node.type === 'sts');
  if (st.undrawn ? st.undrawn === 'live' : best) maybe.push(...topo.undrawn);
  if (maybe.length) spread(MAYBE, maybe);
  settleUps();
  for (const id of byDepth) {
    const { sure, doubt, asks } = spokenOf(id);
    if (!asks.some((i) => reach[i]!.size)) bare.push(id);
    if (asks.some((i) => reach[i]!.size)) {
      // a source that may be there explains it on one side; while none is certain, it may as well be the other side
      const rest = best && doubt.length && !asks.some((i) => least!.reach[i]!.size) ? doubt.filter((i) => !reach[i]!.size) : [];
      if (!rest.length) continue;
      seeds.push(...rest);
      spread(MAYBE, rest);
      settleUps();
      continue;
    }
    const starts = best ? [...sure, ...doubt] : sure;
    if (!starts.length) continue;
    if (!best && st.oldWords?.includes(id)) continue;
    reported.push(id);
    seeds.push(...starts);
    // Where something that is possible explains the word, that is what feeds the item. A transfer switch that stands
    // in doubt before it does not feed it from behind, so its other sources do not live on this word.
    spread(id, starts, true, known && most && !most.reported.includes(id) ? doubtful : none);
    settleUps();
  }
  if (best && choosers.length && !alone && reported.length) return pass(model, topo, st, extent, { ...hints, alone: reported });
  if (st.ride) settleUps(true);
  if (st.ride)
    for (const id of topo.staticIds) {
      const on = st.transfer[id] === 's2' ? 's2' : 's1';
      const other = on === 's1' ? 's2' : 's1';
      if (unknown.has(id) || unsure.has(id) || flipped.includes(id) || able(at(id, on)) || !able(at(id, other))) continue;
      // in `least` its own source is not certain, which is less than lost: it stands on one of the two
      return pass(model, topo, extent === 'least' ? st : { ...st, transfer: { ...st.transfer, [id]: other } }, extent, { ...hints, flipped: [...flipped, id] });
    }
  const senses = new Map(topo.upsIds.map((id) => [id, { input: supplied(at(id, 'input'), id), bypass: supplied(at(id, 'bypass'), id), battery: ready(id) }]));

  // ---------------------------------------------------------------- load estimate
  // Every terminal takes its load from the terminals one step nearer to a source. The steps count
  // through a running UPS too, so the load of a loop, such as a UPS with its maintenance bypass
  // closed, comes down once and never runs in a circle.
  for (const id of topo.upsIds) if (running.has(id) && modeOf(id) === 'inverter') arcs[at(id, 'input')]!.push({ to: at(id, 'load'), reverse: false, ups: true });
  const dist = new Float64Array(n).fill(Infinity);
  const forward = new Uint8Array(n);
  // Only where a source came: the word that an item is energized does not get back through a transfer switch in doubt,
  // and nothing gets past an item that the other system calls dead.
  const goes = (i: number) => dist[i] === Infinity && reach[i]!.size > 0;
  const flood = (from: number[]) => {
    let queue: number[] = [];
    for (const i of from)
      if (goes(i)) {
        dist[i] = 0;
        queue.push(i);
      }
    if (!queue.length) return;
    for (const backwards of [false, true]) {
      if (backwards) queue = order(dist).reverse();
      for (let k = 0; k < queue.length; k++) {
        const i = queue[k]!;
        for (const a of arcs[i]!) {
          if ((a.reverse && !backwards) || !goes(a.to)) continue;
          dist[a.to] = dist[i]! + 1;
          if (!backwards) forward[a.to] = 1;
          queue.push(a.to);
        }
      }
    }
  };
  for (const id of topo.upsIds) {
    if (running.has(id) && modeOf(id) === 'battery') seeds.push(at(id, 'load'));
    if (modeOf(id) !== 'off' && senses.get(id)!.input) seeds.push(at(id, 'dc'));
  }
  flood([...seeds, ...maybe]);
  // a battery gives current only where no rectifier holds the DC side up
  for (const { node } of model.nodes.values()) if (node.type === 'battery') flood([at(node.id, 'out')]);

  const kw = new Float64Array(n);
  const kvar = new Float64Array(n);
  const kvarGiven = new Float64Array(n);
  const blank = new Uint8Array(n);
  const arcKw = new Map<string, number>();
  const arcKva = new Map<string, number>();
  const draw = (i: number, p: number, pf: number, given: boolean) => {
    kw[i]! += p;
    kvar[i]! += p * kvarPerKw(pf);
    if (given) kvarGiven[i]! += p * kvarPerKw(pf);
  };
  for (const info of model.nodes.values()) {
    const { node } = info;
    if (node.type === 'load') {
      const p = st.loads[node.id] ?? ratedLoadKw(info) ?? 0;
      const { pf, given } = loadPf(info);
      const live = model.terminals
        .get(node.id)!
        .map((t) => index.get(t)!)
        .filter((i) => dist[i]! < Infinity);
      for (const i of live) draw(i, p / live.length, pf, given);
      if (!p && ratedLoadKw(info) === null) for (const i of live) blank[i] = 1;
    }
    // panels and distribution units drawn without their loads count at their own rated load
    if ((node.type === 'panel' || node.type === 'pdu') && node.rating?.kw && !model.outgoing.get(node.id)!.length) {
      const i = index.get(model.terminals.get(node.id)![0]!)!;
      if (dist[i]! < Infinity) draw(i, node.rating.kw, node.rating.pf ?? DEFAULT_PF, !!node.rating.pf);
    } else if ((node.type === 'panel' || node.type === 'pdu') && !model.outgoing.get(node.id)!.length) blank[index.get(model.terminals.get(node.id)![0]!)!] = 1;
    if (node.type === 'ups' && st.chargeKw?.[node.id] && dist[at(node.id, 'input')]! < Infinity) draw(at(node.id, 'input'), st.chargeKw[node.id]!, UPS_INPUT_PF, true);
  }
  const parents: Feeder[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++)
    for (const a of arcs[i]!) if (dist[i]! < Infinity && dist[a.to]! === dist[i]! + 1 && (!a.reverse || !forward[a.to])) parents[a.to]!.push({ i, ups: !!a.ups });
  const far = order(dist);
  for (const i of far) {
    const ps = parents[i]!;
    if (!ps.length || (kw[i] === 0 && kvar[i] === 0 && !blank[i])) continue;
    if (blank[i]) for (const from of ps) blank[from.i] = 1;
    const p = kw[i]! / ps.length;
    const q = kvar[i]! / ps.length;
    for (const from of ps) {
      if (from.ups) {
        draw(from.i, (p / UPS_EFF) * (st.walkIn?.[terminalNode(names[i]!)] ?? 1), UPS_INPUT_PF, true);
        continue;
      }
      kw[from.i]! += p;
      kvar[from.i]! += q;
      kvarGiven[from.i]! += kvarGiven[i]! / ps.length;
      const k = `${from.i}>${i}`;
      arcKw.set(k, (arcKw.get(k) ?? 0) + p);
      arcKva.set(k, (arcKva.get(k) ?? 0) + Math.hypot(p, q));
    }
  }
  return {
    arcs,
    reach,
    raw,
    reported,
    bare,
    blocked,
    without,
    startOf,
    senses,
    flipped,
    able,
    ahead,
    proven,
    steady,
    dist,
    kw,
    kvar,
    kvarGiven,
    blank,
    order: far,
    parents,
    arcKw,
    arcKva,
  };
}
/**
 * Join every input of a device that may stand on any of them to its output. It stands on one at a
 * time, so power never comes in at one input and leaves at another. It gets back out of an input only
 * when the output has a source of its own beyond this device.
 */
function openChoosers(
  model: Model,
  topo: Topology,
  st: ElectricalState,
  arcs: Arc[][],
  choosers: { id: string; inputs: number[]; out: number }[],
  unknown: ReadonlySet<string>,
  /** items that are a source by the word of the other system alone */
  alone: readonly string[],
): void {
  const at = (id: string, end: string) => topo.index.get(T(id, end))!;
  const starts = [...topo.undrawn];
  for (const { node } of model.nodes.values()) {
    if (node.type === 'utility' || node.type === 'generator') {
      if (unknown.has(node.id) || st.unsure?.includes(node.id) || (st.sources[node.id] ?? node.type === 'utility')) starts.push(at(node.id, 'out'));
    } else if (node.type === 'battery') starts.push(at(node.id, 'out'));
    else if (node.type === 'ups') starts.push(at(node.id, 'load'), at(node.id, 'dc'));
    if (unknown.has(node.id) || alone.includes(node.id)) for (const t of model.terminals.get(node.id)!) starts.push(topo.index.get(t)!);
  }
  for (const c of choosers) for (const i of c.inputs) arcs[i]!.push({ to: c.out, reverse: false, dev: c.id });
  const reaches = (c: (typeof choosers)[number]): boolean => {
    // the inverter of a UPS on bypass is not a source beside it
    const own = model.nodes.get(c.id)!.node.type === 'ups';
    const seen = new Uint8Array(topo.names.length);
    const queue = starts.filter((i) => !own || i !== c.out);
    for (const i of queue) seen[i] = 1;
    while (queue.length)
      for (const a of arcs[queue.pop()!]!) {
        if (seen[a.to] || a.dev === c.id) continue;
        seen[a.to] = 1;
        queue.push(a.to);
      }
    return !!seen[c.out];
  };
  let left = choosers;
  for (let moved = true; moved; ) {
    moved = false;
    for (const c of left) {
      if (!reaches(c)) continue;
      for (const i of c.inputs) arcs[c.out]!.push({ to: i, reverse: true, dev: c.id });
      left = left.filter((x) => x !== c);
      moved = true;
    }
  }
}

/** Reached terminals, the farthest from a source first. */
const order = (dist: Float64Array): number[] => {
  const out: number[] = [];
  for (let i = 0; i < dist.length; i++) if (dist[i]! < Infinity) out.push(i);
  return out.sort((a, b) => dist[b]! - dist[a]! || a - b);
};

// ------------------------------------------------------------------ the answer

/** The passes for a state, the least certain one first. One is enough while nothing is open to doubt. */
function passesOf(model: Model, topo: Topology, st: ElectricalState): Pass[] {
  const doubt = st.unknownPositions?.length || st.unknownNodes?.length || st.unsure?.length || st.chargeUnsure?.length || st.disputed?.length;
  const reported = Object.values(st.reported ?? {}).includes('energized');
  if (!doubt && !reported && !(topo.undrawn.length && !st.undrawn)) return [pass(model, topo, st, 'known')];
  const least = pass(model, topo, st, 'least');
  const most = pass(model, topo, st, 'most', { least });
  return [least, most, ...(doubt ? [pass(model, topo, st, 'known', { most })] : [])];
}

export function solve(model: Model, st: ElectricalState): Solution {
  const topo = topologyOf(model);
  return answer(model, topo, st, passesOf(model, topo, st));
}
function answer(model: Model, topo: Topology, st: ElectricalState, passes: readonly Pass[]): Solution {
  const low = passes[0]!;
  const { nodes, edges } = results(model, topo, st, passes);
  const undrawn = undrawnItems(model);
  return { nodes, edges, findings: findings(model, topo, st, nodes, low, passes[1] ?? low, passes[2] ?? low, new Set(st.unsure ?? []), undrawn), reported: low.reported, undrawn };
}

/** true and false are certain; null: nobody knows. */
export type Sure = boolean | null;
/** What the controllers in the plant go by. */
export interface Survey {
  /** the plant if everything is as it was last known */
  known: Record<string, NodeSolution>;
  /** what `known` finds, by the same questions as below */
  here: Senses<boolean>;
  /** what is certain whatever the unknown things did */
  sure: Senses<Sure>;
  /**
   * Whether this static switch changes over. Afterwards nobody can see that from its inputs: the one that
   * is gone may be live again from its own output. null: that depends on something that is not certain.
   */
  changesOver(sts: string): Sure;
  /** the same, if everything is as it was last known */
  changesHere(sts: string): boolean;
  /** whether this static switch finds good power at one of its sources, other than what it may feed there itself */
  holds(sts: string, end: string): Sure;
  /** whether what is good at this input of a UPS or a static switch has been there without a break, and is not only the word of the other system */
  steady(id: string, end: string): boolean;
  /** nodes that a UPS may feed, as far as the next UPS */
  reachOf(ups: string): string[];
  /** items that the other system calls energized, and for which there is no source even in what is possible */
  unexplained: readonly string[];
  /** items for which nothing speaks but the word of the other system, if there is one: with everything as it was last known, and with everything that is possible */
  bare: { known: ReadonlySet<string>; most: ReadonlySet<string> };
  /** the smallest load that is on this UPS while it runs on its battery, in kW: what certainly hangs on its output, and on nothing else that may be live */
  leastLoad(ups: string): number;
  /** the answer to show. Ask for it only when nothing changes over any more. */
  show(st: ElectricalState): Solution;
}
export interface Senses<A> {
  live(id: string, end: string): A;
  /** live from a source that is strong enough to work with */
  good(id: string, end: string): A;
  /** the same, and not only backwards from the load side */
  supply(id: string, end: string): A;
  /** what a UPS finds, leaving out what it feeds itself */
  ups(id: string, what: 'input' | 'bypass' | 'battery'): A;
  /** live from something else than another UPS, so that a battery may fill from it */
  root(id: string, end: string): A;
  /** this source reaches it */
  from(id: string, end: string, source: string): A;
}

/** Look at the plant with the eyes of its controllers. A part whose source is not drawn counts as supplied: somebody left the source out. */
export function survey(model: Model, st: ElectricalState): Survey {
  const topo = topologyOf(model);
  const ways: ElectricalState = { ...st, undrawn: 'live', ride: true };
  const passes = passesOf(model, topo, ways);
  const known = passes[2] ?? (passes.length === 1 ? passes[0]! : pass(model, topo, ways, 'known', { most: passes[1] }));
  const one = <A>(ask: (f: (p: Pass) => boolean) => A): Senses<A> => {
    const at = (id: string, end: string) => topo.index.get(T(id, end))!;
    return {
      live: (id, end) => ask((p) => p.reach[at(id, end)]!.size > 0),
      good: (id, end) => ask((p) => p.able(at(id, end))),
      supply: (id, end) => ask((p) => p.ahead(at(id, end))),
      ups: (id, what) => ask((p) => p.senses.get(id)![what]),
      from: (id, end, source) => ask((p) => p.reach[at(id, end)]!.has(source)),
      // what the other system calls energized may itself live on a battery: that is no mains for certain
      root: (id, end) =>
        ask((p) => [...p.reach[at(id, end)]!.keys()].some((x) => (isName(x) ? !topo.upsIds.includes(x) && !(p === passes[0] && p.reported.includes(x)) : x === MAYBE))),
    };
  };
  // where the plant itself, as last known, finds something else than the other system says, a device here would not do what the one on site does
  const sure = (f: (p: Pass) => boolean): Sure => {
    const least = f(passes[0]!);
    return least === f(passes[1] ?? passes[0]!) && least === f(known) ? least : null;
  };
  return {
    known: results(model, topo, ways, [known]).nodes,
    here: one((f) => f(known)),
    sure: one<Sure>(sure),
    changesOver: (id) => {
      const all = [...passes, known].map((p) => p.flipped.includes(id));
      return all.every((x) => x === all[0]) ? all[0]! : null;
    },
    changesHere: (id) => known.flipped.includes(id),
    holds: (id, end) => sure((p) => p.proven(topo.index.get(T(id, end))!, id)),
    steady: (id, end) => passes[0]!.steady(topo.index.get(T(id, end))!, id),
    reachOf: (ups) => {
      const most = passes[1] ?? passes[0]!;
      const out = new Set<string>();
      most.reach.forEach((by, i) => by.has(ups) && out.add(terminalNode(topo.names[i]!)));
      return [...out].filter((id) => id !== ups);
    },
    unexplained: (passes[1] ?? passes[0]!).reported,
    get bare() {
      return { known: bareIn(model, topo, ways, known), most: bareIn(model, topo, ways, passes[1] ?? passes[0]!) };
    },
    leastLoad: (ups) => leastLoad(model, topo, ways, passes[0]!, passes[1] ?? passes[0]!, ups),
    show: (now) => (topo.undrawn.length ? solve(model, now) : answer(model, topo, now, passes)),
  };
}

/** See `Survey.bare`. */
function bareIn(model: Model, topo: Topology, st: ElectricalState, p: Pass): Set<string> {
  const out = new Set(p.bare);
  for (const { node } of model.nodes.values()) {
    if (st.reported?.[node.id] === 'energized') continue;
    const asks = CHOOSES.has(node.type) ? [T(node.id, 'load')] : model.terminals.get(node.id)!;
    if (!asks.some((t) => p.reach[topo.index.get(t)!]!.size)) out.add(node.id);
  }
  return out;
}

/** See `Survey.leastLoad`. */
function leastLoad(model: Model, topo: Topology, st: ElectricalState, least: Pass, most: Pass, ups: string): number {
  const seen = new Uint8Array(topo.names.length);
  const queue = [topo.index.get(T(ups, 'load'))!];
  const own = new Set([ups, MAYBE + ups]);
  let sum = 0;
  while (queue.length) {
    const i = queue.pop()!;
    if (seen[i] || least.blocked[i]) continue;
    seen[i] = 1;
    for (const a of least.arcs[i]!) if (!a.ups && a.dev !== ups) queue.push(a.to);
    const info = model.nodes.get(terminalNode(topo.names[i]!))!;
    const { node } = info;
    const ends = model.terminals.get(node.id)!.map((t) => topo.index.get(t)!);
    const carries = node.type === 'load' || ((node.type === 'panel' || node.type === 'pdu') && !model.outgoing.get(node.id)!.length && i === ends[0]);
    if (!carries || [...most.reach[i]!.keys()].some((s) => !own.has(s) && most.without(ups, s, i))) continue;
    if (node.type !== 'load') sum += node.rating?.kw ?? 0;
    // a load with two cords takes a part from each that is live
    else sum += (st.loads[node.id] ?? ratedLoadKw(info) ?? 0) / Math.max(1, ends.filter((k) => most.reach[k]!.size).length);
  }
  return sum;
}

/** Items of which every terminal is without a source in the drawing. */
export function undrawnItems(model: Model): string[] {
  const topo = topologyOf(model);
  if (!topo.undrawn.length) return [];
  const without = new Set(topo.undrawn);
  return [...model.nodes.keys()].filter((id) => model.terminals.get(id)!.every((t) => without.has(topo.index.get(t)!)));
}
const round = (v: number) => Math.round(v * 10) / 10;

/** The names in a set of sources, sorted. Terminals side by side mostly have the same ones, and then get the same list. */
function namesOf(): (reach: ReadonlyMap<string, boolean>) => string[] {
  let before: ReadonlyMap<string, boolean> = new Map();
  let list: string[] = [];
  return (reach) => {
    if (reach === before) return list;
    if (reach.size === before.size) {
      const other = before.keys();
      let same = true;
      for (const x of reach.keys())
        if (x !== other.next().value) {
          same = false;
          break;
        }
      if (same) return list;
    }
    before = reach;
    return (list = [...reach.keys()].filter(isName).sort());
  };
}
/** All the names of a few lists, each once, sorted. */
const together = (lists: readonly string[][]): string[] => {
  const [first = []] = lists;
  return lists.every((x) => x === first) ? first : [...new Set(lists.flat())].sort();
};
const allBack = (reach: ReadonlyMap<string, boolean>): boolean => {
  for (const back of reach.values()) if (!back) return false;
  return true;
};
const NOTHING: ReadonlyMap<string, boolean> = new Map();

/**
 * Where nobody knows the power although every pass finds one. A pass gives the load behind a static switch
 * to one of its sources, and what a UPS takes from its input is the same in all of them. Where such a switch may
 * stand on either source, or where the draw of a UPS is not known, this follows the load up to the sources by
 * every way that a pass takes. Where both inputs of a switch come from the same place, that place carries the
 * load in either case, and there it is known.
 */
function hazyPower(model: Model, topo: Topology, st: ElectricalState, passes: readonly Pass[]): { at: Uint8Array; lines: ReadonlySet<string> } {
  const n = topo.names.length;
  const hazy = new Uint8Array(n);
  const lines = new Set<string>();
  const at = (id: string, end: string) => topo.index.get(T(id, end))!;
  /** the share of a load at terminal `from` that each terminal carries */
  const up = (p: Pass, from: number): Float64Array => {
    const share = new Float64Array(n);
    share[from] = 1;
    for (const i of p.order) if (share[i]) for (const x of p.parents[i]!) share[x.i]! += (share[i]! / p.parents[i]!.length) * (x.ups ? 1 / UPS_EFF : 1);
    return share;
  };
  const mark = (p: Pass, share: (i: number) => number) => {
    for (let i = 0; i < n; i++) {
      if (Math.abs(share(i)) < 1e-9) continue;
      hazy[i] = 1;
      for (const x of p.parents[i]!) if (!x.ups) lines.add(`${x.i}>${i}`);
    }
  };
  const inDoubt = (type: string) => (st.unsure ?? []).filter((id) => model.nodes.get(id)?.node.type === type);
  for (const id of new Set([...(st.drawUnsure ?? []), ...inDoubt('ups')]))
    for (const p of passes)
      for (const end of ['input', 'bypass']) {
        const i = at(id, end);
        if (p.dist[i] === Infinity) continue;
        const share = up(p, i);
        mark(p, (k) => share[k]!);
      }
  // Where something else is joined to the output, such as a closed maintenance bypass or a tie, either of the two may
  // carry the load. No pass has to show that, so every way to what hangs on the output counts.
  for (const id of ['ups', 'sts', 'ats'].flatMap(inDoubt)) {
    const out = at(id, 'load');
    if (!passes.some((p) => [...p.reach[out]!.keys()].some((x) => x !== id && x !== MAYBE + id && p.without(id, x, out)))) continue;
    hazy[out] = 1;
    const p = passes[1] ?? passes[0]!;
    const ahead = p.arcs.map((all) => all.filter((x) => !x.reverse && !x.ups).map((x) => x.to));
    const before: number[][] = p.arcs.map(() => []);
    ahead.forEach((all, i) => all.forEach((to) => before[to]!.push(i)));
    const behind = new Set([out]);
    for (const i of behind) for (const to of ahead[i]!) behind.add(to);
    // from the output to where the other way joins it: there the power may go either way, or out again over that way
    const joined = new Set([...behind].filter((i) => before[i]!.some((j) => !behind.has(j))));
    for (const i of joined) for (const j of before[i]!) if (behind.has(j)) joined.add(j);
    for (const i of joined) hazy[i] = 1;
    const ways = new Set(behind);
    for (const i of ways)
      for (const j of before[i]!) {
        ways.add(j);
        if (behind.has(j) && !(joined.has(j) && joined.has(i)) && j !== out) continue;
        hazy[j] = 1;
        lines.add(`${j}>${i}`);
      }
  }
  // a breaker that may be closed between two live sides, such as one of two sets on a bus, may take over a part of what the others carry
  const [least, most] = [passes[0]!, passes[1] ?? passes[0]!];
  for (const { node } of model.nodes.values()) {
    if (!SWITCHING.has(node.type)) continue;
    const ends = [at(node.id, 'line'), at(node.id, 'load')];
    const may = (p: Pass) => p.arcs[ends[0]!]!.some((x) => x.dev === node.id);
    if (!may(most) || may(least) || !ends.every((i) => [...most.reach[i]!.keys()].some((x) => most.without(node.id, x, i)))) continue;
    for (const i of ends) {
      const share = up(most, i);
      mark(most, (k) => share[k]!);
    }
  }
  let left = [...inDoubt('sts'), ...inDoubt('ats')];
  for (let moved = true; moved && left.length; ) {
    moved = false;
    for (const id of left) {
      const out = at(id, 'load');
      if (!hazy[out] && !passes.some((p) => p.kw[out]! > 0 || p.blank[out])) continue;
      // one that stands before it may now have a load of which nothing was known
      const either = model.nodes.get(id)!.node.type === 'sts';
      for (const p of passes) {
        const [one, two] = [up(p, at(id, either ? 's1' : 'normal')), up(p, at(id, either ? 's2' : 'emergency'))];
        // a transfer switch may stand between its sources too
        mark(p, (k) => (either ? one[k]! - two[k]! : one[k]! + two[k]!));
      }
      left = left.filter((x) => x !== id);
      moved = true;
    }
  }
  return { at: hazy, lines };
}

/** what gives power by itself. Anything else in a list of sources is there by the word of the other system. */
const SOURCES: ReadonlySet<string> = new Set(['utility', 'generator', 'ups', 'battery']);

function results(model: Model, topo: Topology, st: ElectricalState, passes: readonly Pass[]): Pick<Solution, 'nodes' | 'edges'> {
  const { index, names } = topo;
  const low = passes[0]!;
  const listOf = namesOf();
  const terms: TerminalState[] = names.map((t, i) => {
    const live = passes.some((p) => p.reach[i]!.size > 0);
    const certain = live && passes.every((p) => p.reach[i]!.size > 0);
    const sure = certain ? low.reach[i]! : NOTHING;
    const info = model.nodes.get(terminalNode(t))!;
    const v = live && !topo.dc[i] ? (t.endsWith('#load') || t.endsWith('#out') ? info.vLoad : info.vLine) : 0;
    // with a normal path that is only possible, nobody knows that the power comes backwards
    const reverse = sure.size > 0 && passes.every((p) => allBack(p.reach[i]!));
    return { live, unknown: live && !certain, reverse, sources: listOf(sure), v };
  });
  // The other system calls these dead and the model does not. Of the two mistakes, live is the one that nobody is hurt by.
  const last = passes[2] ?? low;
  for (const id of st.disputed ?? [])
    for (const t of model.terminals.get(id)!) {
      const i = index.get(t)!;
      if (last.reach[i]!.size) terms[i] = { ...terms[i]!, unknown: false, sources: listOf(last.reach[i]!) };
    }
  /** the largest of the answers: what is not known never makes a load look smaller */
  const larger = (i: number): Pass => {
    let best = low;
    for (const p of passes) if (p.kw[i]! > best.kw[i]!) best = p;
    return best;
  };

  const hazy = hazyPower(model, topo, st, passes);
  const high = passes[1] ?? low;
  /** this end of a line stands at a device that is open for certain, so nothing flows there */
  const shut = (end: number, other: number): boolean => SWITCHING.has(model.nodes.get(terminalNode(names[end]!))!.node.type) && high.arcs[end]!.every((x) => x.to === other);
  /** lines that carry nothing, whatever is unknown */
  const idle = new Set<string>();

  const edges: Record<string, EdgeSolution> = {};
  for (const l of model.links) {
    const e = l.edge;
    const a = index.get(l.a)!;
    const b = index.get(l.b)!;
    const ta = terms[a]!;
    const tb = terms[b]!;
    const p = larger(b);
    const [fwd, back] = [`${a}>${b}`, `${b}>${a}`];
    const goes = (p.arcKw.get(fwd) ?? 0) >= (p.arcKw.get(back) ?? 0) ? fwd : back;
    const still = shut(a, b) || shut(b, a);
    const kw = still ? 0 : (p.arcKw.get(goes) ?? 0);
    const from = model.nodes.get(e.from)!;
    const to = model.nodes.get(e.to)!;
    const live = ta.live || tb.live;
    const unknown = live && ta.unknown && tb.unknown;
    // the current of a single-phase load is the same all along its cable
    const va = (to.phases === 1 ? to.vaLine : from.vaLoad) || to.vaLine;
    if (still) idle.add(e.id);
    /** the power from `a` to `b`, or null where a part of it has no number */
    const net = (x: Pass): number | null => {
      const blank = [
        [a, b],
        [b, a],
      ].some(([i, j]) => x.blank[j!] && x.parents[j!]!.some((f) => f.i === i));
      return blank ? null : (x.arcKw.get(fwd) ?? 0) - (x.arcKw.get(back) ?? 0);
    };
    const said = net(p);
    // with no load on it, the direction still comes from which end the source reaches first
    const flow = !live || unknown ? 0 : kw > 0 ? (goes === fwd ? 1 : -1) : low.dist[a]! < low.dist[b]! ? 1 : low.dist[a]! > low.dist[b]! ? -1 : 0;
    edges[e.id] = {
      id: e.id,
      live,
      status: !live ? 'dead' : unknown ? 'unknown' : ta.reverse ? 'backfed' : 'energized',
      sources: together([ta.sources, tb.sources]),
      v: ta.v || tb.v,
      kw: round(kw),
      kwKnown:
        !live ||
        idle.has(e.id) ||
        (!unknown &&
          !hazy.lines.has(fwd) &&
          !hazy.lines.has(back) &&
          said !== null &&
          passes.every((x) => {
            const other = net(x);
            return other !== null && Math.abs(other - said) < 0.05;
          })),
      amps: va > 0 && !topo.dc[b] && !still ? round(((p.arcKva.get(goes) ?? 0) * 1000) / va) : 0,
      flow,
    };
  }

  const nodes: Record<string, NodeSolution> = {};
  for (const info of model.nodes.values()) {
    const { node } = info;
    const id = node.id;
    const all = model.terminals.get(id)!.map((t) => ({ name: t.slice(id.length + 1), i: index.get(t)! }));
    const terminals = Object.fromEntries(all.map((t) => [t.name, terms[t.i]!]));
    const ends = Object.values(terminals);
    const sure = ends.filter((t) => t.live && !t.unknown);
    const out = terminals.load;
    let status: Status;
    if (!sure.length) status = ends.some((t) => t.live) ? 'unknown' : 'dead';
    else if (node.type === 'load') status = 'energized';
    else if (node.type === 'ats' || node.type === 'sts' || node.type === 'ups')
      // these switch between inputs: what counts is the output. A UPS without a supply still has a live battery in it.
      status = !sure.includes(out!) ? 'split' : out!.reverse ? 'backfed' : 'energized';
    else if (sure.length < ends.length) status = 'split';
    else status = sure.every((t) => t.reverse) ? 'backfed' : 'energized';
    const ac = all.filter((t) => t.name !== 'dc');
    const sources = together(ac.filter((t) => sure.includes(terms[t.i]!)).map((t) => terms[t.i]!.sources));

    // where the node carries most
    let i = node.type === 'ups' ? index.get(T(id, 'load'))! : ac[0]!.i;
    if (node.type !== 'ups') for (const t of ac) if (larger(t.i).kw[t.i]! > larger(i).kw[i]!) i = t.i;
    const p = larger(i);
    let kw = p.kw[i]!;
    let kva = Math.hypot(kw, p.kvar[i]!);
    let kvaGiven = Math.hypot(kw, p.kvarGiven[i]!);
    if (node.type === 'load' && ends.some((t) => t.live)) {
      kw = st.loads[id] ?? ratedLoadKw(info) ?? 0;
      const { pf, given } = loadPf(info);
      kva = kw / pf;
      kvaGiven = given ? kva : kw;
    }
    const va = topo.dc[i] ? 0 : (out?.live ? info.vaLoad : ac.some((t) => terms[t.i]!.live) ? info.vaLine : 0) || info.vaLoad;
    const amps = va > 0 ? (kva * 1000) / va : 0;
    const ampsKnown = va > 0 || kva === 0;
    const r = node.rating;
    const shares: number[] = [];
    if (node.type === 'transformer' || node.type === 'ups' || node.type === 'generator' || node.type === 'pdu') {
      if (r?.kw) shares.push(kw / r.kw);
      // a power factor that is only assumed says nothing against a machine that also has a rating in kW
      if (r?.kva) shares.push((r.kw ? kvaGiven : kva) / r.kva);
    }
    // without a voltage the current is not known, and 0 % beside a real kW would be a made-up reading
    if (!shares.length && r?.a && !topo.dc[i] && ampsKnown) shares.push(amps / r.a);
    if (!shares.length && r?.kw && node.type !== 'load') shares.push(kw / r.kw);
    const pct = shares.length ? Math.max(...shares) * 100 : null;
    let flow: 1 | -1 | 0 = 0;
    if (kw > 0) {
      flow = 1;
      if (terminals.line && out) flow = p.dist[index.get(T(id, 'line'))!]! <= p.dist[index.get(T(id, 'load'))!]! ? 1 : -1;
    }
    const steady = ac.every((t) => passes.every((p) => Math.abs(low.kw[t.i]! - p.kw[t.i]!) < 0.05)) && !ends.some((t) => t.unknown);
    // what a UPS carries is what hangs on its output, whatever it takes from its inputs
    // and a set that nobody knows to run may be the one that carries the bus
    const told = node.type === 'ups' ? !hazy.at[i] : !ac.some((t) => hazy.at[t.i]) && !(node.type === 'generator' && st.unsure?.includes(id));
    nodes[id] = {
      id,
      status,
      terminals,
      sources,
      kw: round(kw),
      kva: round(kva),
      amps: round(amps),
      ampsKnown,
      pct: pct === null ? null : round(pct),
      rated: !ends.some((t) => t.live) || !all.some((t) => low.blank[t.i] || (passes[1] ?? low).blank[t.i]),
      // nothing goes through what is certainly dead
      loadKnown: !ends.some((t) => t.live) || (steady && told && (node.type !== 'load' || kw > 0 || ratedLoadKw(info) !== null)),
      flow,
    };
    if (node.type === 'ups') {
      const all = passes.map((p) => p.senses.get(id)!);
      const same = (k: 'input' | 'bypass' | 'battery') => (all.every((x) => x[k] === all[0]![k]) ? all[0]![k] : null);
      nodes[id].senses = { input: same('input'), bypass: same('bypass'), battery: same('battery') };
    }
  }
  // what an item supplies is not known either when somewhere below it the power is not known
  const below = Object.values(nodes).filter((s) => Object.values(s.terminals).some((t) => t.unknown));
  const seen = new Set(below.map((s) => s.id));
  while (below.length) {
    const s = below.pop()!;
    s.loadKnown = false;
    // what stands before it, and what feeds it from behind
    const feeders = [...model.incoming.get(s.id)!.map((e) => [e.id, e.from]), ...model.outgoing.get(s.id)!.flatMap((e) => (edges[e.id]!.flow === -1 ? [[e.id, e.to]] : []))];
    for (const [line, x] of feeders as [string, string][]) {
      if (idle.has(line) || seen.has(x) || !Object.values(nodes[x]!.terminals).some((t) => t.live)) continue;
      seen.add(x);
      below.push(nodes[x]!);
    }
  }
  // An item that is live by the word of the other system about something behind it: what goes through it nobody knows.
  const words = new Set(Object.values(nodes).flatMap((s) => s.sources.filter((x) => x !== s.id && !SOURCES.has(model.nodes.get(x)!.node.type))));
  for (const w of words) {
    const before = new Set([w]);
    for (const x of before) for (const e of model.incoming.get(x)!) before.add(e.from);
    before.delete(w);
    for (const x of before) if (nodes[x]!.sources.includes(w)) nodes[x]!.loadKnown = false;
  }
  // a line carries what goes into the item at its end, and an item gives what its lines carry
  for (let moved = true; moved; ) {
    moved = false;
    for (const { edge } of model.links) {
      const s = edges[edge.id]!;
      if (!s.live || idle.has(edge.id)) continue;
      const [from, to] = s.flow === -1 ? [edge.to, edge.from] : [edge.from, edge.to];
      if (s.kwKnown && !nodes[to]!.loadKnown) {
        s.kwKnown = false;
        moved = true;
      }
      if (!s.kwKnown && nodes[from]!.loadKnown && nodes[from]!.rated) {
        nodes[from]!.loadKnown = false;
        moved = true;
      }
    }
  }
  return { nodes, edges };
}

/** The document as drawn: normal positions, utilities on. A load that is off by design is not a lost load. */
const drawn = new WeakMap<Model, Record<string, { sources: string[]; roots: Set<string>; terminals: string[] }>>();
function asDrawn(model: Model) {
  let d = drawn.get(model);
  if (!d) {
    const st = normalElectrical(model);
    const topo = topologyOf(model);
    const { nodes } = results(model, topo, st, [pass(model, topo, st, 'known')]);
    d = {};
    const rootsOf = new Map<string[], Set<string>>();
    for (const s of Object.values(nodes)) {
      const terminals = Object.keys(s.terminals).filter((k) => s.terminals[k]!.live);
      // through a UPS to what feeds it: the loads behind it hang on that utility too
      const roots = rootsOf.get(s.sources) ?? new Set<string>(s.sources);
      if (!rootsOf.has(s.sources)) for (const x of roots) for (const y of nodes[x]?.terminals.input?.sources ?? []) roots.add(y);
      rootsOf.set(s.sources, roots);
      d[s.id] = { sources: s.sources, roots, terminals };
    }
    drawn.set(model, d);
  }
  return d;
}

const listed = (all: readonly string[]): string => {
  const xs = all.length > PAIRS_UP_TO + 1 ? [...all.slice(0, 3), `${all.length - 3} more`] : all;
  return xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
};

/** Findings speak only of what is certain. What is not known gets one finding of its own. */
function findings(
  model: Model,
  topo: Topology,
  st: ElectricalState,
  nodes: Record<string, NodeSolution>,
  low: Pass,
  /** with everything that is possible */
  high: Pass,
  /** as everything was last known */
  last: Pass,
  /** automatic devices whose mode, position or start hangs on something that nobody knows */
  moot: ReadonlySet<string>,
  undrawn: readonly string[],
): Finding[] {
  const out: Finding[] = [];
  const tag = (id: string) => model.nodes.get(id)?.tag ?? id;
  const add = (code: FindingCode, severity: Finding['severity'], ids: string[], text: string) => out.push({ code, severity, ids: [...new Set(ids)], text });
  const type = (id: string) => model.nodes.get(id)!.node.type;
  const sure = (t: TerminalState | undefined) => !!t && t.live && !t.unknown;
  const unknown = new Set([...(st.unknownPositions ?? []), ...(st.unknownNodes ?? [])]);
  /** sources that may run together: same group, or generators and UPS modules on one bus */
  const groups = new Map<string, string>();
  const groupOf = (id: string): string => {
    const g = groups.get(id) ?? findGroup(id);
    groups.set(id, g);
    return g;
  };
  const findGroup = (id: string): string => {
    const node = model.nodes.get(id)!.node;
    if (node.syncGroup) return `g:${node.syncGroup}`;
    if (node.type === 'utility') return id;
    const seen = new Set<string>();
    let cur = [id];
    while (cur.length) {
      const next: string[] = [];
      for (const x of cur)
        for (const e of model.outgoing.get(x)!) {
          if (type(e.to) === 'bus') return `${node.type}:${e.to}`;
          if (!seen.has(e.to) && (SWITCHING.has(type(e.to)) || type(e.to) === 'transformer')) {
            seen.add(e.to);
            next.push(e.to);
          }
        }
      cur = next;
    }
    return id;
  };

  // ---------------------------------------------------------------- the other system
  for (const [id, says] of Object.entries(st.reported ?? {})) {
    const s = nodes[id];
    if (!s) continue;
    const from = [...new Set(Object.values(s.terminals).flatMap((t) => t.sources))].filter((x) => x !== id);
    if (says === 'dead' && Object.values(s.terminals).some(sure))
      add('feed-conflict', 'critical', [id], `The live feed says ${tag(id)} is dead, but the model finds a source${from.length ? `: ${from.map(tag).join(', ')}` : ' in it'}.`);
    if (says === 'energized' && (high.bare.includes(id) || (st.against?.includes(id) && last.bare.includes(id))))
      add('feed-conflict', 'warning', [id], `The live feed says ${tag(id)} is energized, but the model finds no source for it.`);
  }
  if (unknown.size) {
    const hazy = Object.values(nodes).filter((s) => Object.values(s.terminals).some((t) => t.unknown)).length;
    const names = [...unknown].slice(0, 3).map(tag);
    if (unknown.size > 3) names.push(`${unknown.size - 3} more`);
    add(
      'state-unknown',
      'warning',
      [...unknown],
      `Nobody knows the state of ${listed(names)} now.${hazy ? ` For ${hazy} ${hazy === 1 ? 'item' : 'items'} the model cannot say whether ${hazy === 1 ? 'it is' : 'they are'} live.` : ''}`,
    );
  }

  if (undrawn.length) {
    const it = undrawn.length === 1;
    add('source-not-drawn', 'info', [...undrawn], `No source is drawn for ${listed(undrawn.map(tag))}, so the model cannot say whether ${it ? 'it is' : 'they are'} live.`);
  }

  // ---------------------------------------------------------------- sources against each other
  const on = new Set(low.raw);
  const byFeed = new Set(low.reported);
  for (const { node } of model.nodes.values()) {
    if ((node.type !== 'utility' && node.type !== 'generator') || on.has(node.id) || unknown.has(node.id) || moot.has(node.id)) continue;
    const from = nodes[node.id]!.sources.filter((x) => !byFeed.has(x));
    if (from.length)
      add('backfeed-source', 'critical', [node.id, ...from], `${tag(node.id)} is off, but ${listed(from.map(tag))} ${from.length > 1 ? 'feed' : 'feeds'} back into it.`);
  }

  /** sources that reach the same terminal, each set of them once, with the terminals where they meet */
  const meetings = new Map<string, { here: Map<string, boolean>; at: number[] }>();
  /** a source and one that it meets: with many of them this leads to all the others */
  const clusterOf = new Map<string, string>();
  const root = (x: string): string => {
    let r = x;
    while (clusterOf.get(r) !== undefined && clusterOf.get(r) !== r) r = clusterOf.get(r)!;
    return r;
  };
  for (let i = 0; i < topo.names.length; i++) {
    // a battery and its rectifier belong together
    if (low.reach[i]!.size < 2 || topo.dc[i]) continue;
    let key = '';
    for (const [id, back] of low.reach[i]!) if (isName(id)) key += back ? `${id}<|` : `${id}|`;
    const known = meetings.get(key);
    if (known) {
      known.at.push(i);
      continue;
    }
    const here = new Map([...low.reach[i]!].filter(([id]) => isName(id)));
    if (here.size < 2) continue;
    meetings.set(key, { here, at: [i] });
    const ids = [...here.keys()];
    for (const x of ids) clusterOf.set(root(x), root(ids[0]!));
  }
  const members = new Map<string, string[]>();
  for (const x of [...clusterOf.keys()].sort()) members.set(root(x), [...(members.get(root(x)) ?? []), x]);
  const joined = (ids: string[], place: string, where: string) => {
    if (ids.some((x) => type(x) === 'ups'))
      add('inverter-parallel', 'critical', [...ids, place], `${listed(ids.map(tag))} are connected together ${where} while an inverter carries the bus.`);
    else add('parallel-sources', 'critical', [...ids, place], `${listed(ids.map(tag))} are connected in parallel ${where}.`);
  };
  for (const [head, ids] of members) {
    if (ids.some((x) => moot.has(x)) || ids.every((x) => groupOf(x) === groupOf(ids[0]!))) continue;
    const mine = [...meetings.values()].filter((m) => root(m.here.keys().next().value!) === head).sort((a, b) => a.at[0]! - b.at[0]!);
    if (ids.length > PAIRS_UP_TO) {
      // so many that a finding for each pair would hide everything else: one for all, where most of them meet in the normal direction
      const forward = mine.map((m) => [...m.here.values()].filter((back) => !back).length);
      const place = terminalNode(topo.names[mine[forward.indexOf(Math.max(...forward))]!.at[0]!]!);
      joined(ids, place, `at ${tag(place)}`);
      continue;
    }
    for (let x = 0; x < ids.length; x++)
      for (let y = x + 1; y < ids.length; y++) {
        const [a, b] = [ids[x]!, ids[y]!];
        const meet = mine.filter((m) => m.here.has(a) && m.here.has(b));
        if (!meet.length || groupOf(a) === groupOf(b)) continue;
        // the place to name: where both arrive in the normal direction, if there is one
        const i = (meet.find((m) => !m.here.get(a) && !m.here.get(b)) ?? meet[0]!).at[0]!;
        const dev = joinedBy(model, topo, st, low, a, b);
        const place = dev ?? terminalNode(topo.names[i]!);
        joined([a, b], place, `${dev ? 'through' : 'at'} ${tag(place)}`);
      }
  }

  for (const id of topo.switching) {
    const { node } = model.nodes.get(id)!;
    const s = nodes[id]!;
    const closed = (st.switches[id] ?? node.normal ?? 'closed') === 'closed';
    // a tie or a bypass that is normally open sits between two live sides every day
    if (!closed && !unknown.has(id) && !moot.has(id) && node.normal !== 'open' && sure(s.terminals.line) && sure(s.terminals.load))
      add('open-both-live', 'warning', [id], `${tag(id)} is open, but both sides are live.`);
  }

  // ---------------------------------------------------------------- what is lost
  const normal = asDrawn(model);
  for (const { node, side } of model.nodes.values()) {
    if (node.type !== 'utility' || on.has(node.id) || unknown.has(node.id) || moot.has(node.id)) continue;
    const others = new Set<string>();
    const sides = new Set<string | null>();
    let dark = false;
    for (const x of model.nodes.values()) {
      const id = x.node.id;
      if (x.node.type === 'utility' || !normal[id]!.roots.has(node.id)) continue;
      if (x.node.type === 'load' && nodes[id]!.status !== 'energized') dark = true;
      if (nodes[id]!.status !== 'energized' || !normal[id]!.sources.includes(node.id)) continue;
      const t = nodes[id]!.terminals;
      const now = (t.load?.sources ?? nodes[id]!.sources).filter((s) => !normal[id]!.sources.includes(s) && (type(s) === 'utility' || type(s) === 'generator') && on.has(s));
      if (now.length) sides.add(x.side);
      now.forEach((s) => others.add(s));
    }
    const one = sides.size === 1 ? [...sides][0] : null;
    const all = one && one === side ? `side ${one}` : 'what it feeds';
    const what = dark ? `Only a part of ${all} runs` : `${all[0]!.toUpperCase()}${all.slice(1)} runs`;
    add('utility-lost', 'warning', [node.id, ...others], `${tag(node.id)} is off.${others.size ? ` ${what} on ${listed([...others].sort().map(tag))}.` : ''}`);
  }

  for (const { node } of model.nodes.values()) {
    const id = node.id;
    const s = nodes[id]!;
    if (node.type === 'load') {
      const feeds = normal[id]!.terminals.length;
      // The drawing sets the usual number of feeds. A standby cord can carry the load now.
      if (feeds && s.status === 'dead') add('load-lost', 'critical', [id], `${tag(id)} has lost power.`);
      else if (feeds > 1 && s.status === 'energized') {
        const ends = Object.values(s.terminals);
        const live = ends.filter(sure).length;
        if (live < feeds && !ends.some((t) => t.unknown)) add('load-one-feed', 'warning', [id], `${tag(id)} runs on ${live} of ${feeds} feeds.`);
      }
    }
    if (node.type === 'ups' && !moot.has(id)) {
      const mode = st.ups[id] ?? 'inverter';
      if (mode === 'battery' && sure(s.terminals.load)) add('ups-on-battery', 'warning', [id], `${tag(id)} runs on battery.`);
      if (mode === 'bypass' && sure(s.terminals.load)) add('ups-on-bypass', 'warning', [id], `${tag(id)} is on bypass. The load has no battery backup.`);
      if (mode === 'off' && !unknown.has(id) && sure(s.terminals.load))
        add('ups-off-live', 'warning', [id], `The inverter of ${tag(id)} is off, but its output is live from the load side.`);
    }
    if (node.type === 'ats' && st.transfer[id] === 'emergency' && !unknown.has(id) && !moot.has(id) && normal[id]!.terminals.includes('normal'))
      add('ats-on-emergency', 'info', [id], `${tag(id)} is on its emergency source.`);
    if (node.type === 'sts') {
      const gone = (['s1', 's2'] as const).filter((k) => normal[id]!.terminals.includes(k) && !s.terminals[k]!.live);
      if (gone.length) add('sts-one-source', 'warning', [id], `${tag(id)} has lost ${gone.length > 1 ? 'both sources' : `source ${gone[0]!.slice(1)}`}.`);
    }
    if (s.pct !== null && s.pct > 100.5 && s.loadKnown)
      add('overload', s.pct > 125 ? 'critical' : 'warning', [id], `${tag(id)} carries about ${Math.round(s.pct)}% of its rating.`);
  }
  const rank = { critical: 0, warning: 1, info: 2 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

/**
 * The closed device that joins two sources: without it they are apart. Of several, the one that
 * moved last, then one that is normally open, then a tie or a bypass. Null when no device joins
 * them, or when none of these does and any name would be a guess.
 */
function joinedBy(model: Model, topo: Topology, st: ElectricalState, low: Pass, a: string, b: string): string | null {
  const [from, to] = [low.startOf.get(a)!, low.startOf.get(b)!];
  const apart = (without: ReadonlySet<string>) => {
    const seen = new Set([from]);
    const queue = [from];
    while (queue.length)
      for (const arc of low.arcs[queue.pop()!]!) {
        if (seen.has(arc.to) || arc.ups || (arc.dev && without.has(arc.dev))) continue;
        if (arc.to === to) return false;
        seen.add(arc.to);
        queue.push(arc.to);
      }
    return true;
  };
  if (from === undefined || to === undefined) return null;
  const between = topo.switching.filter((id) => {
    const r = low.reach[topo.index.get(T(id, 'line'))!]!;
    return low.arcs[topo.index.get(T(id, 'line'))!]!.some((x) => x.dev === id) && r.has(a) && r.has(b);
  });
  const rank = (id: string) => {
    const info = model.nodes.get(id)!;
    const k = (st.moved ?? []).indexOf(id);
    return k >= 0 ? k : info.node.normal === 'open' ? 1000 : info.role === 'tie' || info.role === 'bypass' ? 1001 : Infinity;
  };
  const likely = between.filter((id) => rank(id) < Infinity).sort((x, y) => rank(x) - rank(y));
  return likely.find((id) => apart(new Set([id]))) ?? (likely.length && apart(new Set(likely)) ? likely[0]! : null);
}

// -------------------------------------------------------------------- tracing

export interface Trace {
  nodes: string[];
  edges: string[];
}

/** Everything on a live path from the sources to this node, as switched now. Pass the solution when you have it. */
export function traceUpstream(model: Model, st: ElectricalState, id: string, sol: Solution = solve(model, st)): Trace {
  return walk(model, sol, id, (e, s) => (s.flow === 1 ? [e.to, e.from] : s.flow === -1 ? [e.from, e.to] : null));
}

/** Everything this node feeds, as switched now. */
export function traceDownstream(model: Model, st: ElectricalState, id: string, sol: Solution = solve(model, st)): Trace {
  return walk(model, sol, id, (e, s) => (s.flow === 1 ? [e.from, e.to] : s.flow === -1 ? [e.to, e.from] : null));
}

function walk(model: Model, sol: Solution, id: string, step: (e: { from: string; to: string }, s: EdgeSolution) => [string, string] | null): Trace {
  const nodes = new Set([id]);
  const edges = new Set<string>();
  const queue = [id];
  while (queue.length) {
    const x = queue.shift()!;
    if (x !== id && SWITCHING.has(model.nodes.get(x)!.node.type) && sol.nodes[x]!.status === 'split') continue;
    for (const e of [...model.incoming.get(x)!, ...model.outgoing.get(x)!]) {
      const s = sol.edges[e.id]!;
      const d = s.live ? step(e, s) : null;
      if (!d || d[0] !== x || edges.has(e.id)) continue;
      edges.add(e.id);
      if (!nodes.has(d[1])) {
        nodes.add(d[1]);
        queue.push(d[1]);
      }
    }
  }
  return { nodes: [...nodes], edges: [...edges] };
}
