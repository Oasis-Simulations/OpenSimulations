/** What the displays of critical power and of machines say, read from a running plant. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseOneLine, type Command, type NodeType, type OneLine } from '@openline3d/core';
import { createSession, type Session } from '@openline3d/session';
import { listUnits } from '../../layout/src/index';
import { batteryCabinetSpec, type BatteryProps } from '../src/battery-cabinet/spec';
import { leverOf, readBattery } from '../src/battery-cabinet/read';
import { batteryState } from '../src/battery-cabinet/screen';
import { turns, workOf, workPanel } from '../src/pump/running';
import { loadFacts } from '../src/shared/facts';
import { readSts } from '../src/sts/read';
import { drawSts, stsState, type StsReading } from '../src/sts/screen';
import { stsSpec, type StsProps } from '../src/sts/spec';
import { banksOf } from '../src/ups/banks';
import { shortTag } from '../src/ups/head';
import { readUps } from '../src/ups/read';
import { converting, drawUps, upsState, type UpsReading } from '../src/ups/screen';
import { upsSpec, type UpsProps } from '../src/ups/spec';
import { breathe } from '../../../tools/testing/pace';

type Wire = [from: string, to: string, port?: string];
interface Part {
  id: string;
  type: NodeType;
  [k: string]: unknown;
}
function plantOf(nodes: Part[], wires: Wire[]): Session {
  const r = parseOneLine({
    schema: 'open-line-3d/1',
    id: 't',
    name: 'T',
    nodes: [{ id: 'U', type: 'utility', rating: { v: 480 } }, { id: 'M', type: 'bus', rating: { v: 480 } }, ...nodes],
    edges: ([['U', 'M'], ...wires] as Wire[]).map(([from, to, port], i) => ({ id: `e${i}`, from, to, ...(port ? { port } : {}) })),
  });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return createSession(r.doc);
}
const cb = (id: string, normal: 'open' | 'closed' = 'closed'): Part => ({ id, type: 'breaker', rating: { a: 1200 }, normal });
/** A UPS with input, bypass and output breakers, a maintenance bypass round it and as many batteries as asked for. */
const upsPlant = (banks: number, kw = 200, rated = 400) =>
  plantOf(
    [
      cb('I'),
      cb('B'),
      cb('O'),
      cb('MB', 'open'),
      { id: 'X', type: 'ups', rating: { v: 480, kva: rated, kw: rated }, params: { runtimeMin: 5 } },
      { id: 'OUT', type: 'bus', rating: { v: 480 } },
      { id: 'L', type: 'load', load: 'generic', rating: { kw } },
      ...Array.from({ length: banks }, (_, i): Part[] => [{ id: `BAT${i}`, type: 'battery' }, cb(`D${i}`)]).flat(),
    ],
    [
      ['M', 'I'],
      ['I', 'X', 'input'],
      ['M', 'B'],
      ['B', 'X', 'bypass'],
      ['X', 'O'],
      ['O', 'OUT'],
      ['M', 'MB'],
      ['MB', 'OUT'],
      ['OUT', 'L'],
      ...Array.from({ length: banks }, (_, i): Wire[] => [
        [`BAT${i}`, `D${i}`],
        [`D${i}`, 'X', 'dc'],
      ]).flat(),
    ],
  );
const run = (s: Session, ...c: Command[]) => {
  for (const x of c) expect(s.getState().apply(x).ok, JSON.stringify(x)).toBe(true);
};
const sw = (id: string, to: 'open' | 'closed'): Command => ({ cmd: 'switch.set', id, to });
const wait = (s: Session, seconds: number) => {
  for (let t = 0; t < seconds; t += 5) s.getState().advance(5);
};
/**
 * A live feed that runs for a while already and tells one breaker. When a feed begins nobody knows what the UPS and the
 * battery did before, so a test that takes one thing away from it has to wait until everything else has settled.
 */
