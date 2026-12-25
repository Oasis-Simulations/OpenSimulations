import { buildModel, parseOneLine, uncheckedOf, type Issue, type OneLine } from '@openline3d/core';
import type { ImportResult } from '@openline3d/import';
import { describe, expect, it } from 'vitest';
import { confirmReadings } from '../doc/remarks';
import { certainty, itemsOf, steps, windowOf } from './checklist';
import { feedFromElsewhere, follow, turn } from './correct';

const node = (id: string, type: string, y: number, confidence: number, x = 10) => ({ id, type, pos: { x, y }, source: { confidence, box: [x, y, 20, 20] } });
type Wire = { id: string; from: string; to: string; confidence?: number; port?: string };
const parse = (nodes: object[], edges: Wire[], assemblies: object[] = []): OneLine => {
  const r = parseOneLine({ schema: 'open-line-3d/1', id: 'a', name: 'a', nodes, edges, assemblies });
  if (!r.ok) throw new Error(r.issues[0]?.text);
  return r.doc;
};
const make = (edges: Wire[]) =>
  parse([node('U1', 'utility', 0, 0.9), node('CB1', 'breaker', 50, 0.6), node('P1', 'panel', 100, 0.9), node('P9', 'panel', 300, 0.49), node('L1', 'load', 150, 0.35)], edges);
const wires: Wire[] = [
  { id: 'a', from: 'U1', to: 'CB1', confidence: 0.9 },
  { id: 'b', from: 'CB1', to: 'P1', confidence: 0.7 },
  { id: 'c', from: 'P1', to: 'L1', confidence: 0.9 },
];
const issues: Issue[] = [
  { severity: 'info', code: 'low-confidence', ids: ['CB1'], text: 'Check CB1, read as: circuit breaker. Its words decided.' },
  { severity: 'info', code: 'no-tag', ids: ['L1'], text: 'L1 has no tag.' },
  { severity: 'warning', code: 'no-source-found', ids: ['P9'], text: 'The reader found no connection to a source for P9.' },
];
const result = (doc: OneLine, more: Partial<ImportResult> = {}): ImportResult => ({ doc, issues, notes: [], ...more });

describe('the steps after an import', () => {
  it('begin with what no source reaches and with the line out of a source, then the guesses', () => {
    const list = steps(make(wires), issues);
    expect(list.map((s) => s.title)).toEqual(['What feeds P9?', 'CB1 to P1', 'L1', 'CB1']);
    expect(list.map((s) => s.first)).toEqual([true, true, false, false]);
    expect(list[3]!.why).toBe('Its words decided.');
  });

  it('do not ask for a source once somebody drew the line', () => {
    const list = steps(make([...wires, { id: 'd', from: 'P1', to: 'P9' }]), issues);
    expect(list.some((s) => s.kind === 'unfed')).toBe(false);
  });

  it('put 40 breakers that look alike into one step, and the odd one stays out', () => {
    const many = Array.from({ length: 40 }, (_, i) => node(`CB${i + 1}`, 'breaker', 50, 0.6, 30 * i));
    const large = { ...node('CB41', 'breaker', 50, 0.6, 1300), source: { confidence: 0.6, box: [1300, 50, 90, 90] } };
    const doc = parse(
      [node('U1', 'utility', 0, 0.9), node('B1', 'bus', 20, 0.9), ...many, large],
      [{ id: 'u', from: 'U1', to: 'B1' }, ...[...many, large].map((n) => ({ id: `w${n.id}`, from: 'B1', to: n.id, confidence: 0.6 }))],
    );
    const list = steps(doc, []);
    expect(list.map((s) => [s.kind, s.items.length])).toEqual([
      ['lines', 41],
      ['alike', 40],
      ['one', 1],
    ]);
    expect(certainty(doc, list)).toEqual({ all: 85, open: 82, steps: 3, first: 1 });
    // one that a person takes out of the group is asked alone, and the group goes on without it
    const apart = steps(doc, [], new Set(['CB7']));
    expect(apart.find((s) => s.kind === 'one' && s.items[0]!.id === 'CB7')).toBeDefined();
    expect(apart.find((s) => s.kind === 'alike')!.items).toHaveLength(39);
  });

  it('name every open reading in exactly one step, or behind the place where its power is missing', () => {
    const doc = make(wires);
    const told = steps(doc, issues).flatMap((s) => s.items.map((i) => i.id));
    expect([...told].sort()).toEqual(uncheckedOf(doc).map((u) => u.id).sort()); // prettier-ignore
  });

  it('show the page around an item, and never beyond its edge', () => {
    const doc = make(wires);
    expect(itemsOf(doc, 'edge', 'b').map((n) => n.id)).toEqual(['CB1', 'P1']);
    const w = windowOf([[2, 3, 20, 20]], { w: 1000, h: 700 })!;
    expect(w[0]).toBe(0);
    expect(w[1]).toBe(0);
    expect(w[2]).toBeGreaterThan(60);
    expect(windowOf([], { w: 1000, h: 700 })).toBeNull();
    const all = windowOf([[2, 3, 20, 20]], { w: 1000, h: 700 }, 64)!;
    expect(all.slice(2)).toEqual([1000, 700]);
  });
});

