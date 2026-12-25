import { describe, expect, it } from 'vitest';
import type { OneLine } from '@openline3d/core';
import { createSession } from '@openline3d/session';
import { SAMPLES, sampleById } from '../src/doc/samples';
import { tally } from '../src/dock/tally';
import { lineupReason } from '../src/inspector/lineup';
import { loadOf } from '../src/inspector/load';

const of = (doc: OneLine, notes: Parameters<typeof tally>[0]['notes'] = []) => {
  const s = createSession(doc).getState();
  return { s, t: tally({ doc: s.doc, model: s.model, findings: s.solution.findings, issues: s.issues, notes, faults: [] }) };
};

describe('one count of what is wrong', () => {
  it('a warning is a problem wherever it was found, and an assumption or a remark is not', () => {
    const doc = sampleById('commercial-service')!;
    const { t } = of(doc, [
      { severity: 'warning', text: 'PNL-1 has no room in front of it.', units: ['PNL-1'] },
      { severity: 'info', text: 'The room is 4 m high.', units: [] },
    ]);
    const was = of(doc).t;
    expect(t.warning).toBe(was.warning + 1);
    expect(t.room).toHaveLength(1);
    expect(t.assumptions).toBe(1);
    expect(t.remarks).toBe(was.remarks);
  });
  it('every line in the panel is in one of the three counts', () => {
    for (const d of SAMPLES) {
      const { t } = of(d);
      expect(t.critical + t.warning + t.remarks, d.name).toBe(t.plant.length + t.drawing.length + t.room.length);
    }
  });
});

const sample = sampleById('commercial-service')!;
const bare: OneLine = {
  ...sample,
  id: 'no-source',
  name: 'No source',
  assemblies: [{ id: 'MDP', name: 'MDP', kind: 'switchboard' }],
  nodes: [
    { id: 'BUS', type: 'bus', in: 'MDP' },
    { id: 'CB', type: 'breaker', in: 'MDP' },
    { id: 'L1', type: 'load', load: 'generic', rating: { kw: 40 } },
  ],
  edges: [
    { id: 'e1', from: 'BUS', to: 'CB' },
    { id: 'e2', from: 'CB', to: 'L1' },
  ],
  interlocks: [],
  automation: [],
  procedures: [],
};

describe('no source is drawn', () => {
  it('is said for the bus, and is a remark and not a problem', () => {
    const { s, t } = of(bare);
    expect(s.views.L1!.tone).toBe('unknown');
    expect(lineupReason(s.model, s.model.assemblies.get('MDP')!, s.views, s.groups.MDP!, s.solution.undrawn).join(' ')).toMatch(/No source is drawn for the bus/);
    expect(t.critical).toBe(0);
    // a load that nobody knows about is never counted as served
    const load = loadOf(s.model, s.plant.state.loads, s.views);
    expect(load).toMatchObject({ served: 0, hazy: true });
    expect(load.asked).toBeGreaterThan(0);
    expect(t.plant.filter((x) => x.said)).toHaveLength(1);
  });
});

describe('the load of the plant', () => {
  it('leaves out the load banks', () => {
    for (const d of SAMPLES) {
      const { model, plant, views } = createSession(d).getState();
      const r = loadOf(model, plant.state.loads, views);
      expect(
        r.loads.some((n) => n.load === 'load-bank'),
        d.name,
      ).toBe(false);
      // with every source on, everything that is asked for is served
      expect(r.served, d.name).toBeCloseTo(r.asked!, 3);
    }
  });
});

describe('what a person compares the reading with', () => {
  const from = (file: string, confidence?: number) => {
    const doc = structuredClone(sample);
    doc.origin = { kind: 'import', file };
    if (confidence) doc.nodes[0]!.source = { confidence };
    return of(doc)
      .t.drawing.map((x) => x.text)
      .join(' ');
  };
  it('is the drawing, and after a CSV the schedule: that file has no drawing', () => {
    expect(from('riser.pdf')).toMatch(/Compare it with the drawing\./);
    expect(from('Panels.CSV')).toMatch(/Compare it with the schedule\./);
    for (const c of [undefined, 0.4]) expect(from('panels.csv', c)).not.toMatch(/drawing/);
    expect(from('panels.csv', 0.4)).toMatch(/^1 reading of the schedule is not checked/);
  });
});