const watched = (s: Session, id = 'O', seconds = 3600): Session => {
  // a message each minute: a reading that is older than some minutes counts as lost
  for (let t = 0; t < seconds; t += 60) {
    expect(s.getState().feed({ [id]: { position: 'closed' } }).ok).toBe(true);
    wait(s, 60);
  }
  return s;
};
const shown = (s: Session) => readUps(s.getState(), 'X', upsSpec.resolve({ model: s.getState().model, ids: ['X'] }).props as UpsProps);
const ups = (s: Session): UpsReading => {
  const r = shown(s);
  if (!r || r === 'unknown') throw new Error(String(r));
  return r;
};
const battery = (s: Session, id: string) => {
  const { model } = s.getState();
  return readBattery(s.getState(), id, batteryCabinetSpec.resolve({ model, ids: [id] }).props as BatteryProps);
};

describe('display of a UPS', () => {
  it('is plain only on the inverter with everything in place', () => {
    expect(upsState(ups(upsPlant(1)))).toEqual({ state: 'On inverter', note: null, normal: true });
  });
  it('tells that the inverter is in parallel with the closed maintenance bypass', () => {
    const s = upsPlant(1);
    run(s, sw('MB', 'closed'));
    const now = upsState(ups(s));
    expect(now.normal).toBe(false);
    expect(now.note).toContain('In parallel with the bypass');
  });
  it('tells an overload', () => {
    const now = upsState(ups(upsPlant(1, 560)));
    expect(now).toEqual({ state: 'On inverter', note: 'Overload, 140 %', normal: false });
  });
  it('off with a live output says where that comes from, never just off', () => {
    const s = upsPlant(1);
    run(s, { cmd: 'ups.set', id: 'X', to: 'bypass' }, sw('MB', 'closed'), { cmd: 'ups.set', id: 'X', to: 'off' });
    wait(s, 5);
    expect(ups(s).load).toBe(true);
    expect(upsState(ups(s))).toEqual({ state: 'Inverter off', note: 'Output live from the load side', normal: false });
  });
  it('shows charge and minutes of a battery that is not drawn, and warns before it ends', () => {
    const s = upsPlant(0);
    run(s, sw('I', 'open'), sw('B', 'open'));
    const r = ups(s);
    expect(r).toMatchObject({ mode: 'battery', banks: 1, banksIn: 1, charge: 100 });
    expect(r.minutes).toBeCloseTo(s.getState().plant.batteryMinutes('X')!, 0);
    while (ups(s).minutes! >= 1) wait(s, 5);
    expect(upsState(ups(s)).note).toBe('Battery nearly empty');
    wait(s, 120);
    // the empty battery still holds its terminals: the glass does not go dark
    expect(upsState(ups(s))).toEqual({ state: 'Output off', note: null, normal: false });
  });
  it('shows the rectifier at work while the load is on the static bypass', () => {
    const s = upsPlant(1);
    run(s, sw('I', 'open'));
    wait(s, 60);
    run(s, sw('I', 'closed'), { cmd: 'ups.set', id: 'X', to: 'bypass' });
    wait(s, 5);
    expect(ups(s)).toMatchObject({ mode: 'bypass', input: true });
    expect(ups(s).charge).toBeLessThan(100);
    expect(batteryState(battery(s, 'BAT0')).state).toBe('Charging');
  });
  it('keeps the rectifier dark on battery, also when a closed bypass feeds the input from the output', () => {
    const s = upsPlant(1);
    expect(converting(ups(s))).toBe(true);
    run(s, sw('MB', 'closed'), { cmd: 'utility.set', id: 'U', on: false });
    for (const t of [3, 90]) {
      wait(s, t);
      const r = ups(s);
      expect(r).toMatchObject({ mode: 'battery', input: true, supply: false });
      expect(converting(r)).toBe(false);
      expect(upsState(r).note).toBe('Input live from this UPS only');
      expect(batteryState(battery(s, 'BAT0')).state).toBe('Discharging');
    }
  });
  it('tells how a returned input is checked and then takes the load over', () => {
    const s = upsPlant(1);
    run(s, sw('I', 'open'), sw('B', 'open'));
    wait(s, 30);
    run(s, sw('I', 'closed'));
    s.getState().advance(3);
    expect(ups(s)).toMatchObject({ mode: 'battery', input: true, supply: true });
    expect(converting(ups(s))).toBe(false);
    expect(upsState(ups(s)).note).toMatch(/^Input is back, checked for \d+ s more$/);
    const seen = new Set<string>();
    for (let i = 0; i < 40 && (ups(s).mode === 'battery' || ups(s).walk < 100); i++) {
      s.getState().advance(1);
      const r = ups(s);
      if (r.mode !== 'inverter' || r.walk === 100) continue;
      seen.add(upsState(r).note!);
      expect(converting(r)).toBe(true);
      expect(batteryState(battery(s, 'BAT0')).state).toBe('Discharging');
    }
    expect(seen.size).toBeGreaterThan(3);
    for (const note of seen) expect(note).toMatch(/^Load going back to the input, \d+ %$/);
    expect(upsState(ups(s))).toEqual({ state: 'On inverter', note: null, normal: true });
    expect(batteryState(battery(s, 'BAT0')).state).toBe('Charging');
  });
  it('tells an open battery breaker, one of two as well', () => {
    const one = upsPlant(1);
    run(one, sw('D0', 'open'));
    expect(upsState(ups(one))).toEqual({ state: 'On inverter', note: 'Battery disconnected', normal: false });
    const two = upsPlant(2);
    expect(banksOf(two.getState().model, 'X').map((b) => b.path)).toEqual([['D0'], ['D1']]);
    run(two, sw('D1', 'open'));
    expect(upsState(ups(two))).toEqual({ state: 'On inverter', note: '1 of 2 batteries connected', normal: false });
  });
  it('says nothing about a state that the feed does not know', () => {
    const s = upsPlant(1);
    s.getState().feed({ X: { state: 'unknown' } });
    const { model } = s.getState();
    expect(readUps(s.getState(), 'X', upsSpec.resolve({ model, ids: ['X'] }).props as UpsProps)).toBe('unknown');
    expect(batteryState(battery(s, 'BAT0')).state).toBe('State not known');
    // no charge either: a full bar beside "State not known" would be made up
    expect(battery(s, 'BAT0').charge).toBeNull();
    const t = upsPlant(1);
    t.getState().feed({ D0: { state: 'unknown' } });
    expect(battery(t, 'BAT0')).toMatchObject({ connected: null, charge: null });
    expect(leverOf(s.getState().views.D0)).toEqual({ position: 'closed', known: true });
    expect(leverOf(t.getState().views.D0)).toEqual({ position: 'tripped', known: false });
    expect(batteryState(battery(t, 'BAT0'))).toMatchObject({ state: 'State not known', note: 'Terminals live' });
    const b = upsPlant(1);
    b.getState().feed({ BAT0: { state: 'unknown' } });
    expect(battery(b, 'BAT0')).toMatchObject({ connected: null, charge: null });
  });
});

