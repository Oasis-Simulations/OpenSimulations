/** Which symbol stands for a node, how large it is and what its label says. */
import { isDrawout, kva, kw, MV_LIMIT, SWITCHING, volts, type AssemblyKind, type Model, type OneLineNode, type OneLineRating, type SheetSymbol } from '@openline3d/core';

/** Everything that the sheet can draw. Finer than `SheetSymbol`: what looks different has a name of its own. */
export const GLYPHS = [
  'utility',
  'generator',
  'transformer',
  'bus',
  'breaker',
  'drawout-breaker',
  'mv-breaker',
  'starter',
  'switch',
  'fuse',
  'ats',
  'sts',
  'ups',
  'battery',
  'pdu',
  'panel',
  'motor',
  'load',
  'dual-load',
] as const;
export type Glyph = (typeof GLYPHS)[number];

const MOTOR_LOADS: ReadonlySet<string> = new Set(['pump', 'motor', 'chiller']);

export const isStarter = (n: OneLineNode): boolean => n.type === 'breaker' && n.params?.starter === true;

export function symbolOf(model: Model, n: OneLineNode): SheetSymbol {
  if (n.type === 'breaker') return isDrawout(model, n.id) && !isStarter(n) ? 'drawout-breaker' : 'breaker';
  if (n.type === 'load' && n.load && MOTOR_LOADS.has(n.load) && model.incoming.get(n.id)!.length < 2) return 'motor';
  return n.type;
}

export function glyphOf(model: Model, id: string): Glyph {
  const info = model.nodes.get(id)!;
  if (isStarter(info.node)) return 'starter';
  const s = symbolOf(model, info.node);
  if (s === 'drawout-breaker' && Math.max(info.vLine, info.vLoad) > MV_LIMIT) return 'mv-breaker';
  if (s === 'load' && model.incoming.get(id)!.length > 1) return 'dual-load';
  return s;
}

/** Half width and half height of each symbol when power flows down. Buses and panels grow with their taps. */
export const HALF: Readonly<Record<Glyph, readonly [number, number]>> = {
  utility: [15, 15],
  generator: [15, 15],
  transformer: [18, 25],
  bus: [20, 3],
  breaker: [10, 20],
  'drawout-breaker': [10, 25],
  'mv-breaker': [10, 25],
  starter: [10, 35],
  switch: [10, 20],
  fuse: [10, 20],
  ats: [35, 25],
  sts: [35, 25],
  ups: [60, 35],
  battery: [12, 12],
  pdu: [25, 25],
  panel: [20, 12],
  load: [10, 12],
  'dual-load': [25, 15],
  motor: [15, 15],
};
/** The same for one node. A load grows with its inputs when there are several of them. */
export function halfOf(model: Model, id: string, inputs = 1): readonly [number, number] {
  const g = glyphOf(model, id);
  return inputs > 1 && (g === 'load' || g === 'dual-load') ? [10 * inputs + 5, 15] : HALF[g];
}

export const isBar = (s: SheetSymbol) => s === 'bus' || s === 'panel';

// ------------------------------------------------------------------ what a label says

/** Phase voltage as it is printed, for the wye systems that have a name. */
const WYE: Readonly<Record<number, string>> = {
  190: '110',
  200: '115',
  208: '120',
  220: '127',
  380: '220',
  400: '230',
  415: '240',
  440: '254',
  480: '277',
  600: '347',
  690: '400',
  2400: '1.39',
  4160: '2.4',
  12470: '7.2',
  13200: '7.62',
  13800: '7.97',
  24940: '14.4',
  34500: '19.92',
};
type Wiring = { phases?: number; wires?: number } | undefined;

/** "480Y/277 V" for a wye system with a neutral that has a name; the plain voltage for everything else. */
export function voltageText(v: number, r: Wiring): string {
  if (r?.phases === 1 && r.wires === 3 && (v === 240 || v === 220 || v === 230)) return `${v / 2}/${v} V`;
  const low = r?.phases === 3 && r.wires === 4 ? WYE[v] : undefined;
  return low ? volts(v).replace(' ', `Y/${low} `) : volts(v);
}
/** "480Y/277 V, 3PH, 4W". Phases and wires stand there only when the document has them. */
export function systemText(v: number, r: Wiring): string {
  return [voltageText(v, r), r?.phases && `${r.phases}PH`, r?.wires && `${r.wires}W`].filter(Boolean).join(', ');
}

export type Winding = 'delta' | 'wye' | 'wye-g';
/** Reads "delta-wye", "Dyn11", "D-YG" and the like. Unknown stays unmarked. */
export function windingsOf(params: Record<string, unknown> | undefined): readonly [Winding | null, Winding | null] | undefined {
  const raw = params?.windings ?? params?.connection ?? params?.vectorGroup;
  if (typeof raw !== 'string') return undefined;
  const one = (t: string): Winding | null => (/^d/i.test(t) ? 'delta' : /^y|^w|^star/i.test(t) ? (/n|g|gnd|ground/i.test(t.replace(/^wye|^star/i, '')) ? 'wye-g' : 'wye') : null);
  const m = /^\s*(delta|wye|star|d|yn?g?|y)\s*[-/ ,]*\s*(delta|wye|star|d|y)\s*[-/ ]*(.*)$/i.exec(raw);
  return m ? [one(m[1]!), one(m[2]! + (m[3] ?? ''))] : undefined;
}

