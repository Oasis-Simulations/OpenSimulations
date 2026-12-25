/**
 * From what a model says it saw to a document. Every value is checked as if a stranger had typed
 * it: unknown types, boxes outside the picture and connections to nothing are left out by name.
 */
import {
  ASSEMBLY_KINDS,
  LOAD_KINDS,
  NODE_TYPES,
  PORTS,
  TYPE_NAMES,
  type AssemblyKind,
  type Issue,
  type LoadKind,
  type NodeType,
  type OneLineEdge,
  type OneLineNode,
  type PortName,
} from '@openline3d/core';
import { Ids, markUnfed, type Draft } from '../build';
import { hint, read } from '../grammar';
import { LIMITS, plain } from '../limits';
import { LINEUP, lineupTag } from '../names';
import { decode } from '../read/cad-text';
import type { Cut, Size } from './image';

interface Item {
  ref: string;
  type: NodeType;
  tag: string;
  name: string;
  ratings: string;
  normal?: 'open' | 'closed';
  load?: LoadKind;
  lineup?: string;
  picture: number;
  box: [number, number, number, number];
  sure: number;
}
export interface Reading {
  oneLine: boolean;
  title: string;
  lineups: { ref: string; tag: string; kind: AssemblyKind; ratings: string }[];
  items: Item[];
  links: { from: string; to: string; port?: PortName; conductors: string; sure: number }[];
  unclear: string[];
  /** entries that did not have the right form */
  bad: number;
}

/** A model that is sure is still a model: nothing it says counts as more than this. */
const SURE = { high: 0.85, medium: 0.6, low: 0.35 } as const;

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const words = (x: unknown, max: number) => (typeof x === 'string' ? decode(x).slice(0, max) : '');
const oneOf = <T extends string>(list: readonly T[], x: unknown): T | undefined => list.find((v) => v === x);
const sureOf = (x: unknown) => SURE[oneOf(['high', 'medium', 'low'] as const, x) ?? 'low'];

/** null when the answer as a whole does not have the form that was asked for. */
export function check(input: unknown): Reading | null {
  if (!isObject(input) || !Array.isArray(input.items) || !Array.isArray(input.connections) || !Array.isArray(input.lineups) || typeof input.is_one_line !== 'boolean') return null;
  const out: Reading = { oneLine: input.is_one_line, title: words(input.title, 150), lineups: [], items: [], links: [], unclear: [], bad: 0 };
  for (const x of input.lineups.slice(0, 300) as unknown[]) {
    const kind = isObject(x) ? oneOf(ASSEMBLY_KINDS, x.kind) : undefined;
    if (!isObject(x) || typeof x.ref !== 'string' || !kind) out.bad++;
    else out.lineups.push({ ref: x.ref, tag: words(x.tag, 64), kind, ratings: words(x.ratings, 200) });
  }
  for (const x of input.items.slice(0, LIMITS.nodes) as unknown[]) {
    const type = isObject(x) ? oneOf(NODE_TYPES, x.type) : undefined;
    const sides = isObject(x) ? [x.left, x.top, x.right, x.bottom] : [];
    if (!isObject(x) || typeof x.ref !== 'string' || !type || !sides.every((n): n is number => typeof n === 'number' && Number.isFinite(n))) {
      out.bad++;
      continue;
    }
    const [l, t, r, b] = sides as [number, number, number, number];
    const normal = oneOf(['open', 'closed'] as const, x.normal);
    const load = oneOf(LOAD_KINDS, x.load);
    out.items.push({
      ref: x.ref,
      type,
      tag: words(x.tag, 64),
      name: words(x.name, 120),
      ratings: words(x.ratings, 300),
      ...(normal ? { normal } : {}),
      ...(load ? { load } : {}),
      ...(typeof x.lineup === 'string' ? { lineup: x.lineup } : {}),
      picture: typeof x.picture === 'number' ? Math.round(x.picture) : 1,
      box: [Math.min(l, r), Math.min(t, b), Math.max(l, r), Math.max(t, b)],
      sure: sureOf(x.confidence),
    });
  }
  for (const x of input.connections.slice(0, 4 * LIMITS.nodes) as unknown[]) {
    if (!isObject(x) || typeof x.from !== 'string' || typeof x.to !== 'string') {
      out.bad++;
      continue;
    }
    const port = oneOf(PORTS, x.port);
    out.links.push({ from: x.from, to: x.to, ...(port ? { port } : {}), conductors: words(x.conductors, 200), sure: sureOf(x.confidence) });
  }
  if (Array.isArray(input.unclear)) for (const x of input.unclear.slice(0, 40) as unknown[]) if (words(x, 200)) out.unclear.push(words(x, 200));
  return out;
}

