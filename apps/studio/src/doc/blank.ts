import { SCHEMA_ID, type OneLine } from '@openline3d/core';

/** The smallest one-line that is worth looking at: a source, a transformer, a main and a bus. */
export function blankDocument(): OneLine {
  return {
    schema: SCHEMA_ID,
    id: 'new-one-line',
    name: 'New one-line',
    hz: 60,
    origin: { kind: 'manual' },
    assemblies: [{ id: 'MSB', kind: 'switchboard', name: 'Main switchboard' }],
    nodes: [
      { id: 'UTIL', type: 'utility', name: 'Utility service', rating: { v: 13800 }, pos: { x: 400, y: 80 } },
      { id: 'T-1', type: 'transformer', rating: { v: 13800, vSecondary: 480 }, pos: { x: 400, y: 200 } },
      { id: 'M1', type: 'breaker', role: 'main', in: 'MSB', pos: { x: 400, y: 320 } },
      { id: 'MSB-BUS', type: 'bus', in: 'MSB', tag: 'MSB', rating: { v: 480 }, pos: { x: 400, y: 420 }, bar: { half: 220, dir: 'h' } },
    ],
    edges: [
      { id: 'UTIL>T-1', from: 'UTIL', to: 'T-1' },
      { id: 'T-1>M1', from: 'T-1', to: 'M1' },
      { id: 'M1>MSB-BUS', from: 'M1', to: 'MSB-BUS' },
    ],
    interlocks: [],
    automation: [],
    procedures: [],
  };
}
