import type { Issue, OneLine, OneLineNode } from '@openline3d/core';
import { describe, expect, it } from 'vitest';
import { parseTruth, score } from '../../../tools/bench/truth';

const TRUTH = `file plant.pdf 2
tol 5
U utility 100 10
M breaker 100 50     # the main
B bus 100 90
F1 breaker 60 130
F2 breaker 140 130
?N load 140 170
U > M > B > F1,F2 > ?N
`;
const node = (id: string, type: OneLineNode['type'], x: number, y: number): OneLineNode => ({ id, type, source: { box: [x - 3, y - 3, 6, 6] } }) as OneLineNode;
const doc = (nodes: OneLineNode[], links: string[]) =>
  ({ nodes, edges: links.map((l) => ({ id: l, from: l.split('>')[0]!, to: l.split('>')[1]! })), assemblies: [] }) as unknown as OneLine;
const issue = (code: string, ...ids: string[]): Issue => ({ severity: 'info', code, ids, text: '' });
const all = [node('u', 'utility', 100, 10), node('m', 'breaker', 100, 50), node('b', 'bus', 100, 90), node('f1', 'breaker', 60, 130), node('f2', 'breaker', 140, 130)];

describe('the count of what is right', () => {
  it('reads a list that a person wrote', () => {
    const t = parseTruth(TRUTH);
    expect(t).toMatchObject({ file: 'plant.pdf', page: 2, tol: 5 });
    expect(t.items.get('N')).toMatchObject({ optional: true, at: [140, 170] });
    expect(t.links).toContainEqual(['B', 'F2']);
    expect(() => parseTruth('file a.pdf\nA > B')).toThrow('A is connected but not listed');
  });

  it('gives full marks only for the same symbols and connections', () => {
    const t = parseTruth(TRUTH);
    expect(score(t, doc(all, ['u>m', 'm>b', 'b>f1', 'b>f2']), [])).toMatchObject({ symbols: 5, right: 5, extra: 0, links: 4, linksRight: 4, forward: 4, linksExtra: 0, wrong: 0 });
  });

  it('counts a wrong type, an extra item, a missing and an extra connection', () => {
    const got = doc([...all.slice(0, 4), node('f2', 'load', 140, 130), node('x', 'load', 300, 300)], ['u>m', 'm>b', 'b>f1', 'f1>f2', 'f2>x']);
    const s = score(parseTruth(TRUTH), got, [issue('guessed-type', 'f2'), issue('no-tag', 'x')]);
    expect(s).toMatchObject({ right: 4, wrongType: 1, extra: 1, linksRight: 3, linksExtra: 1, wrong: 3, flagged: 1, alarms: 0 });
  });

  it('looks through a place that only stands for a meeting of wires, and reports the direction apart', () => {
    const got = doc([...all, node('j', 'bus', 100, 30)], ['m>j', 'j>u', 'm>b', 'b>f1', 'b>f2']);
    expect(score(parseTruth(TRUTH), got, [issue('guessed-bus', 'j')])).toMatchObject({ extra: 0, linksRight: 4, forward: 3, linksExtra: 0 });
  });
});
