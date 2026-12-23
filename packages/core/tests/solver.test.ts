import { describe, expect, it } from 'vitest';
import { normalElectrical, solve, traceDownstream, traceUpstream, type ElectricalState } from '../src/index';
import { doc, model, sample, SAMPLES } from './helpers';
import { SLOW } from '../../../tools/testing/pace';

const radial = () =>
  model(
    doc(
      [
        { id: 'U', type: 'utility', rating: { v: 480 } },
        { id: 'M', type: 'breaker', rating: { a: 200 } },
        { id: 'B', type: 'bus' },
        { id: 'F1', type: 'breaker', rating: { a: 100 } },
        { id: 'F2', type: 'breaker', rating: { a: 100 } },
        { id: 'L1', type: 'load', rating: { kw: 50 } },
        { id: 'L2', type: 'load', rating: { kw: 30 } },
      ],
      [
        ['U', 'M'],
        ['M', 'B'],
        ['B', 'F1'],
        ['B', 'F2'],
        ['F1', 'L1'],
        ['F2', 'L2'],
      ],
    ),
  );
const set = (st: ElectricalState, x: Partial<ElectricalState>): ElectricalState => ({
  ...st,
  ...x,
  switches: { ...st.switches, ...x.switches },
  sources: { ...st.sources, ...x.sources },
});

