import { describe, expect, it } from 'vitest';
import { batteryMinutes, normalElectrical, Plant, solve } from '../src/index';
import { doc, model, plant, sample } from './helpers';

const SQ3 = Math.sqrt(3);
const codes = (p: Plant) => p.solution.findings.map((f) => f.code);

describe('load', () => {
  const m = model(
    doc(
      [
        { id: 'U', type: 'utility', rating: { v: 480 } },
        { id: 'B', type: 'bus' },
        { id: 'F', type: 'breaker', rating: { a: 100 } },
        { id: 'MOTOR', type: 'load', rating: { kw: 60, pf: 0.7 } },
        { id: 'KVA', type: 'load', rating: { kva: 100 } },
        { id: 'AMPS', type: 'load', rating: { a: 80 } },
        { id: 'NONE', type: 'load' },
        { id: 'ONE', type: 'load', rating: { kw: 10, v: 120, phases: 1 } },
      ],
      [
        ['U', 'B'],
        ['B', 'F'],
        ['F', 'MOTOR'],
        ['B', 'KVA'],
        ['B', 'AMPS'],
        ['B', 'NONE'],
        ['B', 'ONE'],
      ],
    ),
  );
  const s = solve(m, normalElectrical(m));
  it('uses the power factor of the document, so the overload is seen', () => {
    expect(s.nodes.MOTOR!.amps).toBeCloseTo(60000 / (SQ3 * 480 * 0.7), 0);
    expect(s.nodes.F!.amps).toBe(s.nodes.MOTOR!.amps);
    expect(s.findings.filter((f) => f.code === 'overload')).toMatchObject([{ ids: ['F'] }]);
  });
  it('converts kVA and amperes, and gives no number where the document has none', () => {
    expect(s.nodes.KVA!.amps).toBeCloseTo(100000 / (SQ3 * 480), 0);
    expect(s.nodes.KVA!.kw).toBeCloseTo(95, 1);
    expect(s.nodes.AMPS!.amps).toBeCloseTo(80, 0);
    for (const id of ['KVA', 'AMPS']) expect(s.nodes[id]!.loadKnown, id).toBe(true);
    expect(s.nodes.NONE).toMatchObject({ status: 'energized', loadKnown: false });
    expect(m.issues).toContainEqual(expect.objectContaining({ code: 'no-load-rating' }));
  });
  it.each([
    [{ kva: 100 }, 100, 100],
    [{ a: 100 }, 48 * SQ3, 48 * SQ3],
    [{ kva: 100, pf: 0.8 }, 80, 100],
  ] as const)('uses the load bank power factor to convert %j', (rating, kw, kva) => {
    const p = new Plant(
      model(
        doc(
          [
            { id: 'U', type: 'utility', rating: { v: 480 } },
            { id: 'L', type: 'load', load: 'load-bank', rating },
          ],
          [['U', 'L']],
        ),
      ),
    );
    for (const id of ['L', 'U']) {
      const n = p.solution.nodes[id]!;
      expect(n.kw).toBeCloseTo(kw, 0);
      expect(n.kva).toBeCloseTo(kva, 0);
      expect(n.amps).toBeCloseTo((kva * 1000) / (480 * SQ3), 0);
    }
  });
  it('gives a single-phase load and its cable the same current', () => {
    const e = Object.values(m.doc.edges).find((x) => x.to === 'ONE')!;
    expect(s.nodes.ONE!.amps).toBeGreaterThan(0);
    expect(s.edges[e.id]!.amps).toBe(s.nodes.ONE!.amps);
  });
  it('carries reactive power up to the source, so currents add up with their angle', () => {
    const kvar = 60 * Math.tan(Math.acos(0.7)) + (95 + 0.95 * ((80 * SQ3 * 480) / 1000) + 10) * Math.tan(Math.acos(0.95));
    expect(s.nodes.U!.kva).toBeCloseTo(Math.hypot(s.nodes.U!.kw, kvar), 0);
  });
  it('does not call a UPS overloaded at its rated power', () => {
    const p = plant('data-hall-2n');
    for (const n of p.model.nodes.values()) if (/^UPS-/.test(n.node.id)) expect(n.node.rating).toMatchObject({ kva: 750, kw: 750 });
    p.apply({ cmd: 'switch.set', id: 'MIB-B', to: 'open' });
    const share = 750 / p.solution.nodes['UPS-A']!.kw;
    for (const [id, kw] of Object.entries(p.state.loads)) if (p.solution.nodes[id]!.sources.includes('UPS-A')) p.apply({ cmd: 'load.set', id, kw: kw * share });
    expect(p.solution.nodes['UPS-A']!.kw).toBeCloseTo(750, 0);
    expect(p.solution.nodes['UPS-A']!.pct).toBeCloseTo(100, 0);
    // the smaller things above it carry too much now, and are listed. The UPS is not one of them.
    expect(p.solution.findings.filter((f) => f.code === 'overload').flatMap((f) => f.ids)).not.toContain('UPS-A');
  });
});

