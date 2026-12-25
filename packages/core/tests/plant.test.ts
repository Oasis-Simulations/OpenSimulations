import { describe, expect, it } from 'vitest';
import { Plant, UPS_HOLD_S, type PlantEvent } from '../src/index';
import { doc, model, plant, sample, SAMPLES } from './helpers';
import { SLOW } from '../../../tools/testing/pace';

const codes = (p: Plant) => p.solution.findings.map((f) => f.code);
const until = (p: Plant, done: () => boolean, max = 300) => {
  const t0 = p.state.t;
  while (!done()) {
    p.step();
    if (p.state.t - t0 > max) throw new Error(`not reached in ${max} s`);
  }
  return p.state.t - t0;
};

describe('plant', () => {
  it('starts settled with nothing to report', () => {
    for (const id of SAMPLES) {
      const p = plant(id);
      expect(codes(p), id).toEqual([]);
      const before = JSON.stringify(p.solution);
      p.step(60);
      expect(JSON.stringify(p.solution), id).toBe(before);
      expect(p.drain(), id).toEqual([]);
      expect(p.settled, id).toBe(true);
    }
  });

  it.each(['normal', 'emergency'] as const)('refuses a manual transfer immediately after loss of the %s input', (to) => {
    const p = new Plant(
      model(
        doc(
          [
            { id: 'U1', type: 'utility' },
            { id: 'U2', type: 'utility' },
            { id: 'A', type: 'ats' },
            { id: 'L', type: 'load', rating: { kw: 10 } },
          ],
          [
            ['U1', 'A', 'normal'],
            ['U2', 'A', 'emergency'],
            ['A', 'L'],
          ],
        ),
      ),
    );
    p.step(1);
    expect(p.apply({ cmd: 'ats.mode', id: 'A', to: 'manual' }).ok).toBe(true);
    if (to === 'normal') {
      expect(p.apply({ cmd: 'ats.transfer', id: 'A', to: 'emergency' }).ok).toBe(true);
      p.step(1);
    }
    const before = p.state.ats.A!.position;
    expect(p.apply({ cmd: 'utility.set', id: to === 'normal' ? 'U1' : 'U2', on: false }).ok).toBe(true);
    expect(p.solution.nodes.A!.terminals[to]!.live).toBe(false);
    const transfer = () => p.apply({ cmd: 'ats.transfer', id: 'A', to });
    const refused = transfer();
    expect(refused).toMatchObject({ ok: false, reason: expect.stringMatching(/source not available/) });
    p.step(1);
    expect(p.state.ats.A!.position).toBe(before);
    expect(p.solution.nodes.L!.status).toBe('energized');
    expect(transfer()).toEqual(refused);
  });

  it.each([true, false])('replays a feed gap without repeating a command, drained first: %s', (drained) => {
    const p = new Plant(
      model(
        doc(
          [
            { id: 'U', type: 'utility' },
            { id: 'M', type: 'breaker' },
            { id: 'L', type: 'load', rating: { kw: 50 } },
          ],
          [
            ['U', 'M'],
            ['M', 'L'],
          ],
        ),
      ),
    );
    p.follow({ M: 'closed' });
    p.step(1);
    expect(p.apply({ cmd: 'load.set', id: 'L', kw: 25 }).ok).toBe(true);
    const earlier = drained ? p.drain() : [];
    p.step(1);
    p.follow({ M: 'closed' }, { stale: ['M'], silent: { M: { position: 2 } } });
    expect(p.state.loads.L).toBe(25);
    expect(p.solution.nodes.L!.status).toBe('unknown');
    expect([...earlier, ...p.drain()].filter((e) => e.id === 'L' && e.kind === 'action')).toHaveLength(1);
  });

  it('rides through a utility loss: battery, generator start, transfer, return', () => {
    const p = plant('data-hall-2n');
    expect(p.apply({ cmd: 'utility.set', id: 'UTIL-A', on: false }).ok).toBe(true);
    expect(p.state.ups['UPS-A']!.mode).toBe('battery');
    expect(p.solution.nodes['PDU1-A']!.status).toBe('energized');
    expect(codes(p)).toContain('load-lost'); // the cooling on side A has no battery
    const seen: PlantEvent[] = [];
    const t = until(p, () => (seen.push(...p.drain()), p.state.ats['ATS1-A']!.position === 'emergency'));
    expect(t).toBeGreaterThan(5);
    expect(t).toBeLessThan(20);
    // the input has to prove itself before the rectifier takes it
    expect(p.state.ups['UPS-A']!.mode).toBe('battery');
    expect(p.solution.nodes['UPS-A']!.sources).toContain('GEN-A');
    const held = until(p, () => p.state.ups['UPS-A']!.mode === 'inverter');
    expect(held).toBeCloseTo(UPS_HOLD_S, 0);
    expect(p.solution.nodes['XFMR-A']!.status).toBe('dead');
    expect(p.state.generators['GEN-B']!.state).toBe('auto_standby');
    expect(p.state.soc['BAT-A']).toBeLessThan(1);
    p.step(20);
    // everything runs, and the list still says on what: a lost utility is not "no problems"
    expect(codes(p)).toEqual(['utility-lost', 'ats-on-emergency', 'ats-on-emergency']);
    expect(p.solution.findings[0]!.text).toBe('UTIL-A is off. Side A runs on GEN-A.');
    p.apply({ cmd: 'utility.set', id: 'UTIL-A', on: true });
    until(p, () => p.state.ats['ATS1-A']!.position === 'normal' && p.state.generators['GEN-A']!.state === 'auto_standby', 200);
    until(p, () => p.settled, 4000);
    expect(p.state.soc['BAT-A']).toBe(1);
    expect(seen.some((e) => e.kind === 'alarm' && e.id === 'UPS-A')).toBe(true);
  });

  it('drops the A feed when the battery runs out and keeps the racks on B', () => {
    const p = plant('data-hall-2n');
    p.apply({ cmd: 'switch.set', id: 'UIM-A', to: 'open' });
    // half load on a five minute battery lasts about eleven minutes
    const t = until(p, () => p.state.ups['UPS-A']!.mode !== 'battery', 3000);
    expect(t / 60).toBeGreaterThan(10);
    expect(p.solution.nodes['UPS-A']!.terminals.load!.live).toBe(false);
    expect(p.solution.nodes.ROW1!.status).toBe('energized');
    expect(codes(p)).toContain('load-one-feed');
  });

  it('leaves a battery alone while its breaker is open', () => {
    const p = plant('data-hall-2n');
    p.apply({ cmd: 'utility.set', id: 'UTIL-A', on: false });
    p.step(5);
    const soc = p.state.soc['BAT-A']!;
    expect(soc).toBeLessThan(1);
    p.apply({ cmd: 'utility.set', id: 'UTIL-A', on: true });
    p.apply({ cmd: 'switch.set', id: 'BCB-A', to: 'open' });
    p.step(120);
    expect(p.state.soc['BAT-A']).toBe(soc);
    expect(p.upsCharge('UPS-A')).toBeNull();
    p.apply({ cmd: 'switch.set', id: 'BCB-A', to: 'closed' });
    p.step(60);
    expect(p.state.soc['BAT-A']).toBeGreaterThan(soc);
  });

  it('runs the example bypass sequence without dropping the bus', () => {
    const p = plant('data-hall-2n');
    const live = () => expect(p.solution.nodes['UDB-A']!.status).toBe('energized');
    p.apply({ cmd: 'ups.set', id: 'UPS-A', to: 'bypass' });
    live();
    expect(codes(p)).toEqual(['ups-on-bypass']);
    p.apply({ cmd: 'switch.set', id: 'MBB-A', to: 'closed' });
    live();
    expect(codes(p)).not.toContain('inverter-parallel');
    p.apply({ cmd: 'switch.set', id: 'MIB-A', to: 'open' });
    live();
    for (const proc of p.model.doc.procedures[1]!.steps.slice(4)) {
      const x = proc.expect!;
      const ok = x.state === 'open' || x.state === 'closed' ? p.state.switches[x.id] === x.state : p.solution.nodes[x.id]!.status === x.state;
      expect(ok, proc.title).toBe(true);
    }
  });

  it('warns when the maintenance bypass closes against a running inverter', () => {
    const p = plant('data-hall-2n');
    p.apply({ cmd: 'switch.set', id: 'MBB-A', to: 'closed' });
    expect(codes(p)).toContain('inverter-parallel');
  });

  it('transfers a main-tie-main and comes back', () => {
    const p = plant('industrial-mv');
    p.apply({ cmd: 'utility.set', id: 'UTIL-1', on: false });
    expect(p.solution.nodes['MVS-BUS1']!.status).toBe('dead');
    p.step(3);
    expect(p.state.switches).toMatchObject({ '52-M1': 'open', '52-T': 'closed', '52-M2': 'closed' });
    expect(p.solution.nodes['MVS-BUS1']!.sources).toEqual(['UTIL-2']);
    expect(p.solution.nodes['52-M1']!.status).toBe('split');
    p.apply({ cmd: 'utility.set', id: 'UTIL-1', on: true });
    p.step(12);
    expect(p.state.switches).toMatchObject({ '52-M1': 'closed', '52-T': 'open', '52-M2': 'closed' });
    expect(codes(p)).toEqual([]);
  });

  it('refuses what the hardware refuses, and says why', () => {
    const p = plant('industrial-mv');
    const no = (c: Parameters<Plant['apply']>[0]) => {
      const before = JSON.stringify(p.state);
      const r = p.apply(c);
      expect(r.ok).toBe(false);
      expect(JSON.stringify(p.state)).toBe(before);
      return r.reason;
    };
    expect(no({ cmd: 'switch.set', id: '52-T', to: 'closed' })).toMatch(/Interlock/);
    expect(no({ cmd: 'switch.rack', id: '52-M1', to: 'out' })).toMatch(/Open 52-M1/);
    expect(no({ cmd: 'switch.rack', id: 'MC11', to: 'out' })).toMatch(/fixed/);
    expect(no({ cmd: 'switch.set', id: 'nope', to: 'open' })).toMatch(/not in this one-line/);
    p.apply({ cmd: 'switch.trip', id: '52-F11' });
    expect(no({ cmd: 'switch.set', id: '52-F11', to: 'closed' })).toMatch(/tripped/);
    expect(p.apply({ cmd: 'switch.reset', id: '52-F11' }).ok).toBe(true);
    expect(p.apply({ cmd: 'switch.rack', id: '52-F11', to: 'out' }).ok).toBe(true);
    expect(p.drain().filter((e) => e.kind === 'refused')).toHaveLength(5);
  });

  it('starts and stops a generator by hand with no transfer', () => {
    const p = plant('commercial-service');
    p.apply({ cmd: 'gen.start', id: 'GEN-1' });
    until(p, () => p.solution.nodes['GEN-1']!.status !== 'dead', 60);
    expect(p.state.ats['ATS-1']!.position).toBe('normal');
    expect(p.apply({ cmd: 'gen.stop', id: 'GEN-1' }).ok).toBe(true);
    until(p, () => p.solution.nodes['GEN-1']!.status === 'dead', 60);
  });

  it('replays exactly: same commands, same result, and a restored state carries on', () => {
    const run = (cut: boolean) => {
      let p = plant('data-hall-2n');
      p.apply({ cmd: 'utility.set', id: 'UTIL-A', on: false });
      p.step(7);
      if (cut) p = new Plant(sample('data-hall-2n'), JSON.parse(JSON.stringify(p.snapshot())));
      p.step(60);
      return JSON.stringify([p.state, p.solution]);
    };
    expect(run(false)).toBe(run(false));
    expect(run(true)).toBe(run(false));
  });
});

