/**
 * What a person has to look at after an import. A large drawing leaves some hundred open readings, and
 * nobody answers those one by one. So they come in steps: first what the whole room hangs on, then the
 * readings that look alike together, and the rest can stay open.
 */
import {
  buildModel,
  DOUBT,
  placesOf,
  PORTS_OF,
  ratingLines,
  SWITCHING,
  TYPE_NAMES,
  uncheckedOf,
  type Issue,
  type NodeType,
  type OneLine,
  type OneLineEdge,
  type OneLineNode,
} from '@openline3d/core';
import { fedBy, fedSources, isSource } from '@openline3d/import/direction';

export interface Reading {
  kind: 'node' | 'edge';
  id: string;
}

export interface Step {
  key: string;
  /**
   * `one` reading; a source that is `fed`; items that no source reaches (`unfed`), answered at the
   * place where the power would come in; readings to compare side by side, mostly of one shape
   * (`alike`); the `lines` out of one place
   */
  kind: 'one' | 'fed' | 'unfed' | 'alike' | 'lines';
  title: string;
  why: string;
  /** the open readings that this step answers. For `unfed` the first is where the power would come in */
  items: Reading[];
  /** the room is wrong as a whole while this is wrong */
  first: boolean;
}

/** The code of the reader for items that no source reaches. */
const NO_FEED = 'no-source-found';
/** These name items as well, and say nothing about whether the reading is right. */
const QUIET: ReadonlySet<string> = new Set(['no-tag', 'starts-open', 'interlock', 'interlock-unclear', 'missed-text', 'missed-symbol']);
const TRANSFER: ReadonlySet<NodeType> = new Set<NodeType>(['ats', 'sts', 'ups']);
/** stands for the name of an item where a reason is compared with that of another */
const EACH = '\u0001';
/** Fewer than this are asked one by one. */
const ALIKE = 4;

/** `Check CB-1, read as: breaker. Its words decided.`: the name and the reading stand above it already. */
const reasonOf = (text: string) => text.replace(/^Check .{1,80}?, read as: [^.]+\. (?=\S)/, '');

export const nameOf = (n: OneLineNode) => n.tag ?? n.id;

