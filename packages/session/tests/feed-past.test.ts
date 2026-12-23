import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildModel, Plant, SWITCHING, type Command, type ExternalPatches, type OneLine, type OneLineInput } from '@openline3d/core';
import { doc, model, sample, SAMPLES } from '../../core/tests/helpers';
import { applyAge, CATCH_UP_S, createSession, startClock, takeReadings, type Reading, type Session } from '../src/index';

/** What a site did that the feed did not tell: before it began, while its line was silent, while this page slept. */
type Nodes = OneLineInput['nodes'];
const N = (id: string, type: Nodes[number]['type'], x: Partial<Nodes[number]> = {}) => ({ id, type, ...x }) as Nodes[number];
/** a transfer switch with its set, and a UPS on a utility of its own with a battery for one minute */
const small = (): OneLine =>
  model(
    doc(
      [
        N('U', 'utility', { rating: { v: 480 } }),
        N('M', 'breaker', { role: 'main' }),
        N('B', 'bus'),
        N('G', 'generator', { rating: { kw: 500, v: 480 } }),
        N('A', 'ats'),
        N('D', 'bus'),
        N('L', 'load', { rating: { kw: 50 } }),
        N('U2', 'utility', { rating: { v: 480 } }),
        N('M2', 'breaker'),
        N('P', 'ups', { rating: { kw: 100 }, params: { runtimeMin: 1 } }),
        N('Q', 'load', { rating: { kw: 90 } }),
      ],
      [
        ['U', 'M'],
        ['M', 'B'],
        ['B', 'A', 'normal'],
        ['G', 'A', 'emergency'],
        ['A', 'D'],
        ['D', 'L'],
        ['U2', 'M2'],
        ['M2', 'P', 'input'],
        ['P', 'Q'],
      ],
    ),
  ).doc;
const setup = () => {
  const d = small();
  return { site: new Plant(buildModel(d)), s: createSession(d) };
};
const told = (site: Plant): ExternalPatches => ({
  U: { state: site.state.utilities.U ? 'energized' : 'dead' },
  U2: { state: site.state.utilities.U2 ? 'energized' : 'dead' },
  M: { position: site.state.switches.M! },
  M2: { position: site.state.switches.M2! },
});
/** What the page says that is not so on site. */
const wrong = (s: Session, site: Plant): string[] =>
  Object.entries(site.solution.nodes).flatMap(([id, n]) =>
    Object.entries(n.terminals).flatMap(([end, t]) => {
      const x = s.getState().solution.nodes[id]!.terminals[end]!;
      return !x.unknown && x.live !== t.live ? [`${id}#${end} is ${t.live ? 'live' : 'dead'}`] : [];
    }),
  );
/** Both run, with every change told at once. Gives everything that was wrong on the way. */
const together = (s: Session, site: Plant, seconds: number): string[] => {
  const seen = new Set<string>();
  for (let i = 0; i < seconds * 10; i++) {
    if (i % 10 === 0) s.getState().feed(told(site));
    for (const x of wrong(s, site)) seen.add(x);
    site.step();
    s.getState().advance(0.1);
  }
  return [...seen];
};
const grey = (s: Session) =>
  Object.values(s.getState().solution.nodes)
    .flatMap((n) => Object.values(n.terminals))
    .filter((t) => t.unknown).length;
const open = (id: string): Command => ({ cmd: 'switch.set', id, to: 'open' });
const at = (ms: number) => new Date(ms).toISOString();