/** Every word that a display prints. */
const glass = (draw: (g: CanvasRenderingContext2D, W: number, H: number) => void): string[] => {
  const said: string[] = [];
  const g = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => t[k] ?? (k === 'fillText' ? (x: string) => said.push(x) : () => ({ width: 10 })),
    set: (t, k: string, v) => ((t[k] = v), true),
  });
  draw(g as unknown as CanvasRenderingContext2D, 900, 600);
  return said;
};
const words = (r: UpsReading) => glass((g, W, H) => drawUps(g, W, H, r));

describe('display of a static switch', () => {
  it('has dashes and no zeros for what needs a voltage, when the document gives none', () => {
    const r = parseOneLine({
      schema: 'open-line-3d/1',
      id: 't',
      name: 'T',
      nodes: [
        { id: 'U1', type: 'utility' },
        { id: 'U2', type: 'utility' },
        { id: 'S', type: 'sts', rating: { a: 250 } },
        { id: 'L', type: 'load', rating: { kw: 50 } },
      ],
      edges: [
        { id: 'a', from: 'U1', to: 'S', port: 's1' },
        { id: 'b', from: 'U2', to: 'S', port: 's2' },
        { id: 'c', from: 'S', to: 'L' },
      ],
    });
    if (!r.ok) throw new Error(JSON.stringify(r));
    const s = createSession(r.doc).getState();
    const now = readSts(s, 'S', stsSpec.resolve({ model: s.model, ids: ['S'] }).props as StsProps) as StsReading;
    expect(now).toMatchObject({
      kw: 50,
      amps: null,
      pct: null,
      sources: [
        { live: true, v: null },
        { live: true, v: null },
      ],
    });
    const said = glass((g, W, H) => drawSts(g, W, H, now));
    expect(said.filter((t) => t === '-- V')).toHaveLength(2);
    for (const zero of ['0 V', '0 A', '0 %']) expect(said).not.toContain(zero);
  });
});