/** `aside` are readings that a person took out of a group, because they are not like the others. */
export function steps(doc: OneLine, issues: readonly Issue[], aside: ReadonlySet<string> = new Set()): Step[] {
  const nodes = new Map(doc.nodes.map((n) => [n.id, n]));
  const edges = new Map(doc.edges.map((e) => [e.id, e]));
  const node = (id: string): Reading => ({ kind: 'node', id });
  const places = placesOf(doc);
  // two steps for two items with one tag must not have the same title
  const name = (id: string) => (nodes.has(id) ? `${nameOf(nodes.get(id)!)}${places.has(id) ? ` (${places.get(id)})` : ''}` : id);
  const reasons = new Map<string, { code: string; text: string }>();
  const missed = new Set<string>();
  for (const i of issues) {
    if (i.code === NO_FEED) i.ids.forEach((id) => missed.add(id));
    else if (i.ids.length === 1 && !QUIET.has(i.code) && (!reasons.has(i.ids[0]!) || i.code === 'kind-doubt')) reasons.set(i.ids[0]!, { code: i.code, text: reasonOf(i.text) });
  }
  const open = new Map(uncheckedOf(doc).map((u) => [u.id, u]));
  const out: (Step & { rank: number; order: number })[] = [];
  const add = (rank: number, step: Omit<Step, 'first'>, order = 0) => out.push({ ...step, first: rank < 5, rank, order });

  // ---- sources that something feeds, whoever drew it so
  for (const [id, from] of fedSources(doc)) {
    const kind = TYPE_NAMES[nodes.get(id)!.type].toLowerCase();
    const why = `${name(id)} is a ${kind}, and ${name(from[0]!)} feeds it. Nothing feeds a source. Turn the connection, or correct the type.`;
    add(0, { key: `fed:${id}`, kind: 'fed', title: `${name(id)} is fed`, why, items: [node(id)] });
    open.delete(id);
  }

  // ---- what no source reaches, by the place where the power would come in
  const small: string[] = [];
  let waiting = 0;
  const unfed = (head: string, rest: number) => {
    const why = `The reader found no connection to a source.${rest ? ` ${rest} more ${rest === 1 ? 'reading behind it waits' : 'readings behind it wait'} for this answer.` : ''}`;
    add(2, { key: `unfed:${head}`, kind: 'unfed', title: `What feeds ${name(head)}?`, why, items: [node(head)] }, -rest);
  };
  for (const [head, behind] of unfedParts(doc)) {
    const asked = [head, ...behind].filter((id) => missed.has(id) && open.has(id));
    if (!asked.length) continue;
    asked.forEach((id) => open.delete(id));
    const rest = asked.filter((id) => id !== head).length;
    if (rest >= Math.max(5, 0.05 * doc.nodes.length) || aside.has(head)) unfed(head, rest);
    else {
      small.push(head);
      waiting += rest;
    }
  }
  if (small.length < ALIKE) small.forEach((id) => unfed(id, 0));
  else {
    const why = `The reader found no connection to a source for these.${waiting ? ` ${waiting} more readings behind them wait for this answer.` : ''}`;
    add(2, { key: 'unfed', kind: 'unfed', title: `${small.length} small parts without a source`, why, items: byPlace(small.map((id) => nodes.get(id)!)).map((n) => node(n.id)) });
  }

  // ---- items
  const feeds = countBehind(doc);
  const main = Math.max(5, 0.15 * doc.nodes.length);
  const alone = (id: string, rank: number) => {
    const n = nodes.get(id)!;
    add(
      rank,
      { key: id, kind: 'one', title: name(id), why: reasons.get(id)?.text ?? 'The symbol or its name was not clear.', items: [node(id)] },
      rank < 5 ? -(feeds.get(id) ?? 0) : (n.pos?.y ?? 0),
    );
  };
  const alike = new Map<string, OneLineNode[][]>();
  for (const u of open.values()) {
    if (u.kind !== 'node') continue;
    const n = nodes.get(u.id)!;
    const why = reasons.get(u.id);
    if (isSource(n)) alone(u.id, 0);
    else if (why?.code === 'kind-doubt' || why?.code === 'source-turned') alone(u.id, 1);
    else if (TRANSFER.has(n.type)) alone(u.id, 3);
    else if ((feeds.get(u.id) ?? 0) >= main) alone(u.id, 4);
    else if (aside.has(u.id)) alone(u.id, 5);
    else {
      // the same symbol, doubted for the same reason, in about the same size
      const k = `${n.type}|${(why?.text ?? '')
        .replaceAll(nameOf(n), EACH)
        .replaceAll(n.id, EACH)
        .replace(/"[^"]*"/g, 'the text')}`;
      const sorts = alike.get(k) ?? [];
      const group = sorts.find((g) => sameSize(g[0]!, n));
      if (group) group.push(n);
      else sorts.push([n]);
      alike.set(k, sorts);
    }
  }
  const odd: OneLineNode[] = [];
  for (const [k, sorts] of alike)
    sorts.forEach((g, i) => {
      if (g.length < ALIKE) return void odd.push(...g);
      const why =
        k
          .slice(k.indexOf('|') + 1)
          .replace(`${EACH} is not clear on the drawing: `, '')
          .replaceAll(`. ${EACH}`, '. Each of these')
          .replaceAll(EACH, 'each of these') || 'The symbols or their names were not clear.';
      const text = `${why[0]!.toUpperCase()}${why.slice(1)}`;
      add(
        7,
        {
          key: `alike:${k}:${i}`,
          kind: 'alike',
          title: `${g.length} ${plural(g[0]!.type)} that look alike`,
          why: text,
          items: byPlace(g).map((n) => node(n.id)),
        },
        -g.length,
      );
    });

  if (odd.length < ALIKE) odd.forEach((n) => alone(n.id, open.get(n.id)!.confidence < 0.5 ? 6 : 8));
  else
    add(8, {
      key: 'odd',
      kind: 'alike',
      title: `${odd.length} other items`,
      why: 'Few or none of these look alike. The reader was not sure of any of them.',
      items: byPlace(odd).map((n) => node(n.id)),
    });

  // ---- connections, by the bus or the unit that they start from
  const into = new Map<string, OneLineEdge>();
  for (const e of doc.edges) into.set(e.to, e);
  const start = (e: OneLineEdge) => {
    let at = e.from;
    for (const seen = new Set<string>(); SWITCHING.has(nodes.get(at)!.type) && into.has(at) && !seen.has(at); at = into.get(at)!.from) seen.add(at);
    return at;
  };
  const lines = new Map<string, OneLineEdge[]>();
  for (const u of open.values()) {
    if (u.kind !== 'edge') continue;
    const e = edges.get(u.id)!;
    const k = aside.has(e.id) ? `${start(e)}|${e.id}` : start(e);
    lines.set(k, [...(lines.get(k) ?? []), e]);
  }
  const loose = new Map<string, OneLineEdge[]>();
  const single = (e: OneLineEdge, rank: number) =>
    add(rank, { key: `line:${e.id}`, kind: 'one', title: `${name(e.from)} to ${name(e.to)}`, why: LINE, items: [{ kind: 'edge', id: e.id }] }, nodes.get(e.to)!.pos?.y ?? 0);
  for (const [k, own] of lines) {
    const at = nodes.get(k.split('|')[0]!)!;
    const most = isSource(at) || TRANSFER.has(at.type) || (feeds.get(at.id) ?? 0) >= main;
    const items = own.map((e): Reading => ({ kind: 'edge', id: e.id }));
    if (own.length > ALIKE || (most && own.length > 1))
      add(most ? 4 : 9, { key: `line:${k}`, kind: 'lines', title: `${own.length} connections from ${name(at.id)}`, why: LINES, items }, at.pos?.y ?? 0);
    else
      for (const e of own) {
        const pair = `${nodes.get(e.from)!.type}>${nodes.get(e.to)!.type}`;
        if (most || aside.has(e.id)) single(e, most ? 4 : 5);
        else loose.set(pair, [...(loose.get(pair) ?? []), e]);
      }
  }
  const rest: OneLineEdge[] = [];
  for (const [pair, own] of loose) {
    const [a, b] = pair.split('>') as [NodeType, NodeType];
    const items = own.map((e): Reading => ({ kind: 'edge', id: e.id }));
    if (own.length < ALIKE) rest.push(...own);
    else add(10, { key: `lines:${pair}`, kind: 'alike', title: `${own.length} connections, ${word(a)} to ${word(b)}`, why: LINES, items }, -own.length);
  }
  if (rest.length < ALIKE) rest.forEach((e) => single(e, 11));
  else add(11, { key: 'rest', kind: 'alike', title: `${rest.length} other connections`, why: LINES, items: rest.map((e) => ({ kind: 'edge', id: e.id })) });
  return out.sort((p, q) => p.rank - q.rank || p.order - q.order || (p.key < q.key ? -1 : 1)).map(({ rank: _r, order: _o, ...step }) => step);
}
const LINE = 'The reader is not sure that this line connects the two, or which way the power goes.';
const LINES = 'The reader is not sure that these lines connect what stands here, or which way the power goes.';

