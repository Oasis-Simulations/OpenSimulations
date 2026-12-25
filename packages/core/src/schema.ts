/**
 * The one-line document. Plain JSON: a person can write it, a CAD export can produce it, and
 * every package here reads it.
 *
 * Direction convention: an edge runs `from` the supply side `to` the load side in normal
 * operation. The solver uses that direction to tell normal feed from backfeed.
 */
import { z } from 'zod';
import { at, mistakesOf, type Subject } from './mistakes';

export const SCHEMA_ID = 'open-line-3d/1';

export const NODE_TYPES = ['utility', 'generator', 'transformer', 'bus', 'breaker', 'switch', 'fuse', 'ats', 'sts', 'ups', 'battery', 'pdu', 'panel', 'load'] as const;
export type NodeType = (typeof NODE_TYPES)[number];

export const ASSEMBLY_KINDS = ['mv-switchgear', 'lv-switchgear', 'switchboard', 'paralleling-switchgear', 'panelboard', 'mcc', 'bypass-cabinet'] as const;
export type AssemblyKind = (typeof ASSEMBLY_KINDS)[number];

export const LOAD_KINDS = ['rack-row', 'crah', 'chiller', 'pump', 'motor', 'lighting', 'elevator', 'ev-charger', 'load-bank', 'generic'] as const;
export type LoadKind = (typeof LOAD_KINDS)[number];

export const DEVICE_ROLES = ['main', 'tie', 'feeder', 'generator', 'bypass', 'isolation', 'battery'] as const;
export type DeviceRole = (typeof DEVICE_ROLES)[number];

/** Input port on the `to` node. Omit it when the node has one input. */
export const PORTS = ['normal', 'emergency', 's1', 's2', 'input', 'bypass', 'dc', 'feedA', 'feedB'] as const;
export type PortName = (typeof PORTS)[number];
/** The inputs that each kind of node has a name for. The other kinds have one input. */
export const PORTS_OF: Partial<Record<NodeType, readonly PortName[]>> = {
  ats: ['normal', 'emergency'],
  sts: ['s1', 's2'],
  ups: ['input', 'bypass', 'dc'],
  load: ['feedA', 'feedB'],
};

/**
 * Names that every JavaScript object already has. State is kept in plain objects by id, so an item
 * called `__proto__` or `constructor` would read and write the wrong thing.
 */
export const isReservedId = (x: string) => x in Object.prototype || x === 'prototype';
const MAX_ID_LENGTH = 64;
const id = z
  .string()
  .min(1)
  .max(MAX_ID_LENGTH)
  .refine((x) => !isReservedId(x), 'is a reserved name. Use another id');
const positive = z.number().finite().positive();

export const Rating = z
  .object({
    /** nominal line-to-line voltage (primary voltage on a transformer). A load between one line and the neutral has the voltage it sees, such as 120 on 208Y/120 V. */
    v: positive.optional(),
    /** secondary line-to-line voltage of a transformer, or output voltage of a UPS or PDU */
    vSecondary: positive.optional(),
    a: positive.optional(),
    /** frame size of a breaker when it differs from the trip rating */
    frameA: positive.optional(),
    kva: positive.optional(),
    kw: positive.optional(),
    /** short-circuit rating in kA. On an assembly it holds for every bus and device in it that says nothing else. */
    ka: positive.optional(),
    hz: positive.optional(),
    pf: positive.max(1).optional(),
    /** on an assembly it holds for every bus and device in it that says nothing else */
    phases: z.union([z.literal(1), z.literal(3)]).optional(),
    /** conductors of the system, the neutral counted and the ground not: 4 for 208Y/120 V. On an assembly it holds as `phases` does. */
    wires: z.union([z.literal(2), z.literal(3), z.literal(4)]).optional(),
    poles: z.number().int().min(1).max(4).optional(),
    /** transformer impedance in percent */
    zPct: positive.optional(),
  })
  .strict();
export type OneLineRating = z.infer<typeof Rating>;

