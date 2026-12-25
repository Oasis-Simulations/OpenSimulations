import { buildModel, parseOneLine, Plant, type OneLine, type OneLineInput } from '@openline3d/core';
import { describe, expect, it } from 'vitest';
import { finish } from '../src/build';
import { cells, readCsv, exportCsv } from '../src/csv';
import { hint } from '../src/grammar';
import { importFile } from '../src/index';
import { Budget, LIMITS } from '../src/limits';

const load = (text: string | string[], file = 'schedule.csv') => finish(readCsv(typeof text === 'string' ? text : text.join('\n'), file, new Budget()));
const link = (doc: OneLine) => doc.edges.map((e) => `${e.from}>${e.to}${e.port ? `:${e.port}` : ''}${e.conductors ? ` ${e.conductors}` : ''}`);
const doc = (nodes: OneLineInput['nodes'], edges: [from: string, to: string, more?: object][], more: Partial<OneLineInput> = {}): OneLine => {
  const r = parseOneLine({ schema: 'open-line-3d/1', id: 'a', name: 'a', nodes, edges: edges.map(([from, to, x], i) => ({ id: `e${i}`, from, to, ...x })), ...more });
  if (!r.ok) throw new Error(r.issues[0]!.text);
  return r.doc;
};
const again = (d: OneLine) => load(exportCsv(d));
const node = (d: OneLine, id: string) => d.nodes.find((n) => n.id === id);
const codes = (r: { issues: { code: string }[] }) => r.issues.map((i) => i.code);

describe('what starts open', () => {
  it('leaves the only feed closed when the other one has an open fuse', () => {
    const r = load(['Tag,Type,Fed from,Normal position', 'U1,utility,,', 'U2,utility,,', 'F1,fuse,U1,open', 'C2,breaker,U2,', 'B1,bus,F1; C2,']);
    expect(node(r.doc, 'C2')!.normal).toBeUndefined();
    expect(codes(r)).not.toContain('starts-open');
    expect(new Plant(buildModel(r.doc)).solution.nodes.B1!.status).toBe('energized');
  });

  it('settles every place with two sources, however many there are', () => {
    const rows = Array.from({ length: 201 }, (_, i) => [`U${i}A,utility,`, `U${i}B,utility,`, `C${i}A,breaker,U${i}A`, `C${i}B,breaker,U${i}B`, `B${i},bus,C${i}A; C${i}B`]).flat();
    const r = load(['Tag,Type,Fed from', ...rows]);
    expect(codes(r).filter((c) => c === 'starts-open')).toHaveLength(201);
    expect(r.doc.nodes.filter((n) => n.normal === 'open')).toHaveLength(201);
  });
});

describe('interlocks of a schedule', () => {
  const series = (a: string, b: string) => load(['Tag,Type,Fed from,Interlock', 'U1,utility,,', `B1,breaker,U1,${a}`, `B2,breaker,B1,${b}`, 'L1,load,B2,']);
  it.each([
    ['K1 (1 of 3)', 'K1 (1 of 3)'],
    ['K1 (1 of 2)', 'K1 (2 of 2)'],
  ])('asks about %s with %s and opens nothing', (a, b) => {
    const r = series(a, b);
    expect(r.doc.interlocks).toEqual([]);
    expect(node(r.doc, 'B1')!.normal).toBeUndefined();
    expect(codes(r)).toContain('interlock-unclear');
  });
  it('takes a count that stands at one of its devices', () => {
    expect(series('K1 (1 of 2)', 'K1').doc.interlocks).toMatchObject([{ max: 1, ids: ['B1', 'B2'] }]);
  });
});

describe('what no source reaches', () => {
  it('is asked about in a part of its own', () => {
    const r = load(['Tag,Type,Fed from', 'U1,utility,', 'B1,bus,U1', 'B2,bus,', 'P1,panel,B2']);
    expect(r.issues.find((i) => i.code === 'no-source-found')?.ids).toEqual(['B2', 'P1']);
    expect(node(r.doc, 'P1')!.source!.confidence).toBeLessThan(0.5);
    expect(node(r.doc, 'B1')!.source!.confidence).toBe(1);
    expect(r.alone).toEqual({ B2: 1, P1: 1 });
  });
});

