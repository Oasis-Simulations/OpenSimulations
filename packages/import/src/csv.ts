/**
 * Equipment schedules as CSV. One table is enough: a row for each item, with what feeds it. A
 * second table of connections may follow after a blank line. Column names are matched loosely,
 * because every office has its own.
 */
import {
  ASSEMBLY_KINDS,
  LOAD_KINDS,
  DEVICE_ROLES,
  NODE_TYPES,
  PORTS,
  type AssemblyKind,
  type DeviceRole,
  type Issue,
  type LoadKind,
  type NodeType,
  type OneLine,
  type OneLineNode,
  type PortName,
} from '@openline3d/core';
import { Ids, lineupKind, markUnfed, type Draft } from './build';
import { hint, read } from './grammar';
import { Budget, ImportError, LIMITS, plain } from './limits';
import { lineupTag } from './names';
import { decode } from './read/cad-text';
import { Flow } from './positions';

type Col =
  | 'tag'
  | 'type'
  | 'name'
  | 'from'
  | 'from2'
  | 'to'
  | 'port'
  | 'v'
  | 'v2'
  | 'a'
  | 'frame'
  | 'kva'
  | 'kw'
  | 'hp'
  | 'ka'
  | 'z'
  | 'poles'
  | 'phases'
  | 'wires'
  | 'hz'
  | 'systemHz'
  | 'lineup'
  | 'lineupKind'
  | 'room'
  | 'side'
  | 'breaker'
  | 'breakerA'
  | 'cable'
  | 'normal'
  | 'load'
  | 'role'
  | 'pf'
  | 'starter'
  | 'lock'
  | 'model';

/** Names seen on schedules, without spaces, dots and case. The first one is the name we write. */
const NAMES: Readonly<Record<Col, readonly string[]>> = {
  tag: [
    'tag',
    'equipmenttag',
    'equiptag',
    'equipment',
    'equipmentid',
    'equipmentno',
    'equipmentnumber',
    'equipmentname',
    'equipmentdesignation',
    'equipno',
    'equip',
    'id',
    'designation',
    'desig',
    'mark',
    'item',
    'itemno',
    'unit',
    'unitno',
    'device',
    'devicetag',
    'panel',
    'panelname',
    'tagno',
    'tagnumber',
  ],
  type: ['type', 'equipmenttype', 'equiptype', 'kind', 'category', 'class', 'devicetype', 'itemtype'],
  name: ['name', 'description', 'desc', 'equipmentdescription', 'service', 'serves', 'remarks', 'comments', 'notes'],
  from: [
    'fedfrom',
    'from',
    'source',
    'fedby',
    'feed',
    'feeds from',
    'feedfrom',
    'supply',
    'suppliedfrom',
    'suppliedby',
    'upstream',
    'parent',
    'normalsource',
    'source1',
    'primarysource',
    'normalfeed',
    'poweredfrom',
    'powersource',
    'fromequipment',
  ],
  from2: ['secondsource', 'emergencysource', 'source2', 'alternatesource', 'altsource', 'emergencyfeed', 'from2', 'fedfrom2', 'backupsource', 'standbysource', 'feedb'],
  to: ['to', 'feeds', 'load side', 'toequipment', 'downstream', 'destination'],
  port: ['port', 'input', 'terminal'],
  v: ['voltage', 'volts', 'v', 'primaryvoltage', 'priv', 'primary', 'nominalvoltage', 'systemvoltage', 'voltagerating', 'primaryvolts', 'kv', 'vac'],
  v2: ['secondaryvoltage', 'secondary', 'secv', 'secondaryvolts', 'outputvoltage', 'vsecondary'],
  a: ['amps', 'rating', 'ampere', 'amperes', 'a', 'amp', 'current', 'busrating', 'busamps', 'ratedcurrent', 'trip', 'tripamps', 'mainbus', 'at', 'ratinga', 'size', 'capacity'],
  frame: ['frame', 'framesize', 'af', 'frameamps'],
  kva: ['kva', 'mva', 'ratingkva', 'kvarating'],
  kw: ['kw', 'mw', 'loadkw', 'connectedkw', 'ratingkw', 'demandkw'],
  hp: ['hp', 'horsepower', 'motorhp'],
  ka: ['ka', 'kaic', 'aic', 'sccr', 'aicrating', 'shortcircuitrating', 'faultrating', 'interruptingrating', 'kaicrating'],
  z: ['z', 'impedance', 'percentz', '%z', 'zpct', '%impedance'],
  poles: ['poles', 'pole', 'p', 'noofpoles'],
  phases: ['phase', 'phases', 'ph'],
  pf: ['powerfactor', 'pf', 'cosphi'],
  starter: ['starter', 'motorstarter', 'combinationstarter'],
  lock: ['interlock', 'interlocks', 'keyinterlock', 'key'],
  wires: ['wires', 'wire count', 'w'],
  hz: ['hz', 'hertz', 'frequency', 'freq'],
  systemHz: ['systemhz', 'systemfrequency', 'plantfrequency'],
  lineup: ['lineup', 'assembly', 'gear', 'in', 'builtinto', 'section', 'switchgear', 'locatedin', 'enclosure'],
  lineupKind: ['lineuptype', 'lineupkind', 'assemblytype', 'geartype'],
  room: ['room', 'location', 'area', 'roomno', 'roomnumber', 'building'],
  side: ['side', 'system', 'train', 'redundancy', 'bus side'],
  breaker: ['breaker', 'feederbreaker', 'cb', 'ocpd', 'breakertag', 'protectivedevice', 'circuitbreaker', 'breakerno', 'fedfrombreaker', 'device no'],
  breakerA: ['breakersize', 'breakeramps', 'breakerrating', 'breakertrip', 'ocpdsize', 'ocpdrating', 'ocpdamps', 'cbsize', 'mocp'],
  cable: ['conductors', 'feeder', 'cable', 'wire', 'conductor', 'feedersize', 'wiresize', 'cablesize', 'feederdescription', 'conduitandwire', 'conductorsize', 'feederschedule'],
  normal: ['normalposition', 'position', 'normally', 'normalstate', 'nonc'],
  load: ['loadtype', 'loadkind', 'load'],
  role: ['role', 'function', 'duty'],
  model: ['model', 'manufacturer', 'make', 'maker', 'catalogno', 'catalognumber'],
};
const flat = (s: string) =>
  s
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/[^a-z0-9%]+/g, '');
const BY_NAME = new Map<string, Col>(Object.entries(NAMES).flatMap(([c, list]) => list.map((n) => [flat(n), c as Col])));
/** `(V)` or `(kA)` behind a name says what a bare number means. */
const UNIT = /\((k?v(?:ac)?|k?a(?:ic)?|kva|mva|kw|mw|hp|amps?|volts?|%)\)/i;

