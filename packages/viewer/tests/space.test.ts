import { describe, expect, it } from 'vitest';
import type { AnchorMap, V3 } from '@openline3d/core';
import { FACE, moveWithin, isFree, freeSpot, walkMotion } from '../src/camera/walk';
import { buriedAndRisen } from '../src/flow/Conductors';
import { inLane, lanesOf } from '../src/flow/lanes';
import { spaceOfBuilding, without } from '../src/space/building';
import { roomsInSight, wallHit } from '../src/space/sight';
import { blocked, spaceOf } from '../src/space/space';
import { findTarget, pick, targetsOf } from '../src/space/targets';
import { LOW, wallHeight, wallPieces, wallsOf } from '../src/space/walls';
import { plan } from './plan';

const space = spaceOf(plan);
const shared = space.walls.find((w) => w.neg && w.pos)!;

describe('walls', () => {
  it('gives two rooms one wall between them and closes the building all round', () => {
    expect(space.walls.filter((w) => w.neg && w.pos)).toHaveLength(1);
    expect([shared.neg, shared.pos]).toEqual(['elec', 'hall']);
    expect(shared.c).toBeCloseTo(6.1);
    // one shared wall, one at each end, two on each side because the rooms differ in height
    expect(space.walls).toHaveLength(7);
    expect(space.walls.some((w) => w.neg === 'yard' || w.pos === 'yard')).toBe(false);
  });
  it('cuts each door out of its wall, from the higher floor', () => {
    expect(shared.openings).toEqual([{ at: 5, w: 1.8, top: 2.5, door: 0 }]);
    const mine = wallPieces(space.walls).filter((p) => p.wall === shared.index);
    expect(mine.map((p) => [p.a0, p.a1, p.y0])).toEqual([
      [shared.a0, 4.1, 0],
      [4.1, 5.9, 2.5],
      [5.9, shared.a1, 0],
    ]);
    const side = space.walls.find((w) => w.openings.some((o) => o.door === 1))!;
    expect([side.axis, side.neg, side.pos]).toEqual(['z', null, 'elec']);
  });
  it('puts a door nowhere when the plan places it away from every wall', () => {
    const stray = wallsOf({ rooms: plan.rooms, doors: [{ ...plan.doors[0]!, at: [5, 9] }] });
    expect(stray.flatMap((w) => w.openings)).toEqual([]);
  });
  it('lowers the walls in front of a camera that looks down, and keeps those behind', () => {
    const south = space.walls.find((w) => w.axis === 'x' && w.pos === null)!;
    const north = space.walls.find((w) => w.axis === 'x' && w.neg === null)!;
    expect(wallHeight(south, true, 5, 40, 5, 6, south.y1)).toBe(south.y0 + LOW);
    expect(wallHeight(north, true, 5, 40, 5, 6, north.y1)).toBe(north.y1);
    // over the line of the wall nothing changes, whichever height it has now
    for (const now of [1, south.y1]) expect(wallHeight(south, true, 5, south.c + 0.3, 5, 6, now)).toBe(now);
  });
  it('takes a wall away at eye level only when it hides the subject', () => {
    expect(wallHeight(shared, false, 5, 12, 5, 1, 4)).toBe(shared.y0);
    expect(wallHeight(shared, false, 5, 5, 5, 1, 0)).toBe(shared.y1);
  });
});

describe('sight', () => {
  const up = space.walls.map((w) => w.y1);
  it('stops a ray at a wall, lets it through an open door and over a lowered wall', () => {
    const o: V3 = [5, 1.6, 4];
    expect(wallHit(space.walls, up, [0, 0], o, [0, 0, 1])).toBeCloseTo(shared.c - shared.t / 2 - 4);
    expect(wallHit(space.walls, up, [1, 0], o, [0, 0, 1])).toBeGreaterThan(9);
    expect(wallHit(space.walls, up, [1, 0], [2, 1.6, 4], [0, 0, 1])).toBeLessThan(3);
    const low = up.map((y, i) => (i === shared.index ? 1 : y));
    expect(wallHit(space.walls, low, [0, 0], o, [0, 0, 1])).toBeGreaterThan(9);
  });
  it('shows the next room only while the door is open', () => {
    expect([...roomsInSight(plan, [0, 0], 'elec')]).toEqual(['elec']);
    expect([...roomsInSight(plan, [0.4, 0], 'elec')].sort()).toEqual(['elec', 'hall']);
    expect([...roomsInSight(plan, [0, 1], 'elec')].sort()).toEqual(['elec', 'yard']);
    expect([...roomsInSight(plan, [0, 0], null)]).toEqual(['yard']);
  });
});