describe('a site with a past', () => {
  it('knows nothing of a transfer switch and its set when the feed begins', () => {
    const { site, s } = setup();
    site.apply(open('M'));
    site.step(300);
    s.getState().feed(told(site));
    expect(wrong(s, site)).toEqual([]);
    expect(s.getState().views.D!.tone).toBe('unknown');
    expect(s.getState().plant.positionKnown('A')).toBe(false);
    expect(together(s, site, 60)).toEqual([]);
    expect(s.getState().views.D!.tone).toBe('live');
    expect(s.getState().plant.positionKnown('A')).toBe(true);
  });
  it('knows nothing of a battery when the feed begins', () => {
    const { site, s } = setup();
    site.apply(open('M2'));
    site.step(50);
    // the battery of the model is full, and lasts a minute. The one on site is gone in ten seconds.
    expect(together(s, site, 80)).toEqual([]);
    expect(s.getState().views.Q!.tone).toBe('dead');
  });
  it('knows nothing again when the feed ended and begins anew', () => {
    const { site, s } = setup();
    s.getState().feed(told(site));
    s.getState().advance(120);
    expect(grey(s)).toBe(0);
    s.getState().feed({});
    expect(s.getState().plant.positionKnown('A')).toBe(true);
    s.getState().advance(200);
    site.step(120);
    site.apply({ cmd: 'utility.set', id: 'U', on: false });
    site.step(199);
    site.apply({ cmd: 'utility.set', id: 'U', on: true });
    site.step(1);
    expect(together(s, site, 60)).toEqual([]);
  });
  it('knows nothing again after a reset and after a restored state while the feed runs', () => {
    for (const how of ['reset', 'restore'] as const) {
      const { site, s } = setup();
      const old = s.getState().plant.snapshot();
      s.getState().feed(told(site));
      site.apply(open('M'));
      expect(together(s, site, 120)).toEqual([]);
      expect(grey(s)).toBe(0);
      if (how === 'reset') s.getState().reset();
      else s.getState().restore(old);
      expect(wrong(s, site)).toEqual([]);
      expect(s.getState().plant.positionKnown('A')).toBe(false);
      expect(together(s, site, 60)).toEqual([]);
      expect(s.getState().views.D!.tone).toBe('live');
    }
  });
  it('does not settle a static switch by what the model had before the first message', () => {
    const p = doc(
      [N('U1', 'utility'), N('M1', 'breaker'), N('U2', 'utility'), N('M2', 'breaker'), N('Z', 'sts'), N('L', 'load', { rating: { kw: 5 } })],
      [
        ['U1', 'M1'],
        ['M1', 'Z', 's1'],
        ['U2', 'M2'],
        ['M2', 'Z', 's2'],
        ['Z', 'L'],
      ],
    );
    const s = createSession(model(p).doc);
    s.getState().apply(open('M2'));
    s.getState().feed({ M1: { position: 'closed' }, M2: { position: 'closed' } });
    s.getState().advance(10);
    expect(s.getState().plant.positionKnown('Z')).toBe(false);
    expect(s.getState().views.L!.tone).toBe('live');
    // it shows once only one of them is there
    s.getState().feed({ M1: { position: 'open' }, M2: { position: 'closed' } });
    expect(s.getState().plant.positionKnown('Z')).toBe(true);
    expect(s.getState().plant.state.sts.Z).toBe('s2');
  });
  it('does not know the own breaker of a set at rest that is drawn closed, until the set has run', () => {
    const s = createSession(sample('data-hall-2n').doc);
    s.getState().feed({ '52-M-A': { position: 'closed' } });
    s.getState().advance(120);
    expect(s.getState().plant.positionKnown('GEN-A')).toBe(true);
    expect(s.getState().plant.positionKnown('52-G-A')).toBe(false);
    s.getState().feed({ '52-M-A': { position: 'open' } });
    s.getState().advance(120);
    expect(s.getState().views['52-G-A']).toMatchObject({ position: 'closed', positionKnown: true, tone: 'live' });
  });
  it('leaves a breaker that no feed tells as it was drawn or last operated, and a person can end the wait', () => {
    const { s } = setup();
    s.getState().apply(open('M2'));
    s.getState().feed({ U: { state: 'energized' }, M: { position: 'closed' } });
    expect(s.getState().views.M2!).toMatchObject({ position: 'open', positionKnown: true });
    expect(grey(s)).toBeGreaterThan(0);
    s.getState().takeAsIs();
    expect(grey(s)).toBe(0);
  });
  it('is not in doubt over a feed of locks and labels', () => {
    const { s } = setup();
    s.getState().feed({ M: { lockCount: 2 }, M2: { label: 'ZONE 4' } });
    expect(grey(s)).toBe(0);
    expect(s.getState().paced).toBe(false);
  });
  it.each(SAMPLES)('is certain of all of %s in time, when every breaker is told and everything is normal', (id) => {
    const s = createSession(sample(id).doc);
    const all: ExternalPatches = {};
    for (const { node } of s.getState().model.nodes.values()) {
      if (SWITCHING.has(node.type)) all[node.id] = { position: node.normal ?? 'closed' };
      if (node.type === 'utility') all[node.id] = { state: 'energized' };
    }
    s.getState().feed(all);
    let last = 0;
    for (let k = 1; k <= 1500; k++) {
      s.getState().advance(0.1);
      if (grey(s)) last = k / 10;
    }
    expect(last).toBeLessThan({ 'data-hall-2n': 90, 'commercial-service': 90, 'server-room': 90, 'industrial-mv': 1 }[id]);
    expect(Object.values(s.getState().views).filter((v) => v.tone === 'unknown')).toEqual([]);
  });
  it('takes a main of which the feed says nothing for granted, once its scheme had the time to close it', () => {
    const s = createSession(sample('industrial-mv').doc);
    s.getState().feed({ '52-M1': { position: 'closed' }, '52-T': { position: 'open' } });
    expect(s.getState().views['MVS-BUS2']!.tone).toBe('unknown');
    s.getState().advance(60);
    expect(s.getState().views['MVS-BUS2']!.tone).toBe('live');
  });
  it('says only as a remark that nobody knows on which of two good sources a static switch stands', () => {
    const { doc: d } = sample('server-room');
    const s = createSession(d);
    s.getState().feed(Object.fromEntries(d.nodes.filter((n) => SWITCHING.has(n.type)).map((n) => [n.id, { position: n.normal ?? 'closed' }])));
    const said = () => s.getState().solution.findings.find((f) => f.code === 'state-unknown')!;
    expect(said().severity).toBe('warning');
    s.getState().advance(90);
    expect(said()).toMatchObject({ severity: 'info', ids: ['STS-1'] });
    expect(said().text).toContain('when it moves next, or when a reading comes');
    expect(s.getState().views['STS-1']!.loadState).toBe('live');
  });
});

