/** The documents behind the tests: the samples, and small ones that a test makes. */
import { readFileSync } from 'node:fs';
import { buildModel, parseOneLine, type Model, type OneLine } from '@openline3d/core';

export const checked = (what: string, input: unknown): OneLine => {
  const r = parseOneLine(input);
  if (!r.ok) throw new Error(`${what}: ${JSON.stringify(r)}`);
  return r.doc;
};
/** A sample by its name, read anew each time. */
export const parsed = (name: string): OneLine => checked(name, JSON.parse(readFileSync(new URL(`../../../samples/${name}.json`, import.meta.url), 'utf8')));

export type Wire = [from: string, to: string, port?: string];
/** A document from nodes and wires. The edges are called e0, e1 and so on. */
export const wired = (nodes: object[], wires: readonly Wire[], id = 't', name = 'T'): OneLine =>
  checked(id, { schema: 'open-line-3d/1', id, name, nodes, edges: wires.map(([from, to, port], i) => ({ id: `e${i}`, from, to, ...(port ? { port } : {}) })) });
export const modelWith = (nodes: object[], edges: object[]): Model => buildModel(checked('t', { schema: 'open-line-3d/1', id: 't', name: 't', hz: 60, nodes, edges }));
