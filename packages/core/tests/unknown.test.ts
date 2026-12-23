import { describe, expect, it } from 'vitest';
import { normalElectrical, Plant, solve, type ElectricalState, type Model } from '../src/index';
import { dice } from './dice';
import { doc, model, plant, sample, SAMPLES } from './helpers';
import { breathe } from '../../../tools/testing/pace';

const terminals = (m: Model, st: ElectricalState) => {
  const out: Record<string, { live: boolean; unknown: boolean }> = {};
  for (const n of Object.values(solve(m, st).nodes)) for (const [k, t] of Object.entries(n.terminals)) out[`${n.id}#${k}`] = t;
  return out;
};

describe('what nobody knows', () => {
  it('is never shown as dead or as live when some position would make it the other', () => {
    const roll = dice(7);
    for (const id of SAMPLES) {
      const m = sample(id);
      const switches = Object.keys(normalElectrical(m).switches);
      for (let round = 0; round < 25; round++) {
        const st = normalElectrical(m);
        for (const s of switches) if (roll() < 0.25) st.switches[s] = st.switches[s] === 'closed' ? 'open' : 'closed';
        for (const s of Object.keys(st.sources)) if (roll() < 0.3) st.sources[s] = !st.sources[s];
        const hidden = [0, 1, 2].map(() => switches[Math.floor(roll() * switches.length)]!);
        const said = terminals(m, { ...st, unknownPositions: hidden });
        for (let k = 0; k < 8; k++) {
          const real = { ...st.switches };
          hidden.forEach((h, i) => (real[h] = k & (1 << i) ? 'closed' : 'open'));
          const truth = terminals(m, { ...st, switches: real });
          for (const [t, x] of Object.entries(said)) {
            if (!x.live) expect(truth[t]!.live, `${id} ${t}: said dead, ${hidden} ${k}`).toBe(false);
            else if (!x.unknown) expect(truth[t]!.live, `${id} ${t}: said live, ${hidden} ${k}`).toBe(true);
          }
        }
      }
    }
  });
  it('reaches a bus from the load side, and one side of a device at a time', () => {
    const m = sample('industrial-mv');
    const st = normalElectrical(m);
    st.switches['52-M1'] = 'open';
    const s = solve(m, { ...st, unknownPositions: ['52-T'] });
    expect(s.nodes['MVS-BUS1']!.status).toBe('unknown');
    expect(s.nodes['MVS-BUS2']!.status).toBe('energized');
    expect(s.nodes['52-M1']).toMatchObject({ status: 'split', terminals: { line: { live: true, unknown: false }, load: { live: true, unknown: true } } });
    expect(s.edges['MVS-BUS1>52-T']!.status).toBe('unknown');
    // the load that may come over the tie counts, but not as a number to rely on
    expect(s.nodes['52-M2']!.loadKnown).toBe(false);
    expect(s.findings.map((f) => f.code)).toContain('state-unknown');
  });
  it('starts at an item of which the other system knows nothing', () => {
    const m = sample('data-hall-2n');
    const st = normalElectrical(m);
    st.switches['52-M-A'] = 'open';
    const s = solve(m, { ...st, unknownNodes: ['MSB-BUS-A'] });
    for (const id of ['MSB-BUS-A', '52-F1-A']) expect(s.nodes[id]!.status, id).toBe('unknown');
    expect(s.nodes['MSB-BUS-B']!.status).toBe('energized');
  });
  it('does not move a UPS, a static switch or a transfer scheme on a guess', () => {
    const p = new Plant(sample('industrial-mv'));
    p.follow({ '52-M2': 'closed' }, { stale: ['52-M2'] });
    p.step(20);
    expect(p.state.switches).toMatchObject({ '52-M1': 'closed', '52-T': 'open' });
    const d = new Plant(sample('data-hall-2n'));
    d.follow({ '52-M-A': 'closed' }, { stale: ['52-M-A'] });
    d.step(20);
    expect(d.state.ups['UPS-A']!.mode).toBe('inverter');
    expect(d.state.generators['GEN-A']!.state).toBe('auto_standby');
    expect(d.drain()).toEqual([]);
  });
  it('counts an unknown position as closed for an interlock', () => {
    const p = new Plant(sample('industrial-mv'));
    p.follow({ '52-M1': 'open' }, { stale: ['52-M1'] });
    expect(p.apply({ cmd: 'switch.set', id: '52-T', to: 'closed' }).reason).toMatch(/not known/);
  });
});

