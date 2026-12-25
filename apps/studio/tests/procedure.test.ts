import { describe, expect, it } from 'vitest';
import { EXPECT_STATES, NODE_TYPES, parseOneLine, type Command, type OneLine } from '@openline3d/core';
import { createSession, expectation } from '@openline3d/session';
import { startProcedure, takeJson } from '../src/app/actions';
import { EXAMPLE } from '../src/app/example';
import { embedKeys } from '../src/app/shortcuts';
import { createStudio } from '../src/app/studio';
import { sampleById, SAMPLES } from '../src/doc/samples';
import { tally } from '../src/dock/tally';
import { EXPECT, expectable, kindOf, orders } from '../src/procedure/check';
import { strays, wayOn } from '../src/procedure/start';

const after = (id: string, ...commands: Command[]) => {
  const s = createSession(sampleById(id)!);
  for (const c of commands) expect(s.getState().apply(c).ok, JSON.stringify(c)).toBe(true);
  return s;
};

describe('what a step can expect', () => {
  it('fits the kind of the item, and power fits all of them', () => {
    expect(expectable('ats')).toEqual(['on-normal', 'on-emergency', 'energized', 'dead']);
    expect(expectable('sts')).toEqual(['on-source-1', 'on-source-2', 'energized', 'dead']);
    expect(expectable('ups')).toEqual(['on-inverter', 'on-battery', 'on-bypass', 'energized', 'dead']);
    for (const t of ['breaker', 'switch', 'fuse'] as const) expect(expectable(t)).toEqual(['closed', 'open', 'energized', 'dead']);
    expect(expectable('load')).toEqual(['energized', 'dead']);
  });
  it('covers every state of the format, each with a word of its own', () => {
    expect(new Set(NODE_TYPES.flatMap(expectable))).toEqual(new Set(EXPECT_STATES));
    expect(new Set(Object.values(EXPECT)).size).toBe(EXPECT_STATES.length);
  });
  it('one of the own states of an item is met in a plant as drawn, and never two', () => {
    for (const d of SAMPLES) {
      const s = createSession(d).getState();
      for (const n of d.nodes) {
        const own = expectable(n.type).slice(0, -2);
        const met = own.filter((state) => expectation(s, { id: '1', target: n.id, title: 'x', expect: { id: n.id, state } }) === 'met');
        expect(met.length, `${d.id} ${n.id}`).toBe(own.length ? 1 : 0);
      }
    }
  });
});

describe('the steps of the samples', () => {
  /** What a person does at each step that asks for something, and how long the plant then needs. */
  const WORK: Record<string, { do: Command[]; s?: number }> = {
    'ups-a-mbp 3': { do: [{ cmd: 'ups.set', id: 'UPS-A', to: 'bypass' }] },
    'ups-a-mbp 5': { do: [{ cmd: 'switch.set', id: 'MBB-A', to: 'closed' }] },
    'ups-a-mbp 6': { do: [{ cmd: 'switch.set', id: 'MIB-A', to: 'open' }] },
    'mtm-walk 3': { do: [{ cmd: 'utility.set', id: 'UTIL-1', on: false }] },
    'sts-walk 3': { do: [{ cmd: 'sts.transfer', id: 'STS-1', to: 's2' }] },
    'sts-walk 4': { do: [{ cmd: 'switch.set', id: 'E1', to: 'open' }] },
  };
  const all = SAMPLES.flatMap((d) => d.procedures.map((p) => [`${d.id}, ${p.title}`, d, p] as const));
  /** the plant at each step after the work of all steps up to there, without the step `but` */
  const walk = (d: OneLine, p: OneLine['procedures'][number], look: (step: (typeof p.steps)[number], met: boolean) => void, but?: string) => {
    const s = createSession(d);
    for (const step of p.steps) {
      if (step.id !== but) for (const c of WORK[`${p.id} ${step.id}`]?.do ?? []) expect(s.getState().apply(c).ok, `${p.id} ${step.id}`).toBe(true);
      // some steps wait for the plant
      if (kindOf(step) === 'wait') s.getState().advance(15);
      look(step, expectation(s.getState(), step) === 'met');
    }
  };
  it.each(all)('%s: every step expects something, and shows it when the work is done', (_, d, p) => {
    walk(d, p, (step, met) => expect(met, `step ${step.id}, ${step.title}`).toBe(true));
  });
  it.each(all)('%s: a step whose text names an operation is not met when that was not done', (_, d, p) => {
    for (const { id, title, note } of p.steps) {
      const asks = kindOf({ title }) === 'do' || orders(note ?? '');
      expect(asks, `${p.id} ${id}: the text and the list in this test`).toBe(!!WORK[`${p.id} ${id}`]);
      if (asks) walk(d, p, (step, met) => step.id === id && expect(met, `step ${id}, ${title}`).toBe(false), id);
    }
  });
  const work = all.filter(([, , p]) => p.steps.some((x) => WORK[`${p.id} ${x.id}`]));
  it.each(work)('%s: pressing Next alone never matches a step that describes a change', (_, d, p) => {
    expect.hasAssertions();
    const s = createSession(d);
    s.getState().advance(60);
    for (const step of p.steps.slice(p.steps.findIndex((x) => WORK[`${p.id} ${x.id}`]))) {
      // what is as drawn, and says no more than that
      if (/ is (open|closed)$/.test(step.title)) continue;
      expect(expectation(s.getState(), step), `step ${step.id}, ${step.title}`).toBe('not-met');
    }
  });
  it('tells an order from a thing and from what happens by itself', () => {
    const kind = (title: string) => kindOf({ title });
    for (const t of ['Close MBB-A', 'Then open the tie', 'Check the UPS and set it to bypass', 'CLOSE 52-1', 'Rack the breaker out', 'Transfer to source 2'])
      expect(kind(t), t).toBe('do');
    for (const t of ['Main 1 opens after the time delay', 'The tie closes and bus 1 comes back']) expect(kind(t), t).toBe('wait');
    for (const t of [
      'Transfer switch for the critical load',
      'Rack row 1',
      'Switch 12 is closed',
      'The tie is open',
      'Static bypass input is closed',
      'Switchgear A',
      'Open is the normal position',
    ])
      expect(kind(t), t).toBe('look');
  });
});

