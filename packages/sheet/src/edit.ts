/** Changes to a one-line document. Each returns a new document that still parses. */
import {
  buildModel,
  DOUBT,
  parseOneLine,
  PORTS_OF,
  SWITCHING,
  uncheckedOf,
  type AssemblyKind,
  type Issue,
  type OneLine,
  type OneLineEdge,
  type OneLineNode,
  type NodeType,
  type PortName,
  type Unchecked,
  toldApart,
} from '@openline3d/core';
import { layoutSheet, withPositions } from '@openline3d/layout';

export { DOUBT };

export const PORT_NAMES: Readonly<Record<PortName, string>> = {
  normal: 'Normal',
  emergency: 'Emergency',
  s1: 'Source 1',
  s2: 'Source 2',
  input: 'Rectifier input',
  bypass: 'Bypass input',
  dc: 'Battery',
  feedA: 'Feed A',
  feedB: 'Feed B',
};
export const portsOf = (t: NodeType): readonly PortName[] => PORTS_OF[t] ?? [];
export const SOURCE: ReadonlySet<NodeType> = new Set<NodeType>(['utility', 'generator', 'battery']);

const PREFIX: Readonly<Record<NodeType, string>> = {
  utility: 'UTIL',
  generator: 'GEN',
  transformer: 'T',
  bus: 'BUS',
  breaker: 'CB',
  switch: 'SW',
  fuse: 'FU',
  ats: 'ATS',
  sts: 'STS',
  ups: 'UPS',
  battery: 'BAT',
  pdu: 'PDU',
  panel: 'PNL',
  load: 'LOAD',
};

/** An id that no item, lineup or wire has: a selection knows them by their id alone. */
function unused(doc: OneLine, prefix: string, taken: readonly string[] = []): string {
  const all = new Set([...[...doc.nodes, ...doc.assemblies, ...doc.edges].map((x) => x.id), ...taken]);
  let i = 1;
  while (all.has(`${prefix}-${i}`)) i++;
  return `${prefix}-${i}`;
}

/** An object without the keys that hold nothing, or nothing at all when it is empty. */
function tight<T extends object>(o: T): T | undefined {
  const e = Object.entries(o).filter(([, v]) => v !== undefined && v !== '');
  return e.length ? (Object.fromEntries(e) as T) : undefined;
}

/** A position for every item, so that each can be dragged. Known positions stay as they are. */
export function placed(doc: OneLine): OneLine {
  const without = doc.nodes.filter((n) => !n.pos);
  if (!without.length) return doc;
  if (without.length === doc.nodes.length) return withPositions(doc, layoutSheet(buildModel(doc)));
  // the reader found these but not where: below the drawing, in a row, for a person to place
  const at = doc.nodes.flatMap((n) => (n.pos ? [n.pos] : []));
  const [x0, x1, y1] = [Math.min(...at.map((p) => p.x)), Math.max(...at.map((p) => p.x)), Math.max(...at.map((p) => p.y))];
  const step = Math.max(1, (x1 - x0) / Math.max(8, without.length));
  let i = 0;
  return { ...doc, nodes: doc.nodes.map((n) => (n.pos ? n : { ...n, pos: { x: x0 + step * i++, y: y1 + step } })) };
}

export function addNode(doc: OneLine, type: NodeType, pos: { x: number; y: number }, barHalf: number): { doc: OneLine; id: string } {
  const id = unused(
    doc,
    PREFIX[type],
    doc.nodes.flatMap((n) => (n.tag ? [n.tag] : [])),
  );
  const node: OneLineNode = {
    id,
    type,
    pos,
    ...(SWITCHING.has(type) ? { normal: 'closed' as const } : {}),
    ...(type === 'load' ? { load: 'generic' as const } : {}),
    ...(type === 'bus' ? { bar: { half: barHalf, dir: 'h' as const } } : {}),
  };
  return { doc: { ...doc, nodes: [...doc.nodes, node] }, id };
}

export function moveNodes(doc: OneLine, ids: ReadonlySet<string>, dx: number, dy: number): OneLine {
  if (!dx && !dy) return doc;
  return { ...doc, nodes: doc.nodes.map((n) => (ids.has(n.id) && n.pos ? { ...n, pos: { x: n.pos.x + dx, y: n.pos.y + dy } } : n)) };
}

/** The input of `to` that each of its wires lands on, also where the document names none. */
const inputsOf = (doc: OneLine, to: string) => new Map(buildModel(doc).links.flatMap((l) => (l.edge.to === to ? [[l.edge.id, l.b.slice(l.b.lastIndexOf('#') + 1)]] : [])));