describe('what another system reports as energized', () => {
  const m = model(
    doc(
      [
        { id: 'G', type: 'generator', rating: { v: 480, kw: 200 } },
        { id: 'GB', type: 'breaker' },
        { id: 'B', type: 'bus' },
        { id: 'F', type: 'breaker', normal: 'open' },
        { id: 'L', type: 'load', rating: { kw: 50 } },
        { id: 'L2', type: 'load', rating: { kw: 50 } },
      ],
      [
        ['G', 'GB'],
        ['GB', 'B'],
        ['B', 'F'],
        ['F', 'L'],
        ['B', 'L2'],
      ],
    ),
  );
  it('is a source of its own, with its own finding, and stops at an open device', () => {
    const s = solve(m, { ...normalElectrical(m), reported: { G: 'energized' } });
    for (const id of ['G', 'GB', 'B', 'L2']) expect(s.nodes[id], id).toMatchObject({ status: 'energized', sources: ['G'] });
    expect(s.nodes.F!.status).toBe('split');
    expect(s.nodes.L!.status).toBe('dead');
    expect(s.reported).toEqual(['G']);
    expect(s.findings.map((f) => f.code)).toContain('feed-conflict');
  });
  it('names no side of an open device, because the feed does not say which one is live', () => {
    const s = solve(m, { ...normalElectrical(m), reported: { F: 'energized' } });
    expect(s.nodes.F).toMatchObject({ terminals: { line: { unknown: true }, load: { unknown: true } } });
    for (const id of ['F', 'G', 'GB', 'B', 'L2', 'L']) expect(s.nodes[id]!.status, id).toBe('unknown');
    // closed, both sides are one
    const c = solve(m, { ...normalElectrical(m), switches: { ...normalElectrical(m).switches, F: 'closed' }, reported: { F: 'energized' } });
    for (const id of ['F', 'L', 'B']) expect(c.nodes[id], id).toMatchObject({ status: 'energized', sources: ['F'] });
  });
  it('adds nothing where the model finds a source', () => {
    const st = { ...normalElectrical(m), sources: { G: true } };
    const plain = solve(m, st);
    const s = solve(m, { ...st, reported: { G: 'energized', B: 'energized' } });
    expect(s.reported).toEqual([]);
    expect(s.nodes).toEqual(plain.nodes);
    expect(s.findings).toEqual(plain.findings);
  });
  it('never turns an item dead', () => {
    const s = solve(m, { ...normalElectrical(m), sources: { G: true }, reported: { B: 'dead' } });
    expect(s.nodes.B!.status).toBe('energized');
    expect(s.findings).toMatchObject([{ code: 'feed-conflict', severity: 'critical', ids: ['B'] }]);
  });
});

describe('the load above an unknown device', () => {
  it('is not known, and the other side of the plant keeps what it can tell', () => {
    const p = plant('data-hall-2n');
    p.follow({}, { unknown: ['52-M-A'] });
    const { nodes } = p.solution;
    for (const id of ['UTIL-A', 'XFMR-A', '52-M-A', 'MSB-BUS-A']) expect(nodes[id]!.loadKnown, id).toBe(false);
    expect(nodes['UTIL-A']!.status).toBe('energized');
    expect(nodes['MDP-BUS-B']!.loadKnown).toBe(true);
  });
});

