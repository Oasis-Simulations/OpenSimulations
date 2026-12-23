import { describe, expect, it } from 'vitest';
import { Plant, type OneLineInput, type PlantEvent } from '../src/index';
import { doc, model, plant, sample, SAMPLES } from './helpers';

const watch = (p: Plant, seconds: number, each?: () => void): PlantEvent[] => {
  const seen = p.drain();
  for (let i = 0; i < seconds * 10; i++) {
    p.step();
    each?.();
    seen.push(...p.drain());
  }
  return seen;
};
const codes = (p: Plant) => p.solution.findings.map((f) => f.code);
/** a bus with a main from the utility and a generator breaker, in one lineup, with a transfer switch beside it that calls for the engine */
const standby = (rest: Partial<OneLineInput> = {}) =>
  model(
    doc(
      [
        { id: 'U', type: 'utility', rating: { v: 480 } },
        { id: 'M', type: 'breaker', in: 'S', role: 'main' },
        { id: 'B', type: 'bus', in: 'S' },
        { id: 'G', type: 'generator', rating: { v: 480, kw: 500 } },
        { id: 'GB', type: 'breaker', in: 'S', normal: 'open', role: 'generator' },
        { id: 'L', type: 'load', rating: { kw: 50 } },
        { id: 'U2', type: 'utility', rating: { v: 480 } },
        { id: 'X', type: 'ats' },
        { id: 'L2', type: 'load', rating: { kw: 10 } },
      ],
      [
        ['U', 'M'],
        ['M', 'B'],
        ['G', 'GB'],
        ['GB', 'B'],
        ['B', 'L'],
        ['U2', 'X', 'normal'],
        ['G', 'X', 'emergency'],
        ['X', 'L2'],
      ],
      { assemblies: [{ id: 'S', kind: 'lv-switchgear' }], ...rest },
    ),
  );

describe('the engine', () => {
  it('counts its hours, however short a tick is', () => {
    const p = new Plant(standby());
    p.apply({ cmd: 'utility.set', id: 'U2', on: false });
    p.step(60);
    const g = () => p.state.generators.G!;
    expect(g().rpm).toBeGreaterThan(1700);
    const before = g().hours;
    p.step(4 * 3600);
    expect(g().rpm).toBeGreaterThan(1700);
    expect(g().hours - before).toBeCloseTo(4, 3);
  });
});

describe('the generator breaker', () => {
  it('stays open when a person opens it, in every sample', () => {
    for (const id of SAMPLES) {
      const p = plant(id);
      for (const n of p.model.nodes.values()) {
        if (n.node.type !== 'generator') continue;
        const cb = p.model.outgoing.get(n.node.id)![0]!.to;
        if (p.state.switches[cb] === undefined) continue;
        for (const u of Object.keys(p.state.utilities)) p.apply({ cmd: 'utility.set', id: u, on: false });
        watch(p, 30);
        if (p.state.switches[cb] === 'closed') p.apply({ cmd: 'switch.set', id: cb, to: 'open' });
        const seen = watch(p, 60);
        expect(p.state.switches[cb], `${id} ${cb}`).toBe('open');
        expect(seen.filter((e) => /[Cc]losed/.test(e.text) && (e.id === cb || e.id === n.node.id))).toEqual([]);
        expect(p.inAutomatic(n.node.id)).toBe(false);
        expect(p.solution.findings).toContainEqual(expect.objectContaining({ code: 'not-in-auto', ids: [cb, n.node.id] }));
        p.reset();
      }
    }
  });
  it('goes back to the controller with the key to automatic', () => {
    const p = new Plant(standby());
    p.apply({ cmd: 'utility.set', id: 'U', on: false });
    p.apply({ cmd: 'utility.set', id: 'U2', on: false });
    p.apply({ cmd: 'switch.set', id: 'M', to: 'open' });
    const seen = watch(p, 20);
    expect(p.state.switches.GB).toBe('closed');
    // the event names the breaker that moved, not the engine
    expect(seen.find((e) => /[Cc]losed by the generator controller/.test(e.text))!.id).toBe('GB');
    p.apply({ cmd: 'switch.set', id: 'GB', to: 'open' });
    watch(p, 30);
    expect(p.state.switches.GB).toBe('open');
    p.apply({ cmd: 'gen.auto', id: 'G' });
    watch(p, 10);
    expect(p.state.switches.GB).toBe('closed');
    expect(codes(p)).not.toContain('not-in-auto');
  });
  it('is not moved by the controller when it is a hand toggle beside the engine', () => {
    const p = plant('server-room');
    const cb = 'GCB';
    expect(p.state.switches[cb]).toBe('closed');
    p.apply({ cmd: 'utility.set', id: 'UTIL', on: false });
    const seen = watch(p, 60);
    p.apply({ cmd: 'utility.set', id: 'UTIL', on: true });
    seen.push(...watch(p, 120));
    expect(seen.filter((e) => e.id === cb)).toEqual([]);
    expect(p.state.switches[cb]).toBe('closed');
  });
  it('asks the interlock before it closes, and says what stopped it', () => {
    const p = new Plant(standby({ interlocks: [{ id: 'k', kind: 'max-closed', max: 1, ids: ['M', 'GB'] }] }));
    p.apply({ cmd: 'utility.set', id: 'U', on: false });
    p.apply({ cmd: 'utility.set', id: 'U2', on: false });
    const seen = watch(p, 30, () => expect(p.solution.nodes.U!.status).toBe('dead'));
    expect(p.state.switches).toMatchObject({ M: 'closed', GB: 'open' });
    expect(seen.filter((e) => e.kind === 'refused')).toMatchObject([{ id: 'GB', text: expect.stringMatching(/Interlock/) }]);
    expect(p.solution.findings.some((f) => f.code === 'not-in-auto' && /Interlock/.test(f.text))).toBe(true);
    // the lost bus is not told to run on an engine that does not reach it
    expect(p.solution.findings.find((f) => f.code === 'utility-lost' && f.ids[0] === 'U')!.text).toBe('U is off.');
    p.apply({ cmd: 'switch.set', id: 'M', to: 'open' });
    watch(p, 10);
    expect(p.state.switches.GB).toBe('closed');
    expect(p.solution.nodes.L!.status).toBe('energized');
  });
});

