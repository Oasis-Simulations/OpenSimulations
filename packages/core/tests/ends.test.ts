import { describe, expect, it } from 'vitest';
import { Plant, type Command, type FeedFacts, type NodeType, type OneLineInput, type SwitchPos } from '../src/index';
import { doc, model, sample } from './helpers';

/** How a doubt ends: by time, by a command or by a reading, and what a word of the feed does to it. */
type Node = OneLineInput['nodes'][number];
const N = (id: string, type: NodeType, x: Partial<Node> = {}): Node => ({ id, type, ...x }) as Node;
const plant = (nodes: Node[], edges: [string, string, string?][], rest: Partial<OneLineInput> = {}) => new Plant(model(doc(nodes, edges, rest)));
const word = (p: Plant, id: string, end?: string) => {
  const ends = p.solution.nodes[id]!.terminals;
  const t = end ? ends[end]! : Object.values(ends)[0]!;
  return t.unknown ? 'unknown' : t.live ? 'live' : 'dead';
};
const open = (id: string): Command => ({ cmd: 'switch.set', id, to: 'open' });

const transfer = () =>
  plant(
    [N('U', 'utility'), N('M', 'breaker'), N('B', 'bus'), N('G', 'generator', { rating: { kw: 500 } }), N('A', 'ats'), N('D', 'bus'), N('L', 'load', { rating: { kw: 50 } })],
    [
      ['U', 'M'],
      ['M', 'B'],
      ['B', 'A', 'normal'],
      ['G', 'A', 'emergency'],
      ['A', 'D'],
      ['D', 'L'],
    ],
  );
const CLOSED: Record<string, SwitchPos> = { M: 'closed' };
const OPEN: Record<string, SwitchPos> = { M: 'open' };

describe('the word "energized"', () => {
  it.each(['D', 'L', 'A'])('does not keep a transfer switch in doubt when it is true and stands behind it, at %s', (id) => {
    const p = transfer();
    const reported = { U: 'energized', [id]: 'energized' } as const;
    p.follow(CLOSED, { reported });
    p.step(1);
    p.follow(CLOSED, { stale: ['M'], reported });
    p.step(10);
    p.follow(OPEN, { reported });
    p.step(90);
    expect(p.positionKnown('A')).toBe(true);
    expect(p.positionKnown('G')).toBe(true);
    expect(word(p, 'B')).toBe('dead');
    expect(word(p, 'D')).toBe('live');
  });
  it('still makes both sides of a transfer switch uncertain where nothing explains it', () => {
    const p = plant(
      [N('U', 'utility'), N('M', 'breaker'), N('U2', 'utility'), N('M2', 'breaker'), N('A', 'ats'), N('D', 'bus')],
      [
        ['U', 'M'],
        ['M', 'A', 'normal'],
        ['U2', 'M2'],
        ['M2', 'A', 'emergency'],
        ['A', 'D'],
      ],
    );
    // both ways are open for certain, so what feeds D is not in the drawing, and it may come out at either input
    p.follow({ M: 'open', M2: 'open' }, { reported: { D: 'energized' } });
    for (let k = 0; k < 3; k++) {
      expect(word(p, 'D')).toBe('live');
      expect(word(p, 'A', 'normal')).toBe('unknown');
      expect(word(p, 'A', 'emergency')).toBe('unknown');
      expect(word(p, 'M', 'load')).toBe('unknown');
      p.step(60);
    }
  });
  it('is no news in a message that does not name the item', () => {
    const p = plant(
      [
        N('U', 'utility'),
        N('M', 'breaker', { role: 'main' }),
        N('B', 'bus'),
        N('F', 'breaker'),
        N('L', 'load', { rating: { kw: 50 } }),
        N('F2', 'breaker', { normal: 'open' }),
        N('L2', 'load', { rating: { kw: 5 } }),
      ],
      [
        ['U', 'M'],
        ['M', 'B'],
        ['B', 'F'],
        ['F', 'L'],
        ['B', 'F2'],
        ['F2', 'L2'],
      ],
    );
    for (const id of ['B', 'F2']) {
      const say = (M: SwitchPos, state: 'energized' | 'dead', fresh: string[]): FeedFacts => {
        const more: FeedFacts = { reported: { [id]: state }, fresh };
        p.follow({ M, F: 'closed', F2: 'open' }, more);
        return more;
      };
      say('closed', 'energized', [id]);
      p.step(5);
      say('open', 'energized', []);
      // the word is older than the opening of M: nobody knows, and nothing is shaken
      expect(word(p, 'B')).toBe('unknown');
      expect(p.wordHolds(id)).toBe(false);
      expect(p.state.doubt?.shaken ?? []).toEqual([]);
      p.step(1);
      say('open', 'dead', [id]);
      expect(word(p, 'B')).toBe('dead');
      p.step(5);
      say('closed', 'dead', []);
      say('closed', 'energized', [id]);
      p.step(1);
      for (const x of ['U', 'M', 'B', 'F', 'L']) expect(word(p, x), x).toBe('live');
      expect(p.state.doubt?.shaken ?? []).toEqual([]);
    }
  });
  it('is contradicted by the model also when the model has given up what it took for granted', () => {
    const p = transfer();
    p.apply({ cmd: 'gen.start', id: 'G' });
    p.step(30);
    p.apply({ cmd: 'gen.stop', id: 'G' });
    p.step(60);
    p.follow({}, { reported: { G: 'energized' } });
    const against = () => p.solution.findings.filter((f) => f.code === 'feed-conflict').map((f) => f.ids);
    expect(against()).toEqual([['G']]);
    p.step(100);
    expect(against()).toEqual([['G']]);
    p.follow({}, { reported: { G: 'dead' } });
    expect(against()).toEqual([]);
  });
});