describe('the line is silent', () => {
  const T0 = 1_700_000_000_000;
  /** One message at the start, then none until `back`. The page looks at the age of its readings each second. */
  const silence = (act: (site: Plant, second: number) => void, back?: number, mode: 'replace' | 'merge' = 'replace') => {
    const { site, s } = setup();
    together(s, site, 120);
    expect(grey(s)).toBe(0);
    const readings = new Map<string, Reading>();
    const seen = new Set<string>();
    takeReadings(readings, told(site), mode, T0);
    for (let k = 0; k < 150; k++) {
      act(site, k);
      if (back !== undefined && k >= back) takeReadings(readings, told(site), mode, T0 + k * 1000);
      s.getState().feed(applyAge(readings, T0 + k * 1000, 30).states, false, T0 + k * 1000);
      // until its readings are too old, a page has nothing else to go by
      if (k > 30 || (back !== undefined && k >= back)) for (const x of wrong(s, site)) seen.add(x);
      site.step(1);
      s.getState().advance(1);
    }
    return { s, site, seen: [...seen] };
  };
  it('reaches back to the last time a reading was good, and not only to when it was too old', () => {
    const { s, site, seen } = silence((p, k) => k === 1 && p.apply(open('M2')));
    expect(seen).toEqual([]);
    expect(site.solution.nodes.Q!.status).toBe('dead');
    expect(s.getState().views.Q!.tone).toBe('unknown');
    // it may have been open for all of the time, so nothing is left in the battery for certain
    expect(s.getState().plant.state.doubt!.charge.P![0]).toBe(0);
  });
  it('does not take a change that comes after a silence for one of this moment', () => {
    const { s, seen } = silence((p, k) => k === 1 && p.apply(open('M2')), 20);
    expect(seen).toEqual([]);
    expect(s.getState().views.Q!.tone).toBe('dead');
  });
  it('reckons with a silence that nobody looked at, because the timers of the page did not run', () => {
    for (const mode of ['replace', 'merge'] as const) {
      const { site, s } = setup();
      together(s, site, 120);
      const readings = new Map<string, Reading>();
      takeReadings(readings, told(site), mode, T0);
      s.getState().feed(applyAge(readings, T0, 30).states, false, T0);
      site.apply(open('M'));
      site.step(38);
      site.apply({ cmd: 'switch.set', id: 'M', to: 'closed' });
      site.step(2);
      s.getState().advance(40);
      // the same position as before, 40 seconds later: the transfer switch was away in between
      takeReadings(readings, told(site), mode, T0 + 40_000);
      s.getState().feed(applyAge(readings, T0 + 40_000, 30).states, false, T0 + 40_000);
      expect(site.state.ats.A!.position).toBe('emergency');
      expect(wrong(s, site)).toEqual([]);
      expect(s.getState().plant.positionKnown('A')).toBe(false);
    }
  });
  it('gives commands of that time their place, and gives up where one would have been refused', () => {
    const { s } = setup();
    s.getState().feed({ M: { position: 'closed' }, M2: { position: 'closed' } }, false, T0);
    s.getState().advance(120);
    s.getState().feed({ M: { position: 'closed', at: at(T0) }, M2: { position: 'closed', at: at(T0) } }, false, T0);
    s.getState().advance(10);
    expect(s.getState().apply({ cmd: 'load.set', id: 'Q', kw: 10 }).ok).toBe(true);
    s.getState().advance(10);
    s.getState().feed({ M2: { position: null } }, true, T0 + 20_000);
    expect(s.getState().plant.state.loads.Q).toBe(10);
    expect(s.getState().plant.state.t).toBe(140);
    expect(s.getState().plant.state.doubt!.charge.P![0]).toBeLessThan(0.8);
  });
});