function column(head: string): Col | null {
  return BY_NAME.get(flat(head)) ?? BY_NAME.get(head.toLowerCase().replace(/[^a-z0-9%]+/g, '')) ?? null;
}

// ------------------------------------------------------------------ text to cells

/** The separator that gives the best heading. A title above it has none, or commas of its own. */
function separator(lines: readonly string[]): string {
  const all = [',', ';', '\t', '|'];
  const named = (l: string, d: string) => new Set(l.split(d).map(column).filter(Boolean)).size;
  let best = { d: '', n: 1 };
  for (const l of lines) for (const d of all) if (l.includes(d) && named(l, d) > best.n) best = { d, n: named(l, d) };
  if (best.d) return best.d;
  const first = lines.find((l) => l.trim()) ?? '';
  const count = (d: string) => first.split(d).length;
  return all.reduce((a, b) => (count(b) > count(a) ? b : a));
}

export function cells(text: string, budget?: Budget): string[][] {
  const s = text.replace(/^﻿/, '');
  const sep = separator(s.slice(0, 4000).split(/\r?\n/));
  const out: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let opened = 0;
  let filled = 0;
  const unclosed = () => new ImportError('broken', `A quote that opens in row ${opened} of this schedule is never closed.`);
  const push = () => {
    row.push(cell.trim());
    cell = '';
    if (row.length > LIMITS.columns) throw new ImportError('too-large', `Row ${out.length + 1} of this schedule has more than ${LIMITS.columns} columns.`);
  };
  const fits = () => {
    if (cell.length > LIMITS.cell)
      throw quoted
        ? unclosed()
        : new ImportError('broken', `A cell in row ${out.length + 1} of this schedule has more than ${LIMITS.cell} characters. This may not be a schedule.`);
  };
  const endRow = () => {
    push();
    out.push(row);
    if (row.some(Boolean) && ++filled > LIMITS.rows) throw new ImportError('too-large', `This schedule has more than ${LIMITS.rows} rows.`);
    row = [];
  };
  for (let i = 0; i < s.length; i++) {
    budget?.check();
    fits();
    const c = s[i]!;
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && !cell.trim()) {
      quoted = true;
      opened = out.length + 1;
      cell = '';
    } else if (c === sep) push();
    else if (c === '\n' || (c === '\r' && s[i + 1] !== '\n')) endRow();
    else if (c !== '\r') cell += c;
  }
  // the rest of the file would be lost in one cell without a word
  if (quoted && cell.includes('\n')) throw unclosed();
  fits();
  if (cell || row.length) endRow();
  return out;
}

interface Table {
  cols: (Col | null)[];
  heads: string[];
  rows: { at: number; v: Map<Col, string> }[];
}

/**
 * Whether a row with the words of a heading starts a new table, or is an item of the one above it: the
 * panel `C1` that `A` feeds, when `panel` and `A` are also names of columns. `gap` says that a blank
 * row stands before it.
 */