describe('the direct current of a UPS', () => {
  it('is there while the rectifier has a live input, also when that comes back through its own bypass', () => {
    const p = plant(
      [
        N('U', 'utility'),
        N('U2', 'utility'),
        N('M2', 'breaker'),
        N('S', 'bus'),
        N('IB', 'breaker'),
        N('P', 'ups', { rating: { kw: 100 } }),
        N('V', 'battery'),
        N('VB', 'breaker', { role: 'battery' }),
        N('O', 'bus'),
        N('MB', 'breaker', { role: 'bypass', normal: 'open' }),
        N('L', 'load', { rating: { kw: 20 } }),
      ],
      [
        ['U', 'P', 'bypass'],
        ['U2', 'M2'],
        ['M2', 'S'],
        ['S', 'IB'],
        ['IB', 'P', 'input'],
        ['V', 'VB'],
        ['VB', 'P', 'dc'],
        ['P', 'O'],
        ['S', 'MB'],
        ['MB', 'O'],
        ['O', 'L'],
      ],
    );
    for (const c of [{ cmd: 'ups.set', id: 'P', to: 'bypass' }, { cmd: 'switch.set', id: 'MB', to: 'closed' }, open('M2'), open('VB')] as Command[])
      expect(p.apply(c).ok).toBe(true);
    p.step(5);
    expect(word(p, 'P', 'input')).toBe('live');
    expect(word(p, 'P', 'dc')).toBe('live');
    expect(word(p, 'VB', 'load')).toBe('live');
    p.apply({ cmd: 'ups.set', id: 'P', to: 'off' });
    expect(word(p, 'P', 'input')).toBe('dead');
    expect(word(p, 'VB', 'load')).toBe('dead');
  });
});

const battery = (minutes = 5, kw = 90) =>
  plant(
    [N('U', 'utility'), N('M', 'breaker'), N('P', 'ups', { rating: { kw: 100 }, params: { runtimeMin: minutes } }), N('Q', 'load', { rating: { kw } })],
    [
      ['U', 'M'],
      ['M', 'P', 'input'],
      ['P', 'Q'],
    ],
  );

describe('a battery that nobody knows the charge of', () => {
  it('is certainly empty after the time that a full one lasts at the load that it has', () => {
    const p = battery();
    const site = battery();
    p.follow(CLOSED);
    p.follow(CLOSED, { stale: ['M'] });
    p.step(60);
    site.step(60);
    p.follow(OPEN);
    site.apply(open('M'));
    let gone = 0;
    let certain = 0;
    for (let t = 1; t <= 1200 && !certain; t++) {
      p.step(1);
      site.step(1);
      if (!gone && word(site, 'Q') === 'dead') gone = t;
      if (word(p, 'Q') === 'dead') certain = t;
    }
    // 5 minutes at full load are 5.6 at 90 %
    expect(gone).toBeGreaterThan(330);
    expect(certain).toBeGreaterThanOrEqual(gone);
    expect(certain).toBeLessThan(gone + 5);
  });
  it('gives no minutes while a breaker on the way to it, or the battery itself, is unknown', () => {
    const p = new Plant(sample('data-hall-2n'));
    expect(p.batteryMinutes('UPS-A')).toBeGreaterThan(1);
    expect(p.batteryMinutes('BAT-A')).toBeGreaterThan(1);
    p.follow({ 'BCB-A': 'closed' }, { stale: ['BCB-A'] });
    expect(p.batteryMinutes('UPS-A')).toBeNull();
    expect(p.batteryMinutes('BAT-A')).toBeNull();
    expect(p.batteryMinutes('UPS-B')).toBeGreaterThan(1);
    p.follow({ 'BCB-A': 'closed' }, { unknown: ['BAT-A'] });
    expect(p.batteryMinutes('UPS-A')).toBeNull();
    p.follow({ 'BCB-A': 'open' });
    expect(p.batteryMinutes('UPS-A')).toBeNull();
    // nothing is joined, and nobody has to guess
    expect(p.chargeKnown('UPS-A')).toBe(true);
  });
});

