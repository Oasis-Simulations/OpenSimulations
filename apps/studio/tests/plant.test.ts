import { describe, expect, it } from 'vitest';
import { createSession, type Session } from '@openline3d/session';
import { SAMPLES, sampleById } from '../src/doc/samples';
import { blankDocument } from '../src/doc/blank';
import { sortFile } from '../src/doc/files';
import { explain } from '../src/plant/reason';
import { canRun, changesSomething, runScenario, scenariosFor } from '../src/plant/scenarios';
import { checkText } from '../src/procedure/check';
import { parseOneLine, type Command, type OneLineInput } from '@openline3d/core';

const open = (id: string) => createSession(sampleById(id)!);
const say = (s: Session, id: string) => explain(s.getState(), s.getState().views[id]!);
const run = (s: Session, title: RegExp) => runScenario(s, scenariosFor(s.getState().model).find((x) => title.test(x.title))!);

describe('reasons', () => {
  const s = open('data-hall-2n');
  it('names the source and the nearest device', () => {
    expect(say(s, 'MSB-BUS-A')).toEqual({ word: 'Live', reason: 'Live from UTIL-A through 52-M-A.' });
    expect(say(s, 'ROW1').reason).toBe('Live from UPS-A through RPP1-A and UPS-B through RPP1-B.');
  });
  it('says why something is de-energized, and never more than the model knows', () => {
    s.getState().apply({ cmd: 'switch.set', id: '52-M-A', to: 'open' });
    expect(say(s, '52-M-A').reason).toBe('Line side live from UTIL-A through XFMR-A. The device is open.');
    expect(say(s, 'MSB-BUS-A')).toEqual({ word: 'De-energized', reason: 'No modelled source reaches it: 52-M-A is open.' });
    expect(say(s, 'UPS-A').reason).toMatch(/^On battery\. Input has no source: 52-M-A is open and GEN-A is not running\./);
    s.getState().reset();
  });
  it('explains every item of every sample, through a loss of power and back', () => {
    for (const d of SAMPLES) {
      const x = createSession(d);
      const all = () => {
        for (const id of Object.keys(x.getState().views)) {
          const e = say(x, id);
          expect(e.reason, id).toMatch(/\.$/);
          expect(`${e.word} ${e.reason}`, id).not.toMatch(/undefined|null|NaN|\bsafe\b|isolated| {2}|from \.|\.\./);
        }
      };
      all();
      for (const u of d.nodes.filter((n) => n.type === 'utility')) x.getState().apply({ cmd: 'utility.set', id: u.id, on: false });
      for (let i = 0; i < 20; i++) {
        x.getState().advance(1);
        all();
      }
    }
  });
});

describe('reasons for what is easy to get wrong', () => {
  it('a UPS that is off with a live output', () => {
    const s = open('data-hall-2n');
    const { apply } = s.getState();
    apply({ cmd: 'ups.set', id: 'UPS-A', to: 'bypass' });
    apply({ cmd: 'switch.set', id: 'MBB-A', to: 'closed' });
    apply({ cmd: 'ups.set', id: 'UPS-A', to: 'off' });
    expect(say(s, 'UPS-A').word).toBe('Backfed');
    expect(say(s, 'UPS-A').reason).toMatch(/^Inverter off, output live from the load side from UTIL-A through /);
  });
  it('a UPS without a supply, and an empty battery', () => {
    const s = open('data-hall-2n');
    const { apply, plant, advance } = s.getState();
    apply({ cmd: 'ups.set', id: 'UPS-A', to: 'off' });
    apply({ cmd: 'switch.set', id: 'UIM-A', to: 'open' });
    expect(s.getState().views['UPS-A']!.tone).toBe('split');
    expect(say(s, 'UPS-A')).toMatchObject({ word: 'Battery side live', reason: expect.stringMatching(/Its battery terminals are live\.$/) });
    plant.state.soc['BAT-A'] = 0;
    advance(0.1);
    expect(s.getState().views['BAT-A']!.tone).toBe('live');
    expect(say(s, 'BAT-A').word).toBe('Live');
    expect(say(s, 'BAT-A').reason).toMatch(/^A battery is live at its terminals at any charge\. This one is empty/);
  });
  it('a generator that runs up, and one that carries load', () => {
    const s = open('commercial-service');
    s.getState().apply({ cmd: 'utility.set', id: 'UTIL', on: false });
    for (let i = 0; i < 300; i++) {
      s.getState().advance(0.1);
      const g = s.getState().plant.state.generators['GEN-1']!;
      const e = say(s, 'GEN-1');
      // a set that turns has a voltage from the first turn, before its meter shows one
      expect(e.word, `${g.state} at ${g.rpm} rpm`).toBe(g.speed > 0 ? 'Live' : 'De-energized');
      if (g.kw > 0) expect(e.reason).not.toMatch(/no load|breaker open/i);
    }
    expect(say(s, 'GEN-1').reason).toBe('Running, on the bus.');
  });
  it('what nobody knows names the thing it hangs on', () => {
    const s = open('industrial-mv');
    s.getState().feed({ '52-M1': { position: 'open' }, '52-T': { position: 'open' } });
    s.getState().feed({ '52-M1': { position: 'open' } });
    // the first message says nothing about the time before it, so 52-M2 may stand anywhere. This test is about 52-T.
    s.getState().takeAsIs();
    expect(say(s, 'MVS-BUS1')).toEqual({ word: 'Unknown', reason: 'It depends on 52-T, and nobody knows the state of that now.' });
    expect(say(s, '52-T').reason).toBe('The last reading of 52-T says open, and it is too old to use. Its load side is live from UTIL-2 through 52-M2.');
  });
  it('the word of a feed is named as such', () => {
    const s = open('commercial-service');
    s.getState().apply({ cmd: 'switch.set', id: 'M1', to: 'open' });
    s.getState().feed({ 'MSB-BUS': { state: 'energized' } });
    expect(say(s, 'F7').reason).toMatch(/^Live from .*, which the live feed reports as energized/);
    expect(say(s, 'MSB-BUS')).toMatchObject({ word: 'Live', reason: expect.stringMatching(/finds no source/) });
  });
});