describe('headings', () => {
  it('reads a row whose words are also names of columns as an item', () => {
    const r = again(doc([{ id: 'A', type: 'utility' }, { id: 'C1', type: 'panel' }], [['A', 'C1']])); // prettier-ignore
    expect(link(r.doc)).toEqual(['A>C1']);
    const hand = load(['Tag,Type,Fed from,Amps', 'U,utility,,', 'P,panel,U,', '', 'C2,panel,P,', 'L,load,C2,20']);
    expect(link(hand.doc)).toEqual(['U>P', 'P>C2', 'C2>L']);
  });
  it('still finds a second table, and a heading that is printed again', () => {
    const r = load(['Tag,Type,Fed from', 'U,utility,', 'Tag,Type,Fed from', 'B,bus,U', '', 'Tag,Breaker,Fed from', 'L,CB-1,B', '', 'From,To,Conductors', 'B,X,4#500']);
    expect(link(r.doc)).toEqual(['U>B', 'B>CB-1', 'CB-1>L', 'B>X 4#500']);
  });
  it('finds the separator below a title', () => {
    for (const title of ['Plant equipment', 'Building A, level 2, east'])
      for (const s of [';', '\t', '|']) expect(link(load([title, `Tag${s}Type${s}Fed from`, `U${s}utility${s}`, `P${s}panel${s}U`]).doc)).toEqual(['U>P']);
  });
});

describe('types', () => {
  const type = (x: string) => load(['Tag,Type,Fed from', 'U1,utility,', `A1,${x},U1`]).doc.nodes[1]!.type;
  it.each([
    ['Transfer switch', 'ats'],
    ['Static transfer switch', 'sts'],
    ['Generator switchgear', 'bus'],
    ['Generator transfer switch', 'ats'],
    ['General receptacles', 'load'],
    ['Transf.', 'transformer'],
    ['TX', 'transformer'],
    ['Gen', 'generator'],
    ['Genset, diesel', 'generator'],
  ])('reads %s as %s', (x, y) => expect(type(x)).toBe(y));
  it('tells the two transfer switches apart in any text', () => {
    expect(['STATIC TRANSFER SWITCH', 'STATIC TRANSFER SW', 'STATIC SWITCH', 'AUTOMATIC TRANSFER SWITCH', 'TRANSFER SW'].map((s) => hint(s)?.type)).toEqual([
      'sts',
      'sts',
      'sts',
      'ats',
      'ats',
    ]);
    expect(link(load(['Tag,Type,Fed from', 'U1,utility,', 'A1,Static transfer switch,U1']).doc)).toEqual(['U1>A1:s1']);
  });
});

describe('names in a schedule', () => {
  it.each(['UTIL & MAIN', 'UTIL; MAIN', 'UTIL and MAIN', 'UTIL | MAIN', 'GEN (E)', 'UTIL:1'])('keeps %s in one piece', (tag) => {
    const d = doc([{ id: 'U', type: 'utility', tag }, { id: 'G', type: 'generator' }, { id: 'C1', type: 'ats' }], [['U', 'C1', { port: 'normal' }], ['G', 'C1', { port: 'emergency' }]]); // prettier-ignore
    const r = again(d);
    expect(r.doc.nodes.map((n) => n.tag ?? n.id)).toEqual([tag, 'G', 'C1']);
    expect(r.doc.edges.map((e) => [e.from, e.port])).toEqual([[r.doc.nodes[0]!.id, 'normal'], ['G', 'emergency']]); // prettier-ignore
  });
  it('does not take one name for two others', () => {
    const d = doc([{ id: 'A', type: 'utility' }, { id: 'B', type: 'utility' }, { id: 'U3', type: 'utility', tag: 'A & B' }, { id: 'P', type: 'panel' }, { id: 'Q', type: 'load' }], [['U3', 'P'], ['A', 'Q'], ['B', 'Q']]); // prettier-ignore
    expect(link(again(d).doc)).toEqual(['U3>P', 'A>Q:feedA', 'B>Q:feedB']);
  });
  it('finds a name that no other item has when two share a tag', () => {
    const d = doc([{ id: 'U1', type: 'utility', tag: 'A1' }, { id: 'C1', type: 'breaker', tag: 'A1' }, { id: 'P1', type: 'panel', tag: 'U1' }], [['U1', 'C1'], ['C1', 'P1']]); // prettier-ignore
    const r = again(d);
    expect(r.doc.nodes.map((n) => n.type)).toEqual(['utility', 'breaker', 'panel']);
    expect(r.doc.edges.map((e) => [node(r.doc, e.from)!.type, node(r.doc, e.to)!.type])).toEqual([['utility', 'breaker'], ['breaker', 'panel']]); // prettier-ignore
  });
  it('gives an item another id when its name is reserved', () => {
    const r = load(['Tag,Type,Fed from', 'constructor,utility,', 'P1,panel,constructor'], 'constructor.csv');
    expect(r.doc.nodes[0]!.tag).toBe('constructor');
    expect(r.doc.edges).toHaveLength(1);
  });
});