describe('energization', () => {
  it('feeds a radial system and adds the load up', () => {
    const m = radial();
    const s = solve(m, normalElectrical(m));
    expect(Object.values(s.nodes).every((n) => n.status === 'energized')).toBe(true);
    expect(s.nodes.M!.kw).toBeCloseTo(80, 1);
    expect(s.nodes.F1!.kw).toBeCloseTo(50, 1);
    // 50 kW at 480 V, 0.95 power factor
    expect(s.nodes.F1!.amps).toBeCloseTo(50000 / (Math.sqrt(3) * 480 * 0.95), 0);
    expect(s.findings).toEqual([]);
  });
  it('shows an open breaker as live on one side only', () => {
    const m = radial();
    const s = solve(m, set(normalElectrical(m), { switches: { F1: 'open' } }));
    expect(s.nodes.F1).toMatchObject({ status: 'split', kw: 0 });
    expect(s.nodes.F1!.terminals.line!.live).toBe(true);
    expect(s.nodes.F1!.terminals.load!.live).toBe(false);
    expect(s.nodes.L1!.status).toBe('dead');
    expect(s.nodes.L2!.status).toBe('energized');
    expect(s.findings.map((f) => f.code)).toEqual(['load-lost']);
  });
  it('kills everything below a dead source', () => {
    const m = radial();
    const s = solve(m, set(normalElectrical(m), { sources: { U: false } }));
    expect(Object.values(s.nodes).every((n) => n.status === 'dead')).toBe(true);
    expect(Object.values(s.edges).every((e) => !e.live && e.flow === 0)).toBe(true);
  });
  it('finds power coming back into a source that is off, through a transformer', () => {
    const m = model(
      doc(
        [
          { id: 'U', type: 'utility', rating: { v: 13800 } },
          { id: 'T', type: 'transformer', rating: { v: 13800, vSecondary: 480, kva: 500 } },
          { id: 'M', type: 'breaker' },
          { id: 'B', type: 'bus' },
          { id: 'G', type: 'generator', rating: { v: 480 } },
          { id: 'GB', type: 'breaker' },
        ],
        [
          ['U', 'T'],
          ['T', 'M'],
          ['M', 'B'],
          ['G', 'GB'],
          ['GB', 'B'],
        ],
      ),
    );
    const s = solve(m, set(normalElectrical(m), { sources: { U: false, G: true } }));
    expect(s.nodes.B!.status).toBe('energized');
    for (const id of ['M', 'T', 'U']) expect(s.nodes[id]!.status, id).toBe('backfed');
    expect(s.nodes.T!.terminals.line!.v).toBe(13800);
    expect(s.findings.map((f) => f.code)).toEqual(['backfeed-source', 'utility-lost']);
    const open = solve(m, set(normalElectrical(m), { sources: { U: false, G: true }, switches: { M: 'open' } }));
    expect(open.nodes.T!.status).toBe('dead');
    expect(open.findings.map((f) => f.text)).toEqual(['U is off. What it feeds runs on G.']);
  });
  it('flags two utilities tied together and allows generators on one bus', () => {
    const m = sample('industrial-mv');
    const s = solve(m, set(normalElectrical(m), { switches: { '52-T': 'closed' } }));
    expect(s.findings.map((f) => f.code)).toEqual(['parallel-sources']);
    const g = model(
      doc(
        [
          { id: 'G1', type: 'generator', rating: { v: 480 } },
          { id: 'G2', type: 'generator', rating: { v: 480 } },
          { id: 'C1', type: 'breaker' },
          { id: 'C2', type: 'breaker' },
          { id: 'B', type: 'bus' },
        ],
        [
          ['G1', 'C1'],
          ['G2', 'C2'],
          ['C1', 'B'],
          ['C2', 'B'],
        ],
      ),
    );
    expect(solve(g, set(normalElectrical(g), { sources: { G1: true, G2: true } })).findings).toEqual([]);
  });
  it('passes power through a tie in either direction without calling it backfeed', () => {
    const m = sample('industrial-mv');
    for (const [dead, live] of [
      ['1', '2'],
      ['2', '1'],
    ]) {
      const s = solve(m, set(normalElectrical(m), { sources: { [`UTIL-${dead}`]: false }, switches: { [`52-M${dead}`]: 'open', '52-T': 'closed' } }));
      expect(s.nodes[`MVS-BUS${dead}`]!.status).toBe('energized');
      expect(s.nodes[`MVS-BUS${dead}`]!.sources).toEqual([`UTIL-${live}`]);
      expect(s.nodes[`52-M${dead}`]!.status).toBe('split');
      expect(s.nodes[`TX-${dead}`]!.status).toBe('energized');
    }
  });
  it('splits a dual-corded load over both feeds and moves it to one', () => {
    const m = sample('data-hall-2n');
    const n = solve(m, normalElectrical(m));
    expect(n.findings).toEqual([]);
    const racks = [1, 2, 3, 4].reduce((sum, i) => sum + n.nodes[`ROW${i}`]!.kw, 0);
    expect(racks).toBeGreaterThan(0);
    expect(n.nodes['UPS-A']!.kw).toBeCloseTo(racks / 2, 0);
    const s = solve(m, set(normalElectrical(m), { switches: { 'MIB-A': 'open' } }));
    expect(s.nodes['UPS-B']!.kw).toBeCloseTo(racks, 0);
    expect(s.findings.filter((f) => f.code === 'load-one-feed')).toHaveLength(4);
  });
  it('never shows a battery or the DC side it holds up as dead', () => {
    const m = sample('data-hall-2n');
    const st = normalElectrical(m);
    const n = solve(m, st);
    expect(n.nodes['BCB-A']).toMatchObject({ status: 'energized', sources: ['BAT-A', 'UPS-A'] });
    expect(n.edges['BAT-A>BCB-A']!.status).toBe('energized');
    expect(n.edges['BCB-A>UPS-A:dc']!.status).toBe('energized');
    // open: the battery holds the line side, the rectifier the other
    const open = solve(m, set(st, { switches: { 'BCB-A': 'open' } })).nodes['BCB-A']!;
    expect(open.terminals.line).toMatchObject({ live: true, sources: ['BAT-A'] });
    expect(open.terminals.load).toMatchObject({ live: true, sources: ['UPS-A'] });
    // UPS off as well: only the battery side is left, also when the battery is flat
    const off = solve(m, { ...set(st, { switches: { 'BCB-A': 'open' } }), ups: { ...st.ups, 'UPS-A': 'off' }, batteries: { 'BAT-A': false } });
    expect(off.nodes['BCB-A']!.status).toBe('split');
    expect(off.nodes['BAT-A']!.status).toBe('energized');
    // and the DC island never leaks into the AC side. The UPS itself has live battery terminals in it, so it is not dead.
    const dark = solve(m, { ...set(st, { sources: { 'UTIL-A': false } }), ups: { ...st.ups, 'UPS-A': 'off' } });
    expect(dark.nodes['UPS-A']!.status).toBe('split');
    expect(dark.nodes['UPS-A']!.terminals).toMatchObject({ input: { live: false }, load: { live: false }, dc: { live: true, sources: ['BAT-A'] } });
    expect(dark.nodes['USB-BUS-A']!.status).toBe('dead');
  });
  it('shows the cable under an open, backfed main as backfed', () => {
    const m = sample('industrial-mv');
    const s = solve(m, set(normalElectrical(m), { sources: { 'UTIL-1': false }, switches: { '52-M1': 'open', '52-T': 'closed' } }));
    expect(s.edges['52-M1>MVS-BUS1']).toMatchObject({ status: 'backfed', live: true });
    expect(s.edges['UTIL-1>52-M1']!.status).toBe('dead');
    expect(s.edges['MVS-BUS1>52-F11']!.status).toBe('energized');
  });
  it('reports an overload', () => {
    const m = radial();
    const st = normalElectrical(m);
    st.loads.L1 = 120;
    expect(solve(m, st).findings).toMatchObject([{ code: 'overload', severity: 'critical', ids: ['F1'] }]);
  });
  it('gives the same answer for the same input, whatever the node order', () => {
    for (const id of SAMPLES) {
      const a = sample(id);
      const b = model({ ...a.doc, nodes: [...a.doc.nodes].reverse(), edges: [...a.doc.edges].reverse() });
      const x = solve(a, normalElectrical(a));
      const y = solve(b, normalElectrical(b));
      for (const k of Object.keys(x.nodes)) expect(y.nodes[k], k).toEqual(x.nodes[k]);
      for (const k of Object.keys(x.edges)) expect(y.edges[k], k).toEqual(x.edges[k]);
    }
  });
});

