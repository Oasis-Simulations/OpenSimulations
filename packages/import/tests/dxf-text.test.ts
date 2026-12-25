/** The picture of a DXF on the check page has its words where CAD has them. */
import { readFileSync } from 'node:fs';
import { buildModel, parseOneLine } from '@openline3d/core';
import { layoutSheet } from '@openline3d/layout';
import { describe, expect, it } from 'vitest';
import { exportDxf } from '../src/index';
import { breakRows, lettersWidth } from '../src/letters';
import { Budget } from '../src/limits';
import { readDxf } from '../src/read/dxf';
import { drawingSvg } from '../src/underlay';
import { dxf, toDxf } from './draw';

const texts = async (more: string) => (await readDxf(toDxf([], '', dxf([0, 'LINE'], [8, 'W'], [10, 0], [20, 0], [11, 900], [21, 600]) + more), new Budget())).drawing.texts;

describe('a text', () => {
  it('is as wide as its letters, and not as wide as its number of letters', async () => {
    const [narrow, wide] = await texts(dxf([0, 'TEXT'], [10, 10], [20, 100], [40, 10], [1, 'illili']) + dxf([0, 'TEXT'], [10, 10], [20, 200], [40, 10], [1, 'MWMWMW']));
    // the page has a scale of its own, so the two are compared with each other
    expect(wide!.set!.run / narrow!.set!.run).toBeCloseTo(lettersWidth('MWMWMW', 1) / lettersWidth('illili', 1), 3);
    expect(narrow!.set!.run / narrow!.set!.size).toBeCloseTo(lettersWidth('illili', 1), 3);
  });
  it('keeps the width factor that the file gives', async () => {
    const [a, b] = await texts(dxf([0, 'TEXT'], [10, 10], [20, 100], [40, 10], [1, 'LEGEND']) + dxf([0, 'TEXT'], [10, 10], [20, 200], [40, 10], [41, 0.7], [1, 'LEGEND']));
    expect(b!.set!.run / a!.set!.run).toBeCloseTo(0.7, 5);
  });
  it('of several rows breaks at the width of its column', async () => {
    const note = 'Devices are drawn in their normal position. N.O. means normally open.';
    const rows = await texts(dxf([0, 'MTEXT'], [10, 100], [20, 300], [40, 8], [41, 160], [71, 1], [1, note]) + dxf([0, 'TEXT'], [10, 260], [20, 100], [40, 8], [1, 'EDGE']));
    // the page has a scale of its own, so a text at the edge of the column says where that is
    const edge = rows.pop()!.set!.at[0];
    expect(rows.length).toBeGreaterThan(2);
    expect(rows.map((t) => t.s).join(' ')).toBe(note);
    const start = rows[0]!.set!.at[0];
    for (const t of rows) expect(t.box[2]).toBeLessThanOrEqual(start + (edge - start) * 1.05);
  });
  it('that has no spaces stays whole', () => expect(breakRows('SWITCHGEAR', 10, 12)).toEqual(['SWITCHGEAR']));
});

it.each(['commercial-service', 'data-hall-2n', 'industrial-mv', 'server-room'])('legend, notes and title of %s stand inside the frame', async (name) => {
  const r = parseOneLine(JSON.parse(readFileSync(new URL(`../../../samples/${name}.json`, import.meta.url), 'utf8')));
  if (!r.ok) throw new Error('bad sample');
  const file = exportDxf(r.doc, layoutSheet(buildModel(r.doc)));
  const { drawing } = await readDxf(new TextEncoder().encode(file).buffer as ArrayBuffer, new Budget());
  // the border of the sheet: the lines that reach furthest
  const xs = drawing.segs.flatMap((s) => [s.a[0], s.b[0]]);
  const ys = drawing.segs.flatMap((s) => [s.a[1], s.b[1]]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const out = drawing.texts.filter((t) => t.box[0] < x0 || t.box[2] > x1 || t.box[1] < y0 || t.box[3] > y1);
  expect(out.map((t) => t.s)).toEqual([]);
  expect(drawing.texts.some((t) => /LEGEND/.test(t.s))).toBe(true);
  // the picture sets each text at the place and in the length that were measured
  const t = drawing.texts[0]!;
  expect(drawingSvg(drawing)).toContain(`textLength="${+t.set!.run.toFixed(2)}`);
});
