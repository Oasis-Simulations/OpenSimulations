import { readFileSync } from 'node:fs';
import { parseOneLine, type OneLine } from '@openline3d/core';
import { describe, expect, it } from 'vitest';
import { finish } from '../src/build';
import { csvTemplate, readCsv, writeCsv } from '../src/csv';
import { importFile } from '../src/index';
import { Budget } from '../src/limits';
import { compare } from './same';

const sample = (name: string): OneLine => {
  const r = parseOneLine(JSON.parse(readFileSync(new URL(`../../../samples/${name}.json`, import.meta.url), 'utf8')));
  if (!r.ok) throw new Error('bad sample');
  return r.doc;
};
const load = (text: string) => finish(readCsv(text, 'schedule.csv', new Budget()));
const link = (doc: OneLine) => doc.edges.map((e) => `${e.from}>${e.to}${e.port ? `:${e.port}` : ''}`);

describe('schedules', () => {
  it.each(['data-hall-2n', 'commercial-service', 'industrial-mv', 'server-room'])('writes %s and reads the same one-line back', (name) => {
    const doc = sample(name);
    const c = compare(doc, load(writeCsv(doc)).doc, 'csv');
    expect(c.faults).toEqual([]);
    expect([c.types, c.links]).toEqual([c.nodes, c.edges]);
  });

  it('reads its own template without a warning', () => {
    const { doc, issues } = load(csvTemplate());
    expect(issues.filter((i) => i.severity !== 'info')).toEqual([]);
    expect(link(doc)).toContain('CB-1>ATS-1:normal');
    expect(link(doc)).toContain('GEN-1>ATS-1:emergency');
    expect(doc.nodes.find((n) => n.id === 'P-1')).toMatchObject({ type: 'load', load: 'motor' });
    expect(doc.nodes.find((n) => n.id === 'CB-1')?.rating).toMatchObject({ a: 400, poles: 3 });
    expect(doc.nodes.find((n) => n.id === 'CB-1')?.in).toBe(doc.nodes.find((n) => n.id === 'MSB')?.in);
  });

  it('takes the headings of a real schedule: a title, odd names, units in the heading, semicolons', () => {
    const { doc } = load(
      [
        'ELECTRICAL EQUIPMENT SCHEDULE;;;;;',
        ';;;;;',
        'EQUIP. NO.;DESCRIPTION;FED FROM;VOLTAGE (kV);RATING (KVA);AIC',
        'U1;Utility service;;12.47;;',
        'T1;Pad mounted transformer;U1;12.47;750;',
        'MDP;Main distribution panel;T1;0.48;;65000',
      ].join('\n'),
    );
    expect(doc.nodes.map((n) => [n.id, n.type])).toEqual([
      ['U1', 'utility'],
      ['T1', 'transformer'],
      ['MDP', 'panel'],
    ]);
    expect(doc.nodes[1]!.rating).toMatchObject({ v: 12470, kva: 750 });
    expect(doc.nodes[2]!.rating).toMatchObject({ v: 480, ka: 65 });
    expect(link(doc)).toEqual(['U1>T1', 'T1>MDP']);
  });

  it('reads a second table of connections', () => {
    const { doc } = load(
      'Tag,Type,Volts\nUTIL,utility,480\nGEN,generator,480\nATS-1,ats,480\nLP,panel,480\n\nFrom,To,Port,Conductors\nUTIL,ATS-1,normal,4#500\nGEN,ATS-1,emergency,\nATS-1,LP,,\n',
    );
    expect(link(doc)).toEqual(['UTIL>ATS-1:normal', 'GEN>ATS-1:emergency', 'ATS-1>LP']);
    expect(doc.edges[0]!.conductors).toBe('4#500');
  });

  it('adds what a row names as its source, and says so', () => {
    const { doc, issues } = load('Tag,Type,Fed from\nLP-1,panel,MSB\n');
    expect(doc.nodes.map((n) => n.id)).toContain('MSB');
    expect(issues.map((i) => i.code)).toContain('missing-source');
  });

  it('guesses with low confidence and an issue where the type is unknown', () => {
    const { doc, issues } = load('Tag,Type,Fed from\nU,utility,\nZZ-9,frobnicator,U\n');
    const n = doc.nodes.find((x) => x.id === 'ZZ-9')!;
    expect(n.type).toBe('load');
    expect(n.source!.confidence).toBeLessThan(0.5);
    expect(issues.some((i) => i.code === 'guessed-type' && i.ids.includes('ZZ-9'))).toBe(true);
  });

  it('never writes a cell that a spreadsheet would run, and keeps markup out', () => {
    const text = writeCsv({ ...sample('commercial-service'), nodes: [{ id: 'A', type: 'bus', tag: '=HYPERLINK("x")' }], edges: [], assemblies: [] });
    expect(text).toContain(`"'=HYPERLINK(""x"")"`);
    const { doc } = load('Tag,Type,Description\nU,utility,<img src=x onerror=alert(1)>\n');
    expect(doc.nodes[0]!.name).not.toMatch(/[<>]/);
  });

  it('says what is missing when no heading is found', () => {
    expect(() => load('1,2,3\n4,5,6\n')).toThrow(/heading/);
  });
});

it('speaks of a schedule and never of a page or a drawing', async () => {
  const rows = ['tag,type,fed from,rating', 'UTIL,utility,,', 'MSB,switchboard,UTIL,2000 A', 'P-1,panel,MSB,', 'P-7,panel,,', 'M-1,motor,P-1,'].join('\n');
  const r = await importFile({ name: 'schedule.csv', data: new TextEncoder().encode(rows).buffer as ArrayBuffer });
  const all = [...r.issues.map((i) => i.text), ...r.notes];
  expect(all.length).toBeGreaterThan(2);
  expect(all.filter((t) => /\b(page|drawing)\b/i.test(t))).toEqual([]);
});
