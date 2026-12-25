import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseOneLine, type ExpectState } from '@openline3d/core';
import { createSession, expectation, groupView } from '../src/index';

const open = (id: string) => {
  const r = parseOneLine(JSON.parse(readFileSync(new URL(`../../../samples/${id}.json`, import.meta.url), 'utf8')));
  if (!r.ok) throw new Error(id);
  return createSession(r.doc);
};

describe('session', () => {
  it('waits after a gap in the feed, and ends that when a person takes the readings as they are', () => {
    const s = open('server-room');
    const g = () => s.getState();
    g().feed({ E1: { position: 'closed' } });
    g().feed({ E1: { position: 'open', stale: true } });
    g().advance(5);
    g().feed({ E1: { position: 'closed' } });
    expect(g().plant.catchingUp).toBe(true);
    expect(g().views['UPS-1']!.positionKnown).toBe(false);
    expect(g().solution.findings.filter((f) => f.code === 'state-unknown')).toHaveLength(1);
    const tick = g().tick;
    g().takeAsIs();
    expect(g().tick).toBeGreaterThan(tick);
    expect(g().plant.catchingUp).toBe(false);
    expect(g().views['UPS-1']!).toMatchObject({ positionKnown: true, tone: 'live' });
    expect(g().solution.findings.filter((f) => f.code === 'state-unknown')).toEqual([]);
    // what a person decided stands in the list of events
    expect(g().events.filter((e) => /Taken as it is shown/.test(e.text))).toHaveLength(1);
  });
  it('shows a lineup live when only the output of a transfer switch in it is live', () => {
    const { model, views } = open('server-room').getState();
    const asm = { ...[...model.assemblies.values()][0]!, buses: [], devices: ['ATS-1'] };
    const as = (lineState: 'dead' | 'unknown', loadState: 'live' | 'unknown') => groupView(asm, { 'ATS-1': { ...views['ATS-1']!, tone: 'live', lineState, loadState } }, undefined);
    expect(as('dead', 'live')).toMatchObject({ live: 1, total: 1, tone: 'live' });
    expect(as('unknown', 'live')).toMatchObject({ live: 1, unknown: 0, tone: 'live' });
    expect(as('dead', 'unknown')).toMatchObject({ live: 0, unknown: 1, tone: 'unknown' });
  });
  it('lists the remarks about the document, those of the check and those of the model', () => {
    const { doc } = open('server-room').getState();
    const r = parseOneLine({
      ...doc,
      edges: doc.edges.map((e) => (e.to === 'DM' ? { ...e, port: 'normal' } : e)),
      nodes: doc.nodes.map((n) => (n.id === 'CU-1' ? { ...n, rating: { v: 208, kw: 22 } } : n)),
    });
    if (!r.ok) throw new Error('not read');
    expect(
      createSession(r.doc)
        .getState()
        .issues.map((i) => i.code),
    ).toEqual(['port-ignored', 'voltage-mismatch']);
  });
  it('gives both panes one view per item and keeps the ones that did not change', () => {
    const s = open('data-hall-2n');
    const before = s.getState().views;
    s.getState().apply({ cmd: 'switch.set', id: '52-P1-A', to: 'open' });
    const after = s.getState().views;
    expect(after['52-P1-A']).toMatchObject({ tone: 'split', position: 'open', line: true, load: false });
    expect(after['PDU1-A']!.tone).toBe('dead');
    expect(after['CHWP-B']).toBe(before['CHWP-B']);
    expect(after['PDU2-B']!.tone).toBe('live');
  });
  it('distinguishes commas in one source id from a list of sources when restoring views', () => {
    const names = ['a,b', 'a', 'b'];
    const result = parseOneLine({
      schema: 'open-line-3d/1',
      id: 'supply',
      name: 'Supply',
      nodes: [...names.map((id) => ({ id, type: 'utility', syncGroup: 'grid' })), { id: 'bus', type: 'bus' }],
      edges: names.map((from) => ({ from, to: 'bus' })),
    });
    if (!result.ok) throw new Error('Invalid supply document');
    const s = createSession(result.doc);
    const restore = (single: boolean) =>
      s.getState().restore({
        ...s.getState().plant.snapshot(),
        utilities: { 'a,b': single, a: !single, b: !single },
      });
    restore(true);
    expect(s.getState().views.bus!.sources).toEqual(['a,b']);
    restore(false);
    expect(s.getState().solution.nodes.bus!.sources).toEqual(['a', 'b']);
    expect(s.getState().views.bus!.sources).toEqual(['a', 'b']);
  });

  it('does not wake subscribers while nothing happens', () => {
    const s = open('commercial-service');
    let n = 0;
    s.subscribe(() => n++);
    for (let i = 0; i < 50; i++) s.getState().advance(0.1);
    expect(n).toBe(0);
    s.getState().apply({ cmd: 'utility.set', id: 'UTIL', on: false });
    for (let i = 0; i < 50; i++) s.getState().advance(0.1);
    expect(n).toBeGreaterThan(40);
  });
  it('reports a refusal', () => {
    const s = open('industrial-mv');
    expect(s.getState().apply({ cmd: 'switch.set', id: '52-T', to: 'closed' }).ok).toBe(false);
    expect(s.getState().refused).toMatchObject({ id: '52-T' });
  });
  it('selects an item, a cabinet or a connection, and nothing else', () => {
    const s = open('data-hall-2n');
    const edge = [...s.getState().model.edges.keys()][0]!;
    for (const id of ['52-M-A', 'MSB-A', edge]) {
      s.getState().select(id);
      expect(s.getState().selected).toBe(id);
    }
    s.getState().select('not-there');
    expect(s.getState().selected).not.toBe('not-there');
  });
  it('checks each step of a procedure against the model', () => {
    const s = open('industrial-mv');
    s.getState().startProcedure('mtm-walk');
    expect(s.getState().selected).toBe('52-M1');
    const steps = s.getState().procedure!.procedure.steps;
    expect(steps.map((x) => expectation(s.getState(), x))).toEqual(['met', 'met', 'not-met', 'not-met', 'not-met', 'not-met']);
    s.getState().apply({ cmd: 'utility.set', id: 'UTIL-1', on: false });
    s.getState().advance(4);
    expect(steps.slice(2).map((x) => expectation(s.getState(), x))).toEqual(['met', 'met', 'met', 'met']);
  });
});

