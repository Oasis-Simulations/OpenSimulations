import { describe, expect, it } from 'vitest';
import { parseOneLine, type OneLine } from '@openline3d/core';
import { built } from '../../core/tests/built';
import { dice } from '../../core/tests/dice';
import { sample, SAMPLES } from '../../core/tests/helpers';
import { EVERYTHING, tally, watch, type Tally } from './two-plants';
import { breathe } from '../../../tools/testing/pace';

/**
 * A page that hears of a site only through its feed, from some moment on. The site had a past, the timers of the page
 * fire late, it sleeps, messages come late or not at all, and the model is reset and restored while the feed runs.
 * Whatever happens, nothing may be shown de-energized that is live on site, and nothing live that is dead there.
 */
const checked = (doc: unknown): OneLine => {
  const r = parseOneLine(doc);
  if (!r.ok) throw new Error(r.issues.map((i) => i.text).join('\n'));
  return r.doc;
};
const nothingWrong = (t: Tally) => {
  expect(t.falseDead.slice(0, 3)).toEqual([]);
  expect(t.falseLive.slice(0, 3)).toEqual([]);
  expect(t.other.slice(0, 3)).toEqual([]);
  expect(t.checks).toBeGreaterThan(150);
  // A screen that is grey all over would pass the rest. This feed is a very bad one: `feed-past.test.ts` has a good one.
  expect(t.unknown / t.terminals).toBeLessThan(0.8);
};

describe('a page that hears of a site only through its feed', () => {
  it.each(SAMPLES)('says nothing wrong about %s', async (id) => {
    const t = tally();
    for (let seed = 1; seed <= 4; seed++) {
      watch(sample(id).doc, id, seed, 5, EVERYTHING, t);
      await breathe();
    }
    nothingWrong(t);
  });
  it('says nothing wrong about 20 plants of random size', async () => {
    const t = tally();
    for (let seed = 200; seed < 220; seed++) {
      watch(checked(built(dice(seed))), 'random', seed, 5, EVERYTHING, t);
      await breathe();
    }
    nothingWrong(t);
    expect(t.settled.length).toBeGreaterThan(3);
  });
  it('says nothing wrong where the feed speaks of many items that are no breakers', async () => {
    const t = tally();
    for (let seed = 300; seed < 310; seed++) {
      watch(checked(built(dice(seed))), 'random', seed, 5, { ...EVERYTHING, words: 0.5 }, t);
      await breathe();
    }
    nothingWrong(t);
  });
  it('says nothing wrong where the drawing does not give the power of a load, and the clock of the sender is wrong', async () => {
    const t = tally();
    for (let seed = 400; seed < 412; seed++) {
      watch(checked(built(dice(seed))), 'random', seed, 5, { ...EVERYTHING, unrated: 0.5, clocks: [0, -4000, 3000, 3_600_000] }, t);
      await breathe();
    }
    nothingWrong(t);
  });
});
