/**
 * A utility and a generator feed, and nothing feeds them. Where a document says otherwise, the
 * connections between them and the next bus or transfer switch run the wrong way. The check screen
 * asks the same when a person corrects a symbol to a source.
 */
import type { OneLine, OneLineEdge, OneLineNode, PortName } from '@openline3d/core';

export const isSource = (n: OneLineNode | undefined) => n?.type === 'utility' || n?.type === 'generator';
/** Power goes in at one end and out at the other, so these turn with their connections. */
const INLINE: ReadonlySet<string> = new Set(['breaker', 'switch', 'fuse', 'transformer']);
const INPUTS: Partial<Record<OneLineNode['type'], readonly PortName[]>> = { ats: ['emergency', 'normal'], sts: ['s2', 's1'] };
/** A connection that was turned here is asked again. */
const TURNED = 0.6;

export interface Turned {
  /** the source, then what the power now goes through */
  ids: string[];
  text: string;
}
type Net = Pick<OneLine, 'nodes' | 'edges'>;

/** Sources that something feeds, each with the items that feed it. */
export function fedSources({ nodes, edges }: Net): Map<string, string[]> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out = new Map<string, string[]>();
  for (const e of edges) if (isSource(byId.get(e.to))) out.set(e.to, [...(out.get(e.to) ?? []), e.from]);
  return out;
}

type Next = Map<string, string[]>;
/** What each item feeds. */
export function outOf({ edges }: Pick<Net, 'edges'>): Next {
  const next: Next = new Map();
  for (const e of edges) {
    const own = next.get(e.from);
    if (own) own.push(e.to);
    else next.set(e.from, [e.to]);
  }
  return next;
}
/** The items `from`, with everything behind them. */
export function reach(next: Next, from: Iterable<string>): Set<string> {
  const seen = new Set(from);
  for (const id of seen) for (const to of next.get(id) ?? []) seen.add(to);
  return seen;
}

/** What no source reaches: each place where the power would come in, with what hangs behind it. */
export function unfedParts(net: Net): Map<string, string[]> {
  const next = outOf(net);
  const fed = fedBy(net);
  const into = new Set(net.edges.filter((e) => e.from !== e.to).map((e) => e.to));
  const left = net.nodes.filter((n) => !fed.has(n.id) && n.type !== 'battery').map((n) => n.id);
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

/**
 * What the drawn sources reach. A generator stands by, so behind a transfer switch with no second
 * input it says nothing: the normal source is missing, and without it the plant would look dead.
 */
export function fedBy({ nodes, edges }: Net): Set<string> {
  const out = outOf({ edges });
  const inputs = new Map<string, number>();
  for (const e of edges) inputs.set(e.to, (inputs.get(e.to) ?? 0) + 1);
  const lame = new Set(nodes.filter((n) => INPUTS[n.type] && inputs.get(n.id) === 1).map((n) => n.id));
  const seen = new Set(nodes.filter((n) => n.type === 'utility').map((n) => n.id));
  const run = (stop: ReadonlySet<string>) => {
    for (const id of seen) for (const to of out.get(id) ?? []) if (!stop.has(to)) seen.add(to);
  };
  run(new Set());
  for (const n of nodes) if (n.type === 'generator') seen.add(n.id);
  run(lame);
  return seen;
}

/** Turns what runs into a source, as far back as there is only one way. The rest stays, and `fedSources` still names it. */
export function turnFed<T extends Net>(net: T, only?: ReadonlySet<string>): { net: T; turned: Turned[] } {
  const byId = new Map(net.nodes.map((n) => [n.id, n]));
  const name = (id: string) => byId.get(id)!.tag ?? id;
  let edges = net.edges;
  const turned: Turned[] = [];
  for (const id of fedSources(net).keys()) {
    if (only && !only.has(id)) continue;
    for (const first of edges.filter((e) => e.to === id)) {
      const path = [first];
      const seen = new Set([id]);
      let at = first.from;
      while (!seen.has(at) && INLINE.has(byId.get(at)?.type ?? '')) {
        const into = edges.filter((e) => e.to === at);
        if (into.length !== 1 || edges.filter((e) => e.from === at).length !== 1) break;
        seen.add(at);
        path.push(into[0]!);
        at = into[0]!.from;
      }
      const end = byId.get(at);
      // two sources in one line, a ring, and a UPS: which of the two is wrong is not known
      if (!end || seen.has(at) || isSource(end) || end.type === 'ups') continue;
      const inputs = INPUTS[end.type];
      const port = inputs?.find((p) => !edges.some((e) => e.to === at && e.port === p));
      if (inputs && !port) continue;
      const swap = new Map(path.map((e): [OneLineEdge, OneLineEdge] => {
        const { port: _old, ...rest } = e;
        return [e, { ...rest, from: e.to, to: e.from, confidence: Math.min(e.confidence ?? 1, TURNED), ...(port && e === path[path.length - 1] ? { port } : {}) }];
      })); // prettier-ignore
      edges = edges.map((e) => swap.get(e) ?? e);
      turned.push({
        ids: [id, ...path.map((e) => e.from)],
        text: `${name(id)} is a ${byId.get(id)!.type === 'utility' ? 'utility service' : 'generator'}, and ${name(first.from)} was feeding it. A source feeds, so ${path.length === 1 ? 'the connection was' : `the ${path.length} connections to ${name(at)} were`} turned. Check the direction.`,
      });
    }
  }
  return { net: turned.length ? { ...net, edges } : net, turned };
}
