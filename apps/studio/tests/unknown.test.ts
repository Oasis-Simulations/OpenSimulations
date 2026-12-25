/** What the panels say of an item that the live feed does not know. A guess must never read like a state. */
import { describe, expect, it } from 'vitest';
import { parseOneLine } from '@openline3d/core';
import { createSession, type Session, type SessionState } from '@openline3d/session';
import { sideOf } from '../../../packages/equipment/src/ups/head';
import { readUps } from '../../../packages/equipment/src/ups/read';
import { blankDocument } from '../src/doc/blank';
import { sampleById, SAMPLES } from '../src/doc/samples';
import { batteryOf, maybeOnBattery, onBattery, timeLeft } from '../src/inspector/battery-time';
import { operationOf } from '../src/inspector/commands';
import { waitText } from '../src/inspector/settle';
import { explain } from '../src/plant/reason';
import { checkText } from '../src/procedure/check';

const open = (id: string) => createSession(sampleById(id)!);
const panel = (s: Session, id: string) => operationOf(s.getState().model, s.getState().plant, id)!;
const say = (s: Session, id: string) => explain(s.getState(), s.getState().views[id]!);

describe('the panel of an item that nobody knows', () => {
  it('a utility: the last state is named as the last one, and both commands are there', () => {
    const s = open('server-room');
    expect(panel(s, 'UTIL')).toMatchObject({ now: 'On', offers: [{ text: 'Switch the utility off' }] });
    s.getState().feed({ UTIL: { state: 'unknown' } });
    expect(panel(s, 'UTIL')).toMatchObject({ now: 'Last known: on', hint: 'Nobody knows whether it is on now.' });
    expect(panel(s, 'UTIL').offers).toHaveLength(2);
    expect(say(s, 'UTIL').word).toBe('Unknown');
  });
  it('a transfer switch: not "on the normal source, automatic" while its supply is not known', () => {
    const s = open('server-room');
    expect(panel(s, 'ATS-1').now).toBe('On the normal source, automatic');
    s.getState().feed({ UTIL: { state: 'unknown' } });
    s.getState().advance(1);
    expect(panel(s, 'ATS-1').now).toBe('Last known: on the normal source');
    expect(panel(s, 'ATS-1').hint).toMatch(/nobody knows which source it is on now/);
  });
  it('a generator: no word on whether it runs, and no start or stop on a guess', () => {
    const s = open('server-room');
    s.getState().feed({ UTIL: { state: 'unknown' } });
    s.getState().advance(60);
    expect(panel(s, 'GEN-1').now).toMatch(/^Last known: /);
    expect(panel(s, 'GEN-1').offers).toEqual([]);
  });
  it('a generator that no doubtful transfer switch can call: the panel offers the start that the plant takes', () => {
    const r = parseOneLine({
      ...blankDocument(),
      nodes: [
        { id: 'G', type: 'generator' },
        { id: 'M', type: 'breaker' },
        { id: 'U', type: 'utility' },
        { id: 'A', type: 'ats' },
        { id: 'L', type: 'load' },
      ],
      edges: [
        { from: 'G', to: 'M' },
        { from: 'M', to: 'A', port: 'normal' },
        { from: 'U', to: 'A', port: 'emergency' },
        { from: 'A', to: 'L' },
      ],
    });
    if (!r.ok) throw new Error('bad drawing');
    const s = createSession(r.doc);
    s.getState().feed({ A: { state: 'unknown' } });
    s.getState().advance(100);
    const start = panel(s, 'G').offers[0]!;
    expect(start.text).toBe('Start the engine');
    expect(s.getState().apply(start.command).ok).toBe(true);
  });
  it('a step of a procedure does not call the last known source the present one', () => {
    const s = open('server-room');
    const text = () => checkText('ATS-1', s.getState().views['ATS-1']!, 'on-normal', false, s.getState().plant.state.ats['ATS-1']!.position);
    expect(text()).toContain('on the normal source.');
    s.getState().feed({ UTIL: { state: 'unknown' } });
    s.getState().advance(1);
    expect(text()).toBe('The model shows ATS-1 in a state that nobody knows now. The step expects on the normal source.');
  });
  it('a UPS: in the list of batteries as one that may run on it', () => {
    const s = open('server-room');
    const lists = () => [onBattery(s.getState().plant), maybeOnBattery(s.getState().plant)];
    expect(lists()).toEqual([[], []]);
    s.getState().feed({ UTIL: { state: 'unknown' } });
    s.getState().advance(1);
    expect(lists()).toEqual([[], ['UPS-1', 'UPS-2']]);
    s.getState().feed({});
    s.getState().apply({ cmd: 'utility.set', id: 'UTIL', on: false });
    expect(lists()).toEqual([['UPS-1', 'UPS-2'], []]);
  });
  it('a generator with one of two ways shut: it reaches a part of its load', () => {
    const s = open('commercial-service');
    s.getState().apply({ cmd: 'switch.set', id: 'GCB-2', to: 'open' });
    expect(panel(s, 'GEN-1').hint).toBe('It is in automatic, but it reaches only a part of its load: GCB-2 is open, and no controller closes it.');
    s.getState().apply({ cmd: 'switch.set', id: 'GCB-1', to: 'open' });
    expect(panel(s, 'GEN-1').hint).toBe('It is in automatic, but it cannot take the load: GCB-1 is open and GCB-2 is open, and no controller closes them.');
  });
});

