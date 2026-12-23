import { describe, expect, it } from 'vitest';
import { Plant, SWITCHING, type OneLineInput, type SwitchPos } from '../src/index';
import { doc, model } from './helpers';

/* Powers, charges and breakers of which nobody knows enough, and what may not be said about them. */

type Node = OneLineInput['nodes'][number];
const N = (id: string, type: Node['type'], x: Partial<Node> = {}) => ({ id, type, ...x }) as Node;
const positions = (p: Plant) =>
  Object.fromEntries([...p.model.nodes.values()].filter((n) => SWITCHING.has(n.node.type)).map((n) => [n.node.id, p.state.switches[n.node.id]!])) as Record<string, SwitchPos>;
const begin = (p: Plant) => {
  p.loseTrack('A feed begins');
  p.follow(positions(p));
};
const word = (p: Plant, id: string, end?: string) => {
  const { terminals } = p.solution.nodes[id]!;
  const t = end ? terminals[end]! : Object.values(terminals)[0]!;
  return !t.live ? 'dead' : t.unknown ? 'unknown' : 'live';
};
/** null: it says that nobody knows */
const kw = (p: Plant, id: string) => {
  const s = p.solution.nodes[id]!;
  return s.loadKnown && s.rated ? s.kw : null;
};

/** a UPS for 100 kW and five minutes behind one breaker, with this load */
const ups = (load: Partial<Node>) =>
  new Plant(
    model(
      doc(
        [N('U', 'utility', { rating: { v: 480 } }), N('M', 'breaker'), N('P', 'ups', { rating: { kw: 100, v: 480 }, params: { runtimeMin: 5 } }), N('Q', 'load', load)],
        [
          ['U', 'M'],
          ['M', 'P', 'input'],
          ['P', 'Q'],
        ],
      ),
    ),
  );

describe('a load without a power', () => {
  it('may empty the battery as fast as a full load, and may as well not', () => {
    const p = ups({});
    p.apply({ cmd: 'switch.set', id: 'M', to: 'open' });
    expect(kw(p, 'P')).toBeNull();
    p.step(290);
    expect(word(p, 'Q')).toBe('live');
    p.step(20);
    expect(word(p, 'Q')).toBe('unknown');
    expect(p.chargeKnown('P')).toBe(false);
    // a load of 0 kW lets it last for hours, so it is not dead either
    p.step(3 * 3600);
    expect(word(p, 'Q')).toBe('unknown');
  });
  it('keeps that open over a reset and a saved state, also without a feed', () => {
    const p = ups({});
    p.apply({ cmd: 'switch.set', id: 'M', to: 'open' });
    p.step(400);
    const saved = p.snapshot();
    const q = ups({});
    q.restore(saved);
    expect(word(q, 'Q')).toBe('unknown');
    expect(q.chargeKnown('P')).toBe(false);
    q.reset();
    expect(word(q, 'Q')).toBe('live');
  });
  it('is not the same as one that the document gives', () => {
    const p = ups({ rating: { kw: 50 } });
    p.apply({ cmd: 'switch.set', id: 'M', to: 'open' });
    p.step(290);
    expect(kw(p, 'P')).toBe(50);
    expect(p.chargeKnown('P')).toBe(true);
    expect(word(p, 'Q')).toBe('live');
  });
  it('comes on top of what is known: 60 kW and one without a power may be 160 kW on a UPS for 100', () => {
    const p = new Plant(
      model(
        doc(
          [N('U', 'utility'), N('M', 'breaker'), N('P', 'ups', { rating: { kw: 100 }, params: { runtimeMin: 5 } }), N('Q', 'load', { rating: { kw: 60 } }), N('R', 'load')],
          [
            ['U', 'M'],
            ['M', 'P', 'input'],
            ['P', 'Q'],
            ['P', 'R'],
          ],
        ),
      ),
    );
    p.apply({ cmd: 'switch.set', id: 'M', to: 'open' });
    // 300 s at 100 kW are 175 s at 160 kW
    p.step(170);
    expect(word(p, 'Q')).toBe('live');
    p.step(10);
    expect(word(p, 'Q')).toBe('unknown');
  });
  it('leaves the fuel of a running set open, and says so before anybody reads it', () => {
    const p = new Plant(
      model(
        doc(
          [N('U', 'utility'), N('G', 'generator', { rating: { kw: 500 } }), N('A', 'ats'), N('L', 'load')],
          [
            ['U', 'A', 'normal'],
            ['G', 'A', 'emergency'],
            ['A', 'L'],
          ],
        ),
      ),
    );
    expect(p.fuelKnown('G')).toBe(true);
    p.apply({ cmd: 'utility.set', id: 'U', on: false });
    p.step(60);
    expect(kw(p, 'G')).toBeNull();
    expect(p.fuelKnown('G')).toBe(false);
    p.step(7200);
    expect(p.state.doubt!.fuel.G).toBeGreaterThan(1);
  });
  it('gives no time on battery where the document gives no rating, and says where the battery is assumed', () => {
    expect(ups({ rating: { kw: 50 } }).batteryMinutes('P')).toBeGreaterThan(5);
    expect(ups({ rating: { kw: 50 } }).batteryAssumed('P')).toBe(false);
    const p = new Plant(
      model(
        doc(
          [N('U', 'utility'), N('P', 'ups'), N('Q', 'load', { rating: { kw: 50 } })],
          [
            ['U', 'P', 'input'],
            ['P', 'Q'],
          ],
        ),
      ),
    );
    expect(p.batteryMinutes('P')).toBeNull();
    expect(p.batteryAssumed('P')).toBe(true);
  });
});