describe('tracing', () => {
  it('follows the live path both ways and stops at an open device', () => {
    const m = radial();
    const st = normalElectrical(m);
    expect(traceUpstream(m, st, 'L1').nodes.sort()).toEqual(['B', 'F1', 'L1', 'M', 'U']);
    expect(traceDownstream(m, st, 'B').nodes.sort()).toEqual(['B', 'F1', 'F2', 'L1', 'L2']);
    st.switches.F1 = 'open';
    expect(traceDownstream(m, st, 'B').nodes.sort()).toEqual(['B', 'F1', 'F2', 'L2']);
    expect(traceUpstream(m, st, 'L1').nodes).toEqual(['L1']);
  });
});

describe('many sources on one bus', () => {
  const m = model(
    doc(
      [
        { id: 'BUS', type: 'bus' },
        ...Array.from({ length: 400 }, (_, i) => [
          { id: `U${i}`, type: 'utility' as const, rating: { v: 480 } },
          { id: `b${i}`, type: 'breaker' as const },
        ]).flat(),
      ],
      Array.from({ length: 400 }, (_, i) => [[`U${i}`, `b${i}`] as [string, string], [`b${i}`, 'BUS'] as [string, string]]).flat(),
    ),
  );
  it('get one finding, and soon', () => {
    const t = performance.now();
    const s = solve(m, normalElectrical(m));
    // it took 20 s with a search for each pair; the wide margin is for a busy machine
    expect(performance.now() - t).toBeLessThan(5000 * SLOW);
    expect(s.findings).toHaveLength(1);
    expect(s.findings[0]!.text).toBe('U0, U1, U10 and 397 more are connected in parallel at BUS.');
    expect(s.findings[0]!.ids).toHaveLength(401);
  });
});