describe('cords and sources that meet', () => {
  const dual = (normal: 'open' | 'closed') =>
    new Plant(
      model(
        doc(
          [
            { id: 'A', type: 'utility', rating: { v: 480 } },
            { id: 'B', type: 'utility', rating: { v: 480 } },
            { id: 'C', type: 'breaker', normal },
            { id: 'L', type: 'load', rating: { kw: 50 } },
          ],
          [
            ['A', 'L', 'feedA'],
            ['B', 'C'],
            ['C', 'L', 'feedB'],
          ],
        ),
      ),
    );
  it('counts a normally open alternate feed before reporting a lost load', () => {
    const p = dual('open');
    expect(p.apply({ cmd: 'switch.set', id: 'C', to: 'closed' }).ok).toBe(true);
    expect(p.apply({ cmd: 'utility.set', id: 'A', on: false }).ok).toBe(true);
    expect(p.solution.nodes.L).toMatchObject({ status: 'energized', kw: 50, loadKnown: true, sources: ['B'] });
    expect(codes(p)).not.toContain('load-lost');
    expect(p.apply({ cmd: 'switch.set', id: 'C', to: 'open' }).ok).toBe(true);
    expect(codes(p)).toContain('load-lost');
  });
  it('does not count an uncertain cord as a running feed', () => {
    const p = dual('closed');
    p.follow({ C: 'closed' }, { stale: ['C'] });
    expect(p.solution.nodes.L!.status).toBe('energized');
    expect(codes(p)).not.toContain('load-one-feed');
    p.apply({ cmd: 'utility.set', id: 'A', on: false });
    expect(p.solution.nodes.L!.status).toBe('unknown');
    expect(codes(p)).not.toContain('load-one-feed');
    expect(codes(p)).not.toContain('load-lost');
    p.follow({ C: 'closed' });
    expect(codes(p)).toContain('load-one-feed');
  });
  it('marks the power on both supplies as uncertain when a live tie may be closed', () => {
    const m = model(
      doc(
        [
          { id: 'A', type: 'utility' },
          { id: 'B', type: 'utility' },
          { id: 'X', type: 'bus' },
          { id: 'Y', type: 'bus' },
          { id: 'T', type: 'breaker', normal: 'open' },
          { id: 'L', type: 'load', rating: { kw: 10 } },
        ],
        [
          ['A', 'X'],
          ['B', 'Y'],
          ['X', 'T'],
          ['T', 'Y'],
          ['Y', 'L'],
        ],
      ),
    );
    const { nodes } = solve(m, { ...normalElectrical(m), unknownPositions: ['T'] });
    for (const id of ['A', 'B', 'X', 'Y']) expect(nodes[id], id).toMatchObject({ status: 'energized', loadKnown: false });
    expect(nodes.L).toMatchObject({ status: 'energized', loadKnown: true, kw: 10 });
  });
  it('gives each cord of a load its own terminal, whatever the document names', () => {
    for (const port of ['feedB', 'feedA', undefined]) {
      const m = model(
        doc(
          [
            { id: 'U1', type: 'utility', rating: { v: 480 } },
            { id: 'U2', type: 'utility', rating: { v: 480 } },
            { id: 'B1', type: 'breaker' },
            { id: 'B2', type: 'breaker' },
            { id: 'L', type: 'load', rating: { kw: 50 } },
          ],
          [
            ['U1', 'B1'],
            ['U2', 'B2'],
            ['B1', 'L'],
            ['B2', 'L', port as string],
          ].map((x) => x.filter(Boolean)) as [string, string, string?][],
        ),
      );
      const st = normalElectrical(m);
      expect(solve(m, st).findings).toEqual([]);
      st.sources.U1 = false;
      const s = solve(m, st);
      expect(s.nodes.U1!.status).toBe('dead');
      expect(s.nodes.L!.status).toBe('energized');
      expect(s.findings.map((f) => f.code).sort()).toEqual(['load-one-feed', 'utility-lost']);
    }
  });
  it('finds two utilities joined at the input of a transformer, and says where', () => {
    const m = model(
      doc(
        [
          { id: 'U1', type: 'utility', rating: { v: 480 } },
          { id: 'U2', type: 'utility', rating: { v: 480 } },
          { id: 'T', type: 'transformer', rating: { v: 480, vSecondary: 208, kva: 75 } },
        ],
        [
          ['U1', 'T'],
          ['U2', 'T'],
        ],
      ),
    );
    expect(solve(m, normalElectrical(m)).findings).toMatchObject([{ code: 'parallel-sources', text: 'U1 and U2 are connected in parallel at T.' }]);
  });
  it('names the device that joined them', () => {
    const a = plant('data-hall-2n');
    a.apply({ cmd: 'switch.set', id: 'MBB-A', to: 'closed' });
    expect(a.solution.findings.find((f) => f.code === 'inverter-parallel')!.text).toMatch(/through MBB-A/);
    // without a history: the one that is normally open
    const m = sample('industrial-mv');
    const st = normalElectrical(m);
    st.switches['52-T'] = 'closed';
    expect(solve(m, st).findings[0]!.text).toMatch(/through 52-T\./);
  });
});