describe('a battery of which the document does not say how long it lasts', () => {
  const page = (rating: Node['rating'], params?: object) =>
    new Plant(
      model(
        doc(
          [
            N('U', 'utility', { rating: { v: 480 } }),
            N('M', 'breaker'),
            N('P', 'ups', { rating, ...(params && { params }) } as Partial<Node>),
            N('Q', 'load', { rating: { kw: 60 } }),
          ],
          [
            ['U', 'M'],
            ['M', 'P', 'input'],
            ['P', 'Q'],
          ],
        ),
      ),
    );
  it.each([
    ['without a time', { kw: 100, v: 480 }, undefined],
    ['without a rating', { v: 480 }, { runtimeMin: 5 }],
    ['without both', undefined, undefined],
  ])('%s: it is never certainly empty, so what it feeds is not called dead', (_, rating, params) => {
    const p = page(rating, params);
    expect(p.model.issues.filter((i) => i.code === 'no-battery-time')).toHaveLength(1);
    p.apply({ cmd: 'switch.set', id: 'M', to: 'open' });
    p.step(240);
    expect(word(p, 'Q')).toBe('live');
    p.step(3 * 3600);
    expect(word(p, 'Q')).toBe('unknown');
    expect(p.waits()!.stuck).toEqual([{ why: 'guess', ids: ['P'] }]);
    p.apply({ cmd: 'switch.set', id: 'M', to: 'closed' });
    p.step(3 * 3600);
    expect(word(p, 'Q')).toBe('live');
    expect(p.chargeKnown('P')).toBe(true);
    expect(p.waits()).toBeNull();
  });
  it('is empty after its time when the document gives one', () => {
    const p = page({ kw: 100, v: 480 }, { runtimeMin: 5 });
    expect(p.model.issues.some((i) => i.code === 'no-battery-time')).toBe(false);
    p.apply({ cmd: 'switch.set', id: 'M', to: 'open' });
    p.step(3600);
    expect(word(p, 'Q')).toBe('dead');
  });
});

