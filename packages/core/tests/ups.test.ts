import { describe, expect, it } from 'vitest';
import { Plant, UPS_HOLD_S, UPS_WALK_S, type PlantEvent } from '../src/index';
import { doc, model, plant, sample, SAMPLES } from './helpers';

/** One set, one transfer switch, two UPS and a motor load behind it. */
const standby = (genKw: number, upsLoad: number, motor: number) =>
  model(
    doc(
      [
        { id: 'U', type: 'utility', rating: { v: 480 } },
        { id: 'G', type: 'generator', rating: { v: 480, kw: genKw } },
        { id: 'ATS', type: 'ats' },
        { id: 'B', type: 'bus' },
        { id: 'P1', type: 'ups', rating: { kw: 200 } },
        { id: 'P2', type: 'ups', rating: { kw: 200 } },
        { id: 'L1', type: 'load', rating: { kw: upsLoad } },
        { id: 'L2', type: 'load', rating: { kw: upsLoad } },
        { id: 'M', type: 'load', rating: { kw: motor } },
      ],
      [
        ['U', 'ATS', 'normal'],
        ['G', 'ATS', 'emergency'],
        ['ATS', 'B'],
        ['B', 'P1', 'input'],
        ['B', 'P2', 'input'],
        ['P1', 'L1'],
        ['P2', 'L2'],
        ['B', 'M'],
      ],
    ),
  );

describe('a UPS on a healthy generator', () => {
  it('goes to battery once and then stays on the set, in every sample, at 30, 60 and 100 % load', () => {
    for (const id of SAMPLES) {
      const m = sample(id);
      const of = (type: string) => [...m.nodes.values()].filter((n) => n.node.type === type).map((n) => n.node);
      const gens = of('generator');
      if (!gens.length) continue;
      const loads = of('load').filter((n) => n.load !== 'load-bank');
      const lose = (p: Plant) => of('utility').forEach((u) => p.apply({ cmd: 'utility.set', id: u.id, on: false }));
      const probe = new Plant(m);
      lose(probe);
      probe.step(1500);
      const hardest = Math.max(...gens.map((g) => probe.solution.nodes[g.id]!.kw / g.rating!.kw!));
      expect(hardest, id).toBeGreaterThan(0);
      for (const share of [0.3, 0.6, 1]) {
        const p = new Plant(m);
        for (const l of loads) p.apply({ cmd: 'load.set', id: l.id, kw: (p.state.loads[l.id]! * share) / hardest });
        p.drain();
        lose(p);
        p.step(120);
        const early = p.drain();
        for (const u of of('ups')) expect(early.filter((e) => e.id === u.id && e.kind === 'alarm').length, `${id} ${u.id} at ${share}`).toBeLessThanOrEqual(1);
        for (const u of of('ups')) expect(p.state.ups[u.id]!, `${id} ${u.id} at ${share}`).toMatchObject({ mode: 'inverter', walk: 1 });
        // a load that has a live bus right before it is not dead
        for (const l of loads)
          if (m.incoming.get(l.id)!.some((e) => p.solution.edges[e.id]!.live)) expect(p.solution.nodes[l.id]!.status, `${id} ${l.id} at ${share}`).toBe('energized');
        p.step(600);
        expect(p.drain(), `${id} at ${share}`).toEqual([]);
      }
    }
  });
  it('waits, then walks the load in, one UPS after the other', () => {
    const p = new Plant(standby(500, 150, 100));
    p.apply({ cmd: 'utility.set', id: 'U', on: false });
    const seen: PlantEvent[] = [];
    const walking: string[][] = [];
    let worst = 480;
    let step = 0;
    let before = 0;
    for (let i = 0; i < 600; i++) {
      p.step();
      seen.push(...p.drain());
      const now = Object.entries(p.state.ups).filter(([, u]) => u.mode === 'inverter' && u.walk < 1);
      if (now.length) walking.push(now.map(([id]) => id));
      if (p.state.ats.ATS!.position === 'emergency') worst = Math.min(worst, p.state.generators.G!.v);
      const kw = p.solution.nodes.G!.kw;
      if (now.length) step = Math.max(step, kw - before);
      before = kw;
    }
    const at = (id: string, text: string) => seen.find((e) => e.id === id && e.text === text)!.t;
    const back = at('ATS', 'Transferred to generator');
    expect(at('P1', 'On inverter') - back).toBeCloseTo(UPS_HOLD_S, 0);
    expect(at('P2', 'On inverter') - at('P1', 'On inverter')).toBeCloseTo(UPS_WALK_S, 0);
    expect(walking.every((x) => x.length === 1)).toBe(true);
    // the set never sees a whole UPS at one stroke, and never leaves the window of a rectifier
    expect(step).toBeLessThan(25);
    expect(worst).toBeGreaterThan(480 * 0.8);
    expect(p.solution.nodes.G!.kw).toBeCloseTo(100 + 300 / 0.96, -2);
  });
  it('takes the input at once when its battery has nothing left', () => {
    const p = new Plant(standby(500, 150, 1));
    p.apply({ cmd: 'utility.set', id: 'U', on: false });
    p.step(5);
    for (const u of Object.values(p.state.ups)) u.soc = 0;
    p.step(0.1);
    expect(p.solution.nodes.L1!.status).toBe('dead');
    p.step(20);
    expect(p.solution.nodes.G!.status).toBe('energized');
    for (const id of ['L1', 'L2']) expect(p.solution.nodes[id]!.status, id).toBe('energized');
  });
  it('does not let two UPS that feed each other let go of their batteries together', () => {
    const m = model(
      doc(
        [
          { id: 'U', type: 'utility', rating: { v: 480 } },
          { id: 'B', type: 'bus' },
          { id: 'P1', type: 'ups' },
          { id: 'P2', type: 'ups' },
          { id: 'L', type: 'load', rating: { kw: 10 } },
        ],
        [
          ['U', 'B'],
          ['B', 'P1', 'input'],
          ['P1', 'P2', 'input'],
          ['P2', 'B'],
          ['P2', 'L'],
        ],
      ),
    );
    const p = new Plant(m);
    p.apply({ cmd: 'utility.set', id: 'U', on: false });
    for (let i = 0; i < 600; i++) {
      p.step(0.1);
      expect(p.solution.nodes.L!.status, `${i}`).toBe('energized');
    }
  });
});

