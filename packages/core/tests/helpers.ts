import { readFileSync } from 'node:fs';
import { buildModel, parseOneLine, Plant, SCHEMA_ID, type Model, type OneLineInput } from '../src/index';

export function model(doc: unknown): Model {
  const r = parseOneLine(doc);
  if (!r.ok) throw new Error(r.issues.map((i) => i.text).join('\n'));
  return buildModel(r.doc);
}
export const SAMPLES = ['data-hall-2n', 'commercial-service', 'industrial-mv', 'server-room'] as const;
export const sample = (id: (typeof SAMPLES)[number]) => model(JSON.parse(readFileSync(new URL(`../../../samples/${id}.json`, import.meta.url), 'utf8')));
export const plant = (id: (typeof SAMPLES)[number]) => new Plant(sample(id));
export const doc = (nodes: OneLineInput['nodes'], edges: [string, string, string?][], rest: Partial<OneLineInput> = {}): OneLineInput => ({
  schema: SCHEMA_ID,
  id: 't',
  name: 'test',
  nodes,
  edges: edges.map(([from, to, port], i) => ({ id: `e${i}`, from, to, ...(port ? { port: port as 'normal' } : {}) })),
  ...rest,
});