describe('the power before what is in doubt', () => {
  it('of a UPS behind another UPS is not known while nobody knows what that one does', () => {
    const drawn = model(
      doc(
        [
          N('U', 'utility', { rating: { v: 480 } }),
          N('M', 'breaker'),
          N('B', 'bus'),
          N('I2', 'breaker'),
          N('P2', 'ups', { rating: { kw: 300, v: 480 }, params: { runtimeMin: 5 } }),
          N('O2', 'bus'),
          N('I1', 'breaker'),
          N('P1', 'ups', { rating: { kw: 100, v: 480 }, params: { runtimeMin: 5 } }),
          N('Q', 'load', { rating: { kw: 40 } }),
        ],
        [
          ['U', 'M'],
          ['M', 'B'],
          ['B', 'I2'],
          ['I2', 'P2', 'input'],
          ['B', 'P2', 'bypass'],
          ['P2', 'O2'],
          ['O2', 'I1'],
          ['I1', 'P1', 'input'],
          ['P1', 'Q'],
        ],
      ),
    );
    // on site P2 stands on bypass with an empty battery, and P1 fills its own after four minutes without an input
    const site = new Plant(drawn);
    site.apply({ cmd: 'switch.set', id: 'I2', to: 'open' });
    site.step(3600);
    site.apply({ cmd: 'switch.set', id: 'I1', to: 'open' });
    site.step(240);
    site.apply({ cmd: 'switch.set', id: 'I1', to: 'closed' });
    site.step(5);
    const p = new Plant(drawn);
    p.loseTrack('A feed begins');
    p.follow(positions(site));
    for (let t = 0; t < 1800; t += 5) {
      const said = kw(p, 'I1');
      if (said !== null && word(p, 'I1') !== 'unknown') expect(said, `${t} s`).toBeCloseTo(site.solution.nodes.I1!.kw, 0);
      site.step(5);
      p.step(5);
    }
  });
  it('of a UPS is known once its mode, its charge and its walk-in are', () => {
    const p = ups({ rating: { kw: 40 } });
    begin(p);
    p.step(30);
    // it stands on its input for certain, and it may still fill its battery
    expect(p.positionKnown('P')).toBe(true);
    for (const id of ['U', 'M']) expect(kw(p, id), id).toBeNull();
    expect(kw(p, 'Q')).toBe(40);
    p.step(2 * 3600);
    expect(p.chargeKnown('P')).toBe(true);
    for (const id of ['U', 'M']) expect(kw(p, id), id).toBeCloseTo(41.7, 1);
  });
  it('of a UPS beside its closed maintenance bypass is not known at the bus behind them either', () => {
    const p = new Plant(
      model(
        doc(
          [
            N('U', 'utility', { rating: { v: 480 } }),
            N('B', 'bus'),
            N('IB', 'breaker'),
            N('P', 'ups', { rating: { kw: 100, v: 480 } }),
            N('MB', 'breaker', { role: 'bypass' }),
            N('O', 'bus'),
            N('Q', 'load', { rating: { kw: 40 } }),
          ],
          [
            ['U', 'B'],
            ['B', 'IB'],
            ['IB', 'P', 'input'],
            ['P', 'O'],
            ['B', 'MB'],
            ['MB', 'O'],
            ['O', 'Q'],
          ],
        ),
      ),
    );
    begin(p);
    p.step(1);
    for (const id of ['U', 'B', 'IB', 'P', 'MB', 'O']) expect(kw(p, id), id).toBeNull();
    expect(kw(p, 'Q')).toBe(40);
  });
  it('of a static switch between two good sources is not known up to both of them', () => {
    const p = new Plant(
      model(
        doc(
          [
            N('U1', 'utility', { rating: { v: 480 } }),
            N('B1', 'bus'),
            N('U2', 'utility', { rating: { v: 480 } }),
            N('M2', 'breaker'),
            N('B2', 'bus'),
            N('L2', 'load', { rating: { kw: 100 } }),
            N('Z', 'sts'),
            N('L', 'load', { rating: { kw: 30 } }),
          ],
          [
            ['U1', 'B1'],
            ['U2', 'M2'],
            ['M2', 'B2'],
            ['B2', 'L2'],
            ['B1', 'Z', 's1'],
            ['B2', 'Z', 's2'],
            ['Z', 'L'],
          ],
        ),
      ),
    );
    expect(kw(p, 'U1')).toBe(30);
    expect(kw(p, 'U2')).toBe(100);
    begin(p);
    p.step(3600);
    for (const id of ['U1', 'B1', 'U2', 'M2', 'B2']) expect(kw(p, id), id).toBeNull();
    expect(kw(p, 'L2')).toBe(100);
    expect(kw(p, 'L')).toBe(30);
    // a transfer in the model says where it stands
    p.apply({ cmd: 'sts.transfer', id: 'Z', to: 's2' });
    p.step(1);
    expect(p.positionKnown('Z')).toBe(true);
    expect(kw(p, 'U2')).toBe(130);
  });
  it('is 0 kW, and known, on a line that ends at an open breaker, also beside a load without a power', () => {
    const p = new Plant(
      model(
        doc(
          [
            N('U1', 'utility', { rating: { v: 480 } }),
            N('M1', 'breaker'),
            N('B1', 'bus'),
            N('U2', 'utility', { rating: { v: 480 } }),
            N('M2', 'breaker'),
            N('B2', 'bus'),
            N('T', 'breaker', { normal: 'open', role: 'tie' }),
            N('L1', 'load'),
          ],
          [
            ['U1', 'M1'],
            ['M1', 'B1'],
            ['U2', 'M2'],
            ['M2', 'B2'],
            ['B1', 'T'],
            ['T', 'B2'],
            ['B1', 'L1'],
          ],
        ),
      ),
    );
    p.apply({ cmd: 'switch.set', id: 'M1', to: 'open' });
    p.apply({ cmd: 'switch.set', id: 'T', to: 'closed' });
    const { edges } = p.solution;
    expect(edges.e0).toMatchObject({ kw: 0, kwKnown: true });
    expect(edges.e1).toMatchObject({ kw: 0, kwKnown: true });
    for (const id of ['e2', 'e3', 'e4', 'e5', 'e6']) expect(edges[id]!.kwKnown, id).toBe(false);
  });
});

