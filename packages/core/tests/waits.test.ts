import { describe, expect, it } from 'vitest';
import { buildModel, Plant, SWITCHING, type OneLineInput, type SwitchPos } from '../src/index';
import { built, pick } from './built';
import { dice } from './dice';
import { doc, model, sample, SAMPLES } from './helpers';

/*
 * What `Plant.waits` promises, held against what the plant then does while the readings stay as they are: each device
 * of `settling` is out of doubt after the seconds that it names, and each of its `items` is certain.
 */

type Node = OneLineInput['nodes'][number];
const N = (id: string, type: Node['type'], x: Partial<Node> = {}) => ({ id, type, ...x }) as Node;

/** every position that the drawing has, as a feed would give it */
const positions = (p: Plant, but: readonly string[] = []) =>
  Object.fromEntries(
    [...p.model.nodes.values()].filter((n) => SWITCHING.has(n.node.type) && !but.includes(n.node.id)).map((n) => [n.node.id, p.state.switches[n.node.id]!]),
  ) as Record<string, SwitchPos>;
const grey = (p: Plant) => Object.entries(p.solution.nodes).flatMap(([id, n]) => (Object.values(n.terminals).some((t) => t.unknown) ? [id] : []));
const doubted = (p: Plant) => {
  const d = p.state.doubt;
  return d ? [d.ats, d.generators, d.ups, d.sts, d.breakers].flatMap((x) => Object.keys(x)).concat(d.shaken) : [];
};
const begin = (p: Plant, but: readonly string[] = [], reported: Record<string, 'energized' | 'dead'> = {}) => {
  p.loseTrack('A feed begins');
  p.follow(positions(p, but), { reported, fresh: Object.keys(reported) });
};

/** so many transfer switches one behind the other, each with a set and a load of its own */
const row = (n: number) => {
  const nodes = [N('U', 'utility'), N('M', 'breaker')];
  const edges: [string, string, string?][] = [['U', 'M']];
  let from = 'M';
  for (let i = 1; i <= n; i++) {
    nodes.push(N(`G${i}`, 'generator', { rating: { kw: 500 } }), N(`X${i}`, 'ats'), N(`D${i}`, 'bus'), N(`L${i}`, 'load', { rating: { kw: 20 } }));
    edges.push([from, `X${i}`, 'normal'], [`G${i}`, `X${i}`, 'emergency'], [`X${i}`, `D${i}`], [`D${i}`, `L${i}`]);
    from = `D${i}`;
  }
  return model(doc(nodes, edges));
};

describe('how long the doubt lasts', () => {
  it('is nothing without a doubt', () => {
    expect(new Plant(sample('data-hall-2n')).waits()).toBeNull();
  });
  it.each([
    [1, 87],
    [2, 110],
    [3, 133],
  ])('%i transfer switches in a row: %i s, and not a second less', (n, seconds) => {
    const p = new Plant(row(n));
    begin(p);
    expect(p.waits()).toMatchObject({ seconds, stuck: [], open: [] });
    p.step(seconds - 2);
    expect(grey(p)).not.toEqual([]);
    p.step(2);
    expect(grey(p)).toEqual([]);
    expect(p.waits()).toBeNull();
  });
  it.each(SAMPLES)('%s: everything is certain when it says so', (id) => {
    const p = new Plant(sample(id));
    begin(p);
    const w = p.waits()!;
    expect(w.open).toEqual([]);
    p.step(w.seconds!);
    expect(grey(p)).toEqual([]);
    expect(p.waits()?.seconds ?? null).toBeNull();
  });
  it('keeps its word on random plants, with sources that the feed calls dead, breakers without a reading and switches in manual', () => {
    let asked = 0;
    let promised = 0;
    for (let seed = 0; seed < 60; seed++) {
      const roll = dice(seed + 900);
      const p = new Plant(model(built(roll)));
      const ids = [...p.model.nodes.values()].map((n) => n.node);
      for (const n of ids) if (n.type === 'ats' && roll() < 0.15) p.apply({ cmd: 'ats.mode', id: n.id, to: 'manual' });
      const but = ids.filter((n) => SWITCHING.has(n.type) && roll() < 0.1).map((n) => n.id);
      const reported = Object.fromEntries(ids.filter((n) => n.type === 'utility').map((n) => [n.id, roll() < 0.2 ? ('dead' as const) : ('energized' as const)]));
      begin(p, but, reported);
      p.step(pick(roll, [0.1, 3, 20, 60]));
      const w = p.waits();
      if (!w) continue;
      asked++;
      promised += w.items.length;
      p.step(w.seconds ?? 0);
      const [left, still] = [new Set(doubted(p)), new Set(grey(p))];
      expect(
        w.settling.filter((id) => left.has(id)),
        `seed ${seed}: devices`,
      ).toEqual([]);
      expect(
        w.items.filter((id) => still.has(id)),
        `seed ${seed}: items`,
      ).toEqual([]);
      // and what it calls open for good does not settle by itself soon after
      p.step(120);
      const later = new Set(doubted(p));
      for (const { why, ids: stuck } of w.stuck)
        if (why === 'manual' || why === 'feed-dead') for (const id of stuck) expect(later.has(id) || p.state.doubt!.disputed.includes(id), `seed ${seed}: ${id} ${why}`).toBe(true);
    }
    expect(asked).toBeGreaterThan(40);
    expect(promised).toBeGreaterThan(200);
  });
});