describe('a reason names what is missing or in the way', () => {
  const after = (id: string, ...steps: (Command | number)[]) => {
    const s = open(id);
    for (const c of steps)
      if (typeof c === 'number') s.getState().advance(c);
      else expect(s.getState().apply(c).ok, JSON.stringify(c)).toBe(true);
    return s;
  };
  const lost: Command = { cmd: 'utility.set', id: 'UTIL', on: false };
  it('a transfer switch in manual, although another source is live', () => {
    const s = after('server-room', { cmd: 'ats.mode', id: 'ATS-1', to: 'manual' }, lost, 1800);
    expect(s.getState().views['GEN-1']!.tone).toBe('live');
    expect(say(s, 'CRAH-1').reason).toBe('No modelled source reaches it: ATS-1 is in manual on its normal side.');
    expect(say(s, 'ATS-1').reason).toMatch(/but the switch is in manual on its normal side\.$/);
    // the racks are dark by now, so not everything runs on
    expect(s.getState().solution.findings.find((f) => f.code === 'utility-lost')!.text).toBe('UTIL is off.');
  });
  it('a generator that has run for long behind an open breaker', () => {
    const s = after('server-room', { cmd: 'switch.set', id: 'GCB', to: 'open' }, { cmd: 'gen.auto', id: 'GEN-1' }, 0.1, lost, 1800);
    expect(say(s, 'CRAH-1').reason).toBe('No modelled source reaches it: UTIL is off and GEN-1 runs, but GCB is open.');
    expect(say(s, 'GEN-1').reason).toBe('Running without load, and GCB is open.');
  });
  it('a lost utility whose racks are dark behind a UPS', () => {
    const s = after('server-room', { cmd: 'ups.set', id: 'UPS-1', to: 'off' }, { cmd: 'ups.set', id: 'UPS-2', to: 'off' }, lost, 60);
    expect(s.getState().views['ROW-1']!.tone).toBe('dead');
    expect(say(s, 'ROW-1').reason).toBe('No modelled source reaches it: UPS-1 is turned off and UPS-2 is turned off.');
    expect(s.getState().solution.findings.find((f) => f.code === 'utility-lost')!.text).toBe('UTIL is off. Only a part of what it feeds runs on GEN-1.');
  });
  it('a UPS whose battery breaker is open has no live battery side', () => {
    const s = after('data-hall-2n', { cmd: 'switch.set', id: 'BCB-A', to: 'open' }, { cmd: 'switch.set', id: 'UIM-A', to: 'open' }, 1);
    expect(say(s, 'UPS-A').word).toBe('De-energized');
    expect(say(s, 'UPS-A').reason).toBe('Inverter off. Input has no source: UIM-A is open. It has no battery in circuit.');
  });
  it('a UPS that waits for its input, and one that walks in', () => {
    const s = after('server-room', lost, 12);
    expect(say(s, 'UPS-1').reason).toBe('On battery. Input is live from GEN-1 through E1. It takes the input when that has been good for 10 s.');
    s.getState().advance(9);
    expect(say(s, 'UPS-1').reason).toBe('On inverter. Input is live from GEN-1 through E1. The input takes the load over from the battery step by step.');
    expect(say(s, 'UPS-2').reason).toMatch(/It takes the input when the UPS before it on the same generator has taken its load\.$/);
    s.getState().advance(20);
    expect(say(s, 'UPS-2').reason).toBe('On inverter. Input is live from GEN-1 through E2.');
  });
  it('an item without a source in the drawing', () => {
    const d = structuredClone(blankDocument()) as OneLineInput;
    d.nodes.push({ id: 'LONE', type: 'panel' });
    const r = parseOneLine(d);
    if (!r.ok) throw new Error('not a document');
    const s = createSession(r.doc);
    expect(say(s, 'LONE')).toEqual({ word: 'Unknown', reason: 'No source is drawn for it.' });
  });
  it('an automatic device whose supply nobody knows', () => {
    const s = open('data-hall-2n');
    s.getState().feed({ '52-M-A': { position: 'closed' } });
    s.getState().feed({ '52-M-A': { state: 'unknown' } });
    s.getState().advance(60);
    expect(say(s, 'GEN-A')).toEqual({ word: 'Unknown', reason: 'It depends on 52-M-A, and nobody knows the state of that now.' });
  });
});