describe('a static switch behind two UPS', () => {
  it('stays where it is while the UPS rides through, and moves when the battery is empty', () => {
    const p = plant('server-room');
    p.apply({ cmd: 'switch.set', id: 'E1', to: 'open' });
    expect(p.state.ups['UPS-1']!.mode).toBe('battery');
    expect(p.state.sts['STS-1']).toBe('s1');
    until(p, () => p.state.sts['STS-1'] === 's2', 1200);
    expect(p.state.ups['UPS-1']!.mode).toBe('off');
    expect(p.solution.nodes['ROW-1']!.status).toBe('energized');
  });
});

describe('a generator that is not ready', () => {
  it('says so while a breaker that nobody will close is open', () => {
    const p = plant('server-room');
    expect(p.inAutomatic('GEN-1')).toBe(true);
    p.apply({ cmd: 'switch.set', id: 'GCB', to: 'open' });
    p.apply({ cmd: 'gen.auto', id: 'GEN-1' });
    const said = () => p.solution.findings.filter((f) => f.code === 'not-in-auto').map((f) => f.text);
    expect(p.inAutomatic('GEN-1')).toBe(false);
    expect(said()).toEqual(['GCB was opened by hand and stays open. GEN-1 cannot take the load through it.']);
    p.apply({ cmd: 'utility.set', id: 'UTIL', on: false });
    p.step(60);
    expect(p.state.generators['GEN-1']!.state).toBe('running_unloaded');
    expect(said()).toHaveLength(1);
    p.apply({ cmd: 'switch.set', id: 'GCB', to: 'closed' });
    p.step(30);
    expect(said()).toEqual([]);
    expect(p.inAutomatic('GEN-1')).toBe(true);
    expect(p.solution.nodes['EP-1-BUS']!.status).toBe('energized');
  });
  it('looks at every device on the way to the transfer switch, and only there', () => {
    const p = plant('data-hall-2n');
    p.apply({ cmd: 'switch.set', id: '52-G1-A', to: 'open' });
    expect(p.inAutomatic('GEN-A')).toBe(false);
    expect(p.inAutomatic('GEN-B')).toBe(true);
    expect(p.solution.findings).toMatchObject([{ code: 'not-in-auto', ids: ['52-G1-A', 'GEN-A'] }]);
    for (const id of SAMPLES) for (const g of Object.keys(plant(id).state.generators)) expect(plant(id).inAutomatic(g), `${id} ${g}`).toBe(true);
  });
  it('starts again for a transfer switch that a person left on the generator', () => {
    const p = plant('server-room');
    p.apply({ cmd: 'gen.start', id: 'GEN-1' });
    p.step(20);
    p.apply({ cmd: 'ats.mode', id: 'ATS-1', to: 'manual' });
    p.apply({ cmd: 'ats.transfer', id: 'ATS-1', to: 'emergency' });
    p.step(5);
    p.apply({ cmd: 'utility.set', id: 'UTIL', on: false });
    p.apply({ cmd: 'ats.mode', id: 'ATS-1', to: 'auto' });
    p.apply({ cmd: 'gen.auto', id: 'GEN-1' });
    p.step(60);
    expect(p.solution.nodes['EP-1-BUS']!.status).toBe('energized');
  });
});