describe('a set in automatic whose breaker an interlock keeps open', () => {
  const direct = (max: number) =>
    model(
      doc(
        [
          { id: 'U', type: 'utility', rating: { v: 480 } },
          { id: 'M', type: 'breaker', in: 'S', role: 'main' },
          { id: 'B', type: 'bus', in: 'S' },
          { id: 'G', type: 'generator', rating: { v: 480, kw: 500 } },
          { id: 'GB', type: 'breaker', in: 'S', normal: 'open', role: 'generator' },
          { id: 'X', type: 'ats' },
          { id: 'L', type: 'load', rating: { kw: 10 } },
        ],
        [
          ['U', 'M'],
          ['M', 'B'],
          ['G', 'GB'],
          ['B', 'X', 'normal'],
          ['GB', 'X', 'emergency'],
          ['X', 'L'],
        ],
        { assemblies: [{ id: 'S', kind: 'lv-switchgear' }], interlocks: [{ id: 'k', kind: 'max-closed', max, ids: ['M', 'GB'] }] },
      ),
    );
  it('does not say that all is well before the power is lost', () => {
    const p = new Plant(direct(1));
    expect(p.wayOut('G')).toEqual({ ids: ['GB'], none: true });
    expect(p.inAutomatic('G')).toBe(false);
    expect(p.solution.findings).toMatchObject([{ code: 'not-in-auto', ids: ['GB', 'G'], text: 'GB is open, and the interlock keeps it open. G cannot take the load through it.' }]);
    // and that is so
    p.apply({ cmd: 'utility.set', id: 'U', on: false });
    p.step(60);
    expect(p.solution.nodes.L!.status).toBe('dead');
  });
  it('says nothing when the interlock lets it close', () => {
    const p = new Plant(direct(2));
    expect(p.wayOut('G')).toEqual({ ids: [], none: false });
    expect(p.solution.findings).toEqual([]);
    p.apply({ cmd: 'utility.set', id: 'U', on: false });
    p.step(60);
    expect(p.solution.nodes.L!.status).toBe('energized');
  });
});