describe('what an automatic device did while nobody knew its supply', () => {
  type Shown = Plant['solution']['nodes'];
  /** The same plant with a reading for each of these, and what it shows after a while. */
  const run = (m: Model, positions: Record<string, 'open' | 'closed'>, stale: string[], seconds: number): Shown => {
    const p = new Plant(m);
    p.follow(positions, { stale });
    p.step(seconds);
    return p.solution.nodes;
  };
  const never = (m: Model, known: Record<string, 'open' | 'closed'>, hidden: string[], seconds: number) => {
    const said = run(m, known, hidden, seconds);
    for (let k = 0; k < 2 ** hidden.length; k++) {
      const real = Object.fromEntries(hidden.map((h, i) => [h, k & (1 << i) ? 'closed' : 'open'] as const));
      const truth = run(m, { ...known, ...real }, [], seconds);
      for (const [id, n] of Object.entries(said))
        for (const [t, x] of Object.entries(n.terminals)) {
          const what = `${JSON.stringify(known)} ${hidden} ${k} ${id}#${t}`;
          if (!x.live) expect(truth[id]!.terminals[t]!.live, `said dead: ${what}`).toBe(false);
          else if (!x.unknown) expect(truth[id]!.terminals[t]!.live, `said live: ${what}`).toBe(true);
        }
    }
  };
  it('is unknown too, for every single device and every pair in the small samples', async () => {
    for (const id of ['server-room', 'commercial-service'] as const) {
      const m = sample(id);
      const all = Object.keys(normalElectrical(m).switches);
      for (const a of all) {
        await breathe();
        never(m, {}, [a], 60);
        for (const b of all) if (a !== b) never(m, { [b]: 'open' }, [a], 60);
        for (const b of all) if (a < b) never(m, {}, [a, b], 60);
      }
    }
  });
  it('is unknown too, for every single device in the large samples', async () => {
    for (const id of ['data-hall-2n', 'industrial-mv'] as const) {
      const m = sample(id);
      for (const a of Object.keys(normalElectrical(m).switches)) {
        await breathe();
        never(m, {}, [a], 60);
      }
    }
  });
  it('holds with more unknown than can be tried one by one', () => {
    const m = sample('commercial-service');
    never(m, {}, ['M1', 'F4', 'F7', 'GCB-1'], 60);
    never(m, {}, ['F4', 'F7', 'GCB-1', 'GCB-2'], 60);
  });
  it('says which devices are a guess, and logs nothing that may not have happened', () => {
    const p = new Plant(sample('data-hall-2n'));
    p.follow({}, { stale: ['52-M-A'] });
    p.drain();
    p.step(60);
    // side A may be on its generator or not
    for (const id of ['ATS1-A', 'ATS2-A', 'GEN-A']) expect(p.positionKnown(id), id).toBe(false);
    for (const id of ['ATS1-B', 'GEN-B', 'UPS-B']) expect(p.positionKnown(id), id).toBe(true);
    expect(p.solution.nodes['GEN-A']!.status).toBe('unknown');
    expect(p.solution.nodes['GEN-B']!.status).toBe('dead');
    // whichever it is, the UPS has a supply by now
    expect(p.solution.nodes['UDB-A']!.status).toBe('energized');
    expect(p.drain()).toEqual([]);
    expect(p.solution.findings.map((f) => f.code)).toEqual(['state-unknown']);
  });
  it('is known again when the reading is back and every device has settled, and not before', () => {
    const m = sample('data-hall-2n');
    const hazy = (p: Plant) => Object.values(p.solution.nodes).some((n) => Object.values(n.terminals).some((t) => t.unknown));
    for (const pos of ['open', 'closed'] as const) {
      const p = new Plant(m);
      p.follow({ '52-M-A': 'closed' });
      p.follow({}, { stale: ['52-M-A'] });
      p.step(120);
      p.follow({ '52-M-A': pos });
      // the breaker may have moved just now or two minutes ago: where the transfer switch stands hangs on that
      expect(p.solution.nodes['MSB-BUS-A']!.status).toBe(pos === 'closed' ? 'energized' : 'dead');
      expect(p.positionKnown('ATS1-A')).toBe(false);
      expect(p.catchingUp).toBe(true);
      expect(p.solution.findings.filter((f) => f.code === 'state-unknown')).toHaveLength(1);
      p.step(90);
      expect(hazy(p), pos).toBe(false);
      for (const id of ['CHWP-A', 'ROW1', 'UPS-A']) expect(p.solution.nodes[id]!.status, `${pos} ${id}`).toBe('energized');
      expect(p.positionKnown('ATS1-A')).toBe(true);
      expect(p.state.ats['ATS1-A']!.position).toBe(pos === 'closed' ? 'normal' : 'emergency');
    }
  });
  it('says nothing for certain about what moved in the gap itself', () => {
    // EM may have opened an hour ago, with the batteries empty by now, or a second ago
    const p = new Plant(sample('server-room'));
    p.follow({ EM: 'closed' });
    p.follow({}, { stale: ['EM'] });
    p.step(3600);
    p.follow({ EM: 'open' });
    p.step(1);
    expect(p.solution.nodes['EP-1-BUS']!.status).toBe('dead');
    expect(p.solution.nodes['ROW-1']!.status).toBe('unknown');
    expect(p.chargeKnown('UPS-1')).toBe(false);
    expect(p.batteryMinutes('UPS-1')).toBeNull();
  });
  it('ends at once when a person takes the readings as they are, with a line in the events', () => {
    const p = new Plant(sample('data-hall-2n'));
    p.follow({}, { stale: ['52-M-A'] });
    p.step(120);
    p.follow({ '52-M-A': 'closed' });
    p.drain();
    p.takeAsIs();
    expect(p.catchingUp).toBe(false);
    expect(Object.values(p.solution.nodes).every((n) => n.status !== 'unknown')).toBe(true);
    expect(p.drain()).toMatchObject([{ kind: 'action' }]);
  });
  it('is not forgotten when a state is restored, on a reset, or when one of two readings comes back', () => {
    const p = new Plant(sample('data-hall-2n'));
    p.follow({}, { stale: ['52-M-A', 'SBB-B'] });
    p.step(120);
    const saved = p.snapshot();
    const doubted = () => expect(p.positionKnown('ATS1-A')).toBe(false);
    p.follow({ 'SBB-B': 'closed' }, { stale: ['52-M-A'] });
    doubted();
    p.follow({ '52-M-A': 'closed', 'SBB-B': 'closed' });
    doubted();
    p.reset();
    doubted();
    p.restore(saved);
    doubted();
    const other = new Plant(sample('data-hall-2n'), JSON.parse(JSON.stringify(saved)));
    expect(other.positionKnown('ATS1-A')).toBe(false);
  });
  it('starts to settle anew after a restore, whatever was proved when the state was saved', () => {
    const p = new Plant(sample('server-room'));
    p.follow({}, { stale: ['DM'] });
    p.step(120);
    p.follow({ DM: 'closed' });
    p.step(22);
    const saved = p.snapshot();
    p.step(120);
    const [ats] = Object.keys(p.state.ats) as [string];
    expect(p.positionKnown(ats)).toBe(true);
    p.restore(saved);
    p.step(5);
    expect(p.positionKnown(ats)).toBe(false);
    p.step(90);
    expect(p.positionKnown(ats)).toBe(true);
  });
  it('is not proved by a word of the feed that may be older than what just happened', () => {
    // the battery runs down here, and the feed still has the word from before
    const m = model(
      doc(
        [
          { id: 'U', type: 'utility', rating: { v: 480 } },
          { id: 'X', type: 'ups', rating: { v: 480, kva: 100, pf: 0.95 }, params: { runtimeMin: 5 } },
          { id: 'B', type: 'bus', rating: { v: 480 } },
          { id: 'L', type: 'load', load: 'generic', rating: { kw: 80 } },
        ],
        [
          ['U', 'X', 'input'],
          ['X', 'B'],
          ['B', 'L'],
        ],
      ),
    );
    const p = new Plant(m);
    p.apply({ cmd: 'utility.set', id: 'U', on: false });
    p.follow({}, { reported: { B: 'energized' } });
    for (let i = 0; p.state.ups.X!.soc > 0 && i < 36_000; i++) p.step();
    p.step();
    expect(p.solution.nodes.B!.status).toBe('unknown');
    p.step(4);
    expect(p.solution.nodes.B!.status).toBe('unknown');
    // no message named the bus since, so however long that is, nobody knows
    p.step(60);
    expect(p.solution.nodes.B!.status).toBe('unknown');
    expect(p.wordHolds('B')).toBe(false);
    p.follow({}, { reported: { B: 'energized' }, fresh: [] });
    expect(p.solution.nodes.B!.status).toBe('unknown');
    // a message says it again: then the bus is live, and what the plant took for granted is not so
    p.follow({}, { reported: { B: 'energized' }, fresh: ['B'] });
    expect(p.solution.nodes.B!.status).toBe('energized');
    expect(p.positionKnown('U')).toBe(false);
  });
  it('reaches back to a source that stands behind the item which the feed calls dead', () => {
    const m = model(
      doc(
        [
          { id: 'S0', type: 'utility', rating: { v: 480 } },
          { id: 'S1', type: 'utility', rating: { v: 480 } },
          { id: 'A', type: 'bus', rating: { v: 480 } },
          { id: 'B', type: 'bus', rating: { v: 480 } },
        ],
        [
          ['S0', 'A'],
          ['A', 'B'],
          ['S1', 'B'],
        ],
      ),
    );
    const p = new Plant(m);
    p.apply({ cmd: 'utility.set', id: 'S0', on: false });
    p.follow({}, { unknown: ['S0'], reported: { A: 'energized' } });
    p.step(10);
    p.follow({}, { reported: { S0: 'dead', A: 'dead' } });
    expect(p.positionKnown('S1')).toBe(false);
    expect(p.solution.nodes.S1!.status).toBe('unknown');
  });
  it('holds for a static switch when both of its sources come back in one moment', () => {
    // it went to source 1 if the battery behind source 2 had not held
    const m = model(
      doc(
        [
          { id: 'U', type: 'utility', rating: { v: 480 } },
          { id: 'B', type: 'bus', rating: { v: 480 } },
          { id: 'X', type: 'ups', rating: { v: 480, kva: 100 } },
          { id: 'BAT', type: 'battery' },
          { id: 'CB', type: 'breaker' },
          { id: 'Z', type: 'sts', rating: { v: 480, a: 100 } },
          { id: 'L', type: 'load', load: 'generic', rating: { kw: 20 } },
        ],
        [
          ['U', 'B'],
          ['B', 'X', 'input'],
          ['BAT', 'CB'],
          ['CB', 'X', 'dc'],
          ['B', 'Z', 's1'],
          ['X', 'Z', 's2'],
          ['Z', 'L'],
        ],
      ),
    );
    const p = new Plant(m);
    p.apply({ cmd: 'sts.transfer', id: 'Z', to: 's2' });
    p.follow({ CB: 'closed' }, { stale: ['CB'] });
    expect(p.positionKnown('Z')).toBe(true);
    p.apply({ cmd: 'utility.set', id: 'U', on: false });
    p.step(5);
    expect(p.solution.nodes.L!.status).toBe('unknown');
    p.apply({ cmd: 'utility.set', id: 'U', on: true });
    expect(p.positionKnown('Z')).toBe(false);
    expect(p.solution.nodes.L!.status).toBe('energized');
  });
  it('holds for a generator breaker whose controller also works one that the feed shows open', () => {
    // on site it may wait to be in step with the bus behind the other one, and close both together
    const m = model(
      doc(
        [
          { id: 'U1', type: 'utility', rating: { v: 480 } },
          { id: 'U2', type: 'utility', rating: { v: 480 } },
          { id: 'G', type: 'generator', rating: { v: 480, kw: 500 } },
          { id: 'GB1', type: 'breaker' },
          { id: 'GB2', type: 'breaker' },
          { id: 'P1', type: 'bus', rating: { v: 480 } },
          { id: 'B2', type: 'bus', rating: { v: 480 } },
          { id: 'A', type: 'ats', rating: { v: 480, a: 400 } },
          { id: 'L', type: 'load', load: 'generic', rating: { kw: 20 } },
        ],
        [
          ['U1', 'A', 'normal'],
          ['G', 'GB1'],
          ['GB1', 'P1'],
          ['P1', 'A', 'emergency'],
          ['A', 'L'],
          ['G', 'GB2'],
          ['GB2', 'B2'],
          ['U2', 'B2'],
        ],
      ),
    );
    const p = new Plant(m, { ...new Plant(m).snapshot(), switches: { GB1: 'open', GB2: 'open' } });
    p.follow({ GB2: 'open' });
    p.apply({ cmd: 'utility.set', id: 'U1', on: false });
    for (let i = 0; p.state.generators.G!.state !== 'running_unloaded' && i < 600; i++) p.step();
    p.step(0.3);
    expect(p.solution.nodes.P1!.status).toBe('unknown');
    p.step(90);
    expect(p.positionKnown('GB1')).toBe(true);
    expect(p.solution.nodes.L!.status).toBe('energized');
  });
  it('counts the word that a UPS is energized as nothing for one that may be feeding it', () => {
    // each of them has its input from the other one, so the second may have been on its battery for a moment
    const m = model(
      doc(
        [
          { id: 'U', type: 'utility', rating: { v: 480 } },
          { id: 'B', type: 'bus', rating: { v: 480 } },
          { id: 'X', type: 'ups', rating: { v: 480, kva: 100 } },
          { id: 'Y', type: 'ups', rating: { v: 480, kva: 100 } },
          { id: 'BAT', type: 'battery' },
          { id: 'CB', type: 'breaker' },
        ],
        [
          ['U', 'B'],
          ['B', 'X', 'input'],
          ['X', 'Y', 'input'],
          ['Y', 'B'],
          ['BAT', 'CB'],
          ['CB', 'X', 'dc'],
        ],
      ),
    );
    const p = new Plant(m);
    p.follow({ CB: 'closed' }, { stale: ['CB'], reported: { U: 'energized', X: 'energized' } });
    expect(p.positionKnown('Y')).toBe(true);
    p.follow({ CB: 'closed' }, { stale: ['CB'], reported: { U: 'dead', X: 'energized' } });
    expect(p.positionKnown('Y')).toBe(false);
  });
  it('holds for a UPS and a static switch that live by the word of the feed alone', () => {
    // energized now does not say that there was no break, and an instant is enough for both of them
    const m = model(
      doc(
        [
          { id: 'U', type: 'utility', rating: { v: 480 } },
          { id: 'V', type: 'utility', rating: { v: 480 } },
          { id: 'B', type: 'bus', rating: { v: 480 } },
          { id: 'X', type: 'ups', rating: { v: 480, kva: 100 } },
          { id: 'Z', type: 'sts', rating: { v: 480, a: 100 } },
          { id: 'L', type: 'load', load: 'generic', rating: { kw: 20 } },
        ],
        [
          ['U', 'B'],
          ['B', 'X', 'input'],
          ['B', 'Z', 's1'],
          ['V', 'Z', 's2'],
          ['Z', 'L'],
        ],
      ),
    );
    const p = new Plant(m);
    p.follow({}, { reported: { U: 'energized', B: 'energized' } });
    expect([p.positionKnown('X'), p.positionKnown('Z')]).toEqual([true, true]);
    p.follow({}, { reported: { U: 'dead', B: 'energized' } });
    p.step(120);
    expect([p.positionKnown('X'), p.positionKnown('Z')]).toEqual([false, false]);
    // both of them give power all the same
    expect(p.solution.nodes.X!.terminals.load).toMatchObject({ live: true, unknown: false });
    expect(p.solution.nodes.L!.status).toBe('energized');
  });
  it('holds for the load of a UPS that feeds back into its own supply', () => {
    // the static switch behind the bus may be on it or not, so the battery may empty faster than the plant says
    const m = model(
      doc(
        [
          { id: 'U', type: 'utility', rating: { v: 480 } },
          { id: 'V', type: 'utility', rating: { v: 480 } },
          { id: 'B', type: 'bus', rating: { v: 480 } },
          { id: 'X', type: 'ups', rating: { v: 480, kva: 100 } },
          { id: 'O', type: 'bus', rating: { v: 480 } },
          { id: 'MB', type: 'breaker' },
          { id: 'Z', type: 'sts', rating: { v: 480, a: 100 } },
          { id: 'L', type: 'load', load: 'generic', rating: { kw: 60 } },
          { id: 'M', type: 'load', load: 'generic', rating: { kw: 20 } },
        ],
        [
          ['U', 'B'],
          ['B', 'X', 'input'],
          ['X', 'O'],
          ['O', 'M'],
          ['B', 'MB'],
          ['MB', 'O'],
          ['V', 'Z', 's1'],
          ['B', 'Z', 's2'],
          ['Z', 'L'],
        ],
      ),
    );
    const p = new Plant(m);
    p.follow({}, { unknown: ['V'] });
    p.apply({ cmd: 'utility.set', id: 'U', on: false });
    p.step(60);
    const [least, most] = p.state.doubt!.charge.X!;
    expect(least).toBeLessThan(most);
  });
  it('does not fill a battery for certain from an item that is live only by the word of the feed', () => {
    // what makes the set live may be another battery
    const nodes: Parameters<typeof doc>[0] = [
      { id: 'G', type: 'generator', rating: { v: 480, kw: 500 } },
      { id: 'X', type: 'ups', rating: { v: 480, kva: 100 } },
      { id: 'L', type: 'load', load: 'generic', rating: { kw: 80 } },
    ];
    const p = new Plant(
      model(
        doc(nodes, [
          ['G', 'X', 'input'],
          ['X', 'L'],
        ]),
      ),
    );
    p.step(60);
    const before = p.state.ups.X!.soc;
    p.follow({}, { reported: { G: 'energized' } });
    p.step(600);
    const [least, most] = p.state.doubt!.charge.X!;
    expect(least).toBeLessThanOrEqual(before);
    expect(most).toBeGreaterThan(before);
  });
  it('holds for the fuel of a set whose load hangs on an unknown breaker, with nothing else in doubt', () => {
    const p = new Plant(sample('server-room'));
    p.apply({ cmd: 'gen.start', id: 'GEN-1' });
    p.step(60);
    const cb = p.model.outgoing.get('GEN-1')![0]!.to;
    p.follow({}, { stale: [Object.keys(p.state.switches).includes(cb) ? cb : 'DM'] });
    p.step(60);
    expect(p.state.doubt?.fuel['GEN-1']).toBeGreaterThan(0);
  });
  it('is not known either when the feed calls a main bus or a utility dead that the model has on', () => {
    for (const id of ['UTIL-A', 'MSB-BUS-A']) {
      const p = new Plant(sample('data-hall-2n'));
      p.follow({}, { reported: { [id]: 'dead' } });
      p.step(30);
      // on site the set runs by now
      expect(p.positionKnown('UTIL-A'), id).toBe(false);
      expect(p.solution.nodes['GEN-A']!.status, id).toBe('unknown');
      expect(p.solution.nodes['GEN-B']!.status, id).toBe('dead');
      expect(p.solution.nodes[id]!.terminals, id).not.toMatchObject({ out: { live: false } });
    }
  });
  it('refuses a command of which nobody knows what it would do', () => {
    const p = new Plant(sample('server-room'));
    p.follow({}, { stale: ['DM'] });
    p.step(600);
    for (const cmd of ['gen.start', 'gen.stop'] as const) {
      const r = p.apply({ cmd, id: 'GEN-1' });
      expect(r.ok).toBe(false);
      expect(r.reason).toMatch(/^Nobody knows whether GEN-1 runs now/);
    }
  });
  it('reaches as far as nothing else feeds', () => {
    // one cord of the row hangs on PDU1-A, the other one does not
    const p = new Plant(sample('data-hall-2n'));
    p.follow({}, { unknown: ['PDU1-A'] });
    const { feedA, feedB } = p.solution.nodes['ROW1']!.terminals as Record<string, { live: boolean; unknown: boolean }>;
    expect([feedA, feedB]).toMatchObject([
      { live: true, unknown: true },
      { live: true, unknown: false },
    ]);
    expect(p.solution.nodes['PDU1-A']!.terminals.line).toMatchObject({ live: true, unknown: false });
  });
  it('counts a battery that nobody knows as one that may be empty', () => {
    const p = new Plant(sample('data-hall-2n'));
    p.apply({ cmd: 'switch.set', id: 'UIB-A', to: 'open' });
    expect(p.state.ups['UPS-A']!.mode).toBe('battery');
    const bank = [...p.model.nodes.values()].find((n) => n.node.type === 'battery' && n.node.id.endsWith('A'))!.node.id;
    p.follow({}, { unknown: [bank] });
    expect(p.positionKnown('UPS-A')).toBe(false);
  });
  it('is known when the unknown comes while a transfer switch moves', () => {
    const m = sample('commercial-service');
    const p = new Plant(m);
    p.apply({ cmd: 'utility.set', id: 'UTIL', on: false });
    while (p.state.ats['ATS-1']!.position !== 'neutral') p.step();
    p.follow({ F4: 'closed' }, { stale: ['F4'] });
    p.step(5);
    expect(p.state.ats['ATS-1']!.position).toBe('emergency');
  });
  it('takes a command, and calls a battery empty only when it is empty in every case', () => {
    const p = new Plant(sample('server-room'));
    p.follow({}, { stale: ['DM'] });
    p.step(30);
    expect(p.apply({ cmd: 'switch.set', id: 'EM', to: 'open' }).ok).toBe(true);
    p.step(3600);
    expect(p.solution.nodes['EP-1-BUS']!.status).toBe('dead');
    // nobody knows which UPS carried how much of the load
    expect(p.solution.nodes['ROW-1']!.status).toBe('unknown');
    // and every battery that may still hold something goes down
    const most = () => Math.max(...Object.values(p.state.doubt!.charge).map(([, x]) => x));
    const before = most();
    p.step(3600);
    expect(most()).toBeLessThan(before);
  });
});