describe('a transfer switch that was set to manual while it was in doubt', () => {
  const inDoubt = () => {
    const p = transfer();
    p.follow(CLOSED);
    p.follow(CLOSED, { stale: ['M'] });
    p.step(3);
    expect(p.apply({ cmd: 'ats.mode', id: 'A', to: 'manual' }).ok).toBe(true);
    p.follow(CLOSED);
    return p;
  };
  it('takes a manual transfer, and stands there for certain', () => {
    const p = inDoubt();
    // no time tells where a switch stands that nobody moves
    p.step(3600);
    expect(p.positionKnown('A')).toBe(false);
    expect(word(p, 'L')).toBe('unknown');
    expect(p.apply({ cmd: 'ats.transfer', id: 'A', to: 'normal' }).ok).toBe(true);
    p.step(2);
    expect(p.positionKnown('A')).toBe(true);
    expect(word(p, 'L')).toBe('live');
    p.step(90);
    expect(p.positionKnown('G')).toBe(true);
    expect(p.state.doubt?.ats ?? {}).toEqual({});
  });
  it('settles by itself again once it is in automatic', () => {
    const p = inDoubt();
    p.step(60);
    p.apply({ cmd: 'ats.mode', id: 'A', to: 'auto' });
    p.step(60);
    expect(p.positionKnown('A')).toBe(true);
    expect(word(p, 'L')).toBe('live');
  });
  it('refuses a transfer to a source of which nobody knows whether it is there', () => {
    const p = inDoubt();
    expect(p.apply({ cmd: 'ats.transfer', id: 'A', to: 'emergency' })).toMatchObject({ ok: false, reason: expect.stringMatching(/Nobody knows/) });
  });
});

describe('the breaker of a resting set', () => {
  const set = () =>
    plant(
      [
        N('U', 'utility'),
        N('M', 'breaker'),
        N('B', 'bus'),
        N('G', 'generator', { rating: { kw: 500 } }),
        N('GB', 'breaker', { normal: 'open', in: 'GEAR' }),
        N('GX', 'bus'),
        N('A', 'ats'),
        N('L', 'load', { rating: { kw: 50 } }),
      ],
      [
        ['U', 'M'],
        ['M', 'B'],
        ['B', 'A', 'normal'],
        ['G', 'GB'],
        ['GB', 'GX'],
        ['GX', 'A', 'emergency'],
        ['A', 'L'],
      ],
      { assemblies: [{ id: 'GEAR', kind: 'lv-switchgear', name: 'Gear' }] },
    );
  it('stays open after the command to open, whether it stood open or not', () => {
    const p = set();
    p.apply(open('M'));
    p.step(30);
    expect(p.state.switches.GB).toBe('closed');
    p.apply({ cmd: 'switch.set', id: 'M', to: 'closed' });
    p.step(400);
    expect(p.state.switches.GB).toBe('open');
    expect(p.apply(open('GB'))).toEqual({ ok: true });
    expect(p.apply(open('GB'))).toMatchObject({ ok: false, reason: expect.stringContaining('already open') });
    p.apply(open('M'));
    p.step(60);
    expect(p.state.switches.GB).toBe('open');
    expect(word(p, 'GX')).toBe('dead');
  });
});

describe('a current without a voltage', () => {
  const at = (rating: Node['rating']) =>
    plant(
      [N('U', 'utility', { rating }), N('M', 'breaker', { rating: { a: 400 } }), N('L', 'load', { rating: { kw: 50 } })],
      [
        ['U', 'M'],
        ['M', 'L'],
      ],
    ).solution.nodes.M!;
  it('is not known, and neither is its share of a rating in amperes', () => {
    expect(at(undefined)).toMatchObject({ kw: 50, ampsKnown: false, pct: null });
    const known = at({ v: 480 });
    expect(known).toMatchObject({ kw: 50, ampsKnown: true });
    expect(known.pct).toBeCloseTo((known.amps / 400) * 100, 0);
  });
});

describe('a load without a power in the document', () => {
  const p = plant(
    [N('U', 'utility', { rating: { v: 480 } }), N('B', 'bus'), N('M1', 'breaker'), N('M2', 'breaker'), N('L1', 'load', { rating: { kw: 50 } }), N('L2', 'load')],
    [
      ['U', 'B'],
      ['B', 'M1'],
      ['B', 'M2'],
      ['M1', 'L1'],
      ['M2', 'L2'],
    ],
  );
  const rated = () => Object.values(p.solution.nodes).flatMap((n) => (n.rated ? [n.id] : []));
  const known = () => Object.values(p.solution.edges).flatMap((e) => (e.kwKnown ? [e.id] : []));
  it('leaves the power of everything before it unknown, because the sum is too small', () => {
    expect(rated()).toEqual(['M1', 'L1']);
    // the lines to L1 and its breaker
    expect(known()).toEqual(['e1', 'e3']);
  });
  it('and not once it is switched off', () => {
    p.apply(open('M2'));
    expect(rated()).toEqual(['U', 'B', 'M1', 'M2', 'L1', 'L2']);
    expect(p.solution.nodes.U).toMatchObject({ kw: 50, loadKnown: true, rated: true });
    expect(Object.values(p.solution.edges).every((e) => e.kwKnown)).toBe(true);
  });
});
