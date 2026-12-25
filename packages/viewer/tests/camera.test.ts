import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildModel, parseOneLine, type V3 } from '@openline3d/core';
import { openCatalog } from '@openline3d/equipment/catalog.ts';
import { compileRoom } from '@openline3d/layout';
import { flightAt, flightOf, FOV, nearAngle, overviewPose, standAt, yawPitch, type Pose } from '../src/camera/poses';
import { EYE, isFree } from '../src/camera/walk';
import { shotsOf } from '../src/export/poses';
import { blocked, spaceOf, walkable } from '../src/space/space';
import { findTarget, targetsOf } from '../src/space/targets';
import { plan } from './plan';

const space = spaceOf(plan);
const targets = targetsOf(plan);
const flat = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[2] - b[2]);

/** Share of the picture, -1 to 1 on both axes. */
function inPicture(p: V3, pose: Pose, fov: number, aspect: number): [number, number, number] {
  const [yaw, pitch] = yawPitch(pose);
  const d: V3 = [p[0] - pose.eye[0], p[1] - pose.eye[1], p[2] - pose.eye[2]];
  const x = d[0] * Math.cos(yaw) - d[2] * Math.sin(yaw);
  const ahead = -d[0] * Math.sin(yaw) - d[2] * Math.cos(yaw);
  const depth = ahead * Math.cos(pitch) + d[1] * Math.sin(pitch);
  const y = -ahead * Math.sin(pitch) + d[1] * Math.cos(pitch);
  const t = Math.tan((fov * Math.PI) / 360) * depth;
  return [x / t / aspect, y / t, depth];
}

describe('standing in front', () => {
  it('stands at eye height, square to a breaker, at arm to reading distance', () => {
    const t = findTarget(targets, 'BRK')!;
    const p = standAt(t, space);
    const face: V3 = [4, 1.4, 0.9 + 0.75 + 0.025];
    expect(p.eye[0]).toBeCloseTo(4);
    expect(p.eye[1]).toBeCloseTo(EYE);
    expect(flat(p.eye, face)).toBeGreaterThanOrEqual(1.2);
    expect(flat(p.eye, face)).toBeLessThanOrEqual(2.2);
    expect(p.eye[2]).toBeGreaterThan(face[2]);
  });
  it('counts the raised floor', () => {
    expect(standAt(findTarget(targets, 'RACK')!, space).eye[1]).toBeCloseTo(0.4 + EYE);
  });
  it('comes closer in a narrow aisle instead of standing in the wall', () => {
    const tight = spaceOf({ ...plan, units: plan.units.map((u) => (u.key === 'SWG' ? { ...u, pos: [5, 0, 4.2] as V3 } : u)) });
    const t = findTarget(targetsOf(tight.plan), 'BRK')!;
    const p = standAt(t, tight);
    expect(isFree(p.eye[0], p.eye[2], tight.blockers, 0.2)).toBe(true);
    expect(tight.roomAt(p.eye[0], p.eye[2])?.id).toBe('elec');
  });
});

describe.each(['data-hall-2n', 'industrial-mv', 'commercial-service', 'server-room'])('the sample %s', (name) => {
  const doc = parseOneLine(JSON.parse(readFileSync(new URL(`../../../samples/${name}.json`, import.meta.url), 'utf8')));
  if (!doc.ok) throw new Error(`${name} is not valid`);
  const real = compileRoom(buildModel(doc.doc), openCatalog);
  const s = spaceOf(real);
  const all = targetsOf(real);
  it('has a free place in the same room, in sight, for every unit and every device', () => {
    const bad: string[] = [];
    for (const id of new Set(all.map((t) => t.id))) {
      const t = findTarget(all, id)!;
      const { eye, at } = standAt(t, s);
      // on the roof other things stand in the way than in the room below
      const { blockers } = walkable(s, eye[0], eye[2], eye[1] - EYE);
      if (!isFree(eye[0], eye[2], blockers, 0.2)) bad.push(`${id} stands in something`);
      if ((s.roomAt(eye[0], eye[2], eye[1] - EYE)?.id ?? null) !== t.room) bad.push(`${id} is seen from another room`);
      if (blocked(blockers, eye[0], eye[2], at[0], at[2], 0, t.host)) bad.push(`${id} is hidden`);
    }
    expect(bad).toEqual([]);
  });
  it('starts a visitor in a free place', () => {
    const { eye } = real.start;
    expect(isFree(eye[0], eye[2], s.blockers, 0.2)).toBe(true);
  });
  it.each([1.6, 0.46])('fits every room into the overview at a shape of %s', (aspect) => {
    const p = overviewPose(s, all, FOV.overview, aspect);
    for (const r of real.rooms.filter((q) => !q.outdoor))
      for (const x of [r.rect[0], r.rect[2]])
        for (const z of [r.rect[1], r.rect[3]]) {
          const [u, v, depth] = inPicture([x, r.floorY, z], p, FOV.overview, aspect);
          expect(depth).toBeGreaterThan(0);
          expect(Math.max(Math.abs(u), Math.abs(v))).toBeLessThan(1);
        }
  });
  it('takes label pictures only from places where a person can stand', () => {
    const shots = shotsOf(all, s, FOV.walk, 4 / 3);
    expect(new Set(shots.map((q) => q.host)).size).toBe(real.units.length);
    for (const q of shots)
      expect(isFree(q.pose.eye[0], q.pose.eye[2], walkable(s, q.pose.eye[0], q.pose.eye[2], q.pose.eye[1] - EYE).blockers, 0.19), `${q.host} ${q.view}`).toBe(true);
  });
});

describe('flights', () => {
  const at = (x: number, y: number, z: number, tx: number, ty: number, tz: number): Pose => ({ eye: [x, y, z], at: [tx, ty, tz] });
  it('begins and ends exactly on its poses', () => {
    const [a, b] = [at(-20, 25, 30, 5, 0, 6), at(5, 1.65, 3, 5, 1.4, 1)];
    const f = flightOf(a, b, space);
    const [s, e] = [flightAt(f, 0), flightAt(f, 1)];
    a.eye.forEach((v, i) => expect(s.eye[i]).toBeCloseTo(v));
    b.eye.forEach((v, i) => expect(e.eye[i]).toBeCloseTo(v));
    expect(Math.sin(e.yaw - yawPitch(b)[0])).toBeCloseTo(0);
    expect(e.pitch).toBeCloseTo(yawPitch(b)[1]);
  });
  it('walks straight when the way is clear and goes over the walls when it is not', () => {
    const from = at(2, 1.65, 4, 2, 1.5, 1);
    expect(flightOf(from, at(8, 1.65, 4, 8, 1.5, 1), space).lift).toBe(0);
    const over = flightOf(from, at(2, 2.05, 9, 2, 1.5, 12), space);
    const top = Math.max(...space.walls.map((w) => w.y1));
    expect(over.lift).toBeGreaterThan(0);
    // at the wall itself the camera is above it
    for (let t = 0; t <= 1; t += 0.01) {
      const { eye } = flightAt(over, t);
      if (Math.abs(eye[2] - 6.1) < 0.12) expect(eye[1]).toBeGreaterThan(top - 0.3);
    }
  });
  it('turns the short way round', () => {
    expect(nearAngle(3, -3)).toBeCloseTo(2 * Math.PI - 3);
    expect(nearAngle(0.1, -0.1)).toBeCloseTo(-0.1);
    expect(Math.abs(nearAngle(0, 7) - 0)).toBeLessThanOrEqual(Math.PI);
  });
});
