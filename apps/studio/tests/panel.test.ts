import { describe, expect, it } from 'vitest';
import type { Command } from '@openline3d/core';
import { createSession } from '@openline3d/session';
import { SAMPLES, sampleById } from '../src/doc/samples';
import { operationOf } from '../src/inspector/commands';
import { currentText, levelOf, loadOf, outputVolts, powerGiven } from '../src/inspector/load';
import { groupWord, lineupReason } from '../src/inspector/lineup';
import { changesSomething, runScenario, scenariosFor } from '../src/plant/scenarios';

const open = (id: string, ...commands: Command[]) => {
  const s = createSession(sampleById(id)!);
  for (const c of commands) s.getState().apply(c);
  return s;
};
const lineup = (s: ReturnType<typeof open>, id: string) => {
  const x = s.getState();
  return { word: groupWord(x.groups[id]!), why: lineupReason(x.model, x.model.assemblies.get(id)!, x.views, x.groups[id]!) };
};

describe('a lineup in words', () => {
  it('one dead bus of two is not a dead lineup', () => {
    const r = lineup(open('industrial-mv', { cmd: 'switch.set', id: '52-M1', to: 'open' }), 'MVS');
    expect(r.word).toBe('Partly live');
    expect(r.why).toEqual(['MVS bus 2 is live.', 'MVS bus 1 is de-energized.', 'The line side of 52-M1 is live.']);
  });
  it('names the live line side of an open main', () => {
    const r = lineup(open('commercial-service', { cmd: 'switch.set', id: 'M1', to: 'open' }), 'MSB');
    expect(r.word).toBe('Partly live');
    expect(r.why).toContain('The line side of M1 is live.');
  });
  it('says dead only when nothing in it is live, in every sample and with every device open', () => {
    for (const d of SAMPLES) {
      const s = createSession(d);
      for (const id of Object.keys(s.getState().plant.state.switches)) {
        s.getState().apply({ cmd: 'switch.set', id, to: 'open' });
        const { model, views, groups } = s.getState();
        for (const a of model.assemblies.values()) {
          const live = [...a.buses, ...a.devices].some((x) => views[x]!.line || views[x]!.load);
          if (live) expect(groupWord(groups[a.id]!), `${d.id} ${id} ${a.id}`).not.toMatch(/De-energized/);
          if (groups[a.id]!.tone === 'split') expect(lineupReason(model, a, views, groups[a.id]!).length, `${d.id} ${id} ${a.id}`).toBeGreaterThan(0);
        }
      }
    }
  });
});

describe('the state is a word, a command is a verb', () => {
  it('for every item of every sample, before and after each command', () => {
    const verb = /^(Open|Close|Trip|Reset|Rack|Switch|Start|Stop|Set|Transfer) /;
    for (const d of SAMPLES) {
      const s = createSession(d);
      for (const id of s.getState().model.nodes.keys()) {
        const { model, plant } = s.getState();
        const op = operationOf(model, plant, id);
        if (!op) continue;
        expect(op.now).not.toMatch(verb);
        for (const o of op.offers) expect(o.text).toMatch(verb);
        const first = op.offers[0]!;
        const r = s.getState().apply(first.command);
        // what the panel offers first is something the plant can do
        expect(r, `${d.id} ${id} ${first.text}`).toMatchObject({ ok: true });
        expect(operationOf(model, plant, id), `${d.id} ${id} ${first.text}`).not.toEqual(op);
        s.getState().reset();
      }
    }
  });
  it('a closed breaker reads Closed and offers to open it', () => {
    const s = open('data-hall-2n').getState();
    expect(operationOf(s.model, s.plant, '52-M-A')).toMatchObject({ now: 'Closed', offers: [{ text: 'Open the breaker' }, { text: 'Trip it' }] });
  });
});

