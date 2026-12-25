/** Displays and needles of units that stay on the stage while the plant, the feed or the document changes. */
import * as THREE from 'three';
import { expect, it } from 'vitest';
import type { OneLine } from '@openline3d/core';
import { ats } from '../src/ats';
import { dryTransformer } from '../src/dry-transformer';
import { generator } from '../src/generator';
import { loadBox } from '../src/load-box';
import { painted } from './canvas';
import { wired } from './documents';
import { stage } from './stage';

const set = (tag: string, breaker = 'GCB-1') =>
  wired(
    [
      { id: 'G', type: 'generator', tag, rating: { kw: 20, v: 480 } },
      { id: 'B', type: 'breaker', tag: breaker, rating: { a: 25 } },
      { id: 'L', type: 'load', rating: { kw: 5 } },
    ],
    [
      ['G', 'B'],
      ['B', 'L'],
    ],
  );
/** What gets painted while something changes. */
const during = async (act: () => Promise<void>) => {
  painted.length = 0;
  await act();
  return [...painted];
};

it.each(['A|B', 'A~B', '["A","B"]'])('a generator draws the breaker with the tag %s', async (tag) => {
  painted.length = 0;
  const s = await stage(generator, set('GEN-T', tag), ['G', 'B']);
  expect(s.errors).toEqual([]);
  expect(painted).toEqual(expect.arrayContaining([tag, '25 A']));
  await s.end();
});

it('the fuel needle stands at the level again after nobody knew it for a while', async () => {
  const s = await stage(generator, set('GEN-F'), ['G', 'B']);
  const needle = () => {
    const at: number[] = [];
    s.scene.traverse((o) => {
      if (o instanceof THREE.Mesh && o.scale.z === 0.001) at.push(o.parent!.rotation.z);
    });
    return at;
  };
  s.frames(5);
  const [before] = needle();
  expect(Math.abs(before!)).toBeGreaterThan(0.1);
  await s.change((st) => st.feed({ G: { state: 'unknown' } }));
  expect(needle()).toEqual([]);
  await s.change((st) => st.feed({ G: null }));
  s.frames(5);
  expect(needle()[0]).toBeCloseTo(before!, 6);
  await s.end();
});

const transfer = (tag: string) =>
  wired(
    [
      { id: 'U', type: 'utility', rating: { v: 480 } },
      { id: 'G', type: 'generator', rating: { kw: 200, v: 480 } },
      { id: 'A', type: 'ats', tag, rating: { a: 400 } },
      { id: 'L', type: 'load', rating: { kw: 5 } },
    ],
    [
      ['U', 'A', 'normal'],
      ['G', 'A', 'emergency'],
      ['A', 'L'],
    ],
  );
/** The tag as the display has it: in a drawing of its own, together with the word of the state. */
const redrawn = (said: string[], word: string, tag: string) => said.includes(word) && said.slice(Math.max(0, said.indexOf(word) - 2), said.indexOf(word) + 3).includes(tag);

it('the display of a generator follows a tag that a new document changes', async () => {
  const s = await stage(generator, set('GEN-1'), ['G', 'B']);
  const load = (doc: OneLine, unknown = false) => during(() => s.change((st) => (st.load(doc), unknown && st.feed({ G: { state: 'unknown' } }))));
  const word = painted.find((t) => /^(READY, IN AUTO|STOPPED|STANDING BY)$/.test(t))!;
  expect(redrawn(await load(set('GEN-2')), word, 'GEN-2')).toBe(true);
  await load(set('GEN-2'), true);
  expect(redrawn(await load(set('GEN-3'), true), 'State not known', 'GEN-3')).toBe(true);
  await s.end();
});
it('the display of a transfer switch does so while nobody knows its sources', async () => {
  const s = await stage(ats, transfer('ATS-1'), ['A']);
  const load = (tag: string) => during(() => s.change((st) => (st.load(transfer(tag)), st.feed({ U: { state: 'unknown' }, G: { state: 'unknown' } }))));
  expect(redrawn(await load('ATS-1'), 'State not known', 'ATS-1')).toBe(true);
  expect(redrawn(await load('ATS-2'), 'State not known', 'ATS-2')).toBe(true);
  await s.end();
});

it('the monitor of a step-up transformer does not call its current the low-voltage one', async () => {
  const doc = wired(
    [
      { id: 'U', type: 'utility', rating: { v: 480 } },
      { id: 'T', type: 'transformer', rating: { v: 480, vSecondary: 13800, kva: 1000 } },
      { id: 'L', type: 'load', rating: { kw: 480, pf: 1 } },
    ],
    [
      ['U', 'T'],
      ['T', 'L'],
    ],
  );
  painted.length = 0;
  const s = await stage(dryTransformer, doc, ['T']);
  expect(painted).toContain('20');
  expect(painted).toContain('HV CURRENT');
  expect(painted).not.toContain('LV CURRENT');
  await s.end();
});

it('a load bank without a voltage shows its power and no current', async () => {
  const doc = wired(
    [
      { id: 'U', type: 'utility' },
      { id: 'L', type: 'load', load: 'load-bank', rating: { kw: 400 } },
    ],
    [['U', 'L']],
  );
  painted.length = 0;
  const s = await stage(loadBox, doc, ['L']);
  const at = (label: string) => painted[painted.indexOf(label) + 1];
  expect([at('LOAD'), at('CURRENT')]).toEqual(['400', '-']);
  expect(painted).toContain('LOAD APPLIED');
  await s.end();
});