/** The input a new wire should land on when nobody chose one: where the model puts it, if that is free. */
export function freePort(doc: OneLine, to: string, from: string): PortName | undefined {
  const ports = portsOf(doc.nodes.find((n) => n.id === to)!.type);
  if (!ports.length) return undefined;
  const used = new Set(inputsOf(doc, to).values());
  if (ports.every((p) => used.has(p))) return undefined;
  const id = unused(doc, 'W');
  const all = inputsOf({ ...doc, edges: [...doc.edges, { id, from, to }] }, to);
  const own = all.get(id);
  return [...all.values()].filter((p) => p === own).length === 1 ? ports.find((p) => p === own) : undefined;
}

export type Joined = { ok: true; doc: OneLine; id: string } | { ok: false; reason: string };
/** Connect supply side `from` to load side `to`. The other way round when only that can be meant. */
export function connect(doc: OneLine, from: string, to: string, port?: PortName): Joined {
  const get = (id: string) => doc.nodes.find((n) => n.id === id)!;
  const name = (id: string) => get(id).tag ?? id;
  if (!get(from) || !get(to)) return { ok: false, reason: 'One of the two items is no longer on the drawing' };
  if (from === to) return { ok: false, reason: 'A connection needs two items' };
  let [a, b, p] = [from, to, port];
  if (SOURCE.has(get(b).type) || get(a).type === 'load') [a, b, p] = [b, a, undefined];
  if (SOURCE.has(get(b).type)) return { ok: false, reason: `${name(a)} and ${name(b)} are both sources. Put a breaker or a bus between them` };
  if (get(a).type === 'load') return { ok: false, reason: `${name(a)} and ${name(b)} are both loads` };
  if (doc.edges.some((e) => (e.from === a && e.to === b) || (e.from === b && e.to === a))) return { ok: false, reason: `${name(a)} and ${name(b)} are already connected` };
  const ports = portsOf(get(b).type);
  const chosen = p && ports.includes(p) ? p : undefined;
  const land = chosen ?? freePort(doc, b, a);
  if (ports.length && get(b).type !== 'load' && (!land || (chosen && [...inputsOf(doc, b).values()].includes(chosen))))
    return { ok: false, reason: `${name(b)} has no free input${land ? ` at ${PORT_NAMES[land].toLowerCase()}` : ''}` };
  const id = unused(doc, 'W');
  const only = get(b).type === 'load' && !doc.edges.some((e) => e.to === b);
  return { ok: true, id, doc: { ...doc, edges: [...doc.edges, { id, from: a, to: b, ...(land && !only ? { port: land } : {}) }] } };
}

/** Lineups that lost their last device go too. */
function prune(doc: OneLine, was: OneLine): OneLine {
  const had = new Set(was.nodes.flatMap((n) => (n.in ? [n.in] : [])));
  const has = new Set(doc.nodes.flatMap((n) => (n.in ? [n.in] : [])));
  const gone = new Set([...had].filter((a) => !has.has(a)));
  return gone.size ? { ...doc, assemblies: doc.assemblies.filter((a) => !gone.has(a.id)), procedures: steps(doc, gone) } : doc;
}
const steps = (doc: OneLine, gone: ReadonlySet<string>) =>
  doc.procedures
    .map((p) => ({ ...p, steps: p.steps.filter((s) => !gone.has(s.target) && ![s.expect, ...(s.also ?? [])].some((x) => x && gone.has(x.id))) }))
    .filter((p) => p.steps.length > 0);

/** Remove items with their wires, and every rule or step that names them. The last item stays. */
export function removeItems(doc: OneLine, ids: ReadonlySet<string>, edgeId?: string | null): OneLine {
  const nodes = doc.nodes.filter((n) => !ids.has(n.id));
  if (!nodes.length) return doc;
  return prune(
    {
      ...doc,
      nodes,
      edges: doc.edges.filter((e) => e.id !== edgeId && !ids.has(e.from) && !ids.has(e.to)),
      interlocks: doc.interlocks.map((k) => ({ ...k, ids: k.ids.filter((x) => !ids.has(x)) })).filter((k) => k.ids.length >= 2),
      automation: doc.automation.filter((a) => ![...a.mains, a.tie].some((x) => ids.has(x))),
      procedures: steps(doc, ids),
    },
    doc,
  );
}