describe('a part of which the drawing shows no source', () => {
  const m = model(
    doc(
      [
        { id: 'U', type: 'utility', rating: { v: 480 } },
        { id: 'M1', type: 'breaker' },
        { id: 'B', type: 'bus' },
        { id: 'L', type: 'load', rating: { kw: 10 } },
        { id: 'P', type: 'panel', rating: { v: 480 } },
        { id: 'F', type: 'breaker', normal: 'open' },
        { id: 'X', type: 'load', rating: { kw: 5 } },
        { id: 'UPS', type: 'ups' },
        { id: 'Y', type: 'load', rating: { kw: 5 } },
      ],
      [
        ['U', 'M1'],
        ['M1', 'B'],
        ['B', 'L'],
        ['P', 'F'],
        ['F', 'X'],
        ['UPS', 'Y'],
      ],
    ),
  );
  it('is not known, whatever is switched, and is not lost', () => {
    const p = new Plant(m);
    const look = () => {
      for (const id of ['P', 'F', 'X']) expect(p.solution.nodes[id]!.status, id).toBe('unknown');
      expect(p.solution.undrawn).toEqual(['P', 'F', 'X']);
      expect(p.solution.findings.filter((f) => f.code === 'load-lost' && f.ids.includes('X'))).toEqual([]);
    };
    look();
    expect(p.solution.findings).toMatchObject([{ code: 'source-not-drawn', severity: 'info', ids: ['P', 'F', 'X'] }]);
    p.apply({ cmd: 'switch.set', id: 'F', to: 'closed' });
    p.apply({ cmd: 'switch.set', id: 'M1', to: 'open' });
    p.step(3600);
    look();
    // this one has a source in the drawing
    expect(p.solution.nodes.L!.status).toBe('dead');
    expect(p.solution.nodes.Y!.terminals).not.toMatchObject({ line: { live: false } });
    expect(Object.values(p.solution.nodes.Y!.terminals).every((t) => t.live)).toBe(true);
  });
  it('is not there in the samples', () => {
    for (const id of SAMPLES) expect(plant(id).solution.undrawn, id).toEqual([]);
  });
});