describe('connections of a schedule', () => {
  it('keeps two that run side by side', () => {
    const d = doc([{ id: 'U1', type: 'utility' }, { id: 'P1', type: 'panel' }], [['U1', 'P1', { conductors: 'first' }], ['U1', 'P1', { conductors: 'second' }]]); // prettier-ignore
    expect(link(again(d).doc)).toEqual(['U1>P1 first', 'U1>P1 second']);
  });
  it('gives each feed of a second row its own cable', () => {
    const rows = ['Tag,Type,Fed from,Conductors', 'U1,utility,,', 'U2,utility,,'];
    expect(link(load([...rows, 'A1,ats,U1:normal,C1', 'A1,ats,U2:emergency,C2']).doc)).toEqual(['U1>A1:normal C1', 'U2>A1:emergency C2']);
    expect(link(load([...rows, 'A1,ats,U1:normal,', 'A1,ats,U2:emergency,C2']).doc)).toEqual(['U1>A1:normal', 'U2>A1:emergency C2']);
  });
  it('does not double what a second row or a second table says again', () => {
    const rows = ['Tag,Type,Fed from', 'U1,utility,', 'P1,panel,U1'];
    expect(link(load([...rows, 'P1,panel,U1']).doc)).toEqual(['U1>P1']);
    expect(link(load([...rows, '', 'From,To,Conductors', 'U1,P1,4#500']).doc)).toEqual(['U1>P1 4#500']);
  });
  it('says that a file is too large where the document would refuse it', async () => {
    const tags = Array.from({ length: 64 }, (_, i) => i);
    const rows = [...tags.map((i) => `U${i},utility,`), ...tags.map((i) => `B${i},bus,${tags.map((k) => `U${k}`).join('; ')}`)];
    const data = new TextEncoder().encode(['Tag,Type,Fed from', ...rows].join('\n')).buffer as ArrayBuffer;
    await expect(importFile({ name: 'a.csv', data })).rejects.toMatchObject({ code: 'too-large' });
    expect(LIMITS.edges).toBe(4000);
  });
});

describe('numbers of a schedule', () => {
  it('reads horsepower with a comma in it', () => {
    const r = load(['Tag,Type,Fed from,HP,kW', 'U,utility,,,', 'M1,motor,U,"1,000",', 'M2,motor,U,7.5,', 'M3,motor,U,"1,000",700']);
    expect(r.doc.nodes.slice(1).map((n) => [n.params?.hp, n.rating?.kw])).toEqual([[1000, 746], [7.5, 5.6], [1000, 700]]); // prettier-ignore
  });
  it('tells the frequency of the plant from that of an item', () => {
    const d = doc([{ id: 'U1', type: 'utility', rating: { hz: 60 } }, { id: 'P1', type: 'panel' }], [['U1', 'P1']], { hz: 50 }); // prettier-ignore
    const r = again(d);
    expect([r.doc.hz, r.doc.nodes[0]!.rating?.hz, r.doc.nodes[1]!.rating?.hz]).toEqual([50, 60, undefined]);
    const plain = again(doc([{ id: 'U1', type: 'utility' }], [], { hz: 50 }));
    expect([plain.doc.hz, plain.doc.nodes[0]!.rating?.hz]).toEqual([50, undefined]);
  });
});

describe('limits of a schedule', () => {
  it('hold for the last row and the last cell as well', () => {
    const rows = Array.from({ length: LIMITS.rows + 1 }, (_, i) => `R${i},bus`).join('\n');
    expect(() => cells(rows)).toThrow(/more than 5000 rows/);
    expect(cells(`${rows.slice(0, rows.lastIndexOf('\n'))}\n,`)).toHaveLength(LIMITS.rows + 1);
    expect(() => cells(`a,${'x'.repeat(LIMITS.cell + 1)}`)).toThrow(/characters/);
    expect(cells(`a,${'x'.repeat(LIMITS.cell)}`)[0]).toHaveLength(2);
  });
  it('stops when the first report of progress cancels the file', async () => {
    const c = new AbortController();
    const data = new TextEncoder().encode('Tag,Type\nU1,utility\n').buffer as ArrayBuffer;
    await expect(importFile({ name: 'a.csv', data }, { signal: c.signal, onProgress: () => c.abort() })).rejects.toMatchObject({ code: 'aborted' });
  });
});