describe('a device whose output comes back to its own inputs', () => {
  const nodes = [
    { id: 'S1', type: 'utility' as const, rating: { v: 480 } },
    { id: 'S0', type: 'utility' as const, rating: { v: 480 } },
    { id: 'B', type: 'bus' as const },
    { id: 'L', type: 'load' as const, rating: { kw: 20 } },
  ];
  it('a UPS on its bypass does not take the power of another one behind it for a supply', () => {
    const p = new Plant(
      model(
        doc(
          [
            { id: 'U', type: 'utility', rating: { v: 480 } },
            { id: 'V', type: 'utility', rating: { v: 480 } },
            { id: 'X', type: 'ups', rating: { v: 480, kva: 500 } },
            { id: 'Y', type: 'ups', rating: { v: 480, kva: 500 } },
            { id: 'B', type: 'bus', rating: { v: 480 } },
          ],
          [
            ['U', 'X', 'input'],
            ['V', 'Y', 'input'],
            ['X', 'B'],
            ['Y', 'B'],
          ],
        ),
      ),
    );
    p.apply({ cmd: 'ups.set', id: 'X', to: 'bypass' });
    p.apply({ cmd: 'utility.set', id: 'U', on: false });
    expect(p.state.ups.X!.mode).toBe('battery');
    expect(p.solution.nodes.U!.status).toBe('dead');
  });
  it('a UPS leaves its bypass when only that bypass still brings power to it', () => {
    // power from the output runs backwards through the closed bypass: that is no supply for it
    const p = new Plant(
      model(
        doc(
          [
            { id: 'U', type: 'utility', rating: { v: 480 } },
            { id: 'D', type: 'switch' },
            { id: 'X', type: 'ups', rating: { v: 480, kva: 500 } },
            { id: 'B', type: 'bus', rating: { v: 480 } },
          ],
          [
            ['U', 'D'],
            ['D', 'X', 'input'],
            ['D', 'X', 'bypass'],
            ['X', 'B'],
            ['U', 'B'],
          ],
        ),
      ),
    );
    p.apply({ cmd: 'ups.set', id: 'X', to: 'bypass' });
    expect(p.state.ups.X!.mode).toBe('bypass');
    p.apply({ cmd: 'switch.set', id: 'D', to: 'open' });
    p.step(1);
    expect(p.state.ups.X!.mode).toBe('battery');
    expect(p.solution.nodes.D!.terminals.load!.live).toBe(false);
  });
  it('a UPS stays on its bypass when the only supply at its input is that bypass', () => {
    const p = new Plant(
      model(
        doc(
          [...nodes, { id: 'X', type: 'ups', rating: { kw: 50 }, params: { runtimeMin: 5 } }],
          [
            ['S1', 'X', 'input'],
            ['S0', 'X', 'bypass'],
            ['S1', 'B'],
            ['X', 'B'],
            ['B', 'L'],
          ],
        ),
      ),
    );
    p.apply({ cmd: 'utility.set', id: 'S1', on: false });
    let moves = 0;
    for (let i = 0; i < 20000; i++) {
      const before = p.state.ups.X!.mode;
      p.step();
      if (p.state.ups.X!.mode !== before) moves++;
    }
    expect(p.state.ups.X!.mode).toBe('bypass');
    // once, when its battery was empty
    expect(moves).toBe(1);
    expect(p.solution.nodes.L!.sources).toEqual(['S0']);
  });
  it('a static switch moves, although its first source comes to life again through it', () => {
    const p = new Plant(
      model(
        doc(
          [...nodes, { id: 'X', type: 'sts' }],
          [
            ['S1', 'X', 's1'],
            ['S0', 'X', 's2'],
            ['S1', 'B'],
            ['X', 'B'],
            ['B', 'L'],
          ],
        ),
      ),
    );
    p.apply({ cmd: 'utility.set', id: 'S1', on: false });
    expect(p.state.sts.X).toBe('s2');
    expect(p.solution.nodes.L!.sources).toEqual(['S0']);
    expect(p.solution.nodes.S1!.status).toBe('backfed');
  });
});

