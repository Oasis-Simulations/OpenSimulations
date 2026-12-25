import { describe, expect, it } from 'vitest';
import { openEnds } from '@openline3d/equipment/shared/openEnds';
import { sample } from '../../layout/tests/room-cases';
import { spaceOf } from '../src/space/space';
import { waterPipes } from '../src/space/water';
import { compiled } from './fixtures';

describe.each([
  ['data-hall-2n', 12],
  ['industrial-mv', 12],
  ['commercial-service', 4],
  ['server-room', 0],
])('the water pipes of %s', (name, count) => {
  const { model, plan } = compiled(sample(name));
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