/** the mark on the drawing, or the words N.O. and N.C. among the ratings */
const normalOf = (x: Item) => x.normal ?? read(`${x.ratings} ; ${x.name}`).normal;

const PORTED: Partial<Record<NodeType, readonly PortName[]>> = { ats: ['normal', 'emergency'], sts: ['s1', 's2'], ups: ['input', 'bypass', 'dc'], load: ['feedA', 'feedB'] };

/** `scale` turns pixels of the picture into the units of the underlay. */
export function toDraft(r: Reading, cuts: readonly Cut[], size: Size, o: { file: string; name: string; page?: number; scale?: number }): Draft {
  const scale = o.scale ?? 1;
  const issues: Issue[] = [];
  const say = (severity: Issue['severity'], code: string, ids: string[], text: string) => issues.push({ severity, code, ids, text });

  // ---- one place for each item, in pixels of the whole picture
  interface Placed extends Item {
    off: boolean;
    /** what two views of the item do not agree on */
    split: Set<string>;
  }
  const same = new Map<string, string>();
  const kept: Placed[] = [];
  const near = 0.03 * Math.max(size.w, size.h);
  const lineupOf = (ref?: string) => r.lineups.find((l) => l.ref === ref);
  /** One view can show what another leaves out. Where both show it and differ, the surer one stands. */
  const join = (q: Placed, x: Item) => {
    const surer = x.sure > q.sure;
    const normal = normalOf(x);
    if (!q.normal) q.normal = normal;
    else if (normal && normal !== q.normal) {
      q.split.add('normal position');
      // open is the mark that has to be printed, so it stands when neither view is surer
      if (surer || (x.sure === q.sure && normal === 'open')) q.normal = normal;
    }
    if (!q.load || q.load === 'generic') q.load = x.load ?? q.load;
    else if (x.load && x.load !== 'generic' && x.load !== q.load) {
      q.split.add('kind of load');
      if (surer) q.load = x.load;
    }
    const [a, b] = [lineupOf(q.lineup), lineupOf(x.lineup)];
    if (!a) q.lineup = b ? b.ref : q.lineup;
    else if (b && a !== b && !(a.tag && a.tag.toUpperCase() === b.tag.toUpperCase())) {
      q.split.add('lineup');
      if (surer) q.lineup = b.ref;
    }
  };
  for (const x of r.items) {
    const cut = cuts[x.picture - 1];
    const c = cut ?? cuts[0]!;
    const k = c.w / c.sent.w;
    const off = !cut || x.box[2] <= 0 || x.box[3] <= 0 || x.box[0] >= c.sent.w || x.box[1] >= c.sent.h;
    const fit = (v: number, max: number) => Math.min(max, Math.max(0, v));
    const box: Item['box'] = [fit(c.x + k * x.box[0], size.w), fit(c.y + k * x.box[1], size.h), fit(c.x + k * x.box[2], size.w), fit(c.y + k * x.box[3], size.h)];
    const twin = kept.find((q) => {
      if (q.type !== x.type || (q.tag && x.tag && q.tag.toUpperCase() !== x.tag.toUpperCase())) return false;
      const over = Math.max(0, Math.min(q.box[2], box[2]) - Math.max(q.box[0], box[0])) * Math.max(0, Math.min(q.box[3], box[3]) - Math.max(q.box[1], box[1]));
      const least = Math.min((q.box[2] - q.box[0]) * (q.box[3] - q.box[1]), (box[2] - box[0]) * (box[3] - box[1]));
      const apart = Math.hypot((q.box[0] + q.box[2] - box[0] - box[2]) / 2, (q.box[1] + q.box[3] - box[1] - box[3]) / 2);
      return over > 0.5 * least || (!!q.tag && q.tag.toUpperCase() === x.tag.toUpperCase() && q.picture !== x.picture && apart < near);
    });
    if (same.has(x.ref)) {
      r.bad++;
      continue;
    }
    if (twin) {
      same.set(x.ref, twin.ref);
      join(twin, x);
      twin.tag ||= x.tag;
      twin.name ||= x.name;
      if (x.ratings.length > twin.ratings.length) twin.ratings = x.ratings;
      twin.sure = Math.max(twin.sure, x.sure);
      continue;
    }
    same.set(x.ref, x.ref);
    const normal = normalOf(x);
    kept.push({ ...x, ...(normal ? { normal } : {}), box, off, split: new Set() });
  }

  // ---- items
  const ids = new Ids();
  const at = new Map<string, OneLineNode>();
  const tags = new Map<string, number>();
  for (const x of kept) if (x.tag) tags.set(x.tag.toUpperCase(), (tags.get(x.tag.toUpperCase()) ?? 0) + 1);
  const count = new Map<string, number>();
  for (const x of kept) {
    const n = (count.get(x.type) ?? 0) + 1;
    count.set(x.type, n);
    const id = ids.make(x.tag || `${x.type.toUpperCase().slice(0, 4)}-${n}`);
    // the numbers come from the printed text through our own grammar, never from the model
    const told = read(`${x.ratings} ; ${x.name}`);
    const rating = { ...told.rating };
    if (!['transformer', 'ups', 'pdu'].includes(x.type)) delete rating.vSecondary;
    if (x.type !== 'transformer') delete rating.zPct;
    if (told.hp && x.type === 'load' && rating.kw === undefined) rating.kw = Math.round(told.hp * 7.46) / 10;
    let sure = x.tag ? x.sure : Math.min(x.sure, 0.6);
    const guess = x.tag ? hint(x.tag) : null;
    if (guess && guess.sure > 0.8 && guess.type !== x.type && !['bus', 'panel', 'load'].includes(guess.type)) {
      sure = Math.min(sure, 0.5);
      say('warning', 'guessed-type', [id], `${x.tag} was read as ${TYPE_NAMES[x.type].toLowerCase()}, but its tag looks like ${TYPE_NAMES[guess.type].toLowerCase()}.`);
    }
    if (x.off) {
      sure = Math.min(sure, 0.4);
      say('warning', 'no-place', [id], `The place of ${x.tag || id} on the picture is not known.`);
    }
    if (x.split.size) {
      sure = Math.min(sure, 0.5);
      say('warning', 'views-differ', [id], `Two views of ${x.tag || id} do not agree on its ${[...x.split].join(' and ')}. Check it on the drawing.`);
    }
    if (x.tag && tags.get(x.tag.toUpperCase())! > 1) say('info', 'same-tag', [id], `${x.tag} stands on more than one item.`);
    const node: OneLineNode = {
      id,
      type: x.type,
      ...(x.tag && x.tag !== id ? { tag: x.tag } : {}),
      ...(x.name ? { name: x.name } : {}),
      ...(Object.keys(rating).length ? { rating } : {}),
      ...((x.normal ?? told.normal) ? { normal: x.normal ?? told.normal } : {}),
      ...(x.type === 'load' ? { load: x.load ?? 'generic' } : {}),
      ...(told.hp ? { params: { hp: told.hp } } : {}),
      pos: { x: round((scale * (x.box[0] + x.box[2])) / 2), y: round((scale * (x.box[1] + x.box[3])) / 2) },
      source: {
        ...(o.page ? { page: o.page } : {}),
        box: [round(scale * x.box[0]), round(scale * x.box[1]), round(scale * (x.box[2] - x.box[0])), round(scale * (x.box[3] - x.box[1]))],
        text: plain([x.tag, x.ratings, x.name].filter(Boolean).join(' | '), 400),
        confidence: round(sure),
      },
    };
    if (x.type === 'bus') {
      const flat = x.box[2] - x.box[0] >= x.box[3] - x.box[1];
      const half = (scale * (flat ? x.box[2] - x.box[0] : x.box[3] - x.box[1])) / 2;
      if (half > 1) node.bar = { half: round(half), dir: flat ? 'h' : 'v' };
    }
    if (!node.source!.text) delete node.source!.text;
    at.set(x.ref, node);
    if (!x.tag) say('info', 'no-tag', [id], `No tag was found for ${id} (${TYPE_NAMES[x.type].toLowerCase()}).`);
    else if (sure < 0.7) say('info', 'low-confidence', [id], `Check ${x.tag}: ${TYPE_NAMES[x.type].toLowerCase()}, read with low confidence.`);
  }

  // ---- lineups
  const assemblies: Draft['assemblies'] = [];
  for (const l of r.lineups) {
    const own = kept.filter((x) => x.lineup === l.ref && !['utility', 'generator', 'load'].includes(x.type));
    if (!own.length || own.some((x) => at.get(x.ref)!.in)) continue;
    const id = ids.make(l.tag || `${LINEUP}-${assemblies.length + 1}`);
    const { v, a, ka } = read(l.ratings).rating;
    const rating = { ...(v ? { v } : {}), ...(a ? { a } : {}), ...(ka ? { ka } : {}) };
    assemblies.push({ id, kind: l.kind, ...lineupTag(id, l.tag ?? ''), ...(Object.keys(rating).length ? { rating } : {}) });
    for (const x of own) at.get(x.ref)!.in = id;
  }

  // ---- connections
  const edgeIds = new Ids();
  const edges: OneLineEdge[] = [];
  let lost = 0;
  for (const l of r.links) {
    let [a, b] = [at.get(same.get(l.from) ?? ''), at.get(same.get(l.to) ?? '')];
    if (!a || !b) {
      lost++;
      continue;
    }
    if (a === b) continue;
    let sure = Math.min(l.sure, a.source!.confidence! + 0.2, b.source!.confidence! + 0.2);
    // nothing feeds a utility, and a load feeds nothing
    if ((b.type === 'utility' && a.type !== 'utility') || (a.type === 'load' && b.type !== 'load')) {
      [a, b] = [b, a];
      sure = Math.min(sure, 0.5);
    }
    const port = l.port && PORTED[b.type]?.includes(l.port) ? l.port : undefined;
    edges.push({
      id: edgeIds.make(`${a.id.slice(0, 26)}-to-${b.id.slice(0, 26)}`),
      from: a.id,
      to: b.id,
      ...(port ? { port } : {}),
      ...(l.conductors ? { conductors: l.conductors } : {}),
      confidence: round(sure),
    });
    if (sure < 0.5) say('warning', 'guessed-connection', [a.id, b.id], `The connection from ${a.id} to ${b.id} is a guess.`);
  }
  const used = new Set(edges.flatMap((e) => [e.from, e.to]));
  for (const n of at.values()) if (!used.has(n.id)) say('warning', 'not-connected', [n.id], `${n.tag ?? n.id} is not connected to anything. Draw its connection.`);
  if (at.size && ![...at.values()].some((n) => n.type === 'utility' || n.type === 'generator'))
    say('warning', 'no-source', [], 'No utility or generator was found, so nothing will be energized. Add the source.');
  const alone = markUnfed({ nodes: [...at.values()], edges, issues });
  if (lost) say('warning', 'lost-connections', [], `${lost} connections were left out, because one of their ends is not a known item.`);
  if (r.bad) say('warning', 'bad-entries', [], `${r.bad} entries of the answer were not usable and were left out.`);
  for (const u of r.unclear) say('warning', 'unclear', [], `Not recorded: ${u}`);
  return { name: r.title || o.name, file: o.file, tool: 'open-line-3d import', nodes: [...at.values()], edges, assemblies, issues, alone };
}

const round = (x: number) => Math.round(x * 100) / 100;
