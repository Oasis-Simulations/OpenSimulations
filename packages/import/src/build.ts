/** Small helpers that every reader uses to end up with a valid document. */
import {
  isReservedId,
  parseOneLine,
  SCHEMA_ID,
  TYPE_NAMES,
  type AssemblyKind,
  type Issue,
  type OneLine,
  type OneLineEdge,
  type OneLineNode,
  type Assembly,
} from '@openline3d/core';
import { fedSources, isSource, turnFed, unfedParts } from './direction';
import { misfit, tagKind } from './grammar';
import { ImportError, LIMITS, plain } from './limits';
import { marked, nameLineups } from './names';
import { settlePositions } from './positions';

/** Ids that are safe, short and used once. */
export class Ids {
  private readonly used = new Set<string>();
  make(want: string, spare = 'item'): string {
    const base =
      plain(want, 56)
        .replace(/[^A-Za-z0-9._#-]+/g, '-')
        .replace(/^-+|-+$/g, '') || spare;
    let id = base;
    for (let n = 2; this.used.has(id) || isReservedId(id); n++) id = `${base}-${n}`;
    this.used.add(id);
    return id;
  }
}

export interface Draft {
  name: string;
  file: string;
  tool: string;
  nodes: OneLineNode[];
  edges: OneLineEdge[];
  assemblies: Assembly[];
  issues: Issue[];
  /** connections that run beside another one between the same two items, by id. Without this a second one is the same line, found twice. */
  beside?: Set<string>;
  /** how sure the reader was of an item before it saw that no source reaches it, by id */
  alone?: Record<string, number>;
  interlocks?: OneLine['interlocks'];
  description?: string;
  hz?: 50 | 60;
  drawing?: OneLine['drawing'];
}

export type Finished = { doc: OneLine; issues: Issue[]; alone?: Record<string, number> };
export function finish(d: Draft): Finished {
  if (!d.nodes.length) throw new ImportError('nothing-found', 'No one-line symbols were found in this file. Check that the page is the one-line, or draw it in the editor.');
  if (d.nodes.length > LIMITS.nodes) throw new ImportError('too-large', `This file has more than ${LIMITS.nodes} items. Split it into smaller drawings.`);
  const many = (most: number) => new ImportError('too-large', `This file has more than ${most} connections. Split it into smaller drawings.`);
  if (d.edges.length > LIMITS.links) throw many(LIMITS.links);
  const seen = new Set<string>();
  const ids = new Set(d.nodes.map((n) => n.id));
  const kept = d.edges.filter((e) => {
    const k = `${e.from}>${e.to}:${e.port ?? ''}`;
    if (e.from === e.to || !ids.has(e.from) || !ids.has(e.to) || (seen.has(k) && !d.beside?.has(e.id))) return false;
    seen.add(k);
    return true;
  });
  if (kept.length > LIMITS.edges) throw many(LIMITS.edges);
  const edges = freeSources(d.nodes, kept, d.issues);
  checkKinds({ ...d, edges });
  const positions = settlePositions(d.nodes, edges, d.interlocks ?? []);
  const used = new Set(d.nodes.map((n) => n.in).filter(Boolean));
  const nameless = new Set(d.issues.filter((i) => i.code === 'no-tag' || i.code === 'guessed-bus').flatMap((i) => i.ids));
  const assemblies = nameLineups({ nodes: d.nodes, assemblies: d.assemblies.filter((a) => used.has(a.id)) }, nameless);
  for (const n of d.nodes) if (nameless.has(n.id) && !n.tag) n.tag = marked(n.id);
  const input = {
    schema: SCHEMA_ID,
    id: new Ids().make(d.file.replace(/\.[a-z0-9]+$/i, ''), 'one-line'),
    name: plain(d.name, 150) || 'Imported one-line',
    ...(d.description ? { description: plain(d.description, 1900) } : {}),
    ...(d.hz ? { hz: d.hz } : {}),
    ...(d.drawing ? { drawing: d.drawing } : {}),
    origin: { kind: 'import' as const, file: plain(d.file, 250), tool: d.tool, reviewed: false },
    assemblies,
    nodes: d.nodes,
    edges,
    ...(d.interlocks?.length ? { interlocks: d.interlocks } : {}),
  };
  const r = parseOneLine(input);
  if (!r.ok && r.issues[0]?.code === 'too-large') throw new ImportError('too-large', r.issues[0].text);
  if (!r.ok) throw new ImportError('invalid', `The result is not a valid one-line: ${r.issues[0]?.text ?? 'unknown reason'}`);
  const all = [...positions, ...d.issues, ...r.issues];
  // first what makes a whole part of the plant wrong
  const issues = [...all.filter((i) => i.code === NO_FEED), ...all.filter((i) => i.code !== NO_FEED)];
  return { doc: r.doc, issues, ...(d.alone && Object.keys(d.alone).length ? { alone: d.alone } : {}) };
}

/** Nothing feeds a source: turns what runs into one, and says so. */
function freeSources(nodes: OneLineNode[], edges: OneLineEdge[], issues: Issue[]): OneLineEdge[] {
  const { net, turned } = turnFed({ nodes, edges });
  for (const t of turned) issues.push({ severity: 'warning', code: 'source-turned', ids: t.ids, text: t.text });
  return net.edges;
}

/** Boards carry each other's names, and a breaker has the name of what it feeds. */
const ALIKE: ReadonlySet<string> = new Set(['bus', 'panel', 'breaker', 'switch', 'fuse', 'load']);

/** What an item is called and how large it is against what it was read as. Every reader ends here, so each one asks. */
function checkKinds({ nodes, edges, issues, alone }: Pick<Draft, 'nodes' | 'edges' | 'issues' | 'alone'>): void {
  const told = new Set(issues.filter((i) => i.code === 'kind-doubt').flatMap((i) => i.ids));
  const ask = (n: OneLineNode, most: number) => {
    n.source = { ...n.source, confidence: Math.min(n.source?.confidence ?? 1, most) };
    if (alone?.[n.id] !== undefined) alone[n.id] = Math.min(alone[n.id]!, most);
  };
  for (const n of nodes) {
    const said = tagKind(n.tag ?? n.id);
    const why =
      said && said !== n.type && !ALIKE.has(n.type) && !(n.type === 'pdu' && said === 'panel')
        ? `its name says ${TYPE_NAMES[said].toLowerCase()}`
        : n.rating && !said
          ? misfit(n.type, n.rating)
          : null;
    if (!why || told.has(n.id)) continue;
    ask(n, 0.6);
    issues.push({
      severity: 'warning',
      code: 'kind-doubt',
      ids: [n.id],
      text: `Check what ${n.tag ?? n.id} is, read as: ${TYPE_NAMES[n.type].toLowerCase()}. ${why[0]!.toUpperCase()}${why.slice(1)}.`,
    });
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const [id, from] of fedSources({ nodes, edges })) {
    const n = byId.get(id)!;
    ask(n, 0.6);
    const f = byId.get(from[0]!)!;
    issues.push({
      severity: 'warning',
      code: 'source-fed',
      ids: [id, f.id],
      text: `${n.tag ?? id} was read as a source, and ${f.tag ?? f.id} feeds it. One of the two is something else. Correct the type.`,
    });
  }
}

/** The code of the issue for items that no source reaches along the connections that were read. */
export const NO_FEED = 'no-source-found';

/**
 * An item that no utility and no generator reaches is either fed from another drawing or a line
 * was missed. Nobody knows which, so the reader is never sure of it, however clear its symbol is.
 * When the page shows no source at all, only the items where the power would come in are asked.
 * `ask` says what to do about it. Returns how sure the reader was of each before, for the moment when a
 * person draws the line.
 */
export function markUnfed(d: Pick<Draft, 'nodes' | 'edges' | 'issues'>, ask = 'A line may have been missed. Look at the drawing and draw it.'): Record<string, number> {
  const alone: Record<string, number> = {};
  // what a source feeds is known only once nothing feeds the source
  d.edges.splice(0, d.edges.length, ...freeSources(d.nodes, [...d.edges], d.issues));
  const byId = new Map(d.nodes.map((n) => [n.id, n]));
  const into = new Set(d.edges.filter((e) => e.from !== e.to).map((e) => e.to));
  const sources = d.nodes.some(isSource);
  const name = (n: OneLineNode) => n.tag ?? n.id;
  for (const [id, rest] of unfedParts(d)) {
    const n = byId.get(id)!;
    const behind = rest.map((x) => byId.get(x)!);
    for (const m of sources ? [n, ...behind] : [n]) {
      if (!m.source) continue;
      alone[m.id] = m.source.confidence ?? 1;
      m.source.confidence = Math.min(alone[m.id]!, 0.49);
    }
    // a transfer switch that only a generator feeds: a source is there, and the other one is missing
    const half = into.has(n.id) && ['ats', 'sts'].includes(n.type);
    d.issues.push({
      severity: 'warning',
      code: NO_FEED,
      ids: [n.id, ...behind.map((m) => m.id)],
      text: `The reader found no connection to ${half ? 'the normal' : 'a'} source for ${name(n)}${behind.length ? `, and so for ${behind.length === 1 ? name(behind[0]!) : `${behind.length} items`} behind it` : ''}. ${ask}`,
    });
  }
  return alone;
}

/** What kind of lineup a text names. */
export function lineupKind(text: string, volts?: number, drawout?: boolean): AssemblyKind | null {
  const s = text.toUpperCase();
  if (/\bMCC\b|MOTOR\s+CONTROL\s+CENT/.test(s)) return 'mcc';
  if (/\bBYPASS\b/.test(s) && !/SWITCHGEAR|SWGR/.test(s)) return 'bypass-cabinet';
  if (/PARALLEL/.test(s)) return 'paralleling-switchgear';
  if (/SWITCHBOARD|\bSWBD\b/.test(s)) return 'switchboard';
  if (/MEDIUM[-\s]+VOLTAGE|\bMV\s?-?(SWITCHGEAR|SWGR)?\b|\bMVSWGR\b/.test(s)) return 'mv-switchgear';
  if (/SWITCHGEAR|SWGR|\bSWG\b|SUBSTATION/.test(s)) return volts && volts > 1000 ? 'mv-switchgear' : 'lv-switchgear';
  if (/PANEL|\bPNL\b/.test(s)) return 'panelboard';
  if (volts && volts > 1000) return 'mv-switchgear';
  if (drawout) return 'lv-switchgear';
  return null;
}