describe('charge', () => {
  it('comes out of the input, and ends', () => {
    const p = plant('server-room');
    const idle = p.solution.nodes.UTIL!.kw;
    p.apply({ cmd: 'switch.set', id: 'E1', to: 'open' });
    p.step(240);
    p.apply({ cmd: 'switch.set', id: 'E1', to: 'closed' });
    const charge = p.upsCharge('UPS-1')!;
    expect(charge).toBeLessThan(0.99);
    p.step(UPS_HOLD_S + UPS_WALK_S + 1);
    expect(p.upsCharge('UPS-1')).toBeLessThan(charge);
    // the UPS shows what it gives. Its input breaker carries the charge as well
    const u = p.solution.nodes['UPS-1']!;
    expect(p.solution.nodes.E1!.kw).toBeGreaterThan(u.kw / 0.96 + 5);
    expect(p.solution.nodes.UTIL!.kw).toBeGreaterThan(idle + 5);
    expect(p.settled).toBe(false);
    p.step(2 * 3600);
    expect(p.upsCharge('UPS-1')).toBe(1);
    expect(p.settled).toBe(true);
    expect(p.solution.nodes.UTIL!.kw).toBeCloseTo(idle, 0);
  });
  it('never comes from another battery', () => {
    const m = model(
      doc(
        [
          { id: 'U', type: 'utility', rating: { v: 480 } },
          { id: 'P1', type: 'ups', rating: { kw: 100 } },
          { id: 'P2', type: 'ups', rating: { kw: 100 } },
          { id: 'L', type: 'load', rating: { kw: 10 } },
        ],
        [
          ['U', 'P1', 'input'],
          ['P1', 'P2', 'input'],
          ['P2', 'L'],
        ],
      ),
    );
    const p = new Plant(m);
    p.state.ups.P2!.soc = 0.5;
    p.apply({ cmd: 'utility.set', id: 'U', on: false });
    p.step(60);
    expect(p.state.ups.P1!.mode).toBe('battery');
    expect(p.state.ups.P2!.soc).toBeLessThanOrEqual(0.5);
    p.apply({ cmd: 'utility.set', id: 'U', on: true });
    p.step(120);
    expect(p.state.ups.P2!.soc).toBeGreaterThan(0.5);
  });
});

describe('a state saved before the walk-in', () => {
  it('opens as one that has settled', () => {
    const p = plant('server-room');
    const old = p.snapshot();
    for (const u of Object.values(old.ups)) {
      delete (u as Partial<typeof u>).ok;
      delete (u as Partial<typeof u>).walk;
    }
    const q = new Plant(p.model, old);
    q.step(5);
    expect(q.snapshot().ups).toEqual(p.snapshot().ups);
    expect(q.settled).toBe(true);
  });
});