describe('where a procedure starts', () => {
  it('no sample strays from itself, also after a minute', () => {
    for (const d of SAMPLES) {
      const s = createSession(d);
      expect(strays(s.getState()), d.id).toEqual([]);
      s.getState().advance(60);
      expect(strays(s.getState()), d.id).toEqual([]);
    }
  });
  it('names what somebody switched, and what that did', () => {
    expect(strays(after('commercial-service', { cmd: 'switch.set', id: 'M1', to: 'open' }).getState())).toContain('M1 is open');
    const lost = after('commercial-service', { cmd: 'utility.set', id: 'UTIL', on: false });
    lost.getState().advance(60);
    expect(strays(lost.getState()).join('. ')).toMatch(/is off.*on the emergency source.*not standing by/);
    lost.getState().reset();
    expect(strays(lost.getState())).toEqual([]);
  });
  it('leaves out a device that follows a feed: nothing here can put it back', () => {
    const s = createSession(sampleById('commercial-service')!);
    s.getState().feed({ M1: { position: 'open' } });
    expect(strays(s.getState()).join()).not.toMatch(/M1/);
  });
  it('asks before it starts from a plant that was switched, and starts at once from one that was not', () => {
    const doc: OneLine = { ...sampleById('commercial-service')!, procedures: [{ id: 'p', title: 'Walk', steps: [{ id: '1', target: 'M1', title: 'Look' }] }] };
    const studio = createStudio(doc, true);
    startProcedure(studio, 'p');
    expect(studio.session.getState().procedure?.index).toBe(0);
    studio.session.getState().stopProcedure();
    studio.session.getState().apply({ cmd: 'switch.set', id: 'M1', to: 'open' });
    startProcedure(studio, 'p');
    expect(studio.session.getState().procedure).toBeNull();
    expect(studio.ui.getState()).toMatchObject({ asked: 'p', tab: 'procedure' });
  });
});

