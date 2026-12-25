import { readFileSync } from 'node:fs';
import { buildModel, parseOneLine, type OneLine } from '@openline3d/core';
import { layoutSheet, withPositions } from '@openline3d/layout';
import { describe, expect, it } from 'vitest';
import { namesOn, tighten } from './tighten';

const sample = (name: string): OneLine => {
  const r = parseOneLine(JSON.parse(readFileSync(new URL(`../../../../samples/${name}.json`, import.meta.url), 'utf8')));
  if (!r.ok) throw new Error('bad sample');
  return r.doc;
};
/** The sheet as a large page has it: the same arrangement with wide empty strips in it, and one pair that stands close. */
function onPaper(doc: OneLine): OneLine {
  const placed = withPositions(doc, layoutSheet(buildModel(doc)));
  const wide = (v: number) => 3 * v + 1500 * Math.floor(v / 250);
  return {
    ...placed,
    nodes: placed.nodes.map((n) => {
      const { x, y } = n.pos!;
      if (!n.bar) return { ...n, pos: { x: wide(x), y: wide(y) } };
      const [a, b] = n.bar.dir === 'h' ? [wide(x - n.bar.half), wide(x + n.bar.half)] : [wide(y - n.bar.half), wide(y + n.bar.half)];
      return { ...n, pos: n.bar.dir === 'h' ? { x: (a + b) / 2, y: wide(y) } : { x: wide(x), y: (a + b) / 2 }, bar: { half: (b - a) / 2, dir: n.bar.dir } };
    }),
  };
}

describe.each(['commercial-service', 'industrial-mv', 'server-room'])('the page of %s', (name) => {
  const doc = sample(name);
  const page = onPaper(doc);
  const { doc: tight, how, legible } = tighten(page);
  it('gets names that can be read on the first view, nearly as in the sample', () => {
    expect(namesOn(page)).toBeLessThan(0.75 * namesOn(tight));
    expect([how, legible]).toEqual(['closer', true]);
    expect(namesOn(tight)).toBeGreaterThan(7);
    expect(namesOn(tight)).toBeGreaterThan(0.75 * namesOn(doc));
  });
  it('keeps the order of the items and what stands in one line', () => {
    const before = layoutSheet(buildModel(page)).nodes;
    const items = tight.nodes.filter((n) => !n.bar).map((n) => ({ id: n.id, was: before[n.id]!, now: n.pos! }));
    for (const k of ['x', 'y'] as const)
      for (const a of items)
        for (const b of items) {
          if (a.was[k] === b.was[k]) expect(a.now[k], `${a.id} ${b.id}`).toBe(b.now[k]);
          else if (a.was[k] < b.was[k]) expect(a.now[k], `${a.id} ${b.id}`).toBeLessThanOrEqual(b.now[k]);
        }
  });
  it('changes nothing but the places, and gives a valid document', () => {
    const bare = (d: OneLine) => ({ ...d, nodes: d.nodes.map(({ pos: _p, bar: _b, ...n }) => n) });
    expect(bare(tight)).toEqual(bare(page));
    expect(parseOneLine(tight).ok).toBe(true);
  });
});

it('leaves a drawing alone that can be read, and one without places', () => {
  const doc = sample('commercial-service');
  expect(tighten(doc)).toEqual({ doc, how: 'same', legible: true });
  const drawn = withPositions(doc, layoutSheet(buildModel(doc)));
  expect(tighten(drawn).how).toBe('same');
});