describe('a lineup as a whole', () => {
  it('is never dead while a part of it is live', () => {
    for (const [sample, lineup, open_] of [
      ['industrial-mv', 'MVS', '52-M1'],
      ['industrial-mv', 'MVS', '52-M2'],
      ['commercial-service', 'MSB', 'M1'],
    ] as const) {
      const s = open(sample);
      expect(s.getState().groups[lineup]!.tone).toBe('live');
      s.getState().apply({ cmd: 'switch.set', id: open_, to: 'open' });
      expect(s.getState().groups[lineup]!.tone, `${lineup}, ${open_} open`).toBe('split');
    }
    const s = open('commercial-service');
    s.getState().apply({ cmd: 'utility.set', id: 'UTIL', on: false });
    s.getState().apply({ cmd: 'switch.set', id: 'F7', to: 'open' });
    expect(s.getState().groups['MSB']!.tone).toBe('dead');
  });
});

describe('what a step expects', () => {
  const step = (id: string, state: ExpectState) => ({ id: 'x', target: id, title: 'x', expect: { id, state } });
  it('is not met by one live side, an unknown state or an item without a position', () => {
    const s = open('commercial-service');
    s.getState().apply({ cmd: 'switch.set', id: 'M1', to: 'open' });
    expect(expectation(s.getState(), step('M1', 'dead'))).toBe('not-met');
    expect(expectation(s.getState(), step('M1', 'open'))).toBe('met');
    expect(expectation(s.getState(), step('MSB-BUS', 'dead'))).toBe('met');
    expect(expectation(s.getState(), step('MSB-BUS', 'open'))).toBe('not-met');
    s.getState().feed({ 'MSB-BUS': { state: 'unknown' } });
    expect(expectation(s.getState(), step('MSB-BUS', 'dead'))).toBe('not-met');
  });
  it('can name the source of a UPS and of a transfer switch', () => {
    const s = open('server-room');
    expect(expectation(s.getState(), step('UPS-1', 'on-inverter'))).toBe('met');
    expect(expectation(s.getState(), step('UPS-1', 'on-bypass'))).toBe('not-met');
    expect(expectation(s.getState(), step('STS-1', 'on-source-1'))).toBe('met');
    expect(expectation(s.getState(), step('ATS-1', 'on-emergency'))).toBe('not-met');
  });
  it('is not met by the mode of a device whose supply nobody knows', () => {
    const s = open('server-room');
    s.getState().feed({ E1: { position: 'closed' }, DM: { position: 'closed' } });
    expect(expectation(s.getState(), step('UPS-1', 'on-inverter'))).toBe('not-met');
    s.getState().advance(120);
    // the battery fills for an hour and more; here somebody says that it is full
    s.getState().takeAsIs();
    expect(expectation(s.getState(), step('UPS-1', 'on-inverter'))).toBe('met');
    s.getState().feed({ DM: { position: 'closed' } });
    expect(s.getState().views['UPS-1']).toMatchObject({ tone: 'live', positionKnown: false });
    for (const x of ['on-inverter', 'on-battery', 'on-bypass', 'dead'] as const) expect(expectation(s.getState(), step('UPS-1', x)), x).toBe('not-met');
    expect(expectation(s.getState(), step('UPS-1', 'energized'))).toBe('met');
  });
});