describe('messages that come late', () => {
  const T0 = 1_700_000_000_000;
  it.each(['replace', 'merge'] as const)('keep the newer reading, in a %s message', (mode) => {
    const merge = mode === 'merge';
    const readings = new Map<string, Reading>();
    takeReadings(readings, { M: { position: 'closed', at: at(T0 + 10_000) } }, mode, T0 + 10_100);
    takeReadings(readings, { M: { position: 'open', at: at(T0 + 4000) } }, mode, T0 + 10_200);
    expect(applyAge(readings, T0 + 10_300, 30).states.M).toMatchObject({ position: 'closed', at: at(T0 + 10_000) });
    const { s } = setup();
    s.getState().feed({ M: { position: 'closed', at: at(T0 + 10_000) } }, merge);
    s.getState().feed({ M: { position: 'open', at: at(T0 + 4000) } }, merge);
    expect(s.getState().external.M).toMatchObject({ position: 'closed', at: at(T0 + 10_000) });
    expect(s.getState().views.M!.position).toBe('closed');
  });
  it('are judged field by field', () => {
    const { s } = setup();
    s.getState().feed({ M: { position: 'closed', at: at(T0 + 10_000) } }, true);
    s.getState().feed({ M: { position: 'open', lockCount: 2, at: at(T0 + 4000) } }, true);
    expect(s.getState().external.M).toMatchObject({ position: 'closed', lockCount: 2 });
    // a full message that is older says nothing about an item that it leaves out
    s.getState().feed({ M2: { position: 'closed', at: at(T0 + 5000) } });
    expect(s.getState().external.M).toMatchObject({ position: 'closed' });
    expect(s.getState().external.M!.stale).toBeUndefined();
    // and one that is newer does
    s.getState().feed({ M2: { position: 'closed', at: at(T0 + 20_000) } });
    expect(s.getState().external.M).toMatchObject({ stale: true });
  });
  it('count as new without a time', () => {
    const { s } = setup();
    s.getState().feed({ M: { position: 'closed', at: at(T0) } }, true);
    s.getState().feed({ M: { position: 'open' } }, true);
    expect(s.getState().views.M!.position).toBe('open');
  });
});