describe('a UPS whose battery nobody knows', () => {
  const lost = (s: Session, id: string) => (watched(s), s.getState().feed({ O: { position: 'closed' }, [id]: { state: 'unknown' } }), ups(s));
  it.each(['BAT0', 'D0'])('%s unknown: no charge, no path, and it says so', (id) => {
    const r = lost(upsPlant(1), id);
    expect(r).toMatchObject({ mode: 'inverter', banks: 1, banksIn: 0, banksLost: 1, charge: null, minutes: null });
    expect(upsState(r)).toEqual({ state: 'On inverter', note: 'Battery not known', normal: false });
    const said = words(r);
    expect(said).toEqual(expect.arrayContaining(['Battery not known', '?', '-']));
    for (const claim of ['100 %', 'Open', 'Battery disconnected']) expect(said).not.toContain(claim);
  });
  it.each([1, 0])('no charge after a gap in the feed, when the battery may have given power for a time that nobody knows (%i drawn)', (banks) => {
    const s = upsPlant(banks);
    const feed = (x: object) => expect(s.getState().feed({ I: x, B: x }).ok).toBe(true);
    feed({ position: 'closed', state: 'energized' });
    feed({ state: 'unknown' });
    wait(s, 120);
    feed({ position: 'closed', state: 'energized' });
    wait(s, 120);
    const r = ups(s);
    // the state of the UPS is known again, that of its battery is not
    expect(r).toMatchObject({ mode: 'inverter', banks: 1, banksIn: 0, banksLost: 1, charge: null, minutes: null });
    expect(upsState(r)).toEqual({ state: 'On inverter', note: 'Battery not known', normal: false });
    for (const claim of ['100 %', 'Open', 'Battery disconnected']) expect(words(r)).not.toContain(claim);
    if (banks) {
      expect(battery(s, 'BAT0')).toMatchObject({ connected: true, charge: null });
      expect(batteryState(battery(s, 'BAT0'))).toEqual({ state: 'Charge not known', note: 'Terminals live', normal: false });
    }
    // it lasts 5 minutes, so 50 minutes on the input fill it, however empty it was
    wait(s, 3600);
    expect(ups(s)).toMatchObject({ banksIn: 1, banksLost: 0, charge: 100 });
    if (banks) expect(battery(s, 'BAT0').charge).toBe(100);
  });
  it('a breaker that was last seen open is no "Battery disconnected"', () => {
    const s = upsPlant(1);
    run(s, sw('D0', 'open'));
    expect(words(ups(s))).toEqual(expect.arrayContaining(['Battery disconnected', 'Open']));
    const r = lost(s, 'D0');
    expect(upsState(r).note).toBe('Battery not known');
    for (const claim of ['Open', 'Battery disconnected']) expect(words(r)).not.toContain(claim);
  });
  it('a battery whose breaker is known to be open is disconnected, also when nobody knows its charge', () => {
    const s = upsPlant(1);
    const feed = (x: object) => expect(s.getState().feed({ I: x, B: x }).ok).toBe(true);
    feed({ position: 'closed', state: 'energized' });
    feed({ state: 'unknown' });
    wait(s, 120);
    feed({ position: 'closed', state: 'energized' });
    wait(s, 120);
    expect(upsState(ups(s)).note).toBe('Battery not known');
    run(s, sw('D0', 'open'));
    const r = ups(s);
    expect(r).toMatchObject({ banks: 1, banksIn: 0, banksLost: 0 });
    expect(upsState(r)).toEqual({ state: 'On inverter', note: 'Battery disconnected', normal: false });
    expect(words(r)).toContain('Open');
    // the same for a battery that the feed does not know, behind a breaker that a person sees open
    const t = upsPlant(1);
    run(t, sw('D0', 'open'));
    expect(upsState(lost(t, 'BAT0')).note).toBe('Battery disconnected');
  });
  it('one of two', () => {
    const r = lost(upsPlant(2), 'D1');
    expect(r).toMatchObject({ banksIn: 1, banksLost: 1, charge: null });
    expect(upsState(r)).toEqual({ state: 'On inverter', note: '1 of 2 batteries not known', normal: false });
  });
  it('nothing at all while it can only run on a battery that nobody knows', () => {
    const s = upsPlant(1);
    run(s, sw('I', 'open'), sw('B', 'open'));
    wait(s, 30);
    expect(ups(s).minutes).not.toBeNull();
    s.getState().feed({ BAT0: { state: 'unknown' } });
    expect(shown(s)).toBe('unknown');
  });
  it('holds for each device of the samples, in three states of the plant', async () => {
    let cases = 0;
    for (const f of ['data-hall-2n', 'server-room']) {
      const { doc } = parseOneLine(JSON.parse(readFileSync(new URL(`../../../samples/${f}.json`, import.meta.url), 'utf8'))) as { ok: true; doc: OneLine };
      const utilities = (s: Session, on: boolean) => run(s, ...doc.nodes.filter((n) => n.type === 'utility').map((n): Command => ({ cmd: 'utility.set', id: n.id, on })));
      const states: ((s: Session) => void)[] = [
        () => {},
        (s) => (utilities(s, false), s.getState().advance(3)),
        (s) => (utilities(s, false), s.getState().advance(8), utilities(s, true), s.getState().advance(3)),
      ];
      const batteries = new Set(doc.nodes.filter((n) => n.type === 'ups').flatMap((n) => banksOf(createSession(doc).getState().model, n.id).flatMap((b) => [b.id, ...b.path])));
      // a breaker that carries a load says so all the time
      const other = doc.nodes.filter((n) => n.type === 'breaker' && n.normal !== 'open' && !batteries.has(n.id)).at(-1)!.id;
      for (const before of states)
        for (const { id: target } of doc.nodes) {
          await breathe();
          // a minute until the devices are known, and an hour and a half until the charge is: worth it only where that is the question
          const s = watched(createSession(doc), other, before === states[0] && batteries.has(target) ? 5400 : 60);
          before(s);
          s.getState().feed({ [other]: { position: 'closed' }, [target]: { state: 'unknown' } });
          const t = s.getState();
          for (const n of doc.nodes) {
            const at = `${f}, ${target} unknown, ${n.id}`;
            const props = () => (n.type === 'ups' ? upsSpec : stsSpec).resolve({ model: t.model, ids: [n.id] }).props;
            if (n.type === 'sts' && !t.views[n.id]!.positionKnown) expect(readSts(t, n.id, props() as StsProps), at).toBe('unknown');
            if (n.type !== 'ups') continue;
            const r = readUps(t, n.id, props() as UpsProps);
            if (!t.views[n.id]!.positionKnown) expect(r, at).toBe('unknown');
            const path = banksOf(t.model, n.id).some((b) => t.views[b.id]!.tone === 'unknown' || b.path.some((x) => !t.plant.positionKnown(x)));
            if (!path || !r || r === 'unknown') continue;
            cases++;
            expect([r.charge, r.minutes, upsState(r).normal], at).toEqual([null, null, false]);
            expect(upsState(r).note, at).toMatch(/not known$/);
          }
        }
    }
    // with the utility off the whole display is unknown, so these are the cases on utility
    expect(cases).toBeGreaterThan(3);
  });
});

