/** A wrong sheet is told before the check, and a one-line never is one. */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { importFile, type ImportResult } from '../src/index';
import { notOneLine } from '../src/look';
import { circle, line, rect, service, text, toDxf, toPdf, type Op } from './draw';

const read = (ops: readonly Op[]) => importFile({ name: 'page.pdf', data: toPdf(ops) });
const said = (r: ImportResult) => r.issues.find((i) => i.code === 'no-one-line')?.text ?? null;
const lines = (all: string[]) => all.map((s, i) => ({ s, h: 8, box: [40, 40 + 14 * i, 40 + 5 * s.length, 48 + 14 * i] as const }));

/** Rooms with doors. The boxes and arcs of a plan look like breakers and buses to the reader. */
const plan: Op[] = [
  { k: 'line', w: 4, pts: [[100, 100], [700, 100], [700, 500], [100, 500], [100, 100]] },
  { k: 'line', w: 4, pts: [[400, 100], [400, 500]] },
  rect(150, 150, 80, 30), text(170, 168, 'MSB'), rect(450, 150, 60, 60), text(465, 183, 'GEN-1'),
  line([190, 180], [190, 260]), rect(170, 260, 40, 24), text(180, 275, 'T-1'),
  text(180, 330, 'ELECTRICAL ROOM'), text(180, 342, '7.33 x 3.15 m'), text(500, 330, 'GENERATOR YARD'), text(500, 342, '8.52 x 10.89 m'),
  text(300, 540, '15.99 m'), text(90, 300, '3.15 m'), text(400, 600, 'FLOOR PLAN - LEVEL 1'), text(400, 612, '1/4" = 1\'-0"'),
]; // prettier-ignore

describe('a page that is no one-line', () => {
  it('a floor plan', async () => {
    const r = await read(plan);
    expect(said(r)).toMatch(/plan of a building/);
    // first in the list, and the only word about the page as a whole
    expect(r.issues[0]!.code).toBe('no-one-line');
  });
  it('a riser of another trade', () => {
    const l = lines(['SANITARY RISER DIAGRAM', '4" SAN', '2" VENT', 'WC', 'LAV', 'FCO', '3" CW', 'TO ROOF']);
    expect(notOneLine({ lines: l, pieces: 200, nodes: [], edges: [] })?.kind).toBe('other-trade');
  });
  it('a schedule', () => {
    const cells = ['DOOR SCHEDULE', ...Array.from({ length: 24 }, (_, i) => `D${i}`)].map((s, i) => ({
      s,
      h: 8,
      box: [40 + 80 * (i % 5), 40 + 14 * Math.floor(i / 5), 60 + 80 * (i % 5), 48 + 14 * Math.floor(i / 5)] as const,
    }));
    expect(notOneLine({ lines: cells, pieces: 30, nodes: [], edges: [] })?.kind).toBe('schedule');
  });
  it('a page of text', () => {
    const l = lines(Array.from({ length: 12 }, () => 'The contractor shall coordinate the work with the owner before any part of the building is closed.'));
    expect(notOneLine({ lines: l, pieces: 2, nodes: [], edges: [] })?.kind).toBe('text');
  });
});

describe('a one-line never is told to be something else', () => {
  it('in the plain style of many offices, as PDF and as DXF', async () => {
    expect(said(await read(service()))).toBeNull();
    expect(said(await importFile({ name: 'a.dxf', data: toDxf(service()) }))).toBeNull();
  });
  it('with a title that has the word plan in it, and with rooms written on it', async () => {
    const r = await read([
      ...service(),
      text(700, 600, 'POWER PLAN AND RISER'),
      text(700, 612, 'ELECTRICAL ROOM'),
      text(700, 624, 'GENERATOR YARD'),
      text(700, 636, 'SEE FLOOR PLAN'),
    ]);
    expect(said(r)).toBeNull();
  });
  const folder = new URL('../../../samples/files/', import.meta.url);
  it.each(readdirSync(folder).filter((f) => /\.(pdf|dxf)$/.test(f)))('the sample %s', async (f) => {
    const r = await importFile({ name: f, data: new Uint8Array(readFileSync(new URL(f, folder))).buffer });
    expect(said(r)).toBeNull();
  });
});

it('the smallest drawing with one circle and one box gets no word', async () => {
  const r = await read([circle(400, 100, 14), text(396, 104, 'G'), text(420, 104, 'GEN-1'), line([400, 114], [400, 200]), rect(370, 200, 60, 30), text(385, 218, 'LP-1')]);
  expect(said(r)).toBeNull();
});