describe('small things of the plant', () => {
  it('shows the same after a restore, also while a battery charges', () => {
    const p = plant('server-room');
    p.apply({ cmd: 'utility.set', id: 'UTIL', on: false });
    p.step(120);
    p.apply({ cmd: 'utility.set', id: 'UTIL', on: true });
    for (let i = 0; i < 60; i++) {
      p.step(1);
      expect(new Plant(p.model, p.snapshot()).solution.nodes, `${p.state.t} s`).toEqual(p.solution.nodes);
    }
    expect(p.upsCharge('UPS-1')).toBeLessThan(1);
  });
  it('is quick with as many sources as a document may have', () => {
    const many = Array.from({ length: 990 }, (_, i) => i);
    const m = model(
      doc(
        [
          { id: 'B', type: 'bus' },
          ...many.flatMap((i) => [
            { id: `U${i}`, type: 'utility' as const, rating: { v: 480 } },
            { id: `M${i}`, type: 'breaker' as const },
          ]),
        ],
        many.flatMap((i): [string, string][] => [
          [`U${i}`, `M${i}`],
          [`M${i}`, 'B'],
        ]),
      ),
    );
    const t = performance.now();
    const p = new Plant(m);
    // four seconds before, under two now; the rest is room for a slow machine
    expect(performance.now() - t).toBeLessThan(8000 * SLOW);
    expect(p.solution.nodes.B!.sources).toHaveLength(990);
    expect(p.solution.findings).toHaveLength(1);
  });
  it('stops no engine on a timer that has run out while the utility is away again', () => {
    const p = plant('server-room');
    p.apply({ cmd: 'utility.set', id: 'UTIL', on: false });
    p.step(1.5);
    p.apply({ cmd: 'ats.mode', id: 'ATS-1', to: 'manual' });
    p.apply({ cmd: 'utility.set', id: 'UTIL', on: true });
    p.step(5);
    expect(p.state.ats['ATS-1']!.timer?.name).toBe('TDEC');
    p.apply({ cmd: 'utility.set', id: 'UTIL', on: false });
    p.step(60);
    expect(p.state.ats['ATS-1']!).toMatchObject({ timer: null, startSignal: true });
  });
  it('takes only a number for a load', () => {
    const p = plant('server-room');
    const kw = p.state.loads['ROW-1'];
    for (const x of [NaN, Infinity, -Infinity]) expect(p.apply({ cmd: 'load.set', id: 'ROW-1', kw: x })).toMatchObject({ ok: false, reason: expect.stringMatching(/number/) });
    expect(p.state.loads['ROW-1']).toBe(kw);
  });
  it('reports a key interlock that the feed shows broken', () => {
    const p = plant('industrial-mv');
    const k = p.model.doc.interlocks.find((x) => x.ids.includes('LT'))!;
    p.follow(Object.fromEntries(k.ids.map((id) => [id, 'closed'])));
    const said = p.solution.findings.filter((f) => f.code === 'interlock-broken');
    expect(said).toHaveLength(1);
    expect(said[0]!.ids.sort()).toEqual([...k.ids].sort());
    expect(said[0]!.text).toMatch(/are closed in the live feed\. The key interlock allows only 2 of them\.$/);
    p.follow({});
    expect(p.solution.findings).toEqual([]);
  });
});
