import { readFileSync } from 'node:fs';
import { buildModel, parseOneLine, type Model, type OneLineInput, type RoomPlan } from '@openline3d/core';
import { openCatalog } from '../../equipment/src/catalog';
import { compileRoom } from '../../layout/src/index';

export const SAMPLES = ['data-hall-2n', 'commercial-service', 'industrial-mv', 'server-room'] as const;

export function modelOf(input: unknown): Model {
  const r = parseOneLine(input);
  if (!r.ok) throw new Error(r.issues.map((i) => i.text).join('\n'));
  return buildModel(r.doc);
}
export const sample = (id: string): Model => modelOf(JSON.parse(readFileSync(new URL(`../../../samples/${id}.json`, import.meta.url), 'utf8')));
export const planOf = (m: Model): RoomPlan => compileRoom(m, openCatalog);
export const doc = (nodes: OneLineInput['nodes'], edges: OneLineInput['edges'] = [], assemblies: OneLineInput['assemblies'] = []): Model =>
  modelOf({ schema: 'open-line-3d/1', id: 'test', name: 'Test', nodes, edges, assemblies });
export const bytes = (s: string): ArrayBuffer => new TextEncoder().encode(s).buffer as ArrayBuffer;
