/** A power pole stands beside a building, and the picture of it must not be a picture of the building. */
import { describe, expect, it } from 'vitest';
import { openCatalog } from '@openline3d/equipment/catalog.ts';
import { compileRoom } from '@openline3d/layout';
import { CASES, modelOf, sample } from '../../layout/tests/room-cases';
import { carried, frameOf, subjectOf, wallShare, cornersOf, extent } from '../src/camera/frame';
import { spaceOf } from '../src/space/space';
import { findTarget, targetsOf, type Target } from '../src/space/targets';

const SAMPLES = ['data-hall-2n', 'industrial-mv', 'commercial-service', 'server-room'];
const DOCS: [string, () => unknown][] = [...SAMPLES.map((n): [string, () => unknown] => [n, () => sample(n)]), ...CASES.filter(([n]) => !SAMPLES.includes(n))];
/** a narrow column, the pane of the studio, and the pane alone on a wide screen */
const SHAPES = [0.62, 1.51, 2.2];

it('shows no building over more than a tenth of the picture of any utility pole', () => {
  const bad: string[] = [];
  let n = 0;
  for (const [name, doc] of DOCS) {
    const plan = compileRoom(modelOf(doc()), openCatalog);
    const space = spaceOf(plan);
    const all = targetsOf(plan);
    for (const u of plan.units.filter((q) => q.kind === 'utility-service')) {
      const s = subjectOf(findTarget(all, u.ids[0]!)!, all);
      for (const aspect of SHAPES) {
        n++;
        const f = frameOf(s, space, all, { aspect });
        const share = wallShare(f.pose.eye, f.pose.at, f.fov, aspect, space.walls, f.focus);
        if (share > 0.1) bad.push(`${name} ${u.ids[0]} at ${aspect}: ${(share * 100).toFixed(0)} %`);
      }
    }
  }
  expect(n).toBeGreaterThan(20);
  expect(bad).toEqual([]);
});

describe('the same item with another model', () => {
  const plan = compileRoom(modelOf(sample('data-hall-2n')), openCatalog);
  const [space, all] = [spaceOf(plan), targetsOf(plan)];
  const moved = (by: number, turn: number, grow = 1): Target[] =>
    all.map((t) => {
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      const at = (x: number, z: number): [number, number] => [x * c + z * s, -x * s + z * c];
      const [x, z] = at(t.center[0] * grow, t.center[2] * grow);
      const [nx, nz] = at(t.normal[0], t.normal[2]);
      return { ...t, center: [x + by, t.center[1] * grow, z], rotY: t.rotY + turn, normal: [nx, t.normal[1], nz], size: t.size.map((v) => v * grow) as [number, number, number] };
    });
  const box = (s: ReturnType<typeof subjectOf>, pose: { eye: [number, number, number]; at: [number, number, number] }, fov: number) => extent(cornersOf(s), pose, fov, 1.5)!;

  it.each(['UPS-A', 'MSB-A', '52-M-A', 'ROW2'])('%s stays in the picture as it was when the room is laid out again', (id) => {
    const from = subjectOf(findTarget(all, id)!, all);
    const f = frameOf(from, space, all, { aspect: 1.5 });
    const before = box(from, f.pose as never, f.fov);
    for (const [by, turn, grow] of [
      [13, 0, 1],
      [-4, Math.PI / 2, 1],
      [2, 0, 1.12],
    ] as const) {
      const now = moved(by, turn, grow);
      const to = subjectOf(findTarget(now, id)!, now);
      const pose = carried(f.pose, from, to, now, f.away)!;
      expect(pose, `${by} ${turn}`).not.toBeNull();
      box(to, pose as never, f.fov).forEach((v, i) => expect(Math.abs(v - before[i]!)).toBeLessThan(grow === 1 ? 0.002 : 0.2));
    }
  });
  it('is framed anew when it is another thing now, or when something came to stand before it', () => {
    const from = subjectOf(findTarget(all, 'UPS-A')!, all);
    const f = frameOf(from, space, all, { aspect: 1.5 });
    expect(carried(f.pose, from, { ...from, size: [from.size[0] * 2, from.size[1] * 2, from.size[2] * 2] }, all, f.away)).toBeNull();
    const mid = [0, 1, 2].map((i) => f.pose.eye[i]! * 0.4 + from.center[i]! * 0.6) as [number, number, number];
    const block: Target = { ...findTarget(all, 'UPS-A')!, id: 'NEW', host: 'NEW', center: mid, size: [3, 3, 0.5] };
    expect(carried(f.pose, from, from, [...all, block], f.away)).toBeNull();
  });
  it('is framed anew when a neighbour came to fill the edge of the picture, not when it was there before', () => {
    const from = subjectOf(findTarget(all, 'UPS-A')!, all);
    const f = frameOf(from, space, all, { aspect: 1.5 });
    const d = [0, 1, 2].map((i) => f.pose.at[i]! - f.pose.eye[i]!);
    // at arm's length and to the right of the eye: it covers nothing of the item
    const at = [f.pose.eye[0] + d[0]! * 0.3 - d[2]! * 0.3, 1.2, f.pose.eye[2] + d[2]! * 0.3 + d[0]! * 0.3] as [number, number, number];
    const back: Target = { ...findTarget(all, 'UPS-A')!, id: 'NEW', host: 'NEW', center: at, size: [0.7, 2.4, 0.7] };
    const lens = { fov: f.fov, aspect: 1.5 };
    expect(carried(f.pose, from, from, [...all, back], f.away)).not.toBeNull();
    expect(carried(f.pose, from, from, [...all, back], f.away, { ...lens, before: all })).toBeNull();
    expect(carried(f.pose, from, from, [...all, back], f.away, { ...lens, before: [...all, back] })).not.toBeNull();
  });
});
