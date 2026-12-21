/**
 * Which devices can feed one place from two sides, and which of them starts open. A drawing that
 * says nothing about it must not come up with two sources in parallel.
 */
import type { Issue, OneLine, OneLineEdge, OneLineNode } from '@openline3d/core';

type Interlock = OneLine['interlocks'][number];
const CONTACT: ReadonlySet<string> = new Set(['breaker', 'switch']);
/** These pick between their inputs, so two sources on them are no parallel. */
const PICKS: ReadonlySet<string> = new Set(['ats', 'sts', 'ups', 'load']);
const SPARE = /\b(ALT(ERNATE)?|STAND-?BY|EMER(G(ENCY)?)?|BACK-?UP|RESERVE|TEMP(ORARY)?|GEN(ERATOR|SET)?|DG|ROLL-?UP)\b/i;

interface Feed {
  /** the last device that can cut this feed off; null when there is none */
  cut: string | null;
  /** the bus on its other side, when it has one */
  from: string | null;
  sources: Set<string>;
  /** a UPS stands in this feed */
  inverter: boolean;
}

/** The connections of a document as a net with a direction. */
export class Flow {
  readonly node = new Map<string, OneLineNode>();
  readonly into = new Map<string, OneLineEdge[]>();
  readonly out = new Map<string, OneLineEdge[]>();
  constructor(nodes: readonly OneLineNode[], edges: readonly OneLineEdge[]) {
    for (const n of nodes) this.node.set(n.id, n);
    for (const e of edges) {
      this.into.set(e.to, [...(this.into.get(e.to) ?? []), e]);
      this.out.set(e.from, [...(this.out.get(e.from) ?? []), e]);
    }
  }
  /** Places that more than one feed arrives at. */
  meetings(): string[] {
    return [...this.node.values()].filter((n) => !PICKS.has(n.type) && (this.into.get(n.id)?.length ?? 0) > 1).map((n) => n.id);
  }
  /** Sources that reach a node, through closed devices only. */
  private reach(id: string, not: string, seen = new Set<string>()): Set<string> {
    const out = new Set<string>();
    const stack = [id];
    seen.add(not);
    while (stack.length) {
      const k = stack.pop()!;
      if (seen.has(k)) continue;
      seen.add(k);
      const n = this.node.get(k)!;
      if (n.type === 'utility' || n.type === 'generator') out.add(k);
      if (CONTACT.has(n.type) && n.normal === 'open') continue;
      for (const e of this.into.get(k) ?? []) stack.push(e.from);
    }
    return out;
  }
  feeds(id: string): Feed[] {
    return (this.into.get(id) ?? []).map((e) => {
      let at: string | null = e.from;
      let cut: string | null = null;
      let from: string | null = null;
      let inverter = false;
      const seen = new Set([id]);
      while (at && !seen.has(at)) {
        seen.add(at);
        const n: OneLineNode = this.node.get(at)!;
        if (n.type === 'ups') inverter = true;
        if (cut === null && CONTACT.has(n.type)) cut = at;
        const up: OneLineEdge[] = this.into.get(at) ?? [];
        if (n.type === 'bus' || n.type === 'panel' || up.length !== 1) {
          from = up.length ? at : null;
          break;
        }
        at = up[0]!.from;
      }
      return { cut, from, sources: this.reach(e.from, id), inverter };
    });
  }
  private above(a: string, b: string): boolean {
    const seen = new Set<string>();
    const stack = [b];
    while (stack.length) {
      const k = stack.pop()!;
      if (seen.has(k)) continue;
      seen.add(k);
      for (const e of this.into.get(k) ?? []) {
        if (e.from === a) return true;
        stack.push(e.from);
      }
    }
    return false;
  }
  /** Two devices that feed one place side by side. */
  private side(a: string, b: string): boolean {
    return this.meetings().some((m) => {
      const cuts = this.feeds(m).map((f) => f.cut);
      return cuts.includes(a) && cuts.includes(b);
    });
  }
  /**
   * How many of these can close without two sources meeting: one of two that feed the same place,
   * two of a main-tie-main. Null when they are not such a set, or when only the words can tell.
   */
  rivals(ids: readonly string[]): number | null {
    if (ids.length === 2) return this.side(ids[0]!, ids[1]!) ? 1 : null;
    if (ids.length === 3) {
      // the tie feeds one half beside a main, and hangs on the bus that the other main feeds
      const tie = this.meetings().some((m) => {
        const feeds = this.feeds(m);
        return ids.some((t) => {
          const f = feeds.find((x) => x.cut === t);
          const rest = ids.filter((x) => x !== t);
          return !!f?.from && rest.some((x) => feeds.some((q) => q.cut === x) && this.feeds(f.from!).some((q) => q.cut === rest.find((y) => y !== x)));
        });
      });
      return tie ? 2 : null;
    }
    return null;
  }
  /** A rule must never keep a device open that only stands behind another one of the set. */
  fits(ids: readonly string[], max: number): boolean {
    if (this.rivals(ids) !== null) return true;
    if (max < 1) return false;
    return !ids.some((a) => ids.some((b) => a !== b && this.above(a, b)));
  }
  /** All sets of rivals among these devices, the larger set first when it holds a smaller one. */
  groups(ids: readonly string[]): string[][] {
    const out: string[][] = [];
    for (const m of this.meetings()) {
      const cuts = [...new Set(this.feeds(m).map((f) => f.cut))].filter((c): c is string => !!c && ids.includes(c));
      if (cuts.length < 2) continue;
      const more = ids.find((x) => !cuts.includes(x) && cuts.length === 2 && this.rivals([...cuts, x]) === 2);
      const set = more ? [...cuts, more] : cuts;
      if (!out.some((q) => q.length === set.length && q.every((x) => set.includes(x)))) out.push(set);
    }
    return out;
  }
}