/** What a person corrected has been looked at. Moving an item is no such look. */
const checked = (n: OneLineNode): OneLineNode => (n.source && (n.source.confidence ?? 1) < 1 ? { ...n, source: { ...n.source, confidence: 1 } } : n);
const checkedEdge = (e: OneLineEdge): OneLineEdge => ((e.confidence ?? 1) < 1 ? { ...e, confidence: 1 } : e);

export type NodePatch = Partial<Pick<OneLineNode, 'tag' | 'name' | 'side' | 'normal' | 'load' | 'model' | 'room' | 'params' | 'bar'>> & {
  rating?: Partial<Record<keyof NonNullable<OneLineNode['rating']>, number>>;
};

/** Set fields; `undefined` clears one. */
export function patchNodes(doc: OneLine, ids: ReadonlySet<string>, patch: NodePatch): OneLine {
  const seen = (['tag', 'rating', 'normal', 'load'] as const).some((k) => k in patch);
  return {
    ...doc,
    nodes: doc.nodes.map((n) => {
      if (!ids.has(n.id)) return n;
      const { rating, ...rest } = patch;
      const next = { ...n, ...rest, ...(rating ? { rating: tight({ ...n.rating, ...rating } as NonNullable<OneLineNode['rating']>) } : {}) };
      return seen ? checked(tight(next)!) : tight(next)!;
    }),
  };
}

/** Set or clear the winding connection of transformers. Whatever else is known of each stays. */
export function setWindings(doc: OneLine, ids: ReadonlySet<string>, windings: string | undefined): OneLine {
  return {
    ...doc,
    nodes: doc.nodes.map((n) => {
      if (!ids.has(n.id)) return n;
      const { windings: _, ...rest } = n.params ?? {};
      const params = windings ? { ...rest, windings } : rest;
      return tight({ ...n, params: Object.keys(params).length ? params : undefined })!;
    }),
  };
}

/** Why an item cannot become this type: a rule names it as a device that opens and closes. */
export function typeKept(doc: OneLine, id: string, type: NodeType): string | null {
  const n = doc.nodes.find((x) => x.id === id)!;
  if (SWITCHING.has(type) || !SWITCHING.has(n.type)) return null;
  const rules = [
    ...doc.interlocks.filter((k) => k.ids.includes(id)).map((k) => `interlock ${k.id}`),
    ...doc.automation.filter((a) => [...a.mains, a.tie].includes(id)).map((a) => `automation ${a.id}`),
  ];
  if (!rules.length) return null;
  return `${n.tag ?? id} is named in ${rules.join(' and ')}, so it has to stay a breaker, a switch or a fuse`;
}

export function setType(doc: OneLine, id: string, type: NodeType, barHalf: number): OneLine {
  const ports = portsOf(type);
  let k = 0;
  return {
    ...doc,
    nodes: doc.nodes.map((n) => {
      if (n.id !== id || n.type === type) return n;
      return tight({
        ...checked(n),
        type,
        role: undefined,
        normal: SWITCHING.has(type) ? (n.normal ?? ('closed' as const)) : undefined,
        load: type === 'load' ? (n.load ?? ('generic' as const)) : undefined,
        bar: type === 'bus' ? (n.bar ?? { half: barHalf, dir: 'h' as const }) : undefined,
      })!;
    }),
    // inputs have other names now: keep the wires, in the same order
    edges: doc.edges.map((e) => {
      if (e.to !== id || doc.nodes.find((n) => n.id === id)!.type === type) return e;
      const { port: _, ...bare } = e;
      const port = ports[k++];
      return port ? { ...bare, port } : bare;
    }),
  };
}

export function setLineup(doc: OneLine, ids: ReadonlySet<string>, lineup: string | null): OneLine {
  return prune({ ...doc, nodes: doc.nodes.map((n) => (ids.has(n.id) ? tight({ ...n, in: lineup ?? undefined })! : n)) }, doc);
}
export function newLineup(doc: OneLine, ids: ReadonlySet<string>, kind: AssemblyKind = 'switchboard'): { doc: OneLine; id: string } {
  const id = unused(doc, 'LINEUP');
  return { id, doc: setLineup({ ...doc, assemblies: [...doc.assemblies, { id, kind }] }, ids, id) };
}
export function patchLineup(doc: OneLine, id: string, patch: { tag?: string; kind?: AssemblyKind }): OneLine {
  return { ...doc, assemblies: doc.assemblies.map((a) => (a.id === id ? tight({ ...a, ...patch })! : a)) };
}