describe('scenarios', () => {
  it('every command of every sample is one the plant knows', () => {
    for (const d of SAMPLES) {
      const model = createSession(d).getState().model;
      expect(scenariosFor(model).length).toBeGreaterThan(2);
      for (const x of scenariosFor(model)) for (const id of [x.focus, ...x.commands.map((c) => c.id)]) expect(model.nodes.has(id), id).toBe(true);
    }
  });
  it('lose A: the racks stay up, the generator takes over', () => {
    const s = open('data-hall-2n');
    expect(run(s, /Lose utility A/).ok).toBe(true);
    expect(s.getState().selected).toBe('ATS1-A');
    expect(s.getState().views['ROW1']!.tone).toBe('live');
    s.getState().advance(30);
    expect(s.getState().plant.state.ats['ATS1-A']!.position).toBe('emergency');
    expect(run(s, /Restore utility A/).ok).toBe(true);
    s.getState().advance(60);
    expect(s.getState().plant.state.ats['ATS1-A']!.position).toBe('normal');
  });
  it('the bypass against the inverter is reported', () => {
    const s = open('data-hall-2n');
    run(s, /maintenance bypass/);
    expect(s.getState().solution.findings.some((f) => f.code === 'inverter-parallel')).toBe(true);
  });
  it('the UPS output breaker leaves the racks on one cord', () => {
    const s = open('data-hall-2n');
    run(s, /UPS A output/);
    expect(s.getState().solution.findings.filter((f) => f.code === 'load-one-feed')).toHaveLength(4);
  });
  it('feeds a bus through the tie in the order that the interlock allows', () => {
    const s = open('industrial-mv');
    expect(run(s, /through the tie/)).toMatchObject({ ok: true });
    expect(s.getState().solution.nodes['USS-BUS1']!.sources).toEqual(['UTIL-2']);
  });
  it('offers only what the plant takes: each scenario works when it is offered', () => {
    for (const d of SAMPLES)
      for (const x of scenariosFor(createSession(d).getState().model)) {
        const s = createSession(d);
        expect(canRun(s.getState(), x), x.title).toBe(true);
        if (changesSomething(s.getState().plant, x)) expect(runScenario(s, x), x.title).toEqual({ ok: true });
      }
    const s = open('data-hall-2n');
    const bypass = scenariosFor(s.getState().model).find((x) => x.id === 'open-mib-a')!;
    s.getState().apply({ cmd: 'switch.set', id: 'MIB-A', to: 'open' });
    expect(canRun(s.getState(), bypass)).toBe(false);
  });
  it('makes its own for a document it has never seen', () => {
    expect(scenariosFor(createSession(blankDocument()).getState().model).map((x) => x.title)).toEqual(['Lose UTIL', 'Restore UTIL', 'Open M1']);
  });
});

describe('small things', () => {
  it('the new document is a valid one', () => expect(parseOneLine(blankDocument()).ok).toBe(true));
  it('compares a step with the model in words', () => {
    expect(checkText('52-M-A', { position: 'closed', tone: 'live', positionKnown: true, lineState: 'live' }, 'open', false)).toBe(
      'The model shows 52-M-A closed. The step expects open.',
    );
    expect(checkText('M1', { position: 'open', tone: 'split', positionKnown: true, lineState: 'live' }, 'dead', false)).toBe(
      'The model shows M1 live on its line side. The step expects de-energized.',
    );
    expect(checkText('UPS-A', { position: null, tone: 'live', positionKnown: true, lineState: 'live' }, 'on-bypass', false, 'inverter')).toBe(
      'The model shows UPS-A on inverter. The step expects on bypass.',
    );
    expect(checkText('STS-1', { position: null, tone: 'live', positionKnown: true, lineState: 'live' }, 'on-source-2', true, 's2')).toBe(
      'The model shows STS-1 on source 2, as the step expects.',
    );
  });
  it('sorts files by type and size', () => {
    expect(sortFile({ name: 'E-601.PDF', size: 10 })).toMatchObject({ ok: true, kind: 'one-line' });
    expect(sortFile({ name: 'site.ifc', size: 10 })).toMatchObject({ ok: true, kind: 'building' });
    for (const f of [
      { name: 'a.dwg', size: 1 },
      { name: 'a.exe', size: 1 },
      { name: 'a.pdf', size: 0 },
      { name: 'a.pdf', size: 1e9 },
      { name: 'noext', size: 1 },
    ])
      expect(sortFile(f).ok).toBe(false);
  });
});