/**
 * Opens what the drawing leaves in parallel. Every bus keeps one feed, so nothing loses its supply.
 * Changes `normal` of the nodes and says what it did.
 */
export function settlePositions(nodes: OneLineNode[], edges: readonly OneLineEdge[], interlocks: readonly Interlock[]): Issue[] {
  const issues: Issue[] = [];
  const net = new Flow(nodes, edges);
  const tag = (id: string) => net.node.get(id)!.tag ?? id;
  const at = (id: string) => net.node.get(id)!.pos ?? { x: 0, y: 0 };
  const words = (id: string) => {
    const n = net.node.get(id)!;
    return [n.id, n.tag, n.name, n.source?.text].filter(Boolean).join(' ');
  };
  const gens = (s: ReadonlySet<string>) => s.size > 0 && [...s].every((i) => net.node.get(i)!.type === 'generator');
  /** The higher, the sooner this feed is the one that stands open. */
  const rank = (f: Feed): number =>
    (net.node.get(f.cut!)!.normal === 'closed' ? -100 : 0) +
    (f.from && net.feeds(f.from).length > 0 && net.node.get(f.from)!.type === 'bus' ? 8 : 0) +
    (gens(f.sources) ? 6 : 0) +
    (SPARE.test(words(f.cut!)) || [...f.sources].some((s) => SPARE.test(words(s))) ? 3 : 0) +
    ([...f.sources].every((s) => (net.node.get(s)!.source?.confidence ?? 1) < 0.5) ? 1 : 0);
  const later = (a: string, b: string) => {
    const [p, q] = [at(a), at(b)];
    return Math.abs(p.x - q.x) >= Math.abs(p.y - q.y) ? p.x - q.x : p.y - q.y;
  };

  const kept = new Set<string>();
  for (let guard = 0; guard < 200; guard++) {
    let opened = false;
    for (const m of net.meetings()) {
      const feeds = net.feeds(m).filter((f) => f.sources.size > 0);
      const clash = feeds.flatMap((a, i) =>
        feeds
          .slice(i + 1)
          .filter((b) => ![...a.sources].some((s) => b.sources.has(s)) && !(gens(a.sources) && gens(b.sources)) && !(a.inverter && b.inverter))
          .map((b) => [a, b] as const),
      );
      for (const [a, b] of clash) {
        const k = `${m}|${a.cut}|${b.cut}`;
        if (kept.has(k)) continue;
        const can = [a, b].filter((f) => f.cut);
        const both = can.length === 2 && can.every((f) => net.node.get(f.cut!)!.normal === 'closed');
        if (!can.length || both) {
          kept.add(k);
          issues.push({
            severity: 'warning',
            code: 'two-sources',
            ids: [m, ...can.map((f) => f.cut!)],
            text: both
              ? `The drawing shows ${tag(a.cut!)} and ${tag(b.cut!)} closed, so ${tag(m)} has two sources at once. Check that this is meant.`
              : `Two sources reach ${tag(m)} and no device was found that can keep them apart. Check the connections.`,
          });
          continue;
        }
        const open = can.sort((p, q) => rank(q) - rank(p) || later(q.cut!, p.cut!))[0]!.cut!;
        const other = [a, b].find((f) => f.cut !== open)?.cut;
        net.node.get(open)!.normal = 'open';
        opened = true;
        issues.push({
          severity: 'warning',
          code: 'starts-open',
          ids: [open, ...(other ? [other] : []), m],
          text: `${other ? `${tag(open)} and ${tag(other)} both feed` : `${tag(open)} brings a second source to`} ${tag(m)}, and the drawing does not show them both closed. ${tag(open)} starts open. Check the normal positions.`,
        });
        break;
      }
      if (opened) break;
    }
    if (!opened) break;
  }

  for (const k of interlocks) {
    const closed = k.ids.filter((i) => net.node.get(i)?.normal !== 'open');
    const ties = new Set(net.meetings().flatMap((m) => net.feeds(m).flatMap((f) => (f.cut && f.from ? [f.cut] : []))));
    const spare = closed
      .sort((a, b) => Number(ties.has(b)) - Number(ties.has(a)) || Number(SPARE.test(words(b))) - Number(SPARE.test(words(a))) || later(b, a))
      .slice(0, Math.max(0, closed.length - k.max));
    for (const id of spare) {
      net.node.get(id)!.normal = 'open';
      issues.push({
        severity: 'warning',
        code: 'starts-open',
        ids: [id],
        text: `${tag(id)} starts open, because the interlock ${k.id} lets only ${k.max} of ${k.ids.length} be closed. Check the normal positions.`,
      });
    }
  }
  return issues;
}
