import { parseOneLine, placesOf, toldApart, type Issue, type OneLine } from '@openline3d/core';
import { describe, expect, it } from 'vitest';
import { remarksOf } from './CheckPanel';

type Item = [id: string, type: string, tag?: string, x?: number, more?: object];
const make = (items: Item[], wires: [string, string][], assemblies: object[] = []): OneLine => {
  const r = parseOneLine({
    schema: 'open-line-3d/1',
    id: 'a',
    name: 'a',
    nodes: items.map(([id, type, tag, x, more]) => ({ id, type, ...(tag ? { tag } : {}), ...(x === undefined ? {} : { pos: { x, y: 10 } }), ...more })),
    edges: wires.map(([from, to], i) => ({ id: `w${i}`, from, to })),
    assemblies,
  });
  if (!r.ok) throw new Error(r.issues[0]?.text);
  return r.doc;
};
const issue = (id: string, text: string): Issue => ({ severity: 'info', code: 'no-power', ids: [id], text });

describe('items that share a tag', () => {
  it('are told apart by what feeds them', () => {
    const doc = make([['A', 'panel', 'LP-1'], ['B', 'panel', 'LP-2'], ['m1', 'load', 'PUMP'], ['m2', 'load', 'PUMP']], [['A', 'm1'], ['B', 'm2']]); // prettier-ignore
    expect([...placesOf(doc)]).toEqual([
      ['m1', 'fed from LP-1'],
      ['m2', 'fed from LP-2'],
    ]);
  });
  it('or by what they feed, when one bus feeds them all', () => {
    const doc = make([['A', 'bus', 'MCC'], ['c1', 'breaker', '30A'], ['c2', 'breaker', '30A'], ['m1', 'load', 'P-1'], ['m2', 'load', 'P-2']], [['A', 'c1'], ['A', 'c2'], ['c1', 'm1'], ['c2', 'm2']]); // prettier-ignore
    expect([...placesOf(doc).values()]).toEqual(['feeds P-1', 'feeds P-2']);
  });
  it('and else by their place in the row, which a person can count', () => {
    const doc = make([['A', 'bus', 'MCC', 50], ['m1', 'load', 'FAN', 90], ['m2', 'load', 'FAN', 10], ['m3', 'load', 'FAN', 50]], [['A', 'm1'], ['A', 'm2'], ['A', 'm3']]); // prettier-ignore
    expect(placesOf(doc).get('m2')).toBe('1 of 3 from the left');
    expect(placesOf(doc).get('m1')).toBe('3 of 3 from the left');
  });
  it('get no place when no two tags are the same', () => expect(placesOf(make([['A', 'panel', 'LP-1'], ['B', 'panel', 'LP-2']], [])).size).toBe(0)); // prettier-ignore
});

describe('remarks', () => {
  const doc = make([['A', 'bus', 'MCC', 50], ...[1, 2, 3, 4].map((n): Item => [`m${n}`, 'load', 'FAN', 10 * n])], [1, 2, 3, 4].map((n) => ['A', `m${n}`])); // prettier-ignore
  it('that read the same say which item they mean', () => {
    const all = toldApart(
      doc,
      [1, 2, 3, 4].map((n) => issue(`m${n}`, 'No power is given for FAN. It counts as 0 kW.')),
    );
    expect(all[1]!.text).toBe('No power is given for FAN (2 of 4 from the left). It counts as 0 kW.');
    expect(new Set(all.map((i) => i.text)).size).toBe(4);
  });
  it('that differ stay as they are', () => {
    const all = [issue('m1', 'No power is given for FAN.'), issue('m2', 'FAN has no tag.')];
    expect(toldApart(doc, all)).toEqual(all);
  });
  it('in the list beside the drawing never read the same twice', () => {
    const texts = remarksOf(doc).map((i) => i.text);
    expect(texts.length).toBeGreaterThan(0);
    expect(new Set(texts).size).toBe(texts.length);
  });
});