it('the control of a load reaches its rating and half more, however small that is', () => {
  for (const rated of [0.0005, 0.02, 0.2, 1, 3, 12, 100, 750]) {
    const { max, step } = levelOf(rated);
    expect(max, `${rated}`).toBeGreaterThanOrEqual(rated);
    expect(step, `${rated}`).toBeGreaterThan(0);
    expect(step, `${rated}`).toBeLessThanOrEqual(max);
  }
  expect(levelOf(0.2)).toEqual({ max: 0.3, step: 0.01 });
  expect(levelOf(100)).toEqual({ max: 150, step: 1 });
});

describe('scenarios of the samples', () => {
  for (const d of SAMPLES)
    it(`${d.name}: each one does something, settles, and is undone in one step`, () => {
      const drawn = createSession(d).getState();
      const list = scenariosFor(drawn.model);
      expect(list.length).toBeGreaterThan(1);
      for (const x of list) {
        const s = createSession(d);
        const before = list.find((y) => x.commands.every((c) => y.commands.some((b) => b.id === c.id && b.cmd === c.cmd && JSON.stringify(b) !== JSON.stringify(c))));
        // a "restore" needs its loss first
        if (!changesSomething(s.getState().plant, x)) {
          expect(before, x.title).toBeDefined();
          expect(runScenario(s, before!).ok).toBe(true);
          s.getState().advance(60);
        }
        expect(runScenario(s, x), x.title).toMatchObject({ ok: true });
        s.getState().advance(120);
        const at = JSON.stringify([s.getState().plant.state.switches, s.getState().plant.state.ats]);
        s.getState().advance(60);
        expect(JSON.stringify([s.getState().plant.state.switches, s.getState().plant.state.ats]), `${x.title} settles`).toBe(at);
        s.getState().reset();
        expect(s.getState().plant.state, x.title).toEqual(drawn.plant.state);
        expect(Object.values(s.getState().views).map((v) => [v.id, v.tone])).toEqual(Object.values(drawn.views).map((v) => [v.id, v.tone]));
      }
    });
});

describe('the current in a panel', () => {
  it('is not called 0 A where the one-line gives no voltage', () => {
    const doc = structuredClone(sampleById('commercial-service')!);
    for (const x of [...doc.nodes, ...doc.assemblies]) if (x.rating) for (const k of ['v', 'vSecondary'] as const) delete (x.rating as Record<string, unknown>)[k];
    const v = createSession(doc).getState().views['MSB-BUS']!;
    expect(v.kw).toBeGreaterThan(0);
    expect(currentText(v)).toBe('no voltage given');
    expect(currentText(createSession(sampleById('commercial-service')!).getState().views['MSB-BUS']!)).toMatch(/\d A$/);
  });
});

describe('what the one-line does not give', () => {
  it('a voltage of a generator is a share of its rated one, and without that there is no figure', () => {
    expect(outputVolts(480, 480)).toBe('480 V');
    expect(outputVolts(240, 13800)).toBe('6.9 kV');
    for (const none of [0, null, undefined]) expect(outputVolts(480, none)).toBe('no voltage given');
  });
  it('a load without a power: no sum of what is asked for, until somebody sets one', () => {
    const doc = structuredClone(sampleById('data-hall-2n')!);
    delete doc.nodes.find((n) => n.id === 'ROW1')!.rating!.kw;
    const s = createSession(doc);
    const sums = () => loadOf(s.getState().model, s.getState().plant.state.loads, s.getState().views);
    expect(powerGiven(s.getState().model, 'ROW1', 0)).toBe(false);
    expect(powerGiven(s.getState().model, 'ROW2', 0)).toBe(true);
    expect(sums()).toMatchObject({ asked: null, hazy: true, open: [{ id: 'ROW1' }] });
    expect(sums().served).toBeGreaterThan(0);
    s.getState().apply({ cmd: 'load.set', id: 'ROW1', kw: 100 });
    expect(sums()).toMatchObject({ hazy: false, open: [] });
    expect(sums().asked).toBeCloseTo(sums().served, 3);
  });
});