export function patchEdge(doc: OneLine, id: string, patch: Partial<Pick<OneLineEdge, 'port' | 'kind' | 'conductors'>>): OneLine {
  return { ...doc, edges: doc.edges.map((e) => (e.id === id ? checkedEdge(tight({ ...e, ...patch })!) : e)) };
}
/** Swap supply and load side of a wire, when both ends allow it. */
export function turnEdge(doc: OneLine, id: string): Joined {
  const e = doc.edges.find((x) => x.id === id)!;
  const a = doc.nodes.find((n) => n.id === e.from)!;
  const b = doc.nodes.find((n) => n.id === e.to)!;
  if (SOURCE.has(a.type)) return { ok: false, reason: `${a.tag ?? a.id} is a source, so it stays on the supply side` };
  if (b.type === 'load') return { ok: false, reason: `${b.tag ?? b.id} is a load, so it stays on the load side` };
  const { port: _, ...bare } = e;
  const rest = { ...doc, edges: doc.edges.filter((x) => x.id !== id) };
  const port = freePort(rest, e.from, e.to);
  if (portsOf(a.type).length && !port) return { ok: false, reason: `${a.tag ?? a.id} has no free input` };
  return { ok: true, id, doc: { ...doc, edges: doc.edges.map((x) => (x.id === id ? checkedEdge({ ...bare, from: e.to, to: e.from, ...(port ? { port } : {}) }) : x)) } };
}

/** Put items on one line, at the middle of where they are. */
export function lineUp(doc: OneLine, ids: ReadonlySet<string>, axis: 'x' | 'y'): OneLine {
  const at = doc.nodes.filter((n) => ids.has(n.id) && n.pos).map((n) => n.pos![axis]);
  if (at.length < 2) return doc;
  const mid = at.reduce((a, b) => a + b, 0) / at.length;
  return { ...doc, nodes: doc.nodes.map((n) => (ids.has(n.id) && n.pos ? { ...n, pos: { ...n.pos, [axis]: mid } } : n)) };
}

export interface Doubt extends Unchecked {}
/** What the importer was not sure of, in reading order. */
export function doubts(doc: OneLine): Doubt[] {
  const at = new Map(doc.nodes.map((n) => [n.id, n.pos ?? { x: 0, y: 0 }]));
  const to = new Map(doc.edges.map((e) => [e.id, e.to]));
  const list = uncheckedOf(doc).map((d) => ({ ...d, ...at.get(d.kind === 'node' ? d.id : to.get(d.id)!)! }));
  return list.sort((a, b) => a.y - b.y || a.x - b.x || (a.id < b.id ? -1 : 1)).map(({ x: _x, y: _y, ...d }) => d);
}
export function settle(doc: OneLine, d: Doubt): OneLine {
  return d.kind === 'node'
    ? { ...doc, nodes: doc.nodes.map((n) => (n.id === d.id ? { ...n, source: { ...n.source, confidence: 1 } } : n)) }
    : { ...doc, edges: doc.edges.map((e) => (e.id === d.id ? { ...e, confidence: 1 } : e)) };
}

export function issuesOf(doc: OneLine): Issue[] {
  const r = parseOneLine(doc);
  if (!r.ok) return r.issues;
  const order = { error: 0, warning: 1, info: 2 };
  return toldApart(r.doc, [...r.issues, ...buildModel(r.doc).issues]).sort((a, b) => order[a.severity] - order[b.severity]);
}

const SCALE: Readonly<Record<string, number>> = { '': 1, k: 1e3, m: 1e6 };
/**
 * Reads what people write in a rating box: "480", "13.8 kV", "4,000 A", "2.5 MVA".
 * Returns the number in the unit of the field, or null when it is not one.
 */
export function readQuantity(text: string, unit: string): number | null {
  const m = /^\s*([\d.,\s]*\d)\s*([a-z%]*)\s*$/i.exec(text);
  if (!m) return null;
  let digits = m[1]!.replace(/\s/g, '');
  // a single comma with other than three digits behind it is a decimal comma
  digits = /^\d+,\d{1,2}$/.test(digits) ? digits.replace(',', '.') : digits.replace(/,(?=\d{3}(\D|$))/g, '');
  const n = Number(digits);
  if (!Number.isFinite(n) || n <= 0) return null;
  const given = m[2]!.toLowerCase();
  if (!given) return n;
  const split = (u: string): [string, string] => (/^[km](v|a|va|w)$/.test(u) ? [u[0]!, u.slice(1)] : ['', u]);
  const [gp, gu] = split(given);
  const [up, uu] = split(unit.toLowerCase());
  if (gu !== uu) return null;
  return Number(((n * SCALE[gp]!) / SCALE[up]!).toPrecision(12));
}
