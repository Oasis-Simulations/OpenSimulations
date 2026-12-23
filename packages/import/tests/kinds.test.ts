import { parseOneLine, type OneLine } from '@openline3d/core';
import { describe, expect, it } from 'vitest';
import { fedBy, fedSources, turnFed } from '../src/direction';
import { asTag, misfit, read, tagDoubt, tagKind } from '../src/grammar';
import { importFile } from '../src/index';
import { nameLineups } from '../src/names';
import { circle, line, rect, service, text, toPdf, type Op } from './draw';

const pdf = async (ops: readonly Op[]) => importFile({ name: 'drawing.pdf', data: toPdf(ops) });
const csv = (s: string) => importFile({ name: 'list.csv', data: new TextEncoder().encode(s).buffer as ArrayBuffer });
const at = (d: OneLine, id: string) => d.nodes.find((n) => n.id === id || n.tag === id);
const links = (d: OneLine) => d.edges.map((e) => `${e.from}>${e.to}${e.port ? `:${e.port}` : ''}`).sort();
const codes = (issues: { code: string; ids: string[] }[], id: string) => issues.filter((i) => i.ids.includes(id)).map((i) => i.code);

/** The service of the other tests with two rings where its generator stands. */
const rings = (words: Op[]): Op[] => [
  ...service().filter((o) => !(o.k === 'circle' && o.x === 620) && !(o.k === 'text' && (o.x === 616 || o.x === 640))),
  circle(616, 380, 10),
  circle(628, 380, 10),
  ...words,
];

describe('a tag that names a kind of equipment', () => {
  it.each([
    ['GEN-L01', 'generator'],
    ['XFMR-L10', 'transformer'],
    ['UPS-1A', 'ups'],
    ['ATS-L01', 'ats'],
    ['MCC-L01', 'bus'],
    ['PNL-L010', 'panel'],
    ['CB-GEN-L1', null],
    ['GEN-CB1', null],
    ['UPS-1 BYPASS', null],
    ['T-1', null],
    ['GENERAL', null],
  ])('%s says %s', (tag, kind) => expect(tagKind(tag)).toBe(kind));

  it('and a size that the kind does not have', () => {
    expect(misfit('transformer', { kw: 45 })).toContain('kW');
    expect(misfit('transformer', { kva: 45, v: 600, vSecondary: 208 })).toBeNull();
    expect(misfit('generator', { kva: 150, v: 12470, vSecondary: 600 })).toContain('two voltages');
    expect(misfit('generator', { kw: 45, v: 600 })).toBeNull();
  });

  it('wins over two rings, and the reader still asks', async () => {
    const { doc, issues } = await pdf(rings([text(644, 378, 'GEN-L01'), text(644, 389, '45 KW')]));
    expect(at(doc, 'GEN-L01')).toMatchObject({ type: 'generator', rating: { kw: 45 } });
    expect(at(doc, 'GEN-L01')!.source!.confidence).toBeLessThan(0.8);
    expect(codes(issues, 'GEN-L01')).toContain('kind-doubt');
    expect(links(doc)).toContain('GEN-L01>ATS-1:emergency');
  });

  it('or a size that does not fit, without a tag that settles it, is asked', async () => {
    const { doc, issues } = await pdf(rings([text(644, 378, 'L01'), text(644, 389, '45 KW')]));
    const n = doc.nodes.find((x) => x.rating?.kw === 45)!;
    expect(n.source!.confidence).toBeLessThan(0.8);
    expect(codes(issues, n.id)).toContain('kind-doubt');
  });

  it('leaves two rings with a transformer rating alone', async () => {
    const { doc, issues } = await pdf(rings([text(644, 378, 'XFMR-9'), text(644, 389, '45 KVA'), text(644, 400, '600-208V')]));
    expect(at(doc, 'XFMR-9')!.type).toBe('transformer');
    expect(codes(issues, 'XFMR-9')).not.toContain('kind-doubt');
  });

  it('is asked in a list as well', async () => {
    const { doc, issues } = await csv('Tag,Type,Fed from,kW\nU1,utility,,\nCB-1,breaker,U1,\nGEN-1,transformer,CB-1,45\n');
    expect(at(doc, 'GEN-1')!.type).toBe('transformer');
    expect(at(doc, 'GEN-1')!.source!.confidence).toBeLessThan(0.8);
    expect(codes(issues, 'GEN-1')).toContain('kind-doubt');
  });
});

