/**
 * Writes the samples as PDF, DXF and CSV, for trying the import without a drawing of your own.
 * Run `npx tsx packages/import/tools/sample-files.ts` after a change to a sample, the sheet
 * layout or a writer. `--check` only compares and fails when a file is out of date.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildModel, parseOneLine } from '@openline3d/core';
import { layoutSheet } from '@openline3d/layout';
import { exportCsv, exportDxf, exportPdf } from '../src/index';

const here = (p: string) => fileURLToPath(new URL(`../../../samples/${p}`, import.meta.url));
const check = process.argv.includes('--check');
if (!check) mkdirSync(here('files'), { recursive: true });
let stale = 0;
for (const id of ['data-hall-2n', 'commercial-service', 'industrial-mv', 'server-room']) {
  const r = parseOneLine(JSON.parse(readFileSync(here(`${id}.json`), 'utf8')));
  if (!r.ok) throw new Error(`${id}: ${r.issues.map((i) => i.text).join(' ')}`);
  const layout = layoutSheet(buildModel(r.doc));
  const files = { pdf: Buffer.from(exportPdf(r.doc, layout)), dxf: Buffer.from(exportDxf(r.doc, layout)), csv: Buffer.from(exportCsv(r.doc)) };
  for (const [kind, data] of Object.entries(files)) {
    const file = here(`files/${id}.${kind}`);
    const same = existsSync(file) && readFileSync(file).equals(data);
    if (!same) stale++;
    if (!check && !same) writeFileSync(file, data);
    console.log(`${same ? 'current' : check ? 'STALE  ' : 'written'} samples/files/${id}.${kind}, ${Math.ceil(data.length / 1024)} KB`);
  }
}
if (check && stale) process.exit(1);
