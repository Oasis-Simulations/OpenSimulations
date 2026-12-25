/** What the UPS and the battery cabinet say of a battery with two ways to its UPS, and of one that nothing fills. */
import { describe, expect, it } from 'vitest';
import { createSession, type Session } from '@openline3d/session';
import { readBattery } from '../src/battery-cabinet/read';
import { batteryState } from '../src/battery-cabinet/screen';
import { batteryCabinetSpec, type BatteryProps } from '../src/battery-cabinet/spec';
import { readUps } from '../src/ups/read';
import { drawUps, upsState, type UpsReading } from '../src/ups/screen';
import { upsSpec, type UpsProps } from '../src/ups/spec';
import { fakeCanvas, painted } from './canvas';
import { wired } from './documents';

const props = (s: Session, spec: typeof upsSpec, id: string) => spec.resolve({ model: s.getState().model, ids: [id] }).props;
const ups = (s: Session) => readUps(s.getState(), 'X', props(s, upsSpec, 'X') as UpsProps) as UpsReading;
const cabinet = (s: Session) => readBattery(s.getState(), 'BAT', props(s, batteryCabinetSpec, 'BAT') as BatteryProps);
const wait = (s: Session, seconds: number) => {
  for (let t = 0; t < seconds; t += 5) s.getState().advance(5);
};
const turn = (s: Session, id: string, to: 'open' | 'closed') => expect(s.getState().apply({ cmd: 'switch.set', id, to }).ok).toBe(true);
const cb = (id: string, normal = 'closed') => ({ id, type: 'breaker', normal });
const unit = (id: string) => ({ id, type: 'ups', rating: { v: 480, kw: 100 }, params: { runtimeMin: 40 } });
const rest = [
  { id: 'U', type: 'utility', rating: { v: 480 } },
  { id: 'BAT', type: 'battery' },
  { id: 'L', type: 'load', rating: { kw: 50 } },
];

describe('one battery with two ways to its UPS', () => {
  const plant = (d0: string, d1: string) =>
    createSession(
      wired(
        [...rest, cb('I'), unit('X'), cb('D0', d0), cb('D1', d1)],
        [
          ['U', 'I'],
          ['I', 'X', 'input'],
          ['BAT', 'D0'],
          ['BAT', 'D1'],
          ['D0', 'X', 'dc'],
          ['D1', 'X', 'dc'],
          ['X', 'L'],
        ],
      ),
    );
  it.each([
    ['open', 'closed'],
    ['closed', 'open'],
  ])('is one battery, and joined by the closed way (%s, %s)', (d0, d1) => {
    const s = plant(d0, d1);
    expect(ups(s)).toMatchObject({ banks: 1, banksIn: 1, banksLost: 0, charge: 100 });
    expect(upsState(ups(s))).toEqual({ state: 'On inverter', note: null, normal: true });
    expect(batteryState(cabinet(s)).state).toBe('Ready');
    turn(s, 'I', 'open');
    wait(s, 60);
    expect(cabinet(s)).toMatchObject({ connected: true, ups: 'discharge' });
    expect(cabinet(s).charge).toBeLessThan(100);
  });
  it('is parted only when both ways are open', () => {
    const s = plant('open', 'open');
    expect(ups(s)).toMatchObject({ banks: 1, banksIn: 0, charge: null });
    expect(batteryState(cabinet(s)).state).toBe('Breaker open');
  });
  it('is not known when the only way that is not open is not known', () => {
    const one = plant('open', 'closed');
    one.getState().feed({ D1: { state: 'unknown' } });
    expect(cabinet(one).connected).toBeNull();
    // the closed one is enough, whatever the other does
    const two = plant('closed', 'closed');
    two.getState().feed({ D0: { state: 'unknown' } });
    expect(cabinet(two).connected).toBe(true);
  });
});

it('a battery is not charging while the supply of its UPS comes out of another battery', () => {
  const s = createSession(
    wired(
      [...rest, cb('I'), unit('A'), cb('J'), unit('X')],
      [
        ['U', 'I'],
        ['I', 'A', 'input'],
        ['A', 'J'],
        ['J', 'X', 'input'],
        ['BAT', 'X', 'dc'],
        ['X', 'L'],
      ],
    ),
  );
  fakeCanvas();
  const says = () => {
    painted.length = 0;
    drawUps(document.createElement('canvas').getContext('2d')!, 1080, 720, ups(s));
    return painted.filter((t) => t.startsWith('Battery,'));
  };
  turn(s, 'J', 'open');
  wait(s, 120);
  turn(s, 'I', 'open');
  turn(s, 'J', 'closed');
  wait(s, 120);
  const { charge } = cabinet(s);
  wait(s, 60);
  expect(ups(s)).toMatchObject({ mode: 'inverter', supply: true, walk: 100 });
  expect(cabinet(s).charge).toBe(charge);
  expect(batteryState(cabinet(s)).state).toBe('Not charging');
  expect(says()).toEqual(['Battery, not charging']);
  // the utility again: now it fills
  turn(s, 'I', 'closed');
  wait(s, 120);
  expect(batteryState(cabinet(s)).state).toBe('Charging');
  expect(says()).toEqual(['Battery, charging']);
});