describe('a source feeds', () => {
  it('also where a list says that it is fed', async () => {
    const { doc, issues } = await csv('Tag,Type,Fed from\nU1,utility,\nB1,bus,U1\nCB-9,breaker,B1\nGEN-1,generator,CB-9\nLP,panel,B1\n');
    expect(links(doc)).toEqual(['B1>LP', 'CB-9>B1', 'GEN-1>CB-9', 'U1>B1']);
    const said = issues.find((i) => i.code === 'source-turned')!;
    expect(said.text).toContain('GEN-1 is a generator, and CB-9 was feeding it.');
    expect(doc.edges.filter((e) => (e.confidence ?? 1) < 0.8)).toHaveLength(2);
  });

  const net = (nodes: [string, string][], edges: [string, string, string?][]): OneLine => {
    const r = parseOneLine({
      schema: 'open-line-3d/1',
      id: 'a',
      name: 'a',
      nodes: nodes.map(([id, type]) => ({ id, type })),
      edges: edges.map(([from, to, port], i) => ({ id: `e${i}`, from, to, ...(port ? { port } : {}) })),
    });
    if (!r.ok) throw new Error(r.issues[0]?.text);
    return r.doc;
  };

  it('into the free input of a transfer switch', () => {
    const doc = net([['U', 'utility'], ['A', 'ats'], ['C', 'breaker'], ['G', 'generator'], ['P', 'panel']], [['U', 'A', 'normal'], ['A', 'C'], ['C', 'G'], ['A', 'P']]); // prettier-ignore
    expect(fedSources(doc)).toEqual(new Map([['G', ['C']]]));
    const { net: now, turned } = turnFed(doc);
    expect(links(now)).toEqual(['A>P', 'C>A:emergency', 'G>C', 'U>A:normal']);
    expect(turned).toHaveLength(1);
    expect(fedSources(now).size).toBe(0);
    expect(turnFed(doc, new Set(['U'])).net).toBe(doc);
  });

  it('but between two sources nobody knows which one is wrong, so both stay', () => {
    const doc = net([['U', 'utility'], ['C', 'breaker'], ['G', 'generator']], [['U', 'C'], ['C', 'G']]); // prettier-ignore
    expect(turnFed(doc)).toEqual({ net: doc, turned: [] });
    expect(fedSources(doc).size).toBe(1);
  });

  it('and a standby generator alone does not tell what a transfer switch gets', () => {
    const nodes: [string, string][] = [['G', 'generator'], ['A', 'ats'], ['P', 'panel'], ['L', 'load']]; // prettier-ignore
    expect([...fedBy(net(nodes, [['G', 'A', 'emergency'], ['A', 'P'], ['G', 'L']]))].sort()).toEqual(['G', 'L']); // prettier-ignore
    const both = net([...nodes, ['U', 'utility']], [['G', 'A', 'emergency'], ['U', 'A', 'normal'], ['A', 'P'], ['G', 'L']]); // prettier-ignore
    expect(fedBy(both).size).toBe(5);
  });

  it('so the service above a transformer is not lost when only the generator has a symbol', async () => {
    // the sheet names no utility: its line just ends above the transformer
    const { doc, issues } = await pdf(service().filter((o) => !(o.k === 'text' && o.y < 60)));
    const u = doc.nodes.find((n) => n.type === 'utility')!;
    expect(u.source!.confidence).toBeLessThan(0.5);
    expect(links(doc)).toEqual(expect.arrayContaining([`${u.id}>T-1`, 'T-1>CB-M', 'CB-1>ATS-1:normal', 'GEN-1>ATS-1:emergency']));
    expect(codes(issues, u.id)).toContain('guessed-type');
  });
});