describe('a doubt that comes in without anything moving', () => {
  it('shows at once: automatic, given to a set while nobody knows whether it is called for', () => {
    const p = new Plant(
      model(
        doc(
          [
            N('U', 'utility'),
            N('M', 'breaker'),
            N('G', 'generator', { rating: { kw: 500 } }),
            N('GB', 'breaker', { role: 'generator', normal: 'open', in: 'S' }),
            N('A', 'ats'),
            N('L', 'load', { rating: { kw: 50 } }),
          ],
          [
            ['U', 'M'],
            ['M', 'A', 'normal'],
            ['G', 'GB'],
            ['GB', 'A', 'emergency'],
            ['A', 'L'],
          ],
          { assemblies: [{ id: 'S', kind: 'lv-switchgear' }] },
        ),
      ),
    );
    p.follow({ M: 'closed' }, { reported: { U: 'energized' }, fresh: ['U'] });
    p.step(100);
    p.apply({ cmd: 'switch.set', id: 'GB', to: 'open' });
    p.step(5);
    p.follow({}, { unknown: ['M'], reported: { U: 'energized' } });
    p.step(120);
    p.apply({ cmd: 'gen.auto', id: 'G' });
    p.step(1);
    // its breaker may have closed by itself, and then its load side is live
    expect(p.positionKnown('GB')).toBe(false);
    expect(word(p, 'GB', 'load')).toBe('unknown');
    expect(word(p, 'A', 'emergency')).toBe('unknown');
  });
  it('shows in the second in which the least or the most charge comes to its end', () => {
    for (const load of [{}, { rating: { kw: 70 } }]) {
      const p = ups(load);
      begin(p);
      p.apply({ cmd: 'utility.set', id: 'U', on: false });
      for (let i = 0; i < 900; i++) {
        p.step(1);
        const [least, most] = p.state.doubt?.charge.P ?? [p.state.ups.P!.soc, p.state.ups.P!.soc];
        const now = word(p, 'Q');
        if (most <= 0) expect(now, `${i} s`).toBe('dead');
        else if (least <= 0) expect(now, `${i} s`).toBe('unknown');
        else if (p.positionKnown('P')) expect(now, `${i} s`).toBe('live');
      }
    }
  });
});

/** A site and a page of one drawing. The page does what the site does, and may know less of its batteries. */
const pair = (nodes: (real: boolean) => Node[], edges: [string, string, string?][]) =>
  [new Plant(model(doc(nodes(true), edges))), new Plant(model(doc(nodes(false), edges)))] as const;