describe('the example in the help', () => {
  it('is ten lines, opens as it is, and has nothing wrong with it', () => {
    expect(EXAMPLE.split('\n')).toHaveLength(10);
    expect(EXAMPLE).not.toMatch(/"edges": \[\{ "id"/);
    const r = parseOneLine(JSON.parse(EXAMPLE));
    expect(r.ok && r.doc.edges.map((e) => e.id)).toEqual(['UTILITY>DP1-MAIN', 'DP1-MAIN>DP1-BUS', 'DP1-BUS>DP1-1', 'DP1-1>PUMP-1']);
    if (!r.ok) return;
    const s = createSession(r.doc).getState();
    expect(s.views['PUMP-1']!.tone).toBe('live');
    const t = tally({ doc: s.doc, model: s.model, findings: s.solution.findings, issues: s.issues, notes: [], faults: [] });
    expect([t.critical, t.warning]).toEqual([0, 0]);
  });
  it('a new document runs at the normal speed, whatever the one before did', () => {
    const studio = createStudio(sampleById('commercial-service')!, true);
    studio.session.getState().setSpeed(20);
    takeJson(studio, 'example.json', EXAMPLE);
    expect(studio.session.getState().doc.name).toBe('My shop');
    expect(studio.session.getState().speed).toBe(1);
  });
});

describe('two items with one tag', () => {
  it('give two remarks that can be told apart', () => {
    const doc = {
      ...JSON.parse(EXAMPLE),
      nodes: [
        { id: 'UTILITY', type: 'utility', rating: { v: 480 } },
        { id: 'DP1-BUS', type: 'bus', in: 'DP1' },
        { id: 'F1', type: 'breaker', in: 'DP1' },
        { id: 'F2', type: 'breaker', in: 'DP1' },
        ...['A', 'B', 'C', 'D'].map((x) => ({ id: `M-${x}`, tag: 'SIZE 1', type: 'load', load: 'motor' })),
      ],
      edges: [
        { from: 'UTILITY', to: 'DP1-BUS' },
        { from: 'DP1-BUS', to: 'F1' },
        { from: 'DP1-BUS', to: 'F2' },
        { from: 'F1', to: 'M-A' },
        { from: 'F2', to: 'M-B' },
        { from: 'F2', to: 'M-C' },
      ],
    };
    const r = parseOneLine(doc);
    if (!r.ok) throw new Error(r.issues.map((i) => i.text).join());
    const s = createSession(r.doc).getState();
    const t = tally({ doc: s.doc, model: s.model, findings: s.solution.findings, issues: s.issues, notes: [], faults: [] });
    const lines = t.drawing.filter((x) => x.text.startsWith('No power is given for SIZE 1')).map((x) => x.text);
    expect(lines).toHaveLength(4);
    expect(new Set(lines).size).toBe(4);
    expect(lines[0]).toMatch(/This is the one fed from F1\.$/);
    expect(lines[1]).toMatch(/This is the one fed from F2, id M-B\.$/);
    expect(lines[3]).toMatch(/This is the one with the id M-D\.$/);
  });
});

describe('the keys of an embed', () => {
  it('belong to something that is on the screen', () => {
    const room = embedKeys(new Set(['room']), 'both');
    expect(room.has('u') && room.has('v') && room.has('Escape')).toBe(true);
    // no search field, no help and no clock there
    for (const k of ['/', '?', 'p', 'n', 'i']) expect(room.has(k), k).toBe(false);
    expect(embedKeys(new Set(['room']), 'drawing').has('u')).toBe(false);
    expect([...embedKeys(new Set(), 'room')]).toEqual(['Escape']);
  });
});

describe('the way on from a step that is not met', () => {
  const d = SAMPLES.find((x) => x.procedures.some((p) => p.id === 'ups-a-mbp'))!;
  const p = d.procedures.find((x) => x.id === 'ups-a-mbp')!;
  const at = (id: string) => p.steps.findIndex((x) => x.id === id);
  it('is the step before that nobody did, and not the plant as drawn', () => {
    const s = createSession(d).getState();
    expect(wayOn(s, p, p.steps.length - 1)).toEqual({ step: at('3') });
    s.apply({ cmd: 'ups.set', id: 'UPS-A', to: 'bypass' });
    expect(wayOn(s, p, p.steps.length - 1)).toEqual({ step: at('5') });
  });
  it('is the plant as drawn where somebody switched it before the first operation, and only then', () => {
    const first = p.steps[0]!;
    const s = createSession(d);
    expect(wayOn(s.getState(), p, 0)).toBeNull();
    const x = first.expect!;
    expect(x).toBeDefined();
    s.getState().apply({ cmd: 'ups.set', id: 'UPS-A', to: 'bypass' });
    s.getState().apply({ cmd: 'switch.set', id: 'UIB-A', to: 'open' });
    const look = { ...p, steps: [{ id: '1', target: 'UPS-A', title: 'UPS-A is on its inverter', expect: { id: 'UPS-A', state: 'on-inverter' as const } }, ...p.steps] };
    expect(wayOn(s.getState(), look, 0)).toBe('normal');
    // a step that the plant as drawn does not meet either has nothing to win from it
    const other = { ...look, steps: [{ id: '1', target: 'UPS-A', title: 'UPS-A is on bypass', expect: { id: 'UPS-A', state: 'on-battery' as const } }] };
    expect(wayOn(s.getState(), other, 0)).toBeNull();
  });
});
