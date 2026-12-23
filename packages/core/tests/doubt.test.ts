import { describe, expect, it } from 'vitest';
import { SETTLES } from '../src/doubt';
import { ATS_DEFAULTS, GEN_DEFAULTS, TICK_S } from '../src/index';
import { initGenerator, stepGenerator, type GeneratorIo, type GenState } from '../src/devices/standby-generator';
import { initAts, manualTransfer, senseSources, setMode, stepAts, type AtsSource, type AtsState } from '../src/devices/transfer-switch';
import { dice } from './dice';

/*
 * The times in `SETTLES` are what makes an unknown device known again. Each is tried here on the
 * device itself, from every state that it comes into under any inputs: after that time with the same
 * input there may be one state left, whatever the other inputs did.
 */

const ON: AtsSource = { live: true, v: 480, hz: 60 };
const OFF: AtsSource = { live: false, v: 0, hz: 0 };
const stepSwitch = (a: AtsState, normal: boolean, other: boolean): AtsState => {
  const x = structuredClone(a);
  senseSources(x, normal ? ON : OFF, other ? ON : OFF, 480, 60, ATS_DEFAULTS);
  stepAts(x, ATS_DEFAULTS, TICK_S, { log: () => undefined });
  return x;
};
/** Everything that a set of states can become when each of these inputs may come in each tick. */
const spread = <S>(states: Map<string, S>, step: (s: S) => S[]): Map<string, S> => {
  const out = new Map<string, S>();
  for (const s of states.values()) for (const n of step(s)) out.set(JSON.stringify(n), n);
  return out;
};
const reachable = <S>(first: S[], step: (s: S) => S[]): Map<string, S> => {
  const all = new Map<string, S>();
  let edge = new Map(first.map((s) => [JSON.stringify(s), s]));
  while (edge.size) {
    for (const [k, s] of edge) all.set(k, s);
    edge = new Map([...spread(edge, step)].filter(([k]) => !all.has(k)));
  }
  return all;
};
const BOTH = [true, false];

describe('a transfer switch of which nobody knows what it did', () => {
  /** what a person can do at it */
  const byHand = (a: AtsState): AtsState[] =>
    [
      (x: AtsState) => setMode(x, x.mode === 'auto', () => undefined),
      (x: AtsState) => manualTransfer(x, 'normal', () => undefined),
      (x: AtsState) => manualTransfer(x, 'emergency', () => undefined),
    ].map((act) => {
      const x = structuredClone(a);
      act(x);
      return x;
    });
  const all = reachable([initAts()], (a) => [...BOTH.flatMap((n) => BOTH.map((o) => stepSwitch(a, n, o))), ...byHand(a)]);
  const every = new Map([...all].filter(([, a]) => a.mode === 'auto'));
  const run = (seconds: number, step: (a: AtsState) => AtsState[]) => {
    let now = every;
    for (let i = 0; i < Math.ceil(seconds / TICK_S); i++) now = spread(now, step);
    return [...now.values()];
  };
  it('has many states', () => expect(every.size).toBeGreaterThan(500));
  it('stands on a good normal source, and has stopped calling, whatever the other source did', () => {
    const step = (a: AtsState) => BOTH.map((o) => stepSwitch(a, true, o));
    expect(new Set(run(SETTLES.atsNormal, step).map((a) => a.position))).toEqual(new Set(['normal']));
    const end = run(SETTLES.atsAtRest, step);
    expect(new Set(end.map((a) => JSON.stringify([a.position, a.timer, a.startSignal, a.target])))).toEqual(new Set(['["normal",null,false,null]']));
  });
  it('calls for its generators when the normal source is lost', () => {
    const end = run(SETTLES.atsCalls, (a) => BOTH.map((o) => stepSwitch(a, false, o)));
    expect(end.every((a) => a.startSignal)).toBe(true);
  });
  it('stands on the other source when only that one is good', () => {
    const end = run(SETTLES.atsEmergency, (a) => [stepSwitch(a, false, true)]);
    expect(new Set(end.map((a) => JSON.stringify([a.position, a.timer, a.startSignal])))).toEqual(new Set(['["emergency",null,true]']));
  });
});

describe('a generator of which nobody knows what it did', () => {
  interface Set1 {
    g: GenState;
    breaker: 'open' | 'closed';
  }
  const step = (s: Set1, called: boolean, bus: boolean, refuses = false): Set1 => {
    s.g.startSignal = called;
    const io: GeneratorIo = {
      g: s.g,
      cb: {
        get pos() {
          return s.breaker;
        },
        automatic: true,
        close: () => {
          if (refuses) return 'an interlock';
          s.breaker = 'closed';
          return null;
        },
        open: () => void (s.breaker = 'open'),
      },
      settings: GEN_DEFAULTS,
      ratedKw: 500,
      ratedHz: 60,
      tankL: GEN_DEFAULTS.tank_l,
      busLiveExcept: () => bus,
      log: () => undefined,
      refused: () => undefined,
    };
    stepGenerator(io, TICK_S);
    return s;
  };
  /** states that it comes into when it is called for and left alone at any moment, by hand as well */
  const some = (roll: () => number): Set1 => {
    const s: Set1 = { g: initGenerator(90, 0), breaker: 'open' };
    for (let k = 0; k < 6; k++) {
      const [called, bus, refuses] = [roll() < 0.6, roll() < 0.5, roll() < 0.2];
      for (let i = Math.floor(roll() * 160); i > 0; i--) step(s, called, bus, refuses);
    }
    return s;
  };
  it('stands still, with its breaker open, when nothing calls for it', () => {
    const roll = dice(11);
    for (let k = 0; k < 1500; k++) {
      const s = some(roll);
      for (let i = 0; i < SETTLES.genAtRest / TICK_S; i++) step(s, false, roll() < 0.5, roll() < 0.2);
      expect([s.g.state, s.g.speed, s.breaker]).toEqual(['auto_standby', 0, 'open']);
    }
  });
  it('runs when something calls for it, and is on its bus when nothing keeps the breaker from closing', () => {
    const roll = dice(12);
    for (let k = 0; k < 1500; k++) {
      const s = some(roll);
      const other = structuredClone(s);
      for (let i = 0; i < SETTLES.genRuns / TICK_S; i++) step(s, true, roll() < 0.5, roll() < 0.5);
      expect(['running_unloaded', 'syncing', 'on_bus']).toContain(s.g.state);
      const flicker = roll() < 0.5;
      const bus = roll() < 0.5;
      for (let i = 0; i < SETTLES.genOnBus / TICK_S; i++) step(other, true, flicker ? roll() < 0.5 : bus);
      expect([other.g.state, other.breaker]).toEqual(['on_bus', 'closed']);
    }
  });
});
