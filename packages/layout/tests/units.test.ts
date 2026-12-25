import { describe, expect, it } from 'vitest';
import { buildModel } from '@openline3d/core';
import { doc, model, N, sample as open, SAMPLES } from '../../core/tests/helpers';
import { listUnits } from '../src/index';

describe('units', () => {
  it('puts every node into exactly one unit', () => {
    for (const s of SAMPLES) {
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
  it('mounts a breaker once, also on two connections, and one between two generators on neither', () => {
    const one = doc(
      [N('G', 'generator'), N('BR', 'switch')],
      [
        ['G', 'BR'],
        ['G', 'BR'],
      ],
    );
    expect(listUnits(model(one)).map((u) => u.ctx.ids)).toEqual([['G', 'BR']]);
    const nodes = [N('G1', 'generator'), N('G2', 'generator'), N('BR', 'switch')];
    for (const list of [nodes, [...nodes].reverse()])
      expect(
        listUnits(
          model(
            doc(list, [
              ['G1', 'BR'],
              ['G2', 'BR'],
            ]),
          ),
        ).map((u) => u.ctx.ids),
      ).toEqual([['G1'], ['G2'], ['BR']]);
  });
  it('lists a unit the same way whatever the order of the document', () => {
    for (const s of SAMPLES) {
      const m = open(s);
      const back = buildModel({ ...m.doc, nodes: [...m.doc.nodes].reverse(), assemblies: [...m.doc.assemblies].reverse() });
      const brief = (x: typeof m) => listUnits(x).map((u) => [u.key, u.base, u.ctx.ids, u.ctx.assembly?.buses, u.ctx.assembly?.devices]);
      expect(brief(back)).toEqual(brief(m));
    }
  });
});