describe('what no time ends', () => {
  const said = (p: Plant) => p.solution.findings.find((f) => f.code === 'state-unknown')!.text;
  const stuck = (p: Plant) => Object.fromEntries(p.waits()!.stuck.map((x) => [x.why, x.ids]));

  it('a transfer switch in manual, and the set that waits for it', () => {
    const p = new Plant(row(1));
    p.apply({ cmd: 'ats.mode', id: 'X1', to: 'manual' });
    begin(p);
    p.step(600);
    expect(p.waits()).toMatchObject({ seconds: null, settling: [], items: [], stuck: [{ why: 'manual', ids: ['X1'] }], behind: ['G1'] });
    expect(said(p)).toMatch(/X1 is in manual/);
    expect(said(p)).not.toMatch(/for a while/);
  });
  it('a supply that the feed calls dead while its breakers say otherwise: it is named, and what waits for it is not blamed', () => {
    const p = new Plant(sample('data-hall-2n'));
    begin(p, [], { 'UTIL-A': 'dead', 'UTIL-B': 'energized' });
    p.step(600);
    expect(stuck(p)['feed-dead']).toEqual(['UTIL-A']);
    expect(p.waits()).toMatchObject({ seconds: null, items: [] });
    expect(p.waits()!.behind).toContain('ATS1-A');
    // somebody switches it off in the model: the two agree, and everything settles
    p.apply({ cmd: 'utility.set', id: 'UTIL-A', on: false });
    p.follow(positions(p), { reported: { 'UTIL-A': 'dead', 'UTIL-B': 'energized' }, fresh: [] });
    p.step(200);
    expect(grey(p)).toEqual([]);
    expect(p.waits()?.stuck ?? []).toEqual([]);
  });
  it('the breaker of a set that is drawn closed and has no reading', () => {
    const p = new Plant(
      model(
        doc(
          [
            N('U', 'utility'),
            N('G', 'generator', { rating: { kw: 500 } }),
            N('GB', 'breaker', { role: 'generator', normal: 'closed', in: 'S' }),
            N('A', 'ats'),
            N('L', 'load', { rating: { kw: 50 } }),
          ],
          [
            ['U', 'A', 'normal'],
            ['G', 'GB'],
            ['GB', 'A', 'emergency'],
            ['A', 'L'],
          ],
          { assemblies: [{ id: 'S', kind: 'lv-switchgear' }] },
        ),
      ),
    );
    p.loseTrack('A feed begins');
    p.follow({}, { reported: { U: 'energized' }, fresh: ['U'] });
    p.step(600);
    expect(stuck(p)).toEqual({ breaker: ['GB'] });
  });
  it('a static switch between two good sources, and a scheme that the feed tells in part', () => {
    const hall = new Plant(sample('server-room'));
    begin(hall);
    hall.step(200);
    expect(stuck(hall)).toEqual({ static: ['STS-1'] });
    const p = new Plant(sample('industrial-mv'));
    begin(p, ['52-T']);
    p.follow({ ...positions(p, ['52-T']) }, { unknown: ['52-T'] });
    p.step(30);
    p.follow(positions(p, ['52-T']));
    p.step(600);
    expect(p.waits()!.seconds).toBeNull();
    expect(p.waits()!.stuck.flatMap((x) => x.ids)).toContain('52-T');
  });
  it('a load without a power, with no feed at all', () => {
    const m = model(
      doc(
        [N('U', 'utility'), N('M', 'breaker'), N('P', 'ups', { rating: { kw: 100 }, params: { runtimeMin: 5 } }), N('Q', 'load')],
        [
          ['U', 'M'],
          ['M', 'P', 'input'],
          ['P', 'Q'],
        ],
      ),
    );
    const p = new Plant(buildModel(m.doc));
    p.apply({ cmd: 'switch.set', id: 'M', to: 'open' });
    p.step(60);
    expect(p.waits()).toMatchObject({ seconds: null, unrated: ['P'] });
    expect(said(p)).toMatch(/gives no power for a load behind P/);
  });
});