function startsTable(r: readonly string[], known: readonly (Col | null)[], above: Table, gap: boolean): boolean {
  if (r.every((x, i) => flat(x) === flat(above.heads[i] ?? ''))) return true;
  const at = above.cols.indexOf('type');
  const kind = at < 0 ? '' : (r[at] ?? '');
  const isKind = (typeOf(kind)?.sure ?? 0) > 0.5;
  // `Tag, Breaker, Voltage`: nothing in it but names of columns, and the first is that of the tag
  if (known[above.cols.indexOf('tag')] === 'tag' && (!isKind || r.every((x, i) => !x || known[i]))) return true;
  return kind ? !isKind : gap && at < 0;
}

/** Find the heading rows. A title above the heading, and rows without content, are passed over. */
function tables(grid: readonly string[][]): Table[] {
  const out: Table[] = [];
  let cur: Table | null = null;
  let gap = false;
  grid.forEach((r, at) => {
    const known = r.map((x) => (x ? column(x) : null));
    const n = new Set(known.filter(Boolean)).size;
    const filled = r.filter(Boolean).length;
    const heads = n >= 2 && n >= 0.5 * filled && (known.includes('tag') || known.includes('from') || known.includes('type')) && !r.some((x) => /^[\d.,]+$/.test(x));
    const afterGap = gap;
    gap = !filled;
    if (heads && (!cur || startsTable(r, known, cur, afterGap))) {
      // the first column that means a thing wins
      const seen = new Set<Col>();
      cur = { cols: known.map((c) => (c && !seen.has(c) ? (seen.add(c), c) : null)), heads: r, rows: [] };
      out.push(cur);
      return;
    }
    if (!cur || !filled) return;
    const v = new Map<Col, string>();
    cur.cols.forEach((c, i) => {
      const x = decode((r[i] ?? '').replace(/^'(?=[=+\-@])/, ''));
      if (c && x && !/^(-+|n\/?a|none|tbd)$/i.test(x)) v.set(c, withUnit(c, x, cur!.heads[i]!));
    });
    if (v.size) cur.rows.push({ at: at + 1, v });
  });
  return out;
}

function withUnit(c: Col, x: string, head: string): string {
  if (!/^[\d.,]+$/.test(x)) return x;
  const told = UNIT.exec(head)?.[1]?.toUpperCase() ?? '';
  const h = flat(head);
  const unit: Partial<Record<Col, string>> = {
    v: /^K/.test(told) || h === 'kv' ? 'KV' : 'V',
    v2: /^K/.test(told) ? 'KV' : 'V',
    a: 'A',
    kva: told === 'MVA' || h === 'mva' ? 'MVA' : 'KVA',
    kw: told === 'MW' || h === 'mw' ? 'MW' : 'KW',
    hp: 'HP',
    z: '%Z',
    poles: 'P',
    breakerA: 'A',
    frame: 'AF',
  };
  // a heading such as `Rating (kVA)` says more than the name of its column
  const said = { KVA: 'KVA', MVA: 'MVA', KW: 'KW', MW: 'MW', HP: 'HP' }[told];
  if (said && (c === 'a' || c === 'kva' || c === 'kw')) return `${x} ${said}`;
  // 65 is kiloamps, 65000 is amps
  if (c === 'ka') return Number(x.replace(/,/g, '')) >= 1000 ? `${x} AIC` : `${x} KA`;
  return unit[c] ? `${x} ${unit[c]}` : x;
}

// ------------------------------------------------------------------ cells to a document

/** `Generator switchgear` and `Generator transfer switch` are what a generator feeds. */
const NOT_GENERATOR = /\b(swgr|swbd|switch(gear|board)|paralleling gear|transfer sw(itch)?|control panel)\b/;
function typeOf(text: string): { type?: NodeType; gear?: AssemblyKind; load?: LoadKind; sure: number } | null {
  const s = text.trim().toLowerCase();
  const dash = s.replace(/[\s_]+/g, '-');
  if ((NODE_TYPES as readonly string[]).includes(dash)) return { type: dash as NodeType, sure: 1 };
  if ((LOAD_KINDS as readonly string[]).includes(dash)) return { type: 'load', load: dash as LoadKind, sure: 1 };
  if (dash === 'panelboard') return { type: 'panel', sure: 1 };
  if ((ASSEMBLY_KINDS as readonly string[]).includes(dash)) return { gear: dash as AssemblyKind, sure: 1 };
  if (/^(xfmr|tx|transf(?!er))/.test(s)) return { type: 'transformer', sure: 1 };
  if (/^(cb|mccb|acb|vcb|lvpcb|circuit breaker)/.test(s)) return { type: 'breaker', sure: 1 };
  if (/^gen(?!eral|eric)/.test(s) && !NOT_GENERATOR.test(s)) return { type: 'generator', sure: 1 };
  const gear = /bus\b(?!way)/.test(s) ? null : lineupKind(text);
  if (gear && gear !== 'panelboard') return { gear, sure: 0.95 };
  const h = hint(text);
  return h ? { type: h.type, ...(h.load ? { load: h.load } : {}), sure: h.sure } : null;
}

const PORT_WORD: Readonly<Record<string, PortName>> = {
  n: 'normal',
  norm: 'normal',
  e: 'emergency',
  em: 'emergency',
  emerg: 'emergency',
  s: 'emergency',
  standby: 'emergency',
  alternate: 'emergency',
  '1': 's1',
  '2': 's2',
  in: 'input',
  byp: 'bypass',
  battery: 'dc',
  a: 'feedA',
  b: 'feedB',
};
/** What feeds a board and is no board itself. */
const SOURCES: ReadonlySet<NodeType> = new Set(['utility', 'generator', 'transformer', 'ats', 'sts']);
const portOf = (s: string): PortName | undefined => {
  const x = s.trim().toLowerCase();
  return PORTS.find((p) => p.toLowerCase() === x) ?? PORT_WORD[x];
};
/** `ATS1:normal` and `GEN-1 (E)` name an input as well. */
function feedOf(x: string): { tag: string; port?: PortName } {
  const m = /^(.*?)(?:\s*:\s*([A-Za-z0-9]+)|\s*\(([A-Za-z0-9]+)\))$/.exec(x);
  const port = m && portOf(m[2] ?? m[3] ?? '');
  return m && port ? { tag: m[1]!.trim(), port } : { tag: x };
}
/** A name with more parts than this is taken apart. */
const PARTS = 8;
/** `MSB-A; GEN-1 (E)`. What `known` knows as one name, such as `UTIL & MAIN`, stays in one piece. */
function feeds(text: string, known: (tag: string) => boolean): { tag: string; port?: PortName }[] {
  // each second one is what stands between two names
  const parts = text.split(/(\s*[;&|\n]\s*|\s+and\s+)/i);
  const out: { tag: string; port?: PortName }[] = [];
  for (let i = 0; i < parts.length; i += 2)
    for (let j = Math.min(parts.length - 1, i + 2 * PARTS); j >= i; j -= 2) {
      const x = parts
        .slice(i, j + 1)
        .join('')
        .trim();
      const one = known(x) ? { tag: x } : feedOf(x);
      if (j > i && !known(one.tag)) continue;
      if (one.tag) out.push(one);
      i = j;
      break;
    }
  return out;
}
const key = (s: string) => s.toUpperCase().replace(/\s+/g, ' ').trim();

export function readCsv(text: string, file: string, budget: Budget): Draft {
  const all = tables(cells(text, budget));
  const main = all.filter((t) => t.cols.includes('tag'));
  const wires = all.filter((t) => !t.cols.includes('tag') && t.cols.includes('from') && t.cols.includes('to'));
  if (!main.length)
    throw new ImportError('no-columns', 'No heading with a tag column was found. The first row must name the columns, for example: tag, type, fed from, voltage, amps.');
  const ids = new Ids();
  const edgeIds = new Ids();
  const d: Draft = { name: file.replace(/\.[a-z0-9]+$/i, ''), file, tool: 'open-line-3d import', nodes: [], edges: [], assemblies: [], issues: [], beside: new Set() };
  const byTag = new Map<string, OneLineNode>();
  const gearByTag = new Map<string, string>();
  const say = (severity: Issue['severity'], code: string, list: string[], t: string) => d.issues.push({ severity, code, ids: list, text: t });
  const unread = [...new Set(all.flatMap((t) => t.heads.filter((h, i) => h && !t.cols[i])))];
  if (unread.length) say('info', 'unknown-column', [], `These columns were not used: ${plain(unread.join(', '), 300)}.`);

  const gear = (tag: string, kind?: AssemblyKind | null): string => {
    const at = gearByTag.get(key(tag));
    if (at) {
      const a = d.assemblies.find((x) => x.id === at)!;
      if (kind) a.kind = kind;
      return at;
    }
    const id = ids.make(byTag.has(key(tag)) ? `${tag}-LINEUP` : tag);
    d.assemblies.push({ id, kind: kind ?? 'switchboard', ...lineupTag(id, tag) });
    gearByTag.set(key(tag), id);
    return id;
  };
  const add = (tag: string, type: NodeType, sure: number, more: Partial<OneLineNode> = {}): OneLineNode => {
    const id = ids.make(tag);
    const n: OneLineNode = { id, type, ...(id !== tag ? { tag: tag.slice(0, 64) } : {}), ...more, source: { ...more.source, confidence: sure } };
    d.nodes.push(n);
    if (!byTag.has(key(tag))) byTag.set(key(tag), n);
    return n;
  };

  // ---- items
  const rows: { v: Map<Col, string>; node: OneLineNode; more: Map<Col, string>[] }[] = [];
  for (const t of main)
    for (const { v, at } of t.rows) {
      budget.check();
      const tag = v.get('tag');
      if (!tag) {
        say('warning', 'no-tag', [], `Row ${at} has no tag and was left out: ${plain([...v.values()].join(', '), 120)}.`);
        continue;
      }
      if (byTag.has(key(tag))) {
        // a second row for the same item is a second feed
        const old = rows.find((r) => r.node === byTag.get(key(tag)));
        if (v.get('from')) old?.more.push(v);
        say('info', 'same-tag', [byTag.get(key(tag))!.id], `${tag} has more than one row. Row ${at} was read as one more feed.`);
        continue;
      }
      const told = v.get('type') ? typeOf(v.get('type')!) : null;
      const guess = told ?? typeOf(v.get('name') ?? '') ?? typeOf(tag);
      const n2 = guess?.type === 'bus' && !told ? { gear: lineupKind(tag) ?? undefined, ...guess } : guess;
      const type: NodeType = n2?.gear ? 'bus' : (n2?.type ?? 'load');
      const sure = told ? told.sure : guess ? Math.min(0.65, guess.sure) : 0.3;
      const hp = Number.parseFloat((v.get('hp') ?? '').replace(/(\d),(?=\d{3})/g, '$1')) || read(v.get('a') ?? '').hp || 0;
      const rating = ratingOf(v, type, hp);
      const loadWord = v.get('load') ? typeOf(v.get('load')!)?.load : undefined;
      const load = type === 'load' ? (loadWord ?? n2?.load ?? hint(`${v.get('name') ?? ''} ${tag}`)?.load ?? 'generic') : undefined;
      const role = v.get('role')?.toLowerCase();
      const pos = v.get('normal');
      const starter = type === 'breaker' && /^(y|yes|true|x|1)$/i.test(v.get('starter') ?? '');
      const node = add(tag, type, sure, {
        ...(v.get('name') ? { name: v.get('name')!.slice(0, 120) } : {}),
        ...(v.get('side') ? { side: v.get('side')!.slice(0, 12) } : {}),
        ...(Object.keys(rating).length ? { rating } : {}),
        ...(role && (DEVICE_ROLES as readonly string[]).includes(role) ? { role: role as DeviceRole } : {}),
        ...(pos && /^(open|o|no|n\.o\.?|normally open)$/i.test(pos)
          ? { normal: 'open' as const }
          : pos && /^(closed?|c|nc|n\.c\.?|normally closed)$/i.test(pos)
            ? { normal: 'closed' as const }
            : {}),
        ...(load ? { load } : {}),
        ...(v.get('model') ? { model: v.get('model')!.slice(0, 120) } : {}),
        ...(v.get('room') ? { room: v.get('room')!.slice(0, 64) } : {}),
        ...(hp > 0 || starter ? { params: { ...(hp > 0 ? { hp } : {}), ...(starter ? { starter } : {}) } } : {}),
        source: { text: `Row ${at}` },
      });
      if (n2?.gear) node.in = gear(v.get('lineup') ?? tag, n2.gear);
      if (!told)
        say(
          'warning',
          'guessed-type',
          [node.id],
          v.get('type') ? `Row ${at}: the type "${v.get('type')}" is not known. ${tag} was read as ${type}.` : `Row ${at} has no type. ${tag} was read as ${type}.`,
        );
      rows.push({ v, node, more: [] });
    }
  // ---- lineups named in their own column
  for (const { v, node } of rows) {
    const home = v.get('lineup');
    if (!home || node.in) continue;
    const inside = byTag.get(key(home));
    // `lineup` can name the bus of a lineup that has a row of its own
    node.in =
      inside?.in ??
      gear(
        home,
        v.get('lineupKind') ? (typeOf(v.get('lineupKind')!)?.gear ?? (/panel/i.test(v.get('lineupKind')!) ? 'panelboard' : null)) : (lineupKind(home, node.rating?.v) ?? null),
      );
  }

  // ---- connections
  const find = (tag: string, asker: string): OneLineNode => {
    const got = byTag.get(key(tag));
    if (got) return got;
    const g = gearByTag.get(key(tag));
    const bus = g && d.nodes.find((n) => n.in === g && n.type === 'bus');
    if (bus) return bus;
    const h = typeOf(tag);
    const type: NodeType = h?.gear ? 'bus' : h?.type && h.type !== 'load' ? h.type : 'bus';
    const n = add(tag, type, 0.35);
    if (g) n.in = g;
    say('warning', 'missing-source', [n.id], `${asker} is fed from ${tag}, which has no row. ${tag} was added as a ${type}.`);
    return n;
  };
  const connect = (a: OneLineNode, b: OneLineNode, port?: PortName, text?: string, beside = false) => {
    if (a === b) return;
    const e = {
      id: edgeIds.make(`${a.id.slice(0, 26)}-to-${b.id.slice(0, 26)}`),
      from: a.id,
      to: b.id,
      ...(port ? { port } : {}),
      ...(text ? { conductors: text.slice(0, 200) } : {}),
    };
    d.edges.push(e);
    if (beside) d.beside!.add(e.id);
  };
  const known = (tag: string) => byTag.has(key(tag)) || gearByTag.has(key(tag));
  for (const { v, node, more } of rows) {
    const second = ({ ats: 'emergency', sts: 's2', load: 'feedB' } as Partial<Record<NodeType, PortName>>)[node.type];
    const list: { tag: string; port?: PortName; text?: string; breaker?: string; size?: string }[] = [];
    for (const r of [v, ...more]) {
      const own = [...feeds(r.get('from') ?? '', known), ...feeds(r.get('from2') ?? '', known).map((x) => (x.port || !second ? x : { ...x, port: second }))];
      const cable = r.get('cable') ?? '';
      const texts = own.length > 1 ? cable.split(/\s*;\s*/) : [cable];
      own.forEach((x, i) => {
        const [text, breaker, size] = [texts[i], ...(i === 0 ? [r.get('breaker'), r.get('breakerA')] : [])];
        // a row that says nothing new is no second connection
        const told = (q: (typeof list)[number]) =>
          key(q.tag) === key(x.tag) && (!x.port || q.port === x.port) && (!text || q.text === text) && (!breaker || q.breaker === breaker) && (!size || q.size === size);
        if (r === v || !list.some(told)) list.push({ ...x, ...(text ? { text } : {}), ...(breaker ? { breaker } : {}), ...(size ? { size } : {}) });
      });
    }
    const names: PortName[] =
      node.type === 'ats'
        ? ['normal', 'emergency']
        : node.type === 'sts'
          ? ['s1', 's2']
          : node.type === 'ups'
            ? ['input', 'bypass']
            : node.type === 'load' && list.length === 2
              ? ['feedA', 'feedB']
              : [];
    list.forEach((x, i) => {
      let from = find(x.tag, node.tag ?? node.id);
      let port = x.port;
      if (!port && names.length && (list.length > 1 || node.type !== 'load'))
        port = from.type === 'battery' && node.type === 'ups' ? 'dc' : names.find((p) => !list.some((q) => q.port === p));
      if (port) x.port = port;
      // "BAT-1, fed from UPS-1" is how schedules put it, but the battery is what feeds the UPS
      const store = node.type === 'battery' && from.type === 'ups' ? from : null;
      if (store) port = undefined;
      const { breaker, size } = x;
      const beside = !breaker && !size && list.slice(0, i).some((q) => key(q.tag) === key(x.tag) && q.port === port && !q.breaker && !q.size);
      if (breaker || size) {
        const told = breaker ? byTag.get(key(breaker)) : undefined;
        // `400A/3P` in the breaker column is a size, not a tag
        const r = read(`${breaker ?? ''} ${size ?? ''}`);
        const isTag = breaker && read(breaker).share < 0.6;
        if (told) from = told;
        else {
          const cb = add(isTag ? breaker : `CB-${node.tag ?? node.id}`, 'breaker', isTag ? 1 : 0.7, {
            ...(Object.keys(r.rating).length ? { rating: pick(r.rating, ['a', 'frameA', 'poles', 'ka']) } : {}),
            // a breaker stands in the board that it leaves. Behind a source without a board it is the main of the board it feeds
            ...(from.in ? { in: from.in } : node.in && SOURCES.has(from.type) ? { in: node.in, role: 'main' as const } : {}),
          });
          if (store) connect(cb, store, 'dc');
          else connect(from, cb);
          from = cb;
        }
      }
      if (store) connect(node, from, from === store ? 'dc' : undefined, x.text, beside);
      else connect(from, node, port, x.text, beside);
    });
  }
  // the second table can name a connection again that the first one has
  const first = new Set(d.edges);
  for (const t of wires)
    for (const { v, at } of t.rows) {
      const [a, b] = [v.get('from'), v.get('to')];
      if (!a || !b) {
        say('warning', 'half-connection', [], `Row ${at} of the connections has only one end and was left out.`);
        continue;
      }
      let [from, to, port] = [find(a, `Row ${at}`), find(b, `Row ${at}`), portOf(v.get('port') ?? '')];
      const text = v.get('cable');
      if (from.type === 'ups' && to.type === 'battery') [from, to, port] = [to, from, 'dc'];
      const same = [...first].find((e) => e.from === from.id && e.to === to.id && e.port === port);
      if (same) {
        first.delete(same);
        if (text && !same.conductors) same.conductors = text.slice(0, 200);
      } else connect(from, to, port, text, true);
    }
  // ---- `K1 (2 of 3)` beside each device of an interlock
  const locks = new Map<string, { ids: string[]; said: Set<string> }>();
  for (const { v, node } of rows)
    for (const x of (v.get('lock') ?? '').split(/\s*;\s*/).filter(Boolean)) {
      const m = /^(.*?)\s*(?:\((\d+)\s*of\s*(\d+)\))?$/i.exec(x)!;
      const k = m[1]!.trim().toUpperCase();
      const q = locks.get(k) ?? { ids: [], said: new Set() };
      if (!q.ids.includes(node.id)) q.ids.push(node.id);
      if (m[2]) q.said.add(`${Number(m[2])} of ${Number(m[3])}`);
      locks.set(k, q);
    }
  for (const [k, q] of locks) {
    const contacts = q.ids.every((id) => ['breaker', 'switch', 'fuse'].includes(d.nodes.find((n) => n.id === id)!.type));
    const [told, ...others] = [...q.said].map((x) => x.split(' of ').map(Number));
    // a count that differs from row to row, or from the rows that carry it, says that a device is missing
    const whole = !others.length && (!told || told[1] === q.ids.length);
    const max = told ? told[0]! : new Flow(d.nodes, d.edges).rivals(q.ids);
    if (contacts && whole && q.ids.length > 1 && max !== null && max < q.ids.length)
      (d.interlocks ??= []).push({ id: `K${(d.interlocks?.length ?? 0) + 1}`, kind: 'max-closed', max, ids: q.ids, name: plain(k, 100) });
    else
      say(
        'warning',
        'interlock-unclear',
        q.ids,
        `The interlock ${plain(k, 100)} at ${plain(q.ids.join(', '), 200)} was not clear. Write it as "K1 (1 of 2)" at each of its devices, or add it in the editor.`,
      );
  }
  const hz = new Set(d.nodes.flatMap((n) => (n.rating?.hz ? [n.rating.hz] : [])));
  const system = new Set(main.flatMap((t) => t.rows.map(({ v }) => Number.parseInt(v.get('systemHz') ?? '', 10))).filter((x) => x === 50 || x === 60));
  if (system.size === 1) d.hz = [...system][0] as 50 | 60;
  else if (hz.size === 1) d.hz = [...hz][0] === 50 ? 50 : 60;
  const used = new Set(d.edges.flatMap((e) => [e.from, e.to]));
  for (const n of d.nodes) if (!used.has(n.id)) say('warning', 'not-connected', [n.id], `${n.tag ?? n.id} is not connected to anything.`);
  if (!d.nodes.some((n) => n.type === 'utility' || n.type === 'generator'))
    say('warning', 'no-source', [], 'No utility or generator was found, so nothing will be energized. Add the source.');
  d.alone = markUnfed(d, 'Check what the schedule says about its source, or draw the connection.');
  return d;
}

const pick = <T extends object, K extends keyof T>(o: T, keys: readonly K[]): Pick<T, K> =>
  Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]])) as Pick<T, K>;