const both = (all: readonly Plant[], cmd: Parameters<Plant['apply']>[0]) => all.forEach((p) => p.apply(cmd));
/** Nothing is dead or live on the page that is not so on the site, and no power that it knows is another one. */
const agree = (site: Plant, page: Plant, at: string) => {
  for (const [id, n] of Object.entries(page.solution.nodes)) {
    const real = site.solution.nodes[id]!;
    for (const [end, t] of Object.entries(n.terminals)) {
      if (!t.live) expect(real.terminals[end]!.live, `${at}: ${id}#${end} is called dead`).toBe(false);
      if (t.live && !t.unknown) expect(real.terminals[end]!.live, `${at}: ${id}#${end} is called live`).toBe(true);
    }
    if (word(page, id) !== 'unknown' && kw(page, id) !== null) expect(Math.abs(n.kw - real.kw), `${at}: ${id} has ${real.kw} kW, not ${n.kw}`).toBeLessThan(0.2 + 0.002 * real.kw);
  }
};

describe('what the document does not say of a battery stays open', () => {
  const nodes = (real: boolean): Node[] => [
    N('U', 'utility', { rating: { v: 480 } }),
    N('M', 'breaker'),
    N('P', 'ups', { rating: { kw: 100, v: 480 }, ...(real && { params: { runtimeMin: 30 } }) } as Partial<Node>),
    N('Q', 'load', { rating: { kw: 60 } }),
  ];
  const edges: [string, string, string?][] = [
    ['U', 'M'],
    ['M', 'P', 'input'],
    ['P', 'Q'],
  ];
  /** the site runs for another 40 minutes on a battery that the page took for empty after 9 */
  const spent = () => {
    const [site, page] = pair(nodes, edges);
    both([site, page], { cmd: 'switch.set', id: 'M', to: 'open' });
    for (const p of [site, page]) p.step(800);
    expect(word(page, 'Q')).toBe('unknown');
    expect(word(site, 'Q')).toBe('live');
    return [site, page] as const;
  };
  it('when a feed ends', () => {
    const [site, page] = spent();
    page.loseTrack('A feed begins');
    page.follow({}, { reported: { U: 'energized' } });
    for (const p of [site, page]) p.step(100);
    page.follow({});
    for (let t = 0; t < 600; t += 20) {
      agree(site, page, `${t} s`);
      for (const p of [site, page]) p.step(20);
    }
    expect(word(page, 'Q')).toBe('unknown');
  });
  it('over a message that tells nothing, a restore and a reset, without a feed', () => {
    const [site, page] = spent();
    page.follow({});
    agree(site, page, 'nothing told');
    const saved = page.snapshot();
    page.restore(saved);
    agree(site, page, 'restored');
    expect(page.snapshot().doubt).toEqual(saved.doubt);
    const other = new Plant(page.model);
    other.restore(saved);
    agree(site, other, 'restored in another page');
    other.reset();
    expect(word(other, 'Q')).toBe('live');
    expect(other.state.doubt).toBeUndefined();
  });
  it('for the power that it takes while it is filled, and for its charge', () => {
    const [site, page] = pair(nodes, edges);
    both([site, page], { cmd: 'switch.set', id: 'M', to: 'open' });
    for (const p of [site, page]) p.step(120);
    both([site, page], { cmd: 'switch.set', id: 'M', to: 'closed' });
    for (const p of [site, page]) p.step(60);
    expect(word(page, 'Q')).toBe('live');
    expect(kw(page, 'Q')).toBe(60);
    expect(kw(page, 'M')).toBeNull();
    expect(page.chargeKnown('P')).toBe(false);
    expect(page.chargeKnown('P', true)).toBe(true);
    page.step(2 * 3600);
    expect(kw(page, 'M')).not.toBeNull();
    expect(page.chargeKnown('P')).toBe(true);
  });
  it('for the generator that fills it: its tank may last longer than with the battery that the model assumes', () => {
    const [site, page] = pair(
      (real) => [
        N('U', 'utility', { rating: { v: 480 } }),
        N('M', 'breaker'),
        N('G', 'generator', { rating: { kw: 200, v: 480 } }),
        N('A', 'ats'),
        N('I', 'breaker'),
        N('P', 'ups', { ...(real && { rating: { kw: 100, v: 480 } }), params: { runtimeMin: 5 } } as Partial<Node>),
        N('Q', 'load', { rating: { kw: 60 } }),
        N('L', 'load', { rating: { kw: 20 } }),
      ],
      [
        ['U', 'M'],
        ['M', 'A', 'normal'],
        ['G', 'A', 'emergency'],
        ['A', 'I'],
        ['I', 'P', 'input'],
        ['P', 'Q'],
        ['A', 'L'],
      ],
    );
    both([site, page], { cmd: 'switch.set', id: 'M', to: 'open' });
    // the last hours of the tank
    for (const p of [site, page]) p.state.generators.G!.fuelPct = 12;
    let apart = 0;
    for (let t = 0; t < 7 * 3600; t += 60) {
      const s = t % 7200;
      if (s === 600) both([site, page], { cmd: 'switch.set', id: 'I', to: 'open' });
      if (s === 2100) both([site, page], { cmd: 'switch.set', id: 'I', to: 'closed' });
      for (const p of [site, page]) p.step(60);
      if (word(page, 'L') === 'dead') expect(word(site, 'L'), `${t} s`).toBe('dead');
      if (word(page, 'L') === 'unknown') apart++;
    }
    expect(apart).toBeGreaterThan(0);
  });
  it('when it gives only kVA, which may be more kW or fewer', () => {
    const of = (rating: Node['rating']) =>
      new Plant(model(doc([N('U', 'utility'), N('M', 'breaker'), N('P', 'ups', { rating, params: { runtimeMin: 10 } }), N('Q', 'load', { rating: { kw: 20 } })], edges)));
    for (const [rating, says] of [
      [{ kva: 100 }, 'unknown'],
      [{ kva: 100, pf: 0.9 }, 'dead'],
      [{ kw: 100 }, 'dead'],
    ] as const) {
      const p = of(rating);
      expect(p.batteryAssumed('P'), JSON.stringify(rating)).toBe(says === 'unknown');
      expect(p.model.issues.filter((i) => i.code === 'no-battery-time').map((i) => i.text)).toEqual(
        says === 'unknown' ? ['No power in kW is given for P, so a typical battery is assumed.'] : [],
      );
      p.apply({ cmd: 'switch.set', id: 'M', to: 'open' });
      p.step(3 * 3600);
      expect(word(p, 'Q'), JSON.stringify(rating)).toBe(says);
    }
  });
});

