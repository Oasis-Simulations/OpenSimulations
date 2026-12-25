import { describe, expect, it } from 'vitest';
import type { PlanRoom } from '@openline3d/core';
import { writeIfc } from '../src/index';
import { planWalls } from '../src/write/walls';
import { planOf, sample } from './helpers';

describe('what the written IFC says', () => {
  it('names every breaker of a lineup, also two with the same tag', () => {
    const model = sample('commercial-service');
    const plan = planOf(model);
    const names = () => [...writeIfc(plan, model).matchAll(/IFCPROPERTYSINGLEVALUE\('([^']+)',\$,IFCTEXT/g)].map((m) => m[1]!).filter((x) => x !== 'NodeIds');
    const before = names();
    expect(before).toEqual(expect.arrayContaining(['F1', 'F2']));
    for (const id of ['F1', 'F2']) model.nodes.get(id)!.tag = 'Repeated';
    expect(names()).toEqual(before.map((x) => (x === 'F1' || x === 'F2' ? `Repeated (${x})` : x)));
  });
  it('lets the walls of two rooms side by side meet, and fills the outer corners only', () => {
    const room = (id: string, rect: PlanRoom['rect']) => ({ id, name: id, rect, floorY: 0, ceilingY: 3 }) as PlanRoom;
    const walls = planWalls({ rooms: [room('a', [0, 0, 5, 5]), room('b', [5, 0, 10, 5])], doors: [] });
    const front = walls.filter((w) => w.along === 'x' && w.c === 0).map((w) => [w.a0, w.a1]);
    expect(front).toEqual([
      [-0.1, 5],
      [5, 10.1],
    ]);
  });
});