describe('the clock', () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance', 'Date'], now: 1_700_000_000_000 }));
  afterEach(() => void vi.useRealTimers());

  it('runs in real time while a feed tells the plant something, whatever the controls say', () => {
    const { s } = setup();
    const g = () => s.getState();
    const stop = startClock(s);
    g().setSpeed(20);
    vi.advanceTimersByTime(1000);
    expect(g().plant.state.t).toBeCloseTo(20, 0);
    g().feed({ M: { position: 'closed' } });
    expect(g()).toMatchObject({ paced: true, running: true, speed: 1 });
    const { t } = g().plant.state;
    g().setSpeed(5);
    g().setRunning(false);
    expect(g()).toMatchObject({ running: true, speed: 1 });
    vi.advanceTimersByTime(10_000);
    expect(g().plant.state.t - t).toBeCloseTo(10, 1);
    g().feed({});
    expect(g().paced).toBe(false);
    g().setRunning(false);
    expect(g().running).toBe(false);
    stop();
  });
  it('loses no time when its timers fire late', () => {
    const { site, s } = setup();
    const stop = startClock(s);
    s.getState().feed(told(site));
    vi.advanceTimersByTime(120_000);
    site.step(120);
    expect(grey(s)).toBe(0);
    site.apply(open('M'));
    s.getState().feed(told(site));
    const { t } = s.getState().plant.state;
    // a hidden tab: nothing fires for a minute
    vi.setSystemTime(Date.now() + 60_000);
    site.step(60);
    vi.advanceTimersByTime(100);
    site.step(0.1);
    expect(s.getState().plant.state.t - t).toBeCloseTo(60.1, 1);
    expect(wrong(s, site)).toEqual([]);
    expect(s.getState().views.D!.tone).toBe('live');
    // a message that comes before the next timer finds the plant at its own time
    vi.setSystemTime(Date.now() + 30_000);
    s.getState().feed(told(site));
    expect(s.getState().plant.state.t - t).toBeCloseTo(90.1, 1);
    stop();
  });
  it('knows nothing of the devices after a long sleep', () => {
    const { site, s } = setup();
    const stop = startClock(s);
    s.getState().feed(told(site));
    vi.advanceTimersByTime(120_000);
    site.step(120);
    expect(grey(s)).toBe(0);
    const { t } = s.getState().plant.state;
    vi.setSystemTime(Date.now() + (CATCH_UP_S + 200) * 1000);
    vi.advanceTimersByTime(100);
    expect(s.getState().plant.state.t - t).toBeCloseTo(CATCH_UP_S + 200, 0);
    expect(grey(s)).toBeGreaterThan(0);
    expect(s.getState().plant.positionKnown('A')).toBe(false);
    vi.advanceTimersByTime(90_000);
    expect(grey(s)).toBe(0);
    stop();
  });
  it('does not make up for a stall without a feed', () => {
    const { s } = setup();
    const stop = startClock(s);
    vi.setSystemTime(Date.now() + 60_000);
    vi.advanceTimersByTime(100);
    expect(s.getState().plant.state.t).toBeLessThan(1);
    stop();
  });
});

describe('a plant at rest', () => {
  const wakes = (s: Session, seconds: number) => {
    let n = 0;
    const stop = s.subscribe(() => n++);
    for (let k = 0; k < seconds * 10; k++) s.getState().advance(0.1);
    stop();
    return n;
  };
  it('wakes nobody while nothing changes', () => {
    const { s } = setup();
    s.getState().advance(1);
    expect(wakes(s, 300)).toBe(0);
  });
  it('is published once a second while a set runs, also with a feed', () => {
    for (const feed of [false, true]) {
      const { s } = setup();
      if (feed) s.getState().feed({ U: { state: 'energized' }, M: { position: 'open' }, U2: { state: 'energized' }, M2: { position: 'closed' } });
      else s.getState().apply(open('M'));
      s.getState().advance(200);
      if (!feed) expect(s.getState().plant.settled).toBe(true);
      const { fuelPct, hours } = s.getState().plant.state.generators.G!;
      const n = wakes(s, 60);
      expect(n).toBeGreaterThanOrEqual(59);
      if (!feed) expect(n).toBeLessThanOrEqual(61);
      s.getState().advance(4 * 3600);
      expect(s.getState().plant.state.generators.G!.fuelPct).toBeLessThan(fuelPct - 1);
      expect(s.getState().plant.state.generators.G!.hours).toBeGreaterThan(hours + 3.9);
    }
  });
  it('is published while the controller of a transfer switch counts down without a supply, and then no more', () => {
    const { s } = setup();
    // a person ran the set and stopped it, so it does not start by itself
    s.getState().apply({ cmd: 'gen.start', id: 'G' });
    s.getState().advance(30);
    s.getState().apply({ cmd: 'gen.stop', id: 'G' });
    s.getState().advance(60);
    s.getState().apply(open('M'));
    s.getState().advance(20);
    expect(s.getState().views.A!.tone).toBe('dead');
    expect(wakes(s, 170)).toBeGreaterThanOrEqual(169);
    // the engine has to grow cold as well
    s.getState().advance(3 * 3600);
    expect(wakes(s, 60)).toBe(0);
  });
});