describe('the power before a UPS whose supply is in doubt further up', () => {
  const T = (kw: number, runtimeMin = 5) => ({ rating: { kw, v: 480 }, params: { runtimeMin } });
  const Q = N('Q', 'load', { rating: { kw: 40 } });
  const U = N('U', 'utility', { rating: { v: 480 } });
  /** the site has a past, and the page hears of it only through its feed */
  const follow = (nodes: Node[], edges: [string, string, string?][], first: string, then?: (all: Plant[]) => void) => {
    const site = new Plant(model(doc(nodes, edges)));
    // the last UPS gave its battery for four minutes, and fills it only where the one before it has more than a battery
    site.apply({ cmd: 'switch.set', id: first, to: 'open' });
    site.step(3600);
    site.apply({ cmd: 'switch.set', id: 'I1', to: 'open' });
    site.step(240);
    site.apply({ cmd: 'switch.set', id: 'I1', to: 'closed' });
    site.step(5);
    const page = new Plant(site.model);
    page.loseTrack('A feed begins');
    page.follow(positions(site));
    for (let t = 0; t < 1800; t += 5) {
      if (t === 100) then?.([site, page]);
      agree(site, page, `${t} s`);
      for (const p of [site, page]) p.step(5);
    }
    // with every input back it does come to an end, so that this is not passed by saying nothing
    site.apply({ cmd: 'switch.set', id: first, to: 'closed' });
    page.follow(positions(site));
    for (const p of [site, page]) p.step(3 * 3600);
    agree(site, page, 'at the end');
    expect(kw(page, 'U')).not.toBeNull();
  };
  it('is not known with two of them before it', () => {
    follow(
      [U, N('B', 'bus'), N('I3', 'breaker'), N('P3', 'ups', T(300)), N('P2', 'ups', T(300)), N('I1', 'breaker'), N('P1', 'ups', T(100)), Q],
      [
        ['U', 'B'],
        ['B', 'I3'],
        ['I3', 'P3', 'input'],
        ['B', 'P3', 'bypass'],
        ['P3', 'P2', 'input'],
        ['P2', 'I1'],
        ['I1', 'P1', 'input'],
        ['P1', 'Q'],
      ],
      'I3',
    );
  });
  it('is not known when the last one is set to bypass', () => {
    follow(
      [U, N('B', 'bus'), N('I2', 'breaker'), N('P2', 'ups', T(300)), N('O2', 'bus'), N('I1', 'breaker'), N('Y1', 'breaker'), N('P1', 'ups', T(100)), Q],
      [
        ['U', 'B'],
        ['B', 'I2'],
        ['I2', 'P2', 'input'],
        ['B', 'P2', 'bypass'],
        ['P2', 'O2'],
        ['O2', 'I1'],
        ['I1', 'P1', 'input'],
        ['B', 'Y1'],
        ['Y1', 'P1', 'bypass'],
        ['P1', 'Q'],
      ],
      'I2',
      (all) => both(all, { cmd: 'ups.set', id: 'P1', to: 'bypass' }),
    );
  });
});