describe('a UPS in a loop with its maintenance bypass', () => {
  const connected = (p: Plant, id: string) => p.solution.nodes[id]!.kw;
  it('draws what is connected, not what goes round', () => {
    const p = plant('data-hall-2n');
    const before = connected(p, 'UPS-A');
    p.apply({ cmd: 'switch.set', id: 'MBB-A', to: 'closed' });
    expect(connected(p, 'UPS-A')).toBeLessThanOrEqual(before + 0.1);
    const total = Object.values(p.state.loads).reduce((x, y) => x + y, 0);
    for (const n of Object.values(p.solution.nodes)) expect(n.kw, n.id).toBeLessThanOrEqual(total / 0.9);
    expect(codes(p)).not.toContain('overload');
  });
  for (const want of ['inverter', 'bypass'] as const)
    it(`keeps the load on ${want} when the utility goes`, () => {
      const p = plant('data-hall-2n');
      if (want === 'bypass') p.apply({ cmd: 'ups.set', id: 'UPS-A', to: 'bypass' });
      p.apply({ cmd: 'switch.set', id: 'MBB-A', to: 'closed' });
      p.drain();
      p.apply({ cmd: 'utility.set', id: 'UTIL-A', on: false });
      expect(p.state.ups['UPS-A']!.mode).toBe('battery');
      expect(p.solution.nodes['UDB-A']!.status).toBe('energized');
      expect(p.solution.nodes['USB-BUS-A']!.status).toBe('backfed');
      expect(p.solution.nodes['UPS-A']!.senses).toMatchObject({ input: false });
      p.step(3);
      expect(p.solution.nodes['UDB-A']!.status).toBe('energized');
      expect(p.drain().filter((e) => e.id === 'UPS-A')).toHaveLength(1);
    });
  it('does not let two of them hold each other up', () => {
    // each UPS stands on the output of the other, and nothing else feeds them
    const m = model(
      doc(
        [
          { id: 'X', type: 'ups', rating: { kva: 100, v: 480 } },
          { id: 'Y', type: 'ups', rating: { kva: 100, v: 480 } },
          { id: 'L', type: 'load', rating: { kw: 20 } },
        ],
        [
          ['X', 'Y', 'input'],
          ['Y', 'X', 'input'],
          ['Y', 'L'],
        ],
      ),
    );
    const s = solve(m, normalElectrical(m));
    expect(s.nodes.L!.status).toBe('dead');
    expect(s.nodes.X!.senses).toMatchObject({ input: false });
  });
});

