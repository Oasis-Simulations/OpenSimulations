/**
 * Writes the built rooms of three samples as IFC files, for trying "open a building model" without
 * a model of your own. Run `npx tsx samples/build-ifc.ts` after a change to a sample, the room
 * compiler or an equipment spec. `--check` only compares and fails when a file is out of date.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildModel, parseOneLine } from '../packages/core/src/index';
import { openCatalog } from '../packages/equipment/src/catalog';
import { compileRoom } from '../packages/layout/src/index';
import { writeIfc } from '../packages/bim/src/write/ifc';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const check = process.argv.includes('--check');
mkdirSync(here('files'), { recursive: true });
let stale = 0;
for (const id of ['data-hall-2n', 'commercial-service', 'server-room']) {
  const r = parseOneLine(JSON.parse(readFileSync(here(`${id}.json`), 'utf8')));
  if (!r.ok) throw new Error(`${id}: ${r.issues.map((i) => i.text).join(' ')}`);
  const model = buildModel(r.doc);
  const text = writeIfc(compileRoom(model, openCatalog), model);
  const file = here(`files/${id}.ifc`);
  const same = existsSync(file) && readFileSync(file, 'utf8') === text;
  if (check) {
    if (!same) stale++;
    console.log(`${same ? 'current ' : 'STALE   '} samples/files/${id}.ifc`);
  } else {
    writeFileSync(file, text);
    console.log(`${same ? 'same    ' : 'written '} samples/files/${id}.ifc, ${Math.round(text.length / 1024)} KB`);
  }
}
if (stale) process.exit(1);