describe('what stands beside a UPS on its output', () => {
  it('a closed bypass whose position is lost does not turn the header back to normal', () => {
    const s = watched(upsPlant(1));
    run(s, sw('MB', 'closed'));
    s.getState().feed({ O: { position: 'closed' }, MB: { state: 'unknown' } });
    expect(upsState(ups(s))).toEqual({ state: 'On inverter', note: 'Parallel source not known', normal: false });
    // the breaker of the output leads to no other source while the bypass is open
    const t = watched(upsPlant(1), 'I');
    t.getState().feed({ I: { position: 'closed' }, O: { state: 'unknown' } });
    expect(upsState(ups(t))).toEqual({ state: 'On inverter', note: null, normal: true });
  });
  it('names another UPS as such, not as a bypass', () => {
    const s = plantOf(
      [
        { id: 'X', type: 'ups', rating: { v: 480, kva: 400 } },
        { id: 'Y', type: 'ups', rating: { v: 480, kva: 400 } },
        { id: 'OX', type: 'bus', rating: { v: 480 } },
        { id: 'OY', type: 'bus', rating: { v: 480 } },
        cb('T'),
      ],
      [
        ['M', 'X', 'input'],
        ['M', 'Y', 'input'],
        ['X', 'OX'],
        ['Y', 'OY'],
        ['OX', 'T'],
        ['T', 'OY'],
      ],
    );
    expect(upsState(ups(s)).note).toBe('In parallel with another UPS');
    watched(s, 'T');
    s.getState().feed({ T: { state: 'unknown' } });
    expect(upsState(ups(s)).note).toBe('Parallel source not known');
  });
  it('says nothing of its state when nobody knows whether the utility is back', () => {
    const s = upsPlant(1);
    run(s, sw('MB', 'closed'), { cmd: 'utility.set', id: 'U', on: false });
    wait(s, 5);
    expect(upsState(ups(s)).note).toBe('Input live from this UPS only');
    s.getState().feed({ U: { state: 'unknown' } });
    // it may be back, and then the UPS is on its inverter again
    expect(shown(s)).toBe('unknown');
  });
  it('shows the voltage of the output, not that of the input', () => {
    const at = (rating: object) =>
      ups(
        plantOf(
          [
            { id: 'X', type: 'ups', rating },
            { id: 'L', type: 'load', load: 'generic', rating: { kw: 10 } },
          ],
          [
            ['M', 'X', 'input'],
            ['X', 'L'],
          ],
        ),
      ).volts;
    expect([at({ v: 480, kva: 80 }), at({ v: 480, vSecondary: 208, kva: 80 })]).toEqual(['480 V', '208 V']);
  });
});

