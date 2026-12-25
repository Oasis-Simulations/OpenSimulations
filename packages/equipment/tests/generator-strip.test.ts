/** The strip across the controller of a set, with one of its two ways to the load shut. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseOneLine } from '@openline3d/core';
import { createSession } from '@openline3d/session';
import { readController } from '../src/generator/screen';

const open = (id: string) => {
  const r = parseOneLine(JSON.parse(readFileSync(new URL(`../../../samples/${id}.json`, import.meta.url), 'utf8')));
  if (!r.ok) throw new Error(id);
  return createSession(r.doc);
};
const CASES = [
  { sample: 'commercial-service', utility: 'UTIL', gen: 'GEN-1', shut: 'GCB-2', other: 'GCB-1' },
  { sample: 'data-hall-2n', utility: 'UTIL-A', gen: 'GEN-A', shut: '52-G2-A', other: '52-G1-A' },
] as const;

describe.each(CASES)('the strip of $gen in $sample', ({ sample, utility, gen, shut, other }) => {
  const start = (...breakers: string[]) => {
    const s = open(sample);
    for (const id of breakers) expect(s.getState().apply({ cmd: 'switch.set', id, to: 'open' }).ok).toBe(true);
    s.getState().advance(1);
    const read = () => readController(s.getState().plant.state.generators[gen]!, s.getState().views[gen], 480, s.getState().plant.fuelKnown(gen));
    const says = () =>
      s
        .getState()
        .solution.findings.filter((f) => f.code === 'not-in-auto' && f.ids.includes(gen))
        .map((f) => f.text);
    return { s, read, says };
  };

  it('is not there while everything is in order, before and after a loss', () => {
    const { s, read } = start();
    expect(read()).toMatchObject({ strip: null, auto: true, word: 'READY, IN AUTO' });
    s.getState().apply({ cmd: 'utility.set', id: utility, on: false });
    s.getState().advance(40);
    expect(read()).toMatchObject({ strip: null, look: 'running' });
  });
  it('names the breaker when one way is shut, and never says CANNOT TAKE LOAD beside a load', () => {
    const { s, read, says } = start(shut);
    expect(read()).toMatchObject({ strip: `${shut} OPEN`, auto: true, word: 'READY, IN AUTO' });
    // the drawing: this set is in automatic
    expect(s.getState().views[gen]).toMatchObject({ automatic: true, stranded: false });
    // what the set cannot reach stays in the list of findings
    expect(says()).toEqual([expect.stringMatching(new RegExp(`^${shut} .*${gen} cannot take the load through it\\.$`))]);
    s.getState().apply({ cmd: 'utility.set', id: utility, on: false });
    let loaded = 0;
    for (let i = 0; i < 600; i++) {
      s.getState().advance(0.1);
      const r = read();
      expect(r.strip, `${r.word} at ${s.getState().plant.state.t} s`).toBe(`${shut} OPEN`);
      if (s.getState().plant.state.generators[gen]!.kw > 0) loaded++;
    }
    expect(loaded).toBeGreaterThan(100);
    expect(read().word).toMatch(/ON LOAD/);
    expect(says()).toHaveLength(1);
  });
  it('says CANNOT TAKE LOAD when every way is shut, before and after a loss', () => {
    const { s, read, says } = start(shut, other);
    expect(read()).toMatchObject({ strip: 'CANNOT TAKE LOAD', auto: false, word: 'STANDING BY' });
    expect(says()).toHaveLength(2);
    s.getState().apply({ cmd: 'utility.set', id: utility, on: false });
    s.getState().advance(60);
    expect(read()).toMatchObject({ strip: 'CANNOT TAKE LOAD', look: 'running' });
    expect(read().word).not.toMatch(/ON LOAD/);
    expect(s.getState().plant.state.generators[gen]!.kw).toBe(0);
    // it is still in automatic: a person took breakers out, not the set
    expect(s.getState().views[gen]!.automatic).toBe(true);
  });
  it('says NOT IN AUTO only when a person took the set out of automatic', () => {
    const { s, read } = start(shut);
    s.getState().apply({ cmd: 'gen.start', id: gen });
    s.getState().advance(20);
    expect(read()).toMatchObject({ strip: 'NOT IN AUTO', auto: false });
    expect(s.getState().views[gen]!.automatic).toBe(false);
  });
});

it('a set with load on it has a way out, whatever the way behind it says', () => {
  const g = open('commercial-service').getState().plant.state.generators['GEN-1']!;
  const strip = (kw: number) =>
    readController({ ...g, state: 'on_bus', rpm: 1800, kw }, { automatic: true, kwKnown: true, stranded: true, shut: ['GCB-1 OPEN', 'GCB-2 OPEN'] }, 480, true).strip;
  expect(strip(0)).toBe('CANNOT TAKE LOAD');
  expect(strip(50)).toBe('GCB-1 OPEN, GCB-2 OPEN');
});