describe('states of a UPS and its battery', () => {
  it('names an output that is live although the inverter is off', () => {
    const p = plant('data-hall-2n');
    p.apply({ cmd: 'ups.set', id: 'UPS-A', to: 'bypass' });
    p.apply({ cmd: 'switch.set', id: 'MBB-A', to: 'closed' });
    p.apply({ cmd: 'ups.set', id: 'UPS-A', to: 'off' });
    expect(p.solution.nodes['UPS-A']!.terminals.load).toMatchObject({ live: true, reverse: true });
    expect(codes(p)).toContain('ups-off-live');
  });
  it('is not dead while a battery stands on its DC terminals', () => {
    const p = plant('data-hall-2n');
    p.apply({ cmd: 'ups.set', id: 'UPS-A', to: 'off' });
    p.apply({ cmd: 'switch.set', id: 'UIM-A', to: 'open' });
    expect(p.solution.nodes['UPS-A']!.status).toBe('split');
    p.apply({ cmd: 'switch.set', id: 'BCB-A', to: 'open' });
    expect(p.solution.nodes['UPS-A']!.status).toBe('dead');
    // the one inside the cabinet cannot be taken out of circuit
    const r = plant('server-room');
    for (const id of Object.keys(r.state.ups)) r.apply({ cmd: 'ups.set', id, to: 'off' });
    for (const id of Object.keys(r.state.utilities)) r.apply({ cmd: 'utility.set', id, on: false });
    expect(Object.keys(r.state.ups).map((id) => r.solution.nodes[id]!.status)).not.toContain('dead');
  });
  it('finds a battery behind a DC bus', () => {
    const m = model(
      doc(
        [
          { id: 'U', type: 'utility', rating: { v: 480 } },
          { id: 'UPS', type: 'ups', rating: { kva: 100, v: 480 } },
          { id: 'BAT', type: 'battery' },
          { id: 'DCB', type: 'bus' },
          { id: 'CB', type: 'breaker' },
          { id: 'L', type: 'load', rating: { kw: 50 } },
        ],
        [
          ['U', 'UPS'],
          ['BAT', 'DCB'],
          ['DCB', 'CB'],
          ['CB', 'UPS', 'dc'],
          ['UPS', 'L'],
        ],
      ),
    );
    const p = new Plant(m);
    p.apply({ cmd: 'utility.set', id: 'U', on: false });
    p.step(60);
    expect(p.state.ups.UPS!.mode).toBe('battery');
    expect(p.state.soc.BAT).toBeLessThan(1);
    expect(p.upsCharge('UPS')).toBe(p.state.soc.BAT);
  });
  it('gives one time to run, which is the time it then takes', () => {
    for (const [id, ups, off] of [
      ['data-hall-2n', 'UPS-A', 'UIM-A'],
      ['server-room', 'UPS-1', 'E1'],
    ] as const) {
      const p = plant(id);
      const said = p.batteryMinutes(ups)!;
      p.apply({ cmd: 'switch.set', id: off, to: 'open' });
      expect(p.state.ups[ups]!.mode, id).toBe('battery');
      p.step(60);
      expect(p.batteryMinutes(ups), id).toBeCloseTo(said - 1, 1);
      let t = 60;
      while (p.state.ups[ups]!.mode === 'battery' && t < 7200) {
        p.step(1);
        t++;
      }
      expect(t / 60, id).toBeGreaterThan(said - 0.1);
      expect(t / 60, id).toBeLessThan(said + 0.1);
      expect(p.batteryMinutes(ups), id).toBe(0);
    }
    expect(batteryMinutes(1, 750, 750, 5)).toBe(5);
    expect(plant('data-hall-2n').batteryMinutes('BAT-A')).toBe(plant('data-hall-2n').batteryMinutes('UPS-A'));
    expect(plant('data-hall-2n').batteryMinutes('ROW1')).toBeNull();
  });
  it('calls an empty battery live', () => {
    const p = plant('data-hall-2n');
    p.state.soc['BAT-A'] = 0;
    p.step();
    expect(p.solution.nodes['BAT-A']!.status).toBe('energized');
    expect(p.solution.nodes['BCB-A']!.status).toBe('energized');
  });
});

describe('what is lost is said', () => {
  it('names a lost utility and what stands in for it', () => {
    const p = plant('commercial-service');
    p.apply({ cmd: 'utility.set', id: 'UTIL', on: false });
    expect(p.solution.findings.find((f) => f.code === 'utility-lost')!.text).toBe('UTIL is off.');
    p.step(40);
    expect(p.solution.findings.find((f) => f.code === 'utility-lost')!.text).toBe('UTIL is off. Only a part of what it feeds runs on GEN-1.');
    expect(codes(p)).toContain('ats-on-emergency');
  });
  it('names the source that a static switch has lost', () => {
    const p = plant('server-room');
    p.apply({ cmd: 'ups.set', id: 'UPS-2', to: 'off' });
    const f = p.solution.findings.find((x) => x.code === 'sts-one-source');
    expect(f).toMatchObject({ severity: 'warning', ids: ['STS-1'], text: 'STS-1 has lost source 2.' });
  });
});

describe('a load bank without a power factor', () => {
  it('is resistive', () => {
    const p = plant('industrial-mv');
    p.apply({ cmd: 'switch.set', id: 'LF22', to: 'closed' });
    expect(p.solution.nodes['LB-1']!.kw).toBe(400);
    expect(p.solution.nodes['LB-1']!.amps).toBeCloseTo(481, 0);
  });
});