describe('display of a battery', () => {
  it('follows its own breaker, not the DC bus it shares', () => {
    const s = upsPlant(2);
    run(s, sw('D1', 'open'), sw('I', 'open'), sw('B', 'open'));
    wait(s, 30);
    expect(batteryState(battery(s, 'BAT0')).state).toBe('Discharging');
    expect(battery(s, 'BAT1').charge).toBe(100);
    expect(batteryState(battery(s, 'BAT1'))).toEqual({ state: 'Breaker open', note: 'Terminals live', normal: false });
  });
  it('says at 0 percent that its terminals are live', () => {
    const s = upsPlant(1);
    run(s, sw('I', 'open'), sw('B', 'open'));
    wait(s, 1500);
    expect(battery(s, 'BAT0').charge).toBe(0);
    expect(batteryState(battery(s, 'BAT0')).note).toBe('0 %, terminals live');
  });
  it('does not recharge with its breaker open', () => {
    const s = upsPlant(1);
    run(s, sw('I', 'open'), sw('B', 'open'));
    wait(s, 60);
    run(s, sw('D0', 'open'), sw('I', 'closed'));
    const before = battery(s, 'BAT0').charge;
    wait(s, 300);
    expect(battery(s, 'BAT0').charge).toBe(before);
  });
});

describe('display of a static switch', () => {
  const sts = (both: boolean) =>
    plantOf(
      [cb('A'), cb('C'), { id: 'X', type: 'sts', rating: { v: 480, a: 400 } }, { id: 'L', type: 'load', load: 'generic', rating: { kw: 100 } }],
      [
        ['M', 'A'],
        ['A', 'X', 's1'],
        ...(both
          ? ([
              ['M', 'C'],
              ['C', 'X', 's2'],
            ] as Wire[])
          : []),
        ['X', 'L'],
      ],
    );
  const read = (s: Session): StsReading => {
    const { model } = s.getState();
    return readSts(s.getState(), 'X', stsSpec.resolve({ model, ids: ['X'] }).props as StsProps) as StsReading;
  };
  it('a source that the document does not have is not lost', () => {
    expect(stsState(read(sts(false)))).toEqual({ state: 'Load on source 1', note: null, normal: true });
  });
  it('says nothing when the feed does not know the switch', () => {
    const s = sts(true);
    s.getState().feed({ X: { state: 'unknown' } });
    expect(read(s)).toBe('unknown');
  });
  it('a source without voltage is', () => {
    const s = sts(true);
    run(s, sw('C', 'open'));
    expect(stsState(read(s))).toEqual({ state: 'Load on source 1', note: 'Source 2 lost', normal: false });
  });
});