describe('marks of the wires', () => {
  it('are no tags', () => {
    expect(asTag('600/3/600/N3R').sure).toBe(0);
    expect(read('600/3/400/N3R').rating).toMatchObject({ a: 400, frameA: 600, poles: 3 });
    expect(tagDoubt('600S')).toContain('size of a feeder');
    expect(tagDoubt('CB601')).toBeNull();
  });

  it('go to the wire, and the breaker beside them keeps its own name', async () => {
    const schedule = [
      text(780, 100, 'WIRE'),
      text(780, 111, 'TAG'),
      text(840, 111, 'SIZE'),
      text(780, 126, '400S'),
      text(840, 126, '4#600'),
      text(780, 140, '225N'),
      text(840, 140, '4#4/0'),
    ];
    const { doc } = await pdf([...service(), ...schedule, text(251, 361, '400S')]);
    expect(at(doc, 'CB-1')?.type).toBe('breaker');
    expect(doc.nodes.some((n) => /400S/.test(n.tag ?? n.id))).toBe(false);
    expect(doc.edges.find((e) => e.from === 'CB-1')!.conductors).toContain('400S');
  });
});

describe('names that no drawing gives', () => {
  it('carry a mark, and the names on the drawing do not', async () => {
    const { doc, issues } = await pdf([...service(), line([600, 240], [600, 294]), rect(594, 294, 12, 12), line([600, 306], [600, 340]), rect(580, 340, 40, 20)]);
    const made = new Set(issues.filter((i) => i.code === 'no-tag').flatMap((i) => i.ids));
    const bare = doc.nodes.filter((n) => made.has(n.id));
    expect(bare.length).toBeGreaterThan(0);
    // `MSB/3` says where a breaker stands, and every other name says that there is none
    for (const n of bare) expect(n.tag ?? n.id).toMatch(/\(no tag\)$|\/\d+$/);
    for (const n of doc.nodes) if (!made.has(n.id)) expect(n.tag ?? n.id).not.toContain('no tag');
  });

  const lineup = (nodes: object[]) =>
    nameLineups({ nodes: nodes.map((n) => ({ in: 'LINEUP-1', ...n })) as OneLine['nodes'], assemblies: [{ id: 'LINEUP-1', kind: 'switchboard' }] }, new Set(['BUS-2', 'BUS-3']))[0]!
      .tag;
  it('are not needed for a lineup with one bus, or with one board that has a name', () => {
    expect(lineup([{ id: 'MSB-1', type: 'bus' }, { id: 'CB-1', type: 'breaker' }])).toBe('MSB-1'); // prettier-ignore
    expect(lineup([{ id: 'PNL-L010', type: 'panel' }, { id: 'CB-1', type: 'breaker' }])).toBe('PNL-L010'); // prettier-ignore
    expect(lineup([{ id: 'A', type: 'bus' }, { id: 'B', type: 'bus' }])).toBe('LINEUP-1 (no tag)'); // prettier-ignore
    expect(lineup([{ id: 'BUS-2', type: 'bus' }])).toBe('LINEUP-1 (no tag)');
    expect(lineup([{ id: 'CB-1', type: 'breaker' }])).toBe('LINEUP-1 (no tag)');
  });

  it('stay out of a panel that is drawn as a case with breakers in it', async () => {
    const inside = [314, 324, 334].map((y): Op => rect(594, y, 12, 5));
    const { doc } = await pdf([...service(), line([600, 240], [600, 300]), rect(578, 300, 44, 50), ...inside, text(628, 322, 'PNL-L010')]);
    expect(at(doc, 'PNL-L010')).toMatchObject({ type: 'panel' });
    expect(doc.assemblies.some((a) => /LINEUP/.test(a.tag ?? a.id))).toBe(false);
  });

  it('or that has a surge protector in a box of its own', async () => {
    const { doc } = await pdf([...service(), line([600, 240], [600, 300]), rect(570, 300, 60, 60), text(594, 324, 'LA'), rect(610, 344, 20, 16), text(611, 355, 'SPD', 6)]);
    expect(at(doc, 'LA')).toMatchObject({ type: 'panel' });
  });
});