const plain = (v: number, d = 1) => String(Number(v.toFixed(d)));

// ------------------------------------------------------------------ what a lineup says for its buses

const LINEUP = ['ka', 'phases', 'wires'] as const;
const written = new WeakMap<Model, Map<string, OneLineRating>>();
/** The rating of an item as the document has it, without what its lineup lends it. */
const ownRating = (model: Model, id: string): OneLineRating => {
  let all = written.get(model);
  if (!all) written.set(model, (all = new Map(model.doc.nodes.map((n) => [n.id, n.rating ?? {}]))));
  return all.get(id) ?? {};
};

/**
 * What the enclosure prints for all buses in it. A lineup with one bus prints it beside that bus,
 * and a bus that says something itself prints that, so every value stands on the sheet once.
 */
function lineupRating(model: Model, id: string): OneLineRating {
  const a = model.assemblies.get(id);
  if (!a?.rating || a.buses.length === 1) return {};
  const out: OneLineRating = {};
  for (const k of LINEUP)
    if (!a.buses.length || a.buses.some((b) => ownRating(model, b)[k] === undefined)) Object.assign(out, a.rating[k] === undefined ? {} : { [k]: a.rating[k] });
  return out;
}

/** What stands beside an item: its own rating, and for the only bus of a lineup that of the lineup. */
function printed(model: Model, n: OneLineNode): OneLineRating | undefined {
  if (n.type !== 'bus') return n.rating;
  const own = ownRating(model, n.id);
  const a = n.in ? model.assemblies.get(n.in) : undefined;
  if (a?.buses.length !== 1) return own;
  const { v, a: amps } = a.rating ?? {};
  return { ...(v === undefined ? {} : { v }), ...(amps === undefined ? {} : { a: amps }), ...n.rating };
}

/** The ratings on the sheet, line by line, most important first. */
function ratings(n: OneLineNode, r: OneLineRating | undefined): string[] {
  if (!r) return [];
  const out: (string | false | 0 | undefined)[] = [];
  const ampere = r.a && `${plain(r.a)} A`;
  const fault = r.ka && `${plain(r.ka)} kA`;
  if (SWITCHING.has(n.type))
    return [r.frameA && r.a && r.frameA !== r.a ? `${r.frameA}AF/${r.a}AT` : ampere, [r.poles && `${r.poles}P`, fault].filter(Boolean).join(', ')].filter((x): x is string => !!x);
  if (n.type === 'transformer') {
    // the wires of a transformer are those of its load side
    out.push(r.kva && kva(r.kva), r.v && r.vSecondary && `${volts(r.v)} - ${voltageText(r.vSecondary, r)}`, r.zPct && `${plain(r.zPct, 2)}% Z`);
  } else if (n.type === 'bus') {
    out.push(r.v && systemText(r.v, r), [ampere, fault].filter(Boolean).join(', '));
  } else {
    const both = r.v && r.vSecondary && r.vSecondary !== r.v;
    out.push(
      r.kw && n.type !== 'pdu' && kw(r.kw),
      r.kva && !(r.kw && n.type === 'ups') && kva(r.kva),
      ampere,
      both ? `${volts(r.v!)} - ${voltageText(r.vSecondary!, r)}` : r.v && systemText(r.v, r),
      fault,
    );
  }
  return out.filter((x): x is string => !!x);
}

/** Tag first, then the ratings, then what is normal and what is spare. */
export function labelLines(model: Model, n: OneLineNode): string[] {
  const lines = [model.nodes.get(n.id)!.tag, ...ratings(n, printed(model, n))];
  if (SWITCHING.has(n.type) && n.normal === 'open') {
    if (lines.length > 1) lines[lines.length - 1] += ', N.O.';
    else lines.push('N.O.');
  }
  if (SWITCHING.has(n.type) && !model.outgoing.get(n.id)!.length && /\bspare\b/i.test(n.name ?? '')) lines.push('SPARE');
  return lines;
}

const SHORT_KIND: Readonly<Record<AssemblyKind, string>> = {
  'mv-switchgear': 'MV SWITCHGEAR',
  'lv-switchgear': 'LV SWITCHGEAR',
  switchboard: 'SWITCHBOARD',
  'paralleling-switchgear': 'PARALLELING GEAR',
  panelboard: 'PANELBOARD',
  mcc: 'MOTOR CONTROL CENTER',
  'bypass-cabinet': 'BYPASS CABINET',
};

/** The tag of a lineup when no bus in it carries the same one. */
export function ownTag(model: Model, id: string): string | null {
  const a = model.assemblies.get(id);
  if (!a) return id;
  return a.buses.length === 1 && model.nodes.get(a.buses[0]!)!.tag === a.tag ? null : a.tag;
}

/** Text on an enclosure. When its only bus already prints the tag, the kind alone is enough. */
export function groupTitle(model: Model, id: string): string {
  const a = model.assemblies.get(id);
  if (!a) return id;
  const kind = SHORT_KIND[a.kind];
  const tag = ownTag(model, id);
  const r = lineupRating(model, id);
  const rating = [r.ka && `${plain(r.ka)} kA`, r.phases && `${r.phases}PH`, r.wires && `${r.wires}W`].filter(Boolean).join(', ');
  return [tag, kind, rating].filter(Boolean).join('  ');
}