describe('display of a machine', () => {
  const at = (kw: number | null) =>
    plantOf(
      [cb('A'), { id: 'P', type: 'load', load: 'pump', ...(kw ? { rating: { kw } } : {}) }],
      [
        ['M', 'A'],
        ['A', 'P'],
      ],
    );
  const panel = (s: Session) => {
    const { views, model } = s.getState();
    return { work: workOf(views.P), ...workPanel(views.P, loadFacts(model, 'P')) };
  };
  it('runs only when it draws power', () => {
    const s = at(30);
    expect(panel(s)).toMatchObject({ work: 'running', state: 'Running' });
    run(s, { cmd: 'load.set', id: 'P', kw: 0 });
    const idle = panel(s);
    expect([idle.work, idle.state, idle.rows[0]]).toEqual(['no-load', 'No load', ['Power', '0 kW']]);
    expect(turns(idle.work)).toBe(false);
    run(s, sw('A', 'open'));
    expect(panel(s).work).toBe('stopped');
  });
  it('gives no power that the document does not have', () => {
    const p = panel(at(null));
    expect([p.work, p.rows[0]]).toEqual(['supplied', ['Power', 'Not in the document']]);
  });
  it('says neither running nor stopped when the feed does not know', () => {
    const s = at(30);
    s.getState().feed({ P: { state: 'unknown' } });
    expect(panel(s).work).toBe('unknown');
    s.getState().feed({ A: { state: 'unknown' } });
    expect(panel(s).work).not.toBe('stopped');
  });
});

describe('cabinet details', () => {
  it('a long tag keeps its end', () => {
    expect(shortTag('UPS-A')).toBe('UPS-A');
    const t = shortTag('CRITICAL-HALL-EAST-POWER-TRAIN-UNIT-UPS-1');
    expect(t).toHaveLength(20);
    expect(t.endsWith('UNIT-UPS-1')).toBe(true);
  });
  it('the cable plate stays clear of the caps of the lifting eyes', () => {
    // a cap stands 50 mm in from each side, 70 mm from the rear and 90 mm from the front, 16 mm round, and 8 mm stay free
    for (const kva of [80, 225, 400, 750, 1500]) {
      const s = plantOf(
        [
          { id: 'X', type: 'ups', rating: { v: 480, kva } },
          { id: 'L', type: 'load', load: 'generic' },
        ],
        [
          ['M', 'X', 'input'],
          ['X', 'L'],
        ],
      );
      const u = upsSpec.resolve({ model: s.getState().model, ids: ['X'] });
      const { cabinets, gland } = u.props as UpsProps;
      const d = u.size[2];
      for (const c of cabinets)
        for (const x of [c.x0 + 0.05, c.x1 - 0.05])
          for (const z of [-d / 2 + 0.07, d / 2 - 0.09]) {
            const gap = Math.max(Math.abs(x - gland.x) - gland.w / 2, Math.abs(z - gland.z) - gland.d / 2);
            expect(gap, `${kva} kVA`).toBeGreaterThan(0.024);
          }
    }
  });
  it('every sample shows a reading for each UPS, battery and static switch', () => {
    for (const f of ['data-hall-2n', 'server-room']) {
      const parsed = parseOneLine(JSON.parse(readFileSync(new URL(`../../../samples/${f}.json`, import.meta.url), 'utf8')));
      const s = createSession((parsed as { ok: true; doc: OneLine }).doc).getState();
      for (const u of listUnits(s.model)) {
        const id = u.ctx.ids[0]!;
        if (u.base === 'ups') expect(readUps(s, id, upsSpec.resolve(u.ctx).props as UpsProps)).toMatchObject({ mode: 'inverter' });
        if (u.base === 'sts') expect(readSts(s, id, stsSpec.resolve(u.ctx).props as StsProps)).toMatchObject({ active: 's1' });
        if (u.base === 'battery-cabinet') expect(batteryState(readBattery(s, id, batteryCabinetSpec.resolve(u.ctx).props as BatteryProps)).state).toBe('Ready');
      }
    }
  });
});