describe('live feed', () => {
  it('uses the incoming time of a late full message for omitted breakers', () => {
    const s = open('server-room');
    const at = (seconds: number) => new Date(seconds * 1000).toISOString();
    const { feed } = s.getState();
    feed({ DM: { position: 'closed', at: at(10) }, E1: { position: 'open', at: at(9) } }, false, 11000);
    feed({ DM: { position: 'open', at: at(5) } }, false, 12000);
    expect(s.getState().views.DM).toMatchObject({ position: 'closed', positionKnown: true });
    expect(s.getState().views.E1).toMatchObject({ position: 'open', positionKnown: true, stale: false });
    // A first lock count can be accepted without changing the newer position or its time.
    feed({ DM: { position: 'open', lockCount: 2, at: at(6) } }, false, 12500);
    expect(s.getState().external.DM).toMatchObject({ position: 'closed', at: at(10), lockCount: 2 });
    // A genuinely newer full message does invalidate the omitted position.
    feed({ DM: { position: 'closed', at: at(13) } }, false, 14000);
    expect(s.getState().views.E1).toMatchObject({ positionKnown: false, stale: true });
  });

  it('moves the breakers, carries the result downstream and locks out local commands', () => {
    const s = open('data-hall-2n');
    s.getState().feed({ '52-P1-A': { position: 'open', lockCount: 2, label: 'WO-118' }, nonsense: { position: 'open' } });
    const v = s.getState().views;
    expect(v['52-P1-A']).toMatchObject({ position: 'open', from: 'feed', lockCount: 2, label: 'WO-118' });
    expect(v['PDU1-A']!.tone).toBe('dead');
    expect(s.getState().external).not.toHaveProperty('nonsense');
    const r = s.getState().apply({ cmd: 'switch.set', id: '52-P1-A', to: 'closed' });
    expect(r.ok).toBe(false);
    s.getState().feed({});
    // the model goes on from where it was before the feed, and takes commands again
    expect(s.getState().views['52-P1-A']).toMatchObject({ position: 'closed', from: 'model' });
    expect(s.getState().apply({ cmd: 'switch.set', id: '52-P1-A', to: 'open' }).ok).toBe(true);
  });
  it('shows the worse case and says so when the feed and the model disagree', () => {
    const s = open('data-hall-2n');
    s.getState().feed({ 'MSB-BUS-A': { state: 'dead' }, 'ATS1-A': { state: 'unknown' }, 'GEN-A': { state: 'energized' } });
    const v = s.getState().views;
    expect(v['MSB-BUS-A']!.tone).toBe('live');
    expect(v['MSB-BUS-A']!.conflict).toMatch(/UTIL-A/);
    expect(v['ATS1-A']!.tone).toBe('unknown');
    expect(v['GEN-A']!.tone).toBe('live');
    // nobody knows what ATS1-A does, so it may well have called for the set
    expect(v['GEN-A']!.conflict).toBeNull();
    s.getState().feed({});
    s.getState().feed({ 'GEN-A': { state: 'energized' } });
    s.getState().advance(120);
    expect(s.getState().views['GEN-A']!.conflict).toMatch(/finds no source/);
  });
});

describe('what a pane may read of a device', () => {
  it('says that an open device is backfed on its load side, and not of a closed one', () => {
    const s = open('data-hall-2n');
    const { model } = s.getState();
    // an open maintenance bypass is live from behind every day: from the output bus of the UPS
    for (const v of Object.values(s.getState().views)) if (v.loadBackfed) expect([v.position, v.loadState], v.id).toEqual(['open', 'live']);
    const bypass = [...model.nodes.values()].find((n) => n.role === 'bypass' && n.node.normal === 'open')!;
    s.getState().apply({ cmd: 'switch.set', id: bypass.node.id, to: 'closed' });
    const bus = model.outgoing.get(bypass.node.id)![0]!.to;
    const beside = model.incoming
      .get(bus)!
      .map((e) => e.from)
      .find((x) => x !== bypass.node.id && model.nodes.get(x)!.node.type === 'breaker')!;
    expect(s.getState().views[beside]).toMatchObject({ position: 'closed', loadBackfed: false });
    s.getState().apply({ cmd: 'switch.set', id: beside, to: 'open' });
    expect(s.getState().views[beside]).toMatchObject({ position: 'open', loadState: 'live', loadBackfed: true });
  });
  it('says why an interlock keeps a device open', () => {
    const s = open('industrial-mv');
    expect(s.getState().views['52-T']!.closeRefused).toMatch(/^Interlock/);
    expect(s.getState().views['52-M1']!.closeRefused).toBeNull();
    s.getState().apply({ cmd: 'switch.set', id: '52-M1', to: 'open' });
    expect(s.getState().views['52-T']!.closeRefused).toBeNull();
  });
  it('meets a step only when all that it expects is so', () => {
    const s = open('industrial-mv');
    const both = { id: 'x', target: '52-T', title: 'x', expect: { id: '52-T', state: 'open' }, also: [{ id: '52-M1', state: 'open' }] } as const;
    expect(expectation(s.getState(), both as never)).toBe('not-met');
    s.getState().apply({ cmd: 'switch.set', id: '52-M1', to: 'open' });
    expect(expectation(s.getState(), both as never)).toBe('met');
    expect(expectation(s.getState(), { ...both, expect: undefined } as never)).toBe('met');
    expect(expectation(s.getState(), { ...both, expect: undefined, also: undefined } as never)).toBeNull();
  });
});
