import type { Model, OneLineInput, RoomPlan } from '@openline3d/core';
import { model } from '../../core/tests/helpers';
import { openCatalog } from '../../equipment/src/catalog';
import { compileRoom } from '../../layout/src/index';

export { sample, SAMPLES } from '../../core/tests/helpers';
export const planOf = (m: Model): RoomPlan => compileRoom(m, openCatalog);
export const doc = (nodes: OneLineInput['nodes'], edges: OneLineInput['edges'] = [], assemblies: OneLineInput['assemblies'] = []): Model =>
  model({ schema: 'open-line-3d/1', id: 'test', name: 'Test', nodes, edges, assemblies });
export const bytes = (s: string): ArrayBuffer => new TextEncoder().encode(s).buffer as ArrayBuffer;