describe('a correction by hand', () => {
  // an ATS that feeds a breaker that feeds a symbol, which is a generator after all
  const wrong = () =>
    parse(
      [node('U1', 'utility', 0, 0.9), node('ATS1', 'ats', 50, 0.9), node('CB2', 'breaker', 50, 0.9, 80), node('G1', 'transformer', 50, 0.9, 150), node('P1', 'panel', 100, 0.9)],
      [
        { id: 'a', from: 'U1', to: 'ATS1', port: 'normal' },
        { id: 'b', from: 'ATS1', to: 'CB2' },
        { id: 'c', from: 'CB2', to: 'G1' },
        { id: 'd', from: 'ATS1', to: 'P1' },
      ],
    );
  const asGenerator = (doc: OneLine): OneLine => ({ ...doc, nodes: doc.nodes.map((n) => (n.id === 'G1' ? { ...n, type: 'generator' as const } : n)) });

  it('to a generator turns what fed it, says so, and asks for the direction again', () => {
    const doc = wrong();
    const { doc: now, said } = follow(doc, asGenerator(doc), result(doc));
    expect(now.edges.map((e) => `${e.from}>${e.to}${e.port ? `:${e.port}` : ''}`)).toEqual(['U1>ATS1:normal', 'CB2>ATS1:emergency', 'G1>CB2', 'ATS1>P1']);
    expect(said).toContain('G1 is a generator, and CB2 was feeding it.');
    expect(steps(now, []).flatMap((s) => s.items.map((i) => i.id)).sort()).toEqual(['b', 'c']); // prettier-ignore
  });

  it('leaves a source that is still fed at the top of the list, with a way to turn it', () => {
    const doc = asGenerator(wrong());
    const [first] = steps(doc, []);
    expect(first).toMatchObject({ kind: 'fed', first: true, title: 'G1 is fed' });
    expect(first!.why).toContain('Nothing feeds a source.');
    expect(steps(turn(doc, 'G1', result(doc)).doc, []).some((s) => s.kind === 'fed')).toBe(false);
  });

  it('that brings the power gives the items behind it their own certainty back', () => {
    const nodes = [node('U1', 'utility', 0, 0.9), node('P1', 'panel', 100, 0.49), node('L1', 'load', 150, 0.49), node('L2', 'load', 150, 0.49, 60)];
    const doc = parse(nodes, [
      { id: 'a', from: 'P1', to: 'L1' },
      { id: 'b', from: 'P1', to: 'L2' },
    ]);
    const read = result(doc, {
      issues: [{ severity: 'warning', code: 'no-source-found', ids: ['P1', 'L1', 'L2'], text: '' }],
      alone: { P1: 0.95, L1: 0.95, L2: 0.6 },
    });
    expect(steps(doc, read.issues)).toHaveLength(1);
    const drawn = follow(doc, { ...doc, edges: [...doc.edges, { id: 'c', from: 'U1', to: 'P1' }] }, read).doc;
    expect(uncheckedOf(drawn).map((u) => u.id)).toEqual(['L2']);
    const other = feedFromElsewhere(doc, 'P1', read);
    expect(uncheckedOf(other).map((u) => u.id)).toEqual(['L2']);
    expect(other.nodes.at(-1)).toMatchObject({ type: 'utility', tag: 'SOURCE-1 (no tag)', name: 'Power from another drawing' });
    expect(parseOneLine(other).ok).toBe(true);
    // an answer that a person gave stays
    const sure = confirmReadings(doc, new Set(['L2']));
    expect(uncheckedOf(feedFromElsewhere(sure, 'P1', read))).toEqual([]);
  });

  it('brings power to the input that is free, also when the other wire names none', () => {
    const doc = parse([node('U1', 'utility', 0, 0.9), node('ATS1', 'ats', 50, 0.9)], [{ id: 'a', from: 'U1', to: 'ATS1' }]);
    const taken = buildModel(doc).links.find((l) => l.edge.id === 'a')!.b;
    const added = feedFromElsewhere(doc, 'ATS1', result(doc)).edges.at(-1)!;
    expect(added.port).toBe(taken === 'ATS1#normal' ? 'emergency' : 'normal');
  });

  it('gives a lineup without a name the name of the one board in it', () => {
    const inside = (id: string, type: string) => ({ ...node(id, type, 50, 0.9), in: 'LINEUP-1' });
    const doc = parse(
      [node('U1', 'utility', 0, 0.9), inside('B1', 'breaker')],
      [{ id: 'a', from: 'U1', to: 'B1' }],
      [{ id: 'LINEUP-1', kind: 'switchboard', tag: 'LINEUP-1 (no tag)' }],
    );
    const now = { ...doc, nodes: doc.nodes.map((n) => (n.id === 'B1' ? { ...n, type: 'panel' as const, tag: 'PNL-L010' } : n)) };
    expect(follow(doc, now, result(doc)).doc.assemblies[0]!.tag).toBe('PNL-L010');
  });
});