describe('a line at a device that is certainly open', () => {
  it('carries nothing, also when nobody knows whether the device has voltage', () => {
    const p = new Plant(
      model(
        doc(
          [
            N('U', 'utility', { rating: { v: 480 } }),
            N('B', 'bus'),
            N('T', 'breaker'),
            N('C', 'bus'),
            N('V', 'utility', { rating: { v: 480 } }),
            N('L', 'load', { rating: { kw: 100 } }),
            N('K', 'load', { rating: { kw: 60 } }),
          ],
          [
            ['U', 'B'],
            ['B', 'T'],
            ['T', 'C'],
            ['V', 'C'],
            ['B', 'L'],
            ['C', 'K'],
          ],
        ),
      ),
    );
    p.follow({ T: 'open' }, { unknown: ['T'] });
    for (const id of ['e1', 'e2']) expect(p.solution.edges[id], id).toMatchObject({ kw: 0, amps: 0, kwKnown: true });
  });
});

describe('an item that is certainly dead', () => {
  it('has no load, also when the other system calls something live behind a static switch in doubt', () => {
    const p = new Plant(
      model(
        doc(
          [
            N('U', 'utility', { rating: { v: 480 } }),
            N('M', 'breaker'),
            N('G', 'generator', { rating: { kw: 500, v: 480 } }),
            N('X', 'ats'),
            N('D', 'bus'),
            N('B', 'breaker'),
            N('O', 'bus'),
            N('Q', 'load', { rating: { kw: 150 } }),
            N('S', 'sts'),
            N('Z', 'bus'),
            N('L', 'load', { rating: { kw: 30 } }),
          ],
          [
            ['U', 'M'],
            ['M', 'X', 'normal'],
            ['G', 'X', 'emergency'],
            ['X', 'D'],
            ['D', 'B'],
            ['B', 'O'],
            ['O', 'Q'],
            ['O', 'S', 's1'],
            ['D', 'S', 's2'],
            ['S', 'Z'],
            ['Z', 'L'],
          ],
        ),
      ),
    );
    p.loseTrack('A feed begins');
    p.follow({ M: 'open', B: 'open' }, { reported: { U: 'energized', Z: 'energized' } });
    expect(word(p, 'L')).toBe('live');
    for (const id of ['O', 'Q']) {
      expect(word(p, id), id).toBe('dead');
      expect(kw(p, id), id).toBe(0);
    }
    const line = p.model.links.find((x) => x.edge.to === 'Q')!.edge.id;
    expect(p.solution.edges[line]).toMatchObject({ kw: 0, amps: 0, flow: 0, kwKnown: true });
  });
});