describe('walking', () => {
  const go = (x: number, z: number, dx: number, dz: number) => moveWithin(x, z, dx, dz, space.bounds, space.blockers);
  it('passes a door and stops at a wall, however long the step', () => {
    expect(go(5, 4, 0, 4).z).toBeCloseTo(8);
    const s = go(2, 4, 0, 40);
    expect(s.z).toBeLessThan(shared.c - shared.t / 2 - 0.2);
    expect(s.z).toBeGreaterThan(5.5);
  });
  it('slides along a wall', () => {
    const s = go(2, 5.6, 2, 2);
    expect(s.x).toBeCloseTo(4);
    expect(s.z).toBeLessThan(5.8);
  });
  it('does not walk through equipment and finds a free place beside it', () => {
    expect(go(5, 3, 0, -3).z).toBeGreaterThan(1.65 + 0.2);
    expect(isFree(5, 0.9, space.blockers)).toBe(false);
    const s = freeSpot(5, 0.9, space.blockers);
    expect(isFree(s.x, s.z, space.blockers)).toBe(true);
  });
  it('stops before the door of a cabinet and never shuts a narrow way between two of them', () => {
    expect(go(5, 3, 0, -3).z).toBeGreaterThan(1.65 + FACE - 0.01);
    const two = [
      { x0: 0, x1: 2, z0: 0, z1: 2, unit: 'a' },
      { x0: 2.6, x1: 4, z0: 0, z1: 2, unit: 'b' },
    ];
    const b = { x0: -9, z0: -9, x1: 9, z1: 9 };
    // straight up to one, through between the two, and away from a face that is already near
    expect(Math.abs(moveWithin(1, 5, 0, -9, b, two).z - 2 - FACE)).toBeLessThan(0.07);
    expect(moveWithin(2.3, 5, 0, -9, b, two).z).toBeLessThan(-3);
    expect(moveWithin(1, 2.3, 0, 3, b, two).z).toBeGreaterThan(5);
  });
  it('leaves the yard through a gate and nowhere else', () => {
    const fenced = space.fences.filter((f) => f.gate);
    expect(fenced).toHaveLength(1);
    const g = fenced[0]!.gate!;
    expect(isFree(g.x, g.z, space.blockers)).toBe(true);
    const f = fenced[0]!;
    expect(isFree(f.a[0] + (f.b[0] - f.a[0]) * 0.1, f.a[1] + (f.b[1] - f.a[1]) * 0.1, space.blockers)).toBe(false);
  });
  it('covers the same ground at 30 and at 144 frames a second', () => {
    const run = (hz: number) => {
      let v = { x: 0, z: 0 };
      let z = 0;
      for (let i = 0; i < hz; i++) {
        const m = walkMotion(v, { forward: 1, right: 0 }, 0, 1 / hz);
        v = m;
        z += m.dz;
      }
      return z;
    };
    expect(run(30)).toBeCloseTo(run(144), 6);
    expect(run(30)).toBeLessThan(-1.4);
  });
  it('is no faster on the diagonal', () => {
    const m = walkMotion({ x: 0, z: 0 }, { forward: 1, right: 1 }, 0.3, 0.1, 2);
    for (let i = 0, v = m; i < 40; i++) {
      v = walkMotion(v, { forward: 1, right: 1 }, 0.3, 0.1, 2);
      expect(Math.hypot(v.x, v.z)).toBeLessThanOrEqual(2.0001);
    }
  });
});

describe('floors', () => {
  it('knows the floor and the roof over a point', () => {
    expect(space.floorAt(5, 10)).toBe(0.4);
    expect(space.floorAt(-6, 5)).toBe(0);
    expect(space.roofAt(5, 3, 1)).toBe(4);
    expect(space.roofAt(-6, 5, 1)).toBe(Infinity);
  });
});