describe('the engine', () => {
  it('stands still within a minute after it stops', () => {
    for (const id of ['data-hall-2n', 'commercial-service', 'server-room'] as const) {
      const p = plant(id);
      const g = Object.keys(p.state.generators)[0]!;
      p.apply({ cmd: 'gen.start', id: g });
      watch(p, 30);
      p.apply({ cmd: 'gen.stop', id: g });
      let stopped = 0;
      watch(p, 90, () => {
        if (!stopped && !['cooldown', 'running_unloaded', 'on_bus'].includes(p.state.generators[g]!.state)) stopped = p.state.t;
        if (stopped && p.state.t - stopped >= 60) expect(p.state.generators[g]!.rpm, id).toBe(0);
      });
      expect(stopped).toBeGreaterThan(0);
      expect(p.solution.nodes[g]!.status).toBe('dead');
    }
  });
  it('turns at 1800 rpm for 60 Hz and at 1500 for 50, and the two always belong together', () => {
    for (const [hz, rpm] of [
      [60, 1800],
      [50, 1500],
    ] as const) {
      const d = sample('server-room').doc;
      const p = new Plant(model({ ...d, hz }));
      const g = Object.keys(p.state.generators)[0]!;
      p.apply({ cmd: 'utility.set', id: 'UTIL', on: false });
      watch(p, 60, () => expect(p.state.generators[g]!.hz).toBeCloseTo(p.state.generators[g]!.rpm / 30, 1));
      expect(p.state.generators[g]!.rpm).toBeGreaterThan(rpm * 0.99);
      expect(p.state.generators[g]!.rpm).toBeLessThan(rpm * 1.01);
      expect(Object.values(p.state.ats)[0]!.position, `${hz} Hz`).toBe('emergency');
    }
  });
  it('is live while it turns, also before it has a voltage to show, and gives no useful supply before it is at speed', () => {
    const p = plant('commercial-service');
    p.apply({ cmd: 'gen.start', id: 'GEN-1' });
    let cranked = 0;
    let low = 0;
    watch(p, 20, () => {
      const g = p.state.generators['GEN-1']!;
      // what is left of the magnetism gives a voltage from the first turn
      expect(p.solution.nodes['GEN-1']!.status !== 'dead', `${g.state}, ${g.rpm} rpm`).toBe(g.speed > 0);
      if (g.state === 'cranking') cranked++;
      if (g.state === 'cranking' || g.state === 'warming') {
        expect(p.solution.nodes['GEN-1']!.status).toBe('energized');
        low++;
      }
    });
    expect(cranked).toBeGreaterThan(3);
    expect(low).toBeGreaterThan(20);
    // and while it runs down
    p.apply({ cmd: 'gen.stop', id: 'GEN-1' });
    let coasted = 0;
    watch(p, 60, () => {
      const g = p.state.generators['GEN-1']!;
      if (g.state === 'cooldown' || g.speed === 0) return;
      expect(p.solution.nodes['GEN-1']!.status, `${g.state}, ${g.rpm} rpm`).toBe('energized');
      coasted++;
    });
    expect(coasted).toBeGreaterThan(3);
  });
  it('is reported when a person has taken it out of automatic', () => {
    const p = plant('commercial-service');
    p.apply({ cmd: 'gen.stop', id: 'GEN-1' });
    p.apply({ cmd: 'gen.start', id: 'GEN-1' });
    watch(p, 20);
    p.apply({ cmd: 'gen.stop', id: 'GEN-1' });
    watch(p, 60);
    expect(p.solution.findings).toMatchObject([{ code: 'not-in-auto', severity: 'warning', ids: ['GEN-1'] }]);
    expect(p.inAutomatic('GEN-1')).toBe(false);
    // and it is true: the engine does not come
    p.apply({ cmd: 'utility.set', id: 'UTIL', on: false });
    watch(p, 60);
    expect(p.state.generators['GEN-1']!.state).toBe('off');
    p.apply({ cmd: 'gen.auto', id: 'GEN-1' });
    watch(p, 30);
    expect(p.state.ats['ATS-1']!.position).toBe('emergency');
    expect(codes(p)).not.toContain('not-in-auto');
  });
  it('says that it failed, and starts again after a reset', () => {
    const p = plant('commercial-service');
    p.state.generators['GEN-1']!.fts = true;
    p.apply({ cmd: 'utility.set', id: 'UTIL', on: false });
    watch(p, 60);
    expect(p.solution.findings).toContainEqual(expect.objectContaining({ code: 'generator-failed', severity: 'critical', text: 'GEN-1 failed to start.' }));
    expect(p.apply({ cmd: 'gen.reset', id: 'GEN-1' }).ok).toBe(true);
    watch(p, 30);
    expect(p.state.ats['ATS-1']!.position).toBe('emergency');
  });
});

describe('the order of events', () => {
  it('has the engine at voltage before the transfer to it', () => {
    for (const [id, util] of [
      ['data-hall-2n', 'UTIL-A'],
      ['commercial-service', 'UTIL'],
      ['server-room', 'UTIL'],
    ] as const) {
      const p = plant(id);
      p.apply({ cmd: 'utility.set', id: util, on: false });
      const seen = watch(p, 40).map((e) => e.text);
      const ready = seen.indexOf('At rated speed and voltage');
      const moved = seen.indexOf('Transferred to generator');
      expect(ready, id).toBeGreaterThan(-1);
      expect(moved, id).toBeGreaterThan(ready);
    }
  });
});