function ratingOf(v: Map<Col, string>, type: NodeType, hp: number): NonNullable<OneLineNode['rating']> {
  const r: NonNullable<OneLineNode['rating']> = {};
  const get = (c: Col) => read(v.get(c) ?? '').rating;
  const [volts, second, amps] = [get('v'), get('v2'), get('a')];
  if (volts.v) r.v = volts.v;
  const two = second.v ?? volts.vSecondary;
  if (two && ['transformer', 'ups', 'pdu'].includes(type)) r.vSecondary = two;
  // `rating` holds amps for a breaker and kVA for a transformer
  Object.assign(r, pick(amps, ['a', 'kva', 'kw', 'ka']));
  if (amps.frameA && amps.frameA !== amps.a) r.frameA = amps.frameA;
  if (amps.poles) r.poles = amps.poles;
  const frame = get('frame');
  if (frame.frameA ?? frame.a) r.frameA = frame.frameA ?? frame.a;
  const single: [Col, 'kva' | 'kw' | 'ka' | 'zPct' | 'poles' | 'phases' | 'wires'][] = [
    ['kva', 'kva'],
    ['kw', 'kw'],
    ['ka', 'ka'],
    ['z', 'zPct'],
    ['poles', 'poles'],
  ];
  for (const [c, k] of single) {
    const x = get(c)[k];
    if (x !== undefined) Object.assign(r, { [k]: x });
  }
  const ph = Number.parseInt(v.get('phases') ?? '', 10);
  if (ph === 1 || ph === 3) r.phases = ph;
  const w = Number.parseInt(v.get('wires') ?? '', 10);
  if (w === 2 || w === 3 || w === 4) r.wires = w;
  const hz = Number.parseInt(v.get('hz') ?? '', 10);
  if (hz === 50 || hz === 60) r.hz = hz;
  const pf = Number.parseFloat(v.get('pf') ?? '') || amps.pf || get('kva').pf || get('kw').pf || 0;
  if (pf > 0 && pf <= 100) r.pf = pf > 1 ? pf / 100 : pf;
  if (hp > 0 && r.kw === undefined) r.kw = Math.round(hp * 7.46) / 10;
  if (volts.phases && !r.phases) r.phases = volts.phases;
  if (volts.wires && !r.wires) r.wires = volts.wires;
  return r;
}