describe('picking', () => {
  const targets = targetsOf(plan);
  it('means the breaker when its door is hit and the lineup when the side is hit', () => {
    expect(pick(targets, [4, 1.4, 4], [0, 0, -1])?.target).toMatchObject({ id: 'BRK', part: 'cell' });
    expect(pick(targets, [9, 1.4, 0.9], [-1, 0, 0])?.target.id).toBe('SWG');
    expect(pick(targets, [4, 1.4, 4], [0, 0, 1])?.target.id).toBe('RACK');
    expect(pick(targets, [4, 1.4, 4], [0, 1, 0])).toBeNull();
    // something nearer is in the way
    expect(pick(targets, [4, 1.4, 4], [0, 0, -1], 1)).toBeNull();
  });
  it('turns boxes and faces with their unit', () => {
    const tx = findTarget(targets, 'TX')!;
    expect(tx.normal[0]).toBeCloseTo(1);
    // 1.6 m deep, turned a quarter: the ray along x meets the front at half the depth
    expect(pick([tx], [0, 1, 4], [-1, 0, 0])!.distance).toBeCloseTo(6 - 0.8, 1);
  });
  it('stands for the cell of a breaker, not for its nameplate', () => {
    expect(findTarget(targets, 'BRK')?.part).toBe('cell');
    expect(findTarget(targets, 'nothing')).toBeUndefined();
  });
});

describe('conductors', () => {
  it('lays routes that share a tray side by side', () => {
    const lanes = lanesOf(plan.routes.filter((r) => r.kind === 'tray'));
    expect(new Set(lanes).size).toBe(2);
  });
  it('shifts a route into its lane and still ends on both ports', () => {
    const { pts } = plan.routes[0]!;
    const out = inLane(pts, 0.1);
    expect(out[0]).toEqual(pts[0]);
    expect(out[out.length - 1]).toEqual(pts[pts.length - 1]);
    expect(out).toContainEqual([4.1, 3.2, 5.1]);
    expect(inLane(pts, 0)).toEqual(pts);
  });
  it('draws the buried part on the ground and the rest as conduit', () => {
    const parts = buriedAndRisen(plan.routes[2]!.pts, () => 0);
    expect(parts.map((p) => p.up)).toEqual([false, true]);
    expect(parts[0]!.pts.every((p) => Math.abs(p[1] - 0.03) < 1e-9)).toBe(true);
    expect(parts[1]!.pts[0]).toEqual([1, -0.1, 4]);
    expect(parts[1]!.pts.at(-1)).toEqual([4, 2.6, 4]);
  });
});

describe('a loaded building', () => {
  const box = (type: string, center: V3, size: V3) => ({ type, center, size, turned: false });
  const building = {
    bounds: { min: [0, 0, 0], max: [10, 7, 8] },
    levels: [{ y: 0 }, { y: 3.5 }],
    elements: [
      box('IFCWALL', [5, 1.5, 4], [10, 3, 0.2]),
      box('IFCDOOR', [5, 1, 4], [1, 2, 0.2]),
      box('IFCWALL', [5, 5, 2], [10, 3, 0.2]),
      box('IFCSLAB', [5, 0.1, 6], [10, 0.2, 4]),
    ],
  } as unknown as Parameters<typeof spaceOfBuilding>[0];
  const anchors: AnchorMap = { P1: { id: 'P1', host: 'el-1', center: [2, 1, 1], size: [1, 2, 0.6], normal: [0, 0, 1] } };
  const s = spaceOfBuilding(building, anchors);
  it('opens walls where the model has doors', () => {
    expect(isFree(5, 4, s.blockers, 0.3)).toBe(true);
    expect(isFree(3, 4, s.blockers)).toBe(false);
    expect(blocked(s.blockers, 2, 3, 2, 5)).toBe(true);
  });
  it('leaves out the walls of another storey and keeps the equipment', () => {
    expect(isFree(8, 2, s.blockers)).toBe(true);
    expect(isFree(2, 1, s.blockers)).toBe(false);
  });
  it('stands on the slab and under the next storey', () => {
    expect(s.floorAt(5, 6)).toBeCloseTo(0.2);
    expect(s.floorAt(5, 2)).toBe(0);
    expect(s.roofAt(5, 2, 1)).toBeCloseTo(3.15);
  });
  it('splits a box on both sides of a door', () => {
    const wall = { x0: 0, x1: 10, z0: 0, z1: 0.2 };
    expect(without(wall, { x0: 4, x1: 5, z0: -1, z1: 1 }).map((b) => [b.x0, b.x1])).toEqual([
      [0, 4],
      [5, 10],
    ]);
    expect(without(wall, { x0: 4, x1: 5, z0: 2, z1: 3 })).toEqual([wall]);
  });
});