describe('a reading that is missing now', () => {
  const T = (kw: number, runtimeMin: number) => ({ rating: { kw, v: 480 }, params: { runtimeMin } });
  // K leads past P3 to the bus behind it. While P3 runs on its battery, P1 charges only where K is closed.
  const nodes = (between: boolean): Node[] => [
    N('U', 'utility', { rating: { v: 480 } }),
    N('V', 'utility', { rating: { v: 480 } }),
    N('I3', 'breaker'),
    N('P3', 'ups', T(300, 600)),
    N('O3', 'breaker'),
    N('K', 'breaker', { normal: 'open' }),
    N('B', 'bus'),
    ...(between ? [N('P2', 'ups', T(300, 5))] : []),
    N('I1', 'breaker'),
    N('P1', 'ups', T(100, 5)),
    N('Q', 'load', { rating: { kw: 40 } }),
  ];
  const edges = (between: boolean): [string, string, string?][] => [
    ['U', 'I3'],
    ['I3', 'P3', 'input'],
    ['P3', 'O3'],
    ['O3', 'B'],
    ['V', 'K'],
    ['K', 'B'],
    ...((between
      ? [
          ['B', 'P2', 'input'],
          ['P2', 'I1'],
        ]
      : [['B', 'I1']]) as [string, string, string?][]),
    ['I1', 'P1', 'input'],
    ['P1', 'Q'],
  ];
  for (const between of [true, false])
    for (const last of ['closed', 'open'] as const)
      it(`leaves open whether a UPS fills its battery: ${between ? 'one more UPS between' : 'right behind the bus'}, last known ${last}`, () => {
        const site = new Plant(model(doc(nodes(between), edges(between))));
        const page = new Plant(site.model);
        let hidden = false;
        const tell = () => {
          const { K, ...rest } = positions(site);
          page.follow(hidden ? rest : { K: K!, ...rest }, { reported: { U: 'energized', V: 'energized' }, unknown: hidden ? ['K'] : [] });
        };
        const run = (seconds: number) => {
          for (let t = 0; t < seconds; t += 5) {
            tell();
            agree(site, page, `${site.state.t} s`);
            for (const p of [site, page]) p.step(5);
          }
        };
        const set = (id: string, to: SwitchPos) => site.apply({ cmd: 'switch.set', id, to: to as 'open' | 'closed' });
        tell();
        for (const p of [site, page]) p.step(5 * 3600);
        if (last === 'closed') set('K', 'closed');
        run(60);
        set('I3', 'open');
        run(60);
        set('I1', 'open');
        run(300);
        // it moves on site in the moment in which its reading is lost
        hidden = true;
        set('K', last === 'closed' ? 'open' : 'closed');
        run(5);
        set('I1', 'closed');
        run(1800);
        set('I1', 'open');
        run(900);
      });
});

describe('one battery behind two UPS', () => {
  const nodes = (real: boolean, turned: boolean): Node[] => {
    const full = { rating: { kw: 100, v: 480 }, params: { runtimeMin: 30 } };
    const a = [N('IA', 'breaker'), N('PA', 'ups', full), N('QA', 'load', { rating: { kw: 50 } })];
    const b = [N('IB', 'breaker'), N('PB', 'ups', real ? full : { rating: full.rating }), N('QB', 'load', { rating: { kw: 50 } })];
    return [N('U', 'utility', { rating: { v: 480 } }), ...(turned ? [...b, ...a] : [...a, ...b]), N('V', 'battery')];
  };
  const edges: [string, string, string?][] = [
    ['U', 'IA'],
    ['U', 'IB'],
    ['IA', 'PA', 'input'],
    ['IB', 'PB', 'input'],
    ['PA', 'QA'],
    ['PB', 'QB'],
    ['V', 'PA', 'dc'],
    ['V', 'PB', 'dc'],
  ];
  for (const turned of [false, true])
    it(`is not certainly empty while the document describes only one of them, ${turned ? 'the second' : 'the first'} in it`, () => {
      const [site, page] = pair((real) => nodes(real, turned), edges);
      for (const id of ['PA', 'PB', 'V']) expect(page.batteryAssumed(id), id).toBe(true);
      expect(site.batteryAssumed('V')).toBe(false);
      for (const id of ['IA', 'IB']) both([site, page], { cmd: 'switch.set', id, to: 'open' });
      for (let t = 0; t < 5400; t += 10) {
        agree(site, page, `${t} s`);
        for (const p of [site, page]) p.step(10);
      }
      for (const id of ['QA', 'QB']) {
        expect(word(site, id)).toBe('dead');
        expect(word(page, id)).toBe('unknown');
      }
    });
});