const word = (t: NodeType) => (/^[A-Z]{2}/.test(TYPE_NAMES[t]) ? TYPE_NAMES[t] : TYPE_NAMES[t].toLowerCase());
const plural = (t: NodeType) => (/(s|ch)$/.test(word(t)) ? `${word(t)}es` : `${word(t)}s`.replace(/ys$/, 'ies'));
const byPlace = (l: OneLineNode[]) => [...l].sort((a, b) => (a.pos?.y ?? 0) - (b.pos?.y ?? 0) || (a.pos?.x ?? 0) - (b.pos?.x ?? 0));

function sameSize(a: OneLineNode, b: OneLineNode): boolean {
  const [p, q] = [a.source?.box, b.source?.box];
  if (!p || !q) return !p && !q;
  const near = (x: number, y: number) => Math.max(x, y) <= 1.5 * Math.max(1, Math.min(x, y));
  return near(Math.min(p[2], p[3]), Math.min(q[2], q[3])) && near(Math.max(p[2], p[3]), Math.max(q[2], q[3]));
}

/** How much of the drawing is settled. `first` are the steps that the whole room hangs on. */
export function certainty(doc: OneLine, list: readonly Step[]) {
  const all = doc.nodes.length + doc.edges.length;
  return { all, open: uncheckedOf(doc).length, steps: list.length, first: list.filter((s) => s.first).length };
}