export const NodeSchema = z
  .object({
    id,
    type: z.enum(NODE_TYPES),
    /** equipment tag as printed on the drawing; defaults to the id */
    tag: z.string().max(64).optional(),
    name: z.string().max(120).optional(),
    /** redundancy side or system: "A", "B", "N1" */
    side: z.string().max(12).optional(),
    rating: Rating.optional(),
    role: z.enum(DEVICE_ROLES).optional(),
    /** normal position of a switching device */
    normal: z.enum(['open', 'closed']).optional(),
    /** the assembly (lineup) this node is built into. A device without it is never put into an assembly of the document. */
    in: id.optional(),
    /** kind of load, for a `load` node */
    load: z.enum(LOAD_KINDS).optional(),
    /** free text: maker and model. */
    model: z.string().max(120).optional(),
    /** room name or id from the drawing */
    room: z.string().max(64).optional(),
    /** generators or sources with the same group may run in parallel */
    syncGroup: z.string().max(64).optional(),
    /** position on the drawing sheet, in sheet units (any scale) */
    pos: z.object({ x: z.number().finite(), y: z.number().finite() }).strict().optional(),
    /** a bus drawn as a bar: its half length in sheet units and its direction */
    bar: z
      .object({ half: positive, dir: z.enum(['h', 'v']) })
      .strict()
      .optional(),
    params: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])).optional(),
    /** where an importer found this node, and how sure it is (0..1) */
    source: z
      .object({
        page: z.number().int().positive().optional(),
        box: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
        text: z.string().optional(),
        confidence: z.number().min(0).max(1).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type OneLineNode = z.infer<typeof NodeSchema>;

export const EdgeSchema = z
  .object({
    /** a file may leave it out: the reader then takes `from>to` */
    id,
    from: id,
    to: id,
    port: z.enum(PORTS).optional(),
    kind: z.enum(['cable', 'busway', 'bus']).optional(),
    /** conductor text from the drawing, for example "4 sets 4#600 kcmil" */
    conductors: z.string().max(200).optional(),
    lengthM: positive.optional(),
    confidence: z.number().min(0).max(1).optional(),
  })
  .strict();
export type OneLineEdge = z.infer<typeof EdgeSchema>;

export const AssemblySchema = z
  .object({
    id,
    kind: z.enum(ASSEMBLY_KINDS),
    tag: z.string().max(64).optional(),
    name: z.string().max(120).optional(),
    side: z.string().max(12).optional(),
    rating: Rating.optional(),
    model: z.string().max(120).optional(),
    room: z.string().max(64).optional(),
    /** from the site's own arc flash study. Never filled in by this software. */
    arcFlash: z
      .object({ boundaryM: positive.optional(), incidentCal: positive.optional(), study: z.string().trim().min(1).max(200) })
      .strict()
      .optional(),
  })
  .strict();
export type Assembly = z.infer<typeof AssemblySchema>;

/** Closing rule between devices: a key interlock that allows only `max` of `ids` closed. */
export const InterlockSchema = z
  .object({ id, kind: z.literal('max-closed'), max: z.number().int().nonnegative(), ids: z.array(id).min(2), name: z.string().max(120).optional() })
  .strict();

/** Automatic main-tie-main transfer: lose one main's source, open that main, close the tie. */
export const AutomationSchema = z
  .object({
    id,
    kind: z.literal('main-tie-main'),
    mains: z.tuple([id, id]),
    tie: id,
    delayS: z.number().nonnegative().default(2),
    returnS: z.number().nonnegative().default(10),
  })
  .strict();

/** What a step can ask of the model: power, the position of a device, or which source a UPS or a transfer switch is on. */
export const EXPECT_STATES = ['energized', 'dead', 'open', 'closed', 'on-inverter', 'on-bypass', 'on-battery', 'on-normal', 'on-emergency', 'on-source-1', 'on-source-2'] as const;
export type ExpectState = (typeof EXPECT_STATES)[number];

export const StepSchema = z
  .object({
    id,
    /** node or assembly to stand in front of */
    target: id,
    title: z.string().min(1).max(160),
    note: z.string().max(800).optional(),
    /** what the model should show at this step; the player compares and reports, it never decides */
    expect: z
      .object({ id, state: z.enum(EXPECT_STATES) })
      .strict()
      .optional(),
    /** what else the model should show at this step; the step is met when all of it is */
    also: z
      .array(z.object({ id, state: z.enum(EXPECT_STATES) }).strict())
      .min(1)
      .max(8)
      .optional(),
  })
  .strict();
export type ProcedureStep = z.infer<typeof StepSchema>;

export const ProcedureSchema = z.object({ id, title: z.string().min(1).max(160), source: z.string().max(200).optional(), steps: z.array(StepSchema).min(1) }).strict();
export type Procedure = z.infer<typeof ProcedureSchema>;

export const OneLineSchema = z
  .object({
    schema: z.literal(SCHEMA_ID),
    id,
    name: z.string().min(1).max(160),
    description: z.string().max(2000).optional(),
    hz: z.union([z.literal(50), z.literal(60)]).default(60),
    drawing: z
      .object({
        number: z.string().max(64).optional(),
        revision: z.string().max(32).optional(),
        date: z.string().max(32).optional(),
        by: z.string().max(120).optional(),
        notes: z.array(z.string().max(400)).optional(),
      })
      .strict()
      .optional(),
    origin: z
      .object({ kind: z.enum(['sample', 'import', 'manual']), file: z.string().max(260).optional(), tool: z.string().max(120).optional(), reviewed: z.boolean().optional() })
      .strict()
      .optional(),
    assemblies: z.array(AssemblySchema).default([]),
    nodes: z.array(NodeSchema).min(1),
    edges: z.array(EdgeSchema),
    interlocks: z.array(InterlockSchema).default([]),
    automation: z.array(AutomationSchema).default([]),
    procedures: z.array(ProcedureSchema).default([]),
  })
  .strict();

export type OneLine = z.infer<typeof OneLineSchema>;
/** What a caller may write: defaults not filled in yet. */
export type OneLineInput = z.input<typeof OneLineSchema>;

/** Below this the reader of a drawing was not sure of what it read. */
export const DOUBT = 0.8;

/** A reading of an importer that it was not sure of and that nobody has confirmed. */
export interface Unchecked {
  kind: 'node' | 'edge';
  id: string;
  confidence: number;
  /** what the reader saw on the page */
  text: string | null;
}
export function uncheckedOf(doc: OneLine): Unchecked[] {
  const out: Unchecked[] = [];
  const add = (kind: Unchecked['kind'], id: string, confidence: number | undefined, text: string | null) => {
    if (confidence !== undefined && confidence < DOUBT) out.push({ kind, id, confidence, text });
  };
  for (const n of doc.nodes) add('node', n.id, n.source?.confidence, n.source?.text ?? null);
  for (const e of doc.edges) add('edge', e.id, e.confidence, null);
  return out;
}

export interface Issue {
  severity: 'error' | 'warning' | 'info';
  code: string;
  ids: string[];
  text: string;
}

export type ParseResult = { ok: true; doc: OneLine; issues: Issue[] } | { ok: false; issues: Issue[] };

/** How many mistakes a refused document names. The last line says how many more there are. */
export const MAX_MISTAKES = 20;
/**
 * The largest one-line that opens. The largest real ones have some hundreds of items; far above that
 * the drawing and the room take so long that the page stands still.
 */
export const MAX_NODES = 2000;
export const MAX_EDGES = 4000;

/**
 * Parse and check a document. A refused one names every mistake, in the shape and in the references,
 * up to `MAX_MISTAKES`. Never throws.
 */
export function parseOneLine(given: unknown): ParseResult {
  const large = tooLarge(given);
  if (large) return { ok: false, issues: [large] };
  const input = withEdgeIds(given);
  const r = OneLineSchema.safeParse(input);
  if (!r.success) {
    const shape = mistakesOf(r.error.issues, input, (path) => subjectOf(path, input)).map((m): Issue => ({ severity: 'error', code: 'shape', ...m }));
    return { ok: false, issues: most([...shape, ...errors(checkReferences(readable(input)))]) };
  }
  const issues = checkReferences(r.data);
  const wrong = errors(issues);
  return wrong.length ? { ok: false, issues: most([...wrong, ...issues.filter((i) => i.severity !== 'error')]) } : { ok: true, doc: r.data, issues };
}

/** The remarks of `parseOneLine` about a document that is good: a port name that has no meaning, for example. */
export const remarksOf = (doc: OneLine): Issue[] => checkReferences(doc).filter((i) => i.severity !== 'error');

/** Several issues as one text, for a place with room for one message only. */
export function issuesText(issues: readonly Issue[], show = 3): string {
  const named = issues.filter((i) => i.code !== 'more');
  const cut = issues.find((i) => i.code === 'more')?.text.match(/\d+/)?.[0];
  const rest = Math.max(0, named.length - show) + Number(cut ?? 0);
  return [...named.slice(0, show).map((i) => i.text), ...(rest ? [`And ${rest} more.`] : [])].join(' ');
}

const errors = (issues: Issue[]) => issues.filter((i) => i.severity === 'error');
function most(issues: Issue[]): Issue[] {
  const rest = issues.length - MAX_MISTAKES;
  if (rest <= 0) return issues;
  return [...issues.slice(0, MAX_MISTAKES), { severity: 'error', code: 'more', ids: [], text: `And ${rest} more.` }];
}

const listOf = (input: unknown, key: string): unknown[] => {
  const x = at(input, [key]);
  return Array.isArray(x) ? x : [];
};
function tooLarge(input: unknown): Issue | null {
  for (const [key, limit, what] of [
    ['nodes', MAX_NODES, 'items'],
    ['edges', MAX_EDGES, 'connections'],
    ['assemblies', MAX_NODES, 'lineups'],
  ] as const) {
    const n = listOf(input, key).length;
    const say = (x: number) => x.toLocaleString('en-US');
    if (n > limit)
      return { severity: 'error', code: 'too-large', ids: [], text: `The one-line has ${say(n)} ${what}. The most that opens is ${say(limit)}. Split it into several drawings.` };
  }
  return null;
}

/** A connection written by hand needs no id of its own: it gets `from>to`, and a number when two run side by side. */
function withEdgeIds(input: unknown): unknown {
  const edges = listOf(input, 'edges');
  const bare = (e: unknown) =>
    typeof e === 'object' && e !== null && !Array.isArray(e) && at(e, ['id']) === undefined && typeof at(e, ['from']) === 'string' && typeof at(e, ['to']) === 'string';
  if (!edges.some(bare)) return input;
  const used = new Set([...listOf(input, 'nodes'), ...listOf(input, 'assemblies'), ...edges].map((e) => at(e, ['id'])));
  const nextSuffix = new Map<string, number>();
  const named = edges.map((e, i) => {
    if (!bare(e)) return e;
    const both = `${String(at(e, ['from']))}>${String(at(e, ['to']))}`;
    const fallback = `connection-${i + 1}`;
    const base = both.length <= 60 ? both : fallback;
    let own = base;
    let k = nextSuffix.get(base) ?? 2;
    while (used.has(own)) {
      const suffix = `-${k++}`;
      own = (base.length + suffix.length <= MAX_ID_LENGTH ? base : fallback) + suffix;
    }
    nextSuffix.set(base, k);
    used.add(own);
    return { ...(e as object), id: own };
  });
  return { ...(input as object), edges: named };
}

const NODE_FIELDS = [...Object.keys(NodeSchema.shape), ...Object.keys(Rating.shape).map((k) => `rating.${k}`)];
const LISTS: Readonly<Record<string, { name: string; fields: readonly string[] }>> = {
  nodes: { name: 'Item', fields: NODE_FIELDS },
  edges: { name: 'Connection', fields: Object.keys(EdgeSchema.shape) },
  assemblies: {
    name: 'Lineup',
    fields: [...Object.keys(AssemblySchema.shape), ...Object.keys(Rating.shape).map((k) => `rating.${k}`), ...['boundaryM', 'incidentCal', 'study'].map((k) => `arcFlash.${k}`)],
  },
  interlocks: { name: 'Interlock', fields: Object.keys(InterlockSchema.shape) },
  automation: { name: 'Automation', fields: Object.keys(AutomationSchema.shape) },
  procedures: { name: 'Procedure', fields: Object.keys(ProcedureSchema.shape) },
};

/** `['nodes', 3, 'rating', 'a']` is about `Item CB-1`, field `rating.a`. */
function subjectOf(path: readonly PropertyKey[], input: unknown): Subject {
  const [key, index, ...field] = path;
  const list = LISTS[String(key)];
  if (!list || typeof index !== 'number') return { name: 'The document', ids: [], field: path, fields: Object.keys(OneLineSchema.shape) };
  const entry = at(input, [key!, index]);
  const own = at(entry, ['id']);
  const known = typeof own === 'string' && own !== '';
  const tag = at(entry, ['tag']) ?? at(entry, ['name']) ?? at(entry, ['title']);
  const name = known ? `${list.name} ${own.slice(0, 64)}` : `${list.name} number ${index + 1} in "${String(key)}"${typeof tag === 'string' ? ` ("${tag.slice(0, 40)}")` : ''}`;
  if (key === 'procedures' && field[0] === 'steps' && typeof field[1] === 'number')
    return { name: `${name}, step ${field[1] + 1}`, ids: [], field: field.slice(2), fields: Object.keys(StepSchema.shape) };
  return { name, ids: known ? [own] : [], field, fields: list.fields };
}

/** What can be read of a document with mistakes in it, to look at its references as well. */
function readable(input: unknown): OneLine {
  const good = <T>(key: string, schema: z.ZodType<T>) =>
    listOf(input, key).flatMap((x) => {
      const r = schema.safeParse(x);
      return r.success ? [r.data] : [];
    });
  // an item with a mistake in one field is still there for the connections that name it
  const named = z.looseObject({ id });
  return {
    schema: SCHEMA_ID,
    id: '',
    name: '',
    hz: 60,
    nodes: good('nodes', named) as OneLineNode[],
    assemblies: good('assemblies', named) as Assembly[],
    edges: good('edges', EdgeSchema),
    interlocks: good('interlocks', InterlockSchema),
    automation: good('automation', AutomationSchema),
    procedures: good('procedures', ProcedureSchema),
  };
}

const NAMES: Partial<Record<NodeType, string>> = { ats: 'An ATS', sts: 'An STS', ups: 'A UPS', load: 'A load' };
const an = (t: NodeType) => NAMES[t] ?? t;

function checkReferences(doc: OneLine): Issue[] {
  const out: Issue[] = [];
  const err = (code: string, ids: string[], text: string) => out.push({ severity: 'error', code, ids, text });
  const seen = new Set<string>();
  for (const x of [...doc.nodes, ...doc.assemblies, ...doc.edges]) {
    if (seen.has(x.id)) err('duplicate-id', [x.id], `The id ${x.id} is used more than once.`);
    seen.add(x.id);
  }
  const nodes = new Map(doc.nodes.map((n) => [n.id, n]));
  const asm = new Set(doc.assemblies.map((a) => a.id));
  for (const n of doc.nodes) if (n.in && !asm.has(n.in)) err('missing-assembly', [n.id], `${n.id} is built into ${n.in}, which is not in the document.`);
  for (const e of doc.edges) {
    for (const end of [e.from, e.to]) if (!nodes.has(end)) err('missing-node', [e.id, end], `Connection ${e.id} ends at ${end}, which is not in the document.`);
    if (e.from === e.to) err('self-loop', [e.id], `Connection ${e.id} starts and ends at ${e.from}.`);
    const to = nodes.get(e.to);
    if (!to || !e.port) continue;
    const allowed = PORTS_OF[to.type];
    if (allowed && !allowed.includes(e.port))
      err('wrong-port', [e.id, e.to], `Connection ${e.id} names the input ${e.port} of ${e.to}. ${an(to.type)} has ${allowed.slice(0, -1).join(', ')} and ${allowed.at(-1)}.`);
    else if (!allowed && e.port !== 'input')
      out.push({ severity: 'warning', code: 'port-ignored', ids: [e.id, e.to], text: `Connection ${e.id} names the input ${e.port}, but ${e.to} has only one input.` });
  }
  const need = (where: string, ids: string[]) => {
    for (const i of ids) if (!nodes.has(i)) err('missing-node', [i], `${where} names ${i}, which is not in the document.`);
  };
  /** they also have to be devices that open and close, each named once */
  const needContacts = (where: string, ids: string[]) => {
    need(where, ids);
    for (const i of ids) {
      const n = nodes.get(i);
      if (n && n.type !== 'breaker' && n.type !== 'switch' && n.type !== 'fuse') err('not-a-switch', [i], `${where} names ${i}, which is not a breaker, a switch or a fuse.`);
    }
    if (new Set(ids).size < ids.length) err('named-twice', ids, `${where} names the same device twice.`);
  };
  for (const k of doc.interlocks) needContacts(`Interlock ${k.id}`, k.ids);
  const schemes = new Set<string>();
  for (const a of doc.automation) {
    if (schemes.has(a.id)) err('duplicate-id', [a.id], `The automation id ${a.id} is used more than once.`);
    schemes.add(a.id);
    needContacts(`Automation ${a.id}`, [...a.mains, a.tie]);
  }
  const procedures = new Set<string>();
  for (const p of doc.procedures) {
    if (procedures.has(p.id)) err('duplicate-id', [p.id], `The procedure id ${p.id} is used more than once.`);
    procedures.add(p.id);
    for (const s of p.steps) {
      if (!nodes.has(s.target) && !asm.has(s.target)) err('missing-node', [s.target], `Procedure ${p.id}, step ${s.id} names ${s.target}, which is not in the document.`);
      need(
        `Procedure ${p.id}, step ${s.id}`,
        [...(s.expect ? [s.expect] : []), ...(s.also ?? [])].map((x) => x.id),
      );
    }
  }
  return out;
}
