import { readFileSync } from 'node:fs';
import { buildModel, parseOneLine } from '@openline3d/core';
import { layoutSheet } from '@openline3d/layout';
import { describe, expect, it } from 'vitest';
import { exportCsv, exportDxf, exportPdf, importFile } from '../src/index';
import { compare } from './same';

/**
 * Our own files must come back whole: every type, tag, connection, port, lineup, normal
 * position, starter, interlock, note and printed rating.
 */
describe.each(['data-hall-2n', 'commercial-service', 'industrial-mv', 'server-room'])('%s', (name) => {
  const r = parseOneLine(JSON.parse(readFileSync(new URL(`../../../samples/${name}.json`, import.meta.url), 'utf8')));
  if (!r.ok) throw new Error('bad sample');
  const doc = r.doc;
  const layout = layoutSheet(buildModel(doc));
  const files = { pdf: () => exportPdf(doc, layout), dxf: () => new TextEncoder().encode(exportDxf(doc, layout)), csv: () => new TextEncoder().encode(exportCsv(doc)) };
  it.each(['pdf', 'dxf', 'csv'] as const)('comes back the same from %s', async (kind) => {
    const back = await importFile({ name: `${name}.${kind}`, data: files[kind]().slice().buffer as ArrayBuffer });
    const c = compare(doc, back.doc, kind);
    expect(c.faults).toEqual([]);
    expect(c).toMatchObject({ types: c.nodes, links: c.edges, homes: c.nodes, ratings: c.nodes });
    // nothing starts open, or is asked about, that the document did not have that way
    expect(back.issues.filter((i) => ['starts-open', 'two-sources', 'interlock-unclear'].includes(i.code))).toEqual([]);
    if (kind === 'csv') return;
    // every item can be found again on the drawing
    for (const n of back.doc.nodes) expect(n.source?.box, n.id).toBeDefined();
  });
});

/**
 * Plants that no sample shows: 34.5 and 20 kV, 50 Hz, a reserve UPS, two generators on a board of
 * their own, a single panel. On paper a bus also carries the short-circuit rating and the wires of
 * its board, so what a bus gained that way is no fault here.
 */
describe.each(['reserve-ups', 'fifty-hertz', 'charging-site', 'two-generators', 'one-panel', 'double-ended'])('the plant %s', (name) => {
  const r = parseOneLine(JSON.parse(readFileSync(new URL(`./plants/${name}.json`, import.meta.url), 'utf8')));
  if (!r.ok) throw new Error('bad plant');
  const doc = r.doc;
  const layout = layoutSheet(buildModel(doc));
  const files = { pdf: () => exportPdf(doc, layout), dxf: () => new TextEncoder().encode(exportDxf(doc, layout)), csv: () => new TextEncoder().encode(exportCsv(doc)) };
  it.each(['pdf', 'dxf', 'csv'] as const)('comes back the same from %s', async (kind) => {
    const back = await importFile({ name: `${name}.${kind}`, data: files[kind]().slice().buffer as ArrayBuffer });
    const c = compare(doc, back.doc, kind);
    expect(c).toMatchObject({ types: c.nodes, links: c.edges, homes: c.nodes, ratings: c.nodes });
    expect(c.faults.filter((f) => !/: (ka|phases|wires|v) was /.test(f))).toEqual([]);
    expect(back.doc.hz).toBe(doc.hz);
    const sources = (d: typeof doc) => d.nodes.filter((n) => n.type === 'utility' || n.type === 'generator').map((n) => n.tag ?? n.id).sort(); // prettier-ignore
    expect(sources(back.doc)).toEqual(sources(doc));
    expect(back.issues.filter((i) => i.code === 'no-source-found')).toEqual([]);
  });
});

it('keeps the rating of a lineup out of its tag', async () => {
  // when no bus repeats it, the rating stands once, behind the name: `MVS  MV SWITCHGEAR  25 kA, 3PH, 3W`
  const raw = JSON.parse(readFileSync(new URL('../../../samples/industrial-mv.json', import.meta.url), 'utf8'));
  for (const n of raw.nodes) if (n.type === 'bus') for (const k of ['ka', 'phases', 'wires']) delete n.rating[k];
  for (const a of raw.assemblies) Object.assign(a.rating, { phases: 3, wires: 3 });
  const r = parseOneLine(raw);
  if (!r.ok) throw new Error('bad sample');
  const pdf = exportPdf(r.doc, layoutSheet(buildModel(r.doc)));
  const back = await importFile({ name: 'a.pdf', data: pdf.slice().buffer as ArrayBuffer });
  const tags = (d: typeof r.doc) => d.assemblies.map((a) => a.tag ?? a.id).sort(); // prettier-ignore
  expect(tags(back.doc)).toEqual(tags(r.doc));
});
