import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildModel, parseOneLine } from '@openline3d/core';
import { openCatalog } from '@openline3d/equipment/catalog.ts';
import { openEnds } from '@openline3d/equipment/shared/openEnds.ts';
import { compileRoom } from '@openline3d/layout';
import { spaceOf } from '../src/space/space';
import { waterPipes } from '../src/space/water';

describe.each([
  ['data-hall-2n', 12],
  ['industrial-mv', 12],
  ['commercial-service', 4],
  ['server-room', 0],
])('the water pipes of %s', (name, count) => {
  const doc = parseOneLine(JSON.parse(readFileSync(new URL(`../../../samples/${name}.json`, import.meta.url), 'utf8')));
  if (!doc.ok) throw new Error(`${name} is not valid`);
  const model = buildModel(doc.doc);
  const plan = compileRoom(model, openCatalog);
  const pipes = waterPipes(spaceOf(plan), model);

  it('go on from every flange, and end in a wall', () => {
    expect(pipes.length).toBe(count);
    expect(pipes.filter((p) => p.wall === null).map((p) => p.unit)).toEqual([]);
    for (const p of pipes) expect(p.pts.length).toBeGreaterThan(1);
  });
  it('are left out at a unit with other measures, whose flanges nobody knows', () => {
    for (const u of plan.units) expect(openEnds(model, { ...u, size: [u.size[0] + 0.1, u.size[1], u.size[2]] })).toEqual([]);
  });
});