// ------------------------------------------------------------------ writing

/** A cell that a spreadsheet will show and not run: no formula can start in it. */
const cell = (x: string | number | undefined): string => {
  let s = x === undefined ? '' : String(x);
  if (/^[=+@]|^-(?![\d.])/.test(s)) s = `'${s}`;
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const HEAD = [
  'Tag',
  'Type',
  'Fed from',
  'Voltage',
  'Secondary voltage',
  'Amps',
  'Frame',
  'kVA',
  'kW',
  'kAIC',
  'Poles',
  '%Z',
  'Phases',
  'Wires',
  'Power factor',
  'Starter',
  'Interlock',
  'Normal position',
  'Role',
  'Load type',
  'Lineup',
  'Lineup type',
  'Room',
  'Side',
  'Conductors',
  'Description',
  'Model',
];

/**
 * What each item is called in the schedule, by id: its tag, as long as that means this item and no
 * other. Two items with one tag can only be told apart by their ids.
 */
function rowNames(doc: OneLine): Map<string, string> {
  const tag = (n: OneLineNode) => n.tag ?? n.id;
  const count = new Map<string, number>();
  for (const n of doc.nodes) count.set(key(tag(n)), (count.get(key(tag(n))) ?? 0) + 1);
  // `A & B` beside an item A and an item B reads as those two
  const clear = (t: string) => {
    const other = (x: string) => key(x) !== key(t) && count.has(key(x));
    return count.get(key(t)) === 1 && !feeds(t, other).every((x) => other(x.tag));
  };
  const used = new Set(doc.nodes.map(tag).filter(clear).map(key));
  return new Map(
    doc.nodes.map((n) => {
      let own = tag(n);
      if (!clear(own)) {
        own = n.id;
        for (let k = 2; used.has(key(own)); k++) own = `${n.id}-${k}`;
        used.add(key(own));
      }
      return [n.id, own];
    }),
  );
}

/** One row for each item. The result reads back into the same one-line, without its drawing positions. */
export function exportCsv(doc: OneLine): string {
  const name = rowNames(doc);
  // 60 Hz is what a reader takes for granted here, and one rating is taken for the whole plant, so a column stands only where it says more
  const own = new Set(doc.nodes.flatMap((n) => (n.rating?.hz ? [n.rating.hz] : [])));
  const system = doc.hz !== (own.size === 1 && own.has(50) ? 50 : 60);
  const rows = doc.nodes.map((n) => {
    const r = n.rating ?? {};
    const into = doc.edges.filter((e) => e.to === n.id);
    const home = doc.assemblies.find((a) => a.id === n.in);
    const cable = into.some((e) => e.conductors) ? into.map((e) => (e.conductors ?? '').replace(/;/g, ',')).join('; ') : '';
    return [
      name.get(n.id),
      n.type,
      into.map((e) => name.get(e.from)! + (e.port ? `:${e.port}` : '')).join('; '),
      r.v,
      r.vSecondary,
      r.a,
      r.frameA,
      r.kva,
      r.kw,
      r.ka,
      r.poles,
      r.zPct,
      r.phases,
      r.wires,
      r.pf,
      n.params?.starter === true ? 'yes' : undefined,
      doc.interlocks.flatMap((k) => (k.ids.includes(n.id) ? [`${k.id} (${k.max} of ${k.ids.length})`] : [])).join('; '),
      n.normal,
      n.role,
      n.load,
      home ? (home.tag ?? home.id) : '',
      home?.kind,
      n.room,
      n.side,
      cable,
      n.name,
      n.model,
      ...(own.size ? [r.hz] : []),
      ...(system ? [doc.hz] : []),
    ];
  });
  return [[...HEAD, ...(own.size ? ['Hz'] : []), ...(system ? ['System Hz'] : [])], ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

/** A small schedule to start from. Every row in it is an example. */
export function csvTemplate(): string {
  const rows = [
    ['Tag', 'Type', 'Fed from', 'Voltage', 'Secondary voltage', 'Rating', 'kAIC', 'Breaker', 'Breaker size', 'Lineup', 'Room', 'Conductors', 'Description'],
    ['UTIL-1', 'utility', '', '13.8 kV', '', '', '25', '', '', '', 'Yard', '', 'Utility service'],
    ['T-1', 'transformer', 'UTIL-1', '13.8 kV', '480 V', '1500 kVA', '', '', '', '', 'Yard', '', 'Service transformer'],
    ['GEN-1', 'generator', '', '480 V', '', '500 kW', '', '', '', '', 'Yard', '', 'Standby generator'],
    ['CB-M', 'breaker', 'T-1', '480 V', '', '2000 A', '65', '', '', 'MSB', 'Electrical room', '', 'Main breaker'],
    ['MSB', 'switchboard', 'CB-M', '480 V', '', '2000 A', '65', '', '', '', 'Electrical room', '', 'Main switchboard'],
    ['ATS-1', 'ATS', 'MSB:normal; GEN-1:emergency', '480 V', '', '400 A', '65', 'CB-1', '400A/3P', '', 'Electrical room', '4#600 kcmil, 1#3 G', 'Life safety transfer switch'],
    ['EP-1', 'panel', 'ATS-1', '480 V', '', '400 A', '42', '', '', '', 'Electrical room', '', 'Emergency panel'],
    ['P-1', 'motor', 'MSB', '480 V', '', '50 HP', '', 'CB-2', '100A/3P', '', 'Pump room', '3#3, 1#8 G', 'Chilled water pump'],
    ['EF-1', 'load', 'EP-1', '480 V', '', '15 kW', '', '', '30A/3P', '', 'Roof', '', 'Exhaust fan'],
  ];
  return rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