describe('the battery of a UPS in its panel', () => {
  const facts = (s: Session, id: string) => batteryOf(s.getState(), id);
  const hall = () => open('data-hall-2n');
  const KNOWN = { is: 'joined', open: [], charge: 1 };
  it('gives the charge and the time while everything is known', () => {
    const s = hall();
    expect(facts(s, 'UPS-A')).toMatchObject(KNOWN);
    expect(facts(s, 'UPS-A').minutes).toBeGreaterThan(5);
    expect(facts(s, 'BAT-A')).toEqual(facts(s, 'UPS-A'));
  });
  it('claims no charge and no time when a breaker on the way, or the battery, is not known', () => {
    const feeds: Parameters<SessionState['feed']>[0][] = [{ 'BCB-A': { position: 'closed' as const, stale: true } }, { 'BAT-A': { state: 'unknown' as const } }];
    for (const x of feeds) {
      const s = hall();
      // a feed that has just begun knows no battery at all. A person said how it stands, so that only this one reading is missing.
      s.getState().feed({ 'BCB-A': { position: 'closed' }, 'BAT-A': { state: 'energized' } });
      expect(facts(s, 'UPS-B')).toEqual({ is: 'unknown', open: [], charge: null, minutes: null, typical: false });
      s.getState().takeAsIs();
      expect(facts(s, 'UPS-B')).toMatchObject(KNOWN);
      s.getState().feed(x, true);
      for (const id of ['UPS-A', 'BAT-A']) expect(facts(s, id), `${Object.keys(x).join()} ${id}`).toEqual({ is: 'unknown', open: [], charge: null, minutes: null, typical: false });
      expect(facts(s, 'UPS-B')).toMatchObject(KNOWN);
    }
  });
  it('says that a battery is apart when its breaker is known to be open, whatever the feed left open before', () => {
    const s = hall();
    s.getState().apply({ cmd: 'switch.set', id: 'BCB-A', to: 'open' });
    expect(facts(s, 'UPS-A')).toEqual({ is: 'apart', open: ['BCB-A'], charge: null, minutes: null, typical: false });
    // its own charge stays, and there is no load that it would carry
    expect(facts(s, 'BAT-A')).toEqual({ is: 'apart', open: ['BCB-A'], charge: 1, minutes: null, typical: false });

    const gap = hall();
    gap.getState().feed({ 'UIB-A': { position: 'closed', stale: true } });
    gap.getState().advance(120);
    gap.getState().feed({ 'UIB-A': { position: 'closed' }, 'BCB-A': { position: 'open' } });
    gap.getState().advance(5);
    expect(facts(gap, 'UPS-A')).toEqual({ is: 'apart', open: ['BCB-A'], charge: null, minutes: null, typical: false });
    expect(facts(gap, 'BAT-A')).toEqual({ is: 'apart', open: ['BCB-A'], charge: null, minutes: null, typical: false });
  });
  it('agrees with the display in the room, in every sample and with each item unknown', () => {
    const wrong: string[] = [];
    for (const d of SAMPLES)
      for (const n of [null, ...d.nodes]) {
        const s = createSession(d);
        if (n) s.getState().feed({ [n.id]: { state: 'unknown' } });
        s.getState().advance(1);
        for (const u of d.nodes.filter((x) => x.type === 'ups')) {
          const state = s.getState();
          const room = readUps(state, u.id, { facts: { tag: u.id } } as Parameters<typeof readUps>[2]);
          const mine = facts(s, u.id);
          // the display goes blank as a whole when only its bypass is not known; the charge is known all the same
          if (room === 'unknown' && state.plant.positionKnown(u.id) && sideOf(state, u.id, 'bypass') === 'unknown') continue;
          const { charge, minutes } = room === 'unknown' || room === null ? { charge: null, minutes: null } : room;
          const expected = mine.charge === null ? null : Math.round(mine.charge * 100);
          if (mine.is !== 'apart' && expected !== charge) wrong.push(`${d.id}, ${n?.id} unknown: ${u.id} ${expected}% here, ${charge}% in the room`);
          if (minutes !== null && !(Math.abs(minutes - (mine.minutes ?? Infinity)) < 0.06))
            wrong.push(`${d.id}, ${n?.id} unknown: ${u.id} ${mine.minutes} min here, ${minutes} in the room`);
        }
      }
    expect(wrong).toEqual([]);
  });
  it('gives the time of a typical battery as such, and never says that one is empty of which nobody told how long it lasts', () => {
    const d = structuredClone(sampleById('server-room')!);
    for (const n of d.nodes) if (n.type === 'ups') delete n.params;
    const s = createSession(d);
    expect(facts(s, 'UPS-1')).toMatchObject({ is: 'joined', charge: 1, typical: true });
    for (const id of ['E1', 'E2']) s.getState().apply({ cmd: 'switch.set', id, to: 'open' });
    s.getState().advance(60);
    expect(facts(s, 'UPS-1')).toMatchObject({ is: 'joined', charge: null, typical: true });
    expect(facts(s, 'UPS-1').minutes).toBeGreaterThan(5);
    expect(timeLeft(facts(s, 'UPS-1'))).toMatch(/^[\d.]+ min, typical$/);
    expect(timeLeft({ minutes: 14, typical: false })).toBe('14 min');
    expect(timeLeft({ minutes: null, typical: true })).toBe('time left not known');
    s.getState().advance(1500);
    expect(facts(s, 'UPS-1')).toMatchObject({ is: 'unknown', charge: null, minutes: null });
    expect(say(s, 'UPS-1').reason).toBe('Input has no source: E1 is open. Nobody knows whether its battery is empty by now, because the one-line does not say how long it lasts.');
    // there is no feed, so nothing is said of one
    expect(waitText(s.getState())!.join(' ')).not.toMatch(/feed|full or empty/);
  });
});
