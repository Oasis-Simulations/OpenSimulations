/**
 * Compares what the importer found with a list that a person wrote from the drawing.
 *
 * A truth file is plain text:
 *
 *   file ../drawings/plant.pdf 3        path from this file, and the page
 *   tol 9                               how far from the box of an item its place may be
 *   MAIN breaker 412 230                name, type, a point on the item in page units
 *   P1 panel|load 300 410               more than one type is right
 *   ?JB load 280 390                    may be found or not; counts neither way
 *   MAIN > BUS > F1,F2                  connections, from the source to the load
 */
import { DOUBT, type Issue, type OneLine, type OneLineNode } from '../../packages/core/src/index';

export interface TruthItem {
  id: string;
  types: string[];
  at: [number, number];
  optional: boolean;
}
export interface Truth {
  file: string;
  page?: number;
  tol: number;
  items: Map<string, TruthItem>;
  links: [string, string][];
}

export function parseTruth(text: string): Truth {
  const out: Truth = { file: '', tol: 9, items: new Map(), links: [] };
  text.split('\n').forEach((raw, n) => {
    const line = raw.replace(/\s#.*$/, '').trim();
    if (!line || line.startsWith('#')) return;
    const bad = (why: string): never => {
      throw new Error(`Line ${n + 1}: ${why}: ${line}`);
    };
    if (line.startsWith('file ')) {
      const m = /^file\s+(.+?)(?:\s+(\d+))?$/.exec(line)!;
      out.file = m[1]!;
      if (m[2]) out.page = Number(m[2]);
    } else if (line.startsWith('tol ')) {
      out.tol = Number(line.slice(4));
      if (!Number.isFinite(out.tol) || out.tol < 0) bad('the tolerance is not a number from 0 up');
    } else if (line.includes('>')) {
      const steps = line.split('>').map((s) =>
        s
          .split(',')
          .map((x) => x.trim().replace(/^\?/, ''))
          .filter(Boolean),
      );
      if (steps.length < 2 || steps.some((s) => !s.length)) bad('an end is missing');
      for (let i = 1; i < steps.length; i++) for (const a of steps[i - 1]!) for (const b of steps[i]!) out.links.push([a, b]);
    } else {
      const m = /^(\??)(\S+)\s+(\S+)\s+(-?[\d.]+)\s+(-?[\d.]+)$/.exec(line);
      if (!m) return bad('not understood');
      if (out.items.has(m[2]!)) bad('this name is used twice');
      const at: [number, number] = [Number(m[4]), Number(m[5])];
      if (!at.every(Number.isFinite)) bad('a coordinate is not a number');
      out.items.set(m[2]!, { id: m[2]!, types: m[3]!.split('|'), at, optional: !!m[1] });
    }
  });
  if (!out.file) throw new Error('No file is named.');
  for (const [a, b] of out.links) for (const x of [a, b]) if (!out.items.has(x)) throw new Error(`${x} is connected but not listed.`);
  return out;
}

export interface Score {
  symbols: number;
  right: number;
  wrongType: number;
  missing: number;
  /** of the missing ones, those where an issue points at the item next to the gap */
  hinted: number;
  extra: number;
  links: number;
  linksRight: number;
  /** of the right ones, those that run from the source to the load */
  forward: number;
  linksExtra: number;
  /** wrong items and connections, and how many of them an issue points at */
  wrong: number;
  flagged: number;
  /** right items that an issue points at all the same: what a person checks for nothing */
  alarms: number;
  /**
   * Every kind of mistake together: wrong type, extra and missing items, extra, missing and turned
   * connections. `unmarked` are those that nothing on the check screen points at: no question mark
   * on the item, on the connection or on an end of a missing one, and no issue that names it.
   */
  mistakes: number;
  unmarked: number;
  /** right items with a question mark or an issue */
  asked: number;
  /** right connections, in the right direction, with a question mark */
  linksAsked: number;
  detail: string[];
}

export const NONE: Score = {
  symbols: 0,
  right: 0,
  wrongType: 0,
  missing: 0,
  hinted: 0,
  extra: 0,
  links: 0,
  linksRight: 0,
  forward: 0,
  linksExtra: 0,
  wrong: 0,
  flagged: 0,
  alarms: 0,
  mistakes: 0,
  unmarked: 0,
  asked: 0,
  linksAsked: 0,
  detail: [],
};
export const add = (a: Score, b: Score): Score => {
  const out = { ...a, detail: [] };
  for (const k of Object.keys(NONE) as (keyof Score)[]) if (k !== 'detail') out[k] = a[k] + b[k];
  return out;
};

/** issues that say something was missed next to the item they name */
const GAP: ReadonlySet<string> = new Set(['dead-end', 'mixed-feeders', 'missed-text', 'not-connected', 'no-source-found', 'missed-symbol']);

export function score(t: Truth, doc: OneLine, issues: readonly Issue[]): Score {
  // a place where wires meet is not a symbol, and a missing tag is no doubt about the item
  const made = new Set(issues.filter((i) => i.code === 'guessed-bus').flatMap((i) => i.ids));
  const doubts = issues.filter((i) => i.ids.length && i.code !== 'no-tag' && i.code !== 'doubtful-tag');
  const doubted = new Set(doubts.flatMap((i) => i.ids));
  const gaps = issues.filter((i) => GAP.has(i.code)).flatMap((i) => i.ids);
  const texts = issues.filter((i) => i.code === 'missed-text' || i.code === 'missed-symbol').flatMap((i) => i.ids);
  const detail: string[] = [];
  // below DOUBT the check screen puts a question mark on a reading
  const shaky = new Set(doc.nodes.filter((n) => (n.source?.confidence ?? 1) < DOUBT).map((n) => n.id));
  const marked = (id: string) => doubted.has(id) || shaky.has(id);
  const sure = new Map(doc.edges.map((e) => [`${e.from}>${e.to}`, e.confidence ?? 1]));
  const pairNamed = (a: string, b: string) => (sure.get(`${a}>${b}`) ?? sure.get(`${b}>${a}`) ?? 1) < DOUBT || doubts.some((i) => i.ids.includes(a) && i.ids.includes(b));

  const away = (n: OneLineNode, [x, y]: [number, number]): number => {
    const b = n.source?.box;
    if (!b) return Infinity;
    return Math.hypot(Math.max(b[0] - x, 0, x - b[0] - b[2]), Math.max(b[1] - y, 0, y - b[1] - b[3]));
  };
  const pairs: { t: TruthItem; n: OneLineNode; cost: number }[] = [];
  for (const it of t.items.values())
    for (const n of doc.nodes) {
      if (made.has(n.id)) continue;
      const d = away(n, it.at);
      if (d > t.tol) continue;
      const b = n.source!.box!;
      const off = Math.hypot(b[0] + b[2] / 2 - it.at[0], b[1] + b[3] / 2 - it.at[1]);
      pairs.push({ t: it, n, cost: d + (it.types.includes(n.type) ? 0 : t.tol) + 0.02 * Math.min(off, 50 * t.tol) + (it.optional ? 0.3 * t.tol : 0) });
    }
  pairs.sort((a, b) => a.cost - b.cost);
  const found = new Map<string, OneLineNode>();
  const owner = new Map<string, TruthItem>();
  for (const p of pairs) {
    if (found.has(p.t.id) || owner.has(p.n.id)) continue;
    found.set(p.t.id, p.n);
    owner.set(p.n.id, p.t);
  }

  const out: Score = { ...NONE, detail };
  const mistake = (seen: boolean) => {
    out.mistakes++;
    if (!seen) out.unmarked++;
    return seen ? '' : 'UNMARKED ';
  };
  const wrong = (text: string, flag: boolean, seen: boolean) => {
    out.wrong++;
    if (flag) out.flagged++;
    detail.push(`${flag ? 'flagged' : 'silent '} ${mistake(seen || flag)}${text}`);
  };
  for (const it of t.items.values()) {
    if (it.optional) continue;
    out.symbols++;
    const n = found.get(it.id);
    if (!n) {
      out.missing++;
      const beside = t.links.flatMap(([a, b]) => (a === it.id ? [b] : b === it.id ? [a] : [])).map((x) => found.get(x)?.id);
      const close = doc.nodes.filter((x) => away(x, it.at) < 5 * t.tol).map((x) => x.id);
      const told = gaps.some((id) => beside.includes(id)) || texts.some((id) => close.includes(id));
      if (told) out.hinted++;
      detail.push(`${told ? 'hinted ' : '       '} ${mistake(told)}missing ${it.id} (${it.types.join('|')}) at ${it.at.join(', ')}`);
    } else if (it.types.includes(n.type)) {
      out.right++;
      if (doubted.has(n.id)) out.alarms++;
      if (marked(n.id)) out.asked++;
    } else {
      out.wrongType++;
      wrong(`type of ${it.id}: ${it.types.join('|')} read as ${n.type} ${n.id}`, doubted.has(n.id), marked(n.id));
    }
  }
  for (const n of doc.nodes)
    if (!made.has(n.id) && !owner.has(n.id)) {
      out.extra++;
      wrong(`extra ${n.type} ${n.id} at ${n.source?.box?.map(Math.round).join(', ')} "${(n.source?.text ?? '').slice(0, 60)}"`, doubted.has(n.id), marked(n.id));
    }

  // ---- connections; what may be left out is looked through on both sides
  const through = (next: Map<string, Set<string>>, from: string, open: (id: string) => boolean): Set<string> => {
    const seen = new Set<string>([from]);
    const hit = new Set<string>();
    const stack = [from];
    while (stack.length)
      for (const b of next.get(stack.pop()!) ?? []) {
        if (seen.has(b)) continue;
        seen.add(b);
        if (open(b)) stack.push(b);
        else hit.add(b);
      }
    return hit;
  };
  const table = (list: readonly (readonly [string, string])[], both: boolean) => {
    const m = new Map<string, Set<string>>();
    const put = (a: string, b: string) => (m.get(a) ?? m.set(a, new Set()).get(a)!).add(b);
    for (const [a, b] of list) {
      put(a, b);
      if (both) put(b, a);
    }
    return m;
  };
  const soft = (id: string) => t.items.get(id)!.optional;
  const pass = (id: string) => made.has(id) || !!owner.get(id)?.optional;
  const edges = doc.edges.map((e) => [e.from, e.to] as const);
  const [drawn, any, way] = [table(t.links, false), table(edges, true), table(edges, false)];
  const wanted = new Set<string>();
  for (const it of t.items.values()) {
    if (it.optional) continue;
    for (const o of through(drawn, it.id, soft)) {
      wanted.add(`${it.id}>${o}`).add(`${o}>${it.id}`);
      out.links++;
      const [a, b] = [found.get(it.id), found.get(o)];
      if (a && b && through(any, a.id, pass).has(b.id)) {
        out.linksRight++;
        if (through(way, a.id, pass).has(b.id)) {
          out.forward++;
          if ((sure.get(`${a.id}>${b.id}`) ?? 1) < DOUBT) out.linksAsked++;
        } else detail.push(`        ${mistake(pairNamed(a.id, b.id) || a.id === b.id)}against the flow: ${it.id} > ${o}`);
      } else {
        const why = !a || !b ? `${!a ? it.id : o} is missing` : 'both were found';
        // both ends stand there without a question: the person sees two good items and no gap
        detail.push(
          `${[a, b].some((n) => n && doubted.has(n.id)) ? 'flagged' : 'silent '} ${mistake([a, b].some((n) => n && marked(n.id)))}no connection ${it.id} > ${o} (${why})`,
        );
      }
    }
  }
  for (const n of doc.nodes) {
    const a = owner.get(n.id);
    if (!a || a.optional) continue;
    for (const m of through(way, n.id, pass)) {
      const b = owner.get(m);
      if (!b || b.optional || wanted.has(`${a.id}>${b.id}`)) continue;
      out.linksExtra++;
      wrong(
        `extra connection ${a.id} > ${b.id}`,
        doubts.some((i) => i.ids.includes(n.id) && i.ids.includes(m)),
        pairNamed(n.id, m),
      );
    }
  }
  return out;
}