type Next = Map<string, string[]>;
function outOf(doc: OneLine): Next {
  const next: Next = new Map();
  for (const e of doc.edges) {
    const own = next.get(e.from);
    if (own) own.push(e.to);
    else next.set(e.from, [e.to]);
  }
  return next;
}
function reach(next: Next, from: Iterable<string>): Set<string> {
  const seen = new Set(from);
  for (const id of seen) for (const to of next.get(id) ?? []) seen.add(to);
  return seen;
}
/** What no source reaches: each place where the power would come in, with what hangs behind it. */
export function unfedParts(doc: OneLine): Map<string, string[]> {
  const next = outOf(doc);
  const fed = fedBy(doc);
  const into = new Set(doc.edges.filter((e) => e.from !== e.to).map((e) => e.to));
  const left = doc.nodes.filter((n) => !fed.has(n.id) && n.type !== 'battery').map((n) => n.id);
  const out = new Map<string, string[]>();
  const told = new Set<string>();
  // a ring has no head, so whatever the heads do not reach comes after them
  for (const id of [...left.filter((x) => !into.has(x)), ...left]) {
    if (told.has(id)) continue;
    const reached = reach(next, [id]);
    const behind = left.filter((x) => x !== id && reached.has(x) && !told.has(x));
    [id, ...behind].forEach((x) => told.add(x));
    out.set(id, behind);
  }
  return out;
}

/** How many items lose their power with each one. */
function countBehind(doc: OneLine): Map<string, number> {
  const next = outOf(doc);
  return new Map(doc.nodes.map((n) => [n.id, reach(next, [n.id]).size - 1]));
}

/** The first input that has no wire yet, for a kind that has names for its inputs. A wire that names none has one all the same. */
export function freeInput(doc: OneLine, n: OneLineNode) {
  const ports = n.type === 'load' ? undefined : PORTS_OF[n.type];
  if (!ports) return undefined;
  const used = new Set(buildModel(doc).links.map((l) => l.b));
  return ports.find((p) => !used.has(`${n.id}#${p}`));
}
export const isClear = (confidence: number | undefined) => (confidence ?? 1) >= DOUBT;

export type Box = readonly [x: number, y: number, w: number, h: number];

/** The items behind a question: the one, or both ends of a connection. */
export function itemsOf(doc: OneLine, kind: 'node' | 'edge', id: string): OneLineNode[] {
  const e = kind === 'edge' ? doc.edges.find((x) => x.id === id) : undefined;
  const ids = e ? [e.from, e.to] : [id];
  return ids.flatMap((x) => doc.nodes.filter((n) => n.id === x));
}

/** The part of the page around the items, with enough of it to see what they hang on. */
export function windowOf(boxes: readonly Box[], page: { w: number; h: number }, wide = 1, least = 0.11): Box | null {
  if (!boxes.length) return null;
  const [x0, y0] = [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1]))];
  const [x1, y1] = [Math.max(...boxes.map((b) => b[0] + b[2])), Math.max(...boxes.map((b) => b[1] + b[3]))];
  const w = Math.min(page.w, wide * Math.max(1.5 * (x1 - x0), 2 * (y1 - y0), least * page.w));
  const h = Math.min(page.h, 0.75 * w);
  const inside = (at: number, size: number, most: number) => Math.min(Math.max(at, 0), Math.max(0, most - size));
  return [inside((x0 + x1 - w) / 2, w, page.w), inside((y0 + y1 - h) / 2, h, page.h), w, h];
}

/** `Circuit breaker, 400 A, 3P`: the reading in words, to compare with the picture. */
export const readAs = (n: OneLineNode) => [TYPE_NAMES[n.type], ...ratingLines(n)].join(', ');
