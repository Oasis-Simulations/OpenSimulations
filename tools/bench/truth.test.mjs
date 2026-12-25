import { describe, expect, it } from 'vitest';
import { parseTruth, score } from './truth';

const far = { nodes: [{ id: 'x', type: 'breaker', source: { box: [500, 500, 6, 6] } }], edges: [], assemblies: [] };
const file = (...lines) => ['file a.pdf', ...lines].join('\n');

describe('a list with a mistake in a number', () => {
  it.each([
    ['A breaker . 1', /^Line 2: a coordinate is not a number: A breaker \. 1$/],
    ['A breaker 1 1.2.3', /^Line 2: a coordinate/],
    ['tol typo', /^Line 2: the tolerance/],
    ['tol -1', /^Line 2: the tolerance/],
    ['tol Infinity', /^Line 2: the tolerance/],
  ])('refuses "%s" with the number of its line', (line, why) => {
    expect(() => parseTruth(file(line))).toThrow(why);
  });
  it('reads whole, broken and negative numbers', () => {
    const t = parseTruth(file('tol 0.5', 'A breaker -1.5 .5'));
    expect(t.tol).toBe(0.5);
    expect(t.items.get('A').at).toEqual([-1.5, 0.5]);
    expect(score(t, far, [])).toMatchObject({ right: 0, missing: 1, extra: 1 });
  });
});
