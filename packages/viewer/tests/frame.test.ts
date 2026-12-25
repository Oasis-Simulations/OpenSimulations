import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildModel, parseOneLine, type V3 } from '@openline3d/core';
import { openCatalog } from '@openline3d/equipment/catalog.ts';
import { compileRoom } from '@openline3d/layout';
import { cornersOf, extent, frameOf, MOST_TURN, subjectOf, WIDEST } from '../src/camera/frame';
import { EYE, isFree } from '../src/camera/walk';
import { spaceOf, walkable } from '../src/space/space';
import { findTarget, MINOR, rayBox, targetsOf } from '../src/space/targets';

/** the pane of the studio at 1440 x 900, the pane alone on a wide screen, and a phone */
const SHAPES = { studio: 830 / 550, wide: 2.2, phone: 0.62 };

describe.each(['data-hall-2n', 'industrial-mv', 'commercial-service', 'server-room'])('every item of %s', (name) => {
  const doc = parseOneLine(JSON.parse(readFileSync(new URL(`../../../samples/${name}.json`, import.meta.url), 'utf8')));
  if (!doc.ok) throw new Error(`${name} is not valid`);
  const plan = compileRoom(buildModel(doc.doc), openCatalog);
  const space = spaceOf(plan);
  const all = targetsOf(plan);
  const bodies = plan.units.map((u) => findTarget(all, all.find((t) => t.host === u.key && t.body)!.id)!);
  const show = (id: string, aspect: number, walking = false) => {
    const s = subjectOf(findTarget(all, id)!, all);
    const f = frameOf(s, space, all, { aspect, walking });
    return { ...f, s, box: extent(cornersOf(s), f.pose, f.fov, aspect) };
  };

  it.each(Object.entries(SHAPES))('is seen whole with air around it, and big enough, in the %s pane', (_, aspect) => {
    const bad: string[] = [];
    for (const t of bodies) {
      const { box, fov, pose, s } = show(t.id, aspect);
      if (!box) {
        bad.push(`${t.id} is behind the eye`);
        continue;
      }
      const air = Math.min(box[0] + 1, box[1] + 1, 1 - box[2], 1 - box[3]) / 2;
      const share = Math.max(box[2] - box[0], box[3] - box[1]) / 2;
      if (air < 0.11) bad.push(`${t.id} has ${(air * 100).toFixed(0)} % air`);
      if (share < 0.6 && Math.hypot(pose.eye[0] - s.center[0], pose.eye[2] - s.center[2]) > 2.2) bad.push(`${t.id} takes ${(share * 100).toFixed(0)} % of the pane`);
      if (fov > WIDEST) bad.push(`${t.id} needs a lens of ${fov} degrees`);
      // nothing but the unit itself is where the eye is
      if (all.some((o) => o.body && rayBox(o, pose.eye, [0, 1, 0]) === 0)) bad.push(`${t.id} is seen from inside something`);
    }
    expect(bad).toEqual([]);
  });

  it('is seen from standing height and a little from the side wherever the room allows it', () => {
    const upright = bodies.filter((t) => {
      const { pose, s } = show(t.id, SHAPES.studio);
      const turned = Math.abs(Math.sin(Math.atan2(pose.eye[0] - s.center[0], pose.eye[2] - s.center[2]) - Math.atan2(s.normal[0], s.normal[2])));
      return Math.abs(pose.eye[1] - space.floorAt(s.center[0], s.center[2], s.center[1]) - EYE) < 0.01 && turned > 0.17;
    });
    expect(upright.length / bodies.length).toBeGreaterThan(0.8);
  });

  it('is seen from the front, with nothing before it that is not drawn as an outline', () => {
    const bad: string[] = [];
    for (const t of bodies) {
      const { pose, s, away } = show(t.id, SHAPES.studio);
      // a pole has no blank side, everything else has
      const most = s.size[1] > 6 ? 65 : MOST_TURN + 0.5;
      const d = Math.atan2(pose.eye[0] - s.center[0], pose.eye[2] - s.center[2]) - Math.atan2(s.normal[0], s.normal[2]);
      const turn = Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) * (180 / Math.PI);
      if (turn > most) bad.push(`${t.id} is seen from ${turn.toFixed(0)} degrees`);
      const f = { eye: pose.eye, at: s.center };
      const ray: V3 = [f.at[0] - f.eye[0], f.at[1] - f.eye[1], f.at[2] - f.eye[2]];
      for (const o of bodies) if (o.host !== t.host && !away.includes(o.host) && (rayBox(o, pose.eye, ray) ?? 9) < 0.95) bad.push(`${o.id} stands before ${t.id}`);
    }
    expect(bad).toEqual([]);
  });

  it('shows every bar and device from the front in every pane', () => {
    const bad: string[] = [];
    for (const [shape, aspect] of Object.entries(SHAPES))
      for (const t of all.filter((q) => !q.body && !MINOR.has(q.part) && Math.hypot(q.normal[0], q.normal[2]) > 0.2)) {
        const { pose } = frameOf(subjectOf(t, all), space, all, { aspect });
        const d = Math.atan2(pose.eye[0] - t.center[0], pose.eye[2] - t.center[2]) - Math.atan2(t.normal[0], t.normal[2]);
        const turn = Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) * (180 / Math.PI);
        if (turn > MOST_TURN + 1) bad.push(`${t.id} ${t.part} is seen from ${turn.toFixed(0)} degrees in the ${shape} pane`);
      }
    expect(bad).toEqual([]);
  });

  it.each(Object.entries(SHAPES))('looks at nothing from below, and shows for a bus the whole board with its mimic, in the %s pane', (_, aspect) => {
    const bad: string[] = [];
    for (const id of new Set(all.map((t) => t.id))) {
      const t = findTarget(all, id)!;
      const unit = all.find((q) => q.host === t.host && q.body)!;
      // a pole is looked up at
      if (unit.size[1] > 6) continue;
      const { pose, fov } = show(id, aspect);
      const up = Math.atan2(pose.at[1] - pose.eye[1], Math.hypot(pose.at[0] - pose.eye[0], pose.at[2] - pose.eye[2])) * (180 / Math.PI);
      if (up > 8) bad.push(`${id} is seen from ${up.toFixed(0)} degrees below`);
      if (t.part !== 'bus') continue;
      if (pose.eye[1] < unit.center[1]) bad.push(`${id}: the eye is below the middle of the board`);
      // the strip with the mimic, and the foot of the board under it
      for (const y of [t.center[1] + t.size[1] / 2, unit.center[1] - unit.size[1] / 2]) {
        const b = extent(cornersOf({ ...t, center: [t.center[0], y, t.center[2]], size: [t.size[0], 0.01, t.size[2]] }), pose, fov, aspect);
        if (!b || Math.min(b[0], b[1]) < -0.97 || Math.max(b[2], b[3]) > 0.97) bad.push(`${id} is cut at ${y.toFixed(1)} m`);
      }
    }
    expect(bad).toEqual([]);
  });

  it.each(Object.entries(SHAPES))('shows a device with its neighbours in the %s pane', (_, aspect) => {
    const bad: string[] = [];
    for (const id of new Set(all.filter((t) => !t.body && t.part === 'cell').map((t) => t.id))) {
      const { box } = show(id, aspect);
      const share = box ? Math.max(box[2] - box[0], box[3] - box[1]) / 2 : 0;
      if (!box || Math.min(box[0], box[1]) < -0.95 || Math.max(box[2], box[3]) > 0.95) bad.push(`${id} is cut`);
      else if (share < 0.2) bad.push(`${id} takes ${(share * 100).toFixed(0)} %`);
    }
    expect(bad).toEqual([]);
  });

  it('keeps a walker on a free place in the room of the item', () => {
    const bad: string[] = [];
    for (const id of new Set(all.map((t) => t.id))) {
      const { pose, s } = show(id, SHAPES.studio, true);
      const feet = pose.eye[1] - EYE;
      if (!isFree(pose.eye[0], pose.eye[2], walkable(space, pose.eye[0], pose.eye[2], feet).blockers, 0.2)) bad.push(`${id}: the walker stands in something`);
      if ((space.roomAt(pose.eye[0], pose.eye[2], feet)?.id ?? null) !== plan.units.find((u) => u.key === s.host)!.room) bad.push(`${id}: the walker is in another room`);
    }
    expect(bad).toEqual([]);
  });
});
