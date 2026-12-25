import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildModel, parseOneLine } from '@openline3d/core';
import { listUnits } from '../src/index';

const open = (id: string) => {
  const r = parseOneLine(JSON.parse(readFileSync(new URL(`../../../samples/${id}.json`, import.meta.url), 'utf8')));
  if (!r.ok) throw new Error(id);
  return buildModel(r.doc);
};
describe('units', () => {
  it('puts every node into exactly one unit', () => {
    for (const s of ['data-hall-2n', 'commercial-service', 'industrial-mv', 'server-room']) {
      const m = open(s);
      const ids = listUnits(m).flatMap((u) => u.ctx.ids);
      expect([...ids].sort()).toEqual([...m.nodes.keys()].sort());
    }
  });
  it('mounts loose breakers on the equipment they belong to', () => {
    const c = listUnits(open('commercial-service'));
    expect(c.find((u) => u.key === 'GEN-1')!.ctx.ids).toEqual(['GEN-1', 'GCB-1', 'GCB-2']);
    const d = listUnits(open('data-hall-2n'));
    expect(d.find((u) => u.key === 'BAT-A')!.ctx.ids).toEqual(['BAT-A', 'BCB-A']);
    expect(d.filter((u) => u.base === 'disconnect')).toEqual([]);
  });
  it('lists a unit the same way whatever the order of the document', () => {
    for (const s of ['data-hall-2n', 'commercial-service', 'industrial-mv', 'server-room']) {
      const m = open(s);
      const back = buildModel({ ...m.doc, nodes: [...m.doc.nodes].reverse(), assemblies: [...m.doc.assemblies].reverse() });
      const brief = (x: typeof m) => listUnits(x).map((u) => [u.key, u.base, u.ctx.ids, u.ctx.assembly?.buses, u.ctx.assembly?.devices]);
      expect(brief(back)).toEqual(brief(m));
    }
  });
});
