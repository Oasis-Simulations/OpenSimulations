import { readFileSync } from 'node:fs';
import { buildModel, parseOneLine, Plant, SCHEMA_ID, SWITCHING, type Model, type OneLine, type OneLineInput, type SwitchPos } from '../src/index';

export type Node = OneLineInput['nodes'][number];
export const N = (id: string, type: Node['type'], x: Partial<Node> = {}) => ({ id, type, ...x }) as Node;

/** The document as the parser gives it back. Throws with every mistake in it. */
export function checked(doc: unknown): OneLine {
  const r = parseOneLine(doc);
  if (!r.ok) throw new Error(r.issues.map((i) => i.text).join('\n'));
  return r.doc;
}
export const model = (doc: unknown): Model => buildModel(checked(doc));
export const SAMPLES = ['data-hall-2n', 'commercial-service', 'industrial-mv', 'server-room'] as const;
export type Sample = (typeof SAMPLES)[number];
export const sampleDoc = (id: Sample) => checked(JSON.parse(readFileSync(new URL(`../../../samples/${id}.json`, import.meta.url), 'utf8')));
export const sample = (id: Sample) => buildModel(sampleDoc(id));
export const plant = (id: Sample) => new Plant(sample(id));
export const doc = (nodes: OneLineInput['nodes'], edges: [string, string, string?][], rest: Partial<OneLineInput> = {}): OneLineInput => ({
  schema: SCHEMA_ID,
  id: 't',
  name: 'test',
  nodes,
  edges: edges.map(([from, to, port], i) => ({ id: `e${i}`, from, to, ...(port ? { port: port as 'normal' } : {}) })),
  ...rest,
});

/** so many utilities on one bus, each through a breaker of its own */
export const manySources = (count: number, bus: string, breaker: string): Model => {
  const each = Array.from({ length: count }, (_, i) => i);
  return model(
    doc(
      [N(bus, 'bus'), ...each.flatMap((i) => [N(`U${i}`, 'utility', { rating: { v: 480 } }), N(`${breaker}${i}`, 'breaker')])],
      each.flatMap((i): [string, string][] => [
        [`U${i}`, `${breaker}${i}`],
        [`${breaker}${i}`, bus],
      ]),
    ),
  );
};

export const codes = (p: Plant) => p.solution.findings.map((f) => f.code);
/** every position that the drawing has, as a feed would give it */
export const positions = (p: Plant, but: readonly string[] = []) =>
  Object.fromEntries(
    [...p.model.nodes.values()].filter((n) => SWITCHING.has(n.node.type) && !but.includes(n.node.id)).map((n) => [n.node.id, p.state.switches[n.node.id]!]),
  ) as Record<string, SwitchPos>;
/** A feed begins with these positions, and with these words as news. */
export const begin = (p: Plant, but: readonly string[] = [], reported: Record<string, 'energized' | 'dead'> = {}) => {
  p.loseTrack('A feed begins');
  p.follow(positions(p, but), { reported, fresh: Object.keys(reported) });
};
