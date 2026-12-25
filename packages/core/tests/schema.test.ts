import { describe, expect, it } from 'vitest';
import { parseOneLine } from '../src/index';
import { doc, model, sample, SAMPLES } from './helpers';

describe('document', () => {
  it('reads every sample with no issues', () => {
    for (const s of SAMPLES) expect(sample(s).issues, s).toEqual([]);
  });
  it('reports a bad shape instead of throwing', () => {
    for (const bad of [null, 3, {}, { schema: 'x' }, { ...doc([{ id: 'a', type: 'bus' }], []), nodes: [{ id: 'a', type: 'toaster' }] }]) {
      const r = parseOneLine(bad);
      expect(r.ok).toBe(false);
      expect(r.issues.length).toBeGreaterThan(0);
    }
  });
  it('reports references that go nowhere and ids used twice', () => {
    const r = parseOneLine(
      doc(
        [
          { id: 'a', type: 'bus' },
          { id: 'a', type: 'bus', in: 'nope' },
        ],
        [['a', 'zz']],
      ),
    );
    expect(r.ok).toBe(false);
    expect(r.issues.map((i) => i.code).sort()).toEqual(['duplicate-id', 'missing-assembly', 'missing-node']);
  });
  it('rejects the same procedure id twice, even with different titles', () => {
    const steps = [{ id: 'one', title: 'Inspect', target: 'M' }];
    const procedures = ['First', 'Second'].map((title) => ({ id: 'run', title, steps }));
    const result = parseOneLine(doc([{ id: 'M', type: 'breaker' }], [], { procedures }));
    expect(result).toMatchObject({ ok: false, issues: [{ code: 'duplicate-id', ids: ['run'] }] });
  });

  it('uses one selection id space for devices, lineups and connections', () => {
    const input = doc(
      [
        { id: 'U', type: 'utility' },
        { id: 'M', type: 'breaker' },
      ],
      [],
      { assemblies: [{ id: 'S', kind: 'switchboard' }] },
    );
    for (const id of ['M', 'S']) {
      const result = parseOneLine({ ...input, edges: [{ id, from: 'U', to: 'M' }] });
      expect(result).toMatchObject({ ok: false, issues: [{ code: 'duplicate-id', ids: [id] }] });
    }
  });

  it('keeps generated selection ids clear of items and lineups', () => {
    const input = doc(
      [
        { id: 'U', type: 'utility' },
        { id: 'M', type: 'breaker' },
        { id: 'U>M', type: 'bus' },
      ],
      [],
      { assemblies: [{ id: 'U>M-2', kind: 'switchboard' }] },
    );
    const result = parseOneLine({
      ...input,
      edges: [
        { from: 'U', to: 'M' },
        { from: 'U', to: 'M', id: 'U>M-3' },
      ],
    });
    expect(result.ok && result.doc.edges.map((e) => e.id)).toEqual(['U>M-4', 'U>M-3']);
  });

  it('gives parallel connections distinct ids within the length limit, even with four-digit suffixes', () => {
    const from = 'A'.repeat(29);
    const to = 'B'.repeat(30);
    const input = doc(
      [
        { id: from, type: 'utility' },
        { id: to, type: 'bus' },
      ],
      [],
    );
    const edges = Array.from({ length: 1000 }, () => ({ from, to }));
    const result = parseOneLine({ ...input, edges });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const ids = result.doc.edges.map((e) => e.id);
      expect(new Set(ids).size).toBe(edges.length);
      expect(Math.max(...ids.map((id) => id.length))).toBeLessThanOrEqual(64);
      expect(parseOneLine(result.doc).ok).toBe(true);
    }
  });

  it('needs a study name before it accepts an arc flash boundary', () => {
    const base = doc([{ id: 'a', type: 'bus', in: 'g' }], []);
    expect(parseOneLine({ ...base, assemblies: [{ id: 'g', kind: 'switchboard', arcFlash: { boundaryM: 2 } }] }).ok).toBe(false);
    expect(parseOneLine({ ...base, assemblies: [{ id: 'g', kind: 'switchboard', arcFlash: { boundaryM: 2, study: 'Study 12' } }] }).ok).toBe(true);
  });
});

describe('model', () => {
  it('works out roles, sides and voltages', () => {
    const m = model(
      doc(
        [
          { id: 'U', type: 'utility', rating: { v: 13800 }, side: 'A' },
          { id: 'T', type: 'transformer', rating: { v: 13800, vSecondary: 480, kva: 1000 } },
          { id: 'M', type: 'breaker' },
          { id: 'B', type: 'bus' },
          { id: 'F', type: 'breaker' },
          { id: 'L', type: 'load', rating: { kw: 100 } },
          { id: 'G', type: 'generator' },
          { id: 'GB', type: 'breaker' },
        ],
        [
          ['U', 'T'],
          ['T', 'M'],
          ['M', 'B'],
          ['B', 'F'],
          ['F', 'L'],
          ['G', 'GB'],
          ['GB', 'B'],
        ],
      ),
    );
    expect(m.nodes.get('M')).toMatchObject({ role: 'main', vLine: 480, vLoad: 480, side: 'A' });
    expect(m.nodes.get('F')!.role).toBe('feeder');
    expect(m.nodes.get('GB')!.role).toBe('generator');
    expect(m.nodes.get('L')).toMatchObject({ vLine: 480, side: 'A' });
    expect(m.nodes.get('T')).toMatchObject({ vLine: 13800, vLoad: 480 });
    const gear = [...m.assemblies.values()];
    expect(gear).toHaveLength(1);
    expect(gear[0]).toMatchObject({ inferred: true, devices: ['M', 'GB', 'F'], buses: ['B'] });
  });
  it('warns when a connection joins two voltages', () => {
    const m = model(
      doc(
        [
          { id: 'U', type: 'utility', rating: { v: 13800 } },
          { id: 'B', type: 'bus', rating: { v: 480 } },
        ],
        [['U', 'B']],
      ),
    );
    expect(m.issues.map((i) => i.code)).toContain('voltage-mismatch');
  });
  it('puts the generator on the emergency input of a transfer switch with unnamed inputs', () => {
    const m = model(
      doc(
        [
          { id: 'G', type: 'generator', rating: { v: 480 } },
          { id: 'U', type: 'utility', rating: { v: 480 } },
          { id: 'X', type: 'ats' },
        ],
        [
          ['G', 'X'],
          ['U', 'X'],
        ],
      ),
    );
    expect(m.links.map((l) => l.b)).toEqual(['X#emergency', 'X#normal']);
  });
});

it('gives a connection without an id one of its own', () => {
  const nodes = [{ id: 'U', type: 'utility' }, { id: 'B', type: 'bus' }, { id: 'X', type: 'load' }]; // prettier-ignore
  const edges = [{ from: 'U', to: 'B' }, { from: 'B', to: 'X' }, { from: 'B', to: 'X' }, { id: 'B>X-3', from: 'B', to: 'X' }]; // prettier-ignore
  const r = parseOneLine({ schema: 'open-line-3d/1', id: 'd', name: 'd', nodes, edges });
  expect(r.ok && r.doc.edges.map((e) => e.id)).toEqual(['U>B', 'B>X', 'B>X-2', 'B>X-3']);
  const long = 'N'.repeat(60);
  const l = parseOneLine({ schema: 'open-line-3d/1', id: 'd', name: 'd', nodes: [{ id: 'U', type: 'utility' }, { id: long, type: 'load' }], edges: [{ from: 'U', to: long }] }); // prettier-ignore
  expect(l.ok && l.doc.edges[0]!.id).toBe('connection-1');
});
