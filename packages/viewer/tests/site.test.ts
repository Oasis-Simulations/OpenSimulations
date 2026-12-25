/** What stands around the building and over it: gates that are shut, and a roof that hides nothing. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { V3 } from '@openline3d/core';
import { openCatalog } from '@openline3d/equipment/catalog.ts';
import { compileRoom } from '@openline3d/layout';
import { CASES, modelOf, sample } from '../../layout/tests/room-cases';
import { FOV, overviewPose } from '../src/camera/poses';
import { bracketSegments } from '../src/overlay/Brackets';
import { busyOn } from '../src/overlay/busy';
import { spotFor, type Around, type Rect } from '../src/overlay/spot';
import { gateLeaves, voltsBehind } from '../src/room/Gates';
import { nextCut } from '../src/room/Shell';
import { roofCut } from '../src/room/open';
import { roofShown } from '../src/room/Site';
import { wallHit } from '../src/space/sight';
import { wallUnder } from '../src/space/holds';
import { footprint, spaceOf } from '../src/space/space';
import { rayBox, targetsOf } from '../src/space/targets';
import { wallHeight } from '../src/space/walls';

const SAMPLES = ['data-hall-2n', 'industrial-mv', 'commercial-service', 'server-room'];
const DOCS: [string, () => unknown][] = [...SAMPLES.map((n): [string, () => unknown] => [n, () => sample(n)]), ...CASES.filter(([n]) => !SAMPLES.includes(n))];
const placeOf = (doc: unknown) => {
  const model = modelOf(doc);
  const plan = compileRoom(model, openCatalog);
  return { model, plan, space: spaceOf(plan), all: targetsOf(plan) };
};

const MAIN = new Set(['lv-switchgear', 'mv-switchgear', 'switchboard']);
describe('the first picture', () => {
  let n = 0;
  it.each(DOCS)('shows at least half of the front of every main lineup that faces it: %s', (name, doc) => {
    const bad: string[] = [];
    const { plan, space, all } = placeOf(doc());
    for (const aspect of [0.8, 1.5, 2.2]) {
      const { eye, at } = overviewPose(space, all, FOV.overview, aspect);
      const cut = space.walls.map((w) => wallHeight(w, true, eye[0], eye[2], at[0], at[2], w.y1));
      for (const u of plan.units.filter((q) => MAIN.has(q.kind))) {
        const t = all.find((q) => q.host === u.key && q.body)!;
        const [c, s] = [Math.cos(t.rotY), Math.sin(t.rotY)];
        if ((eye[0] - t.center[0]) * s + (eye[2] - t.center[2]) * c < t.size[2] / 2) continue;
        n++;
        let [seen, of] = [0, 0];
        for (const a of [-0.4, -0.2, 0, 0.2, 0.4])
          for (const b of [-0.4, -0.2, 0, 0.2, 0.4]) {
            const [x, z] = [a * t.size[0], t.size[2] / 2 + 0.02];
            const p: V3 = [t.center[0] + x * c + z * s, t.center[1] + b * t.size[1], t.center[2] - x * s + z * c];
            const d: V3 = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]];
            of++;
            // the strip of roof counts as if it were solid
            const roof = space.roofs.some(({ room: { rect, floorY } }) => {
              const k = (floorY - eye[1]) / d[1];
              const [rx, rz] = [eye[0] + d[0] * k, eye[2] + d[2] * k];
              return k > 0 && k < 1 && rx > rect[0] && rx < rect[2] && rz > rect[1] && rz < rect[3];
            });
            if (!roof && !all.some((o) => o.body && o.host !== u.key && (rayBox(o, eye, d) ?? 9) < 0.985) && wallHit(space.walls, cut, [], eye, d) > 0.985) seen++;
          }
        if (seen < of / 2) bad.push(`${name} ${u.tag} at ${aspect}: ${seen} of ${of}`);
      }
    }
    expect(bad).toEqual([]);
  });
  it('was judged on enough lineups to mean something', () => expect(n).toBeGreaterThan(30));
});

describe('the strip of roof', () => {
  const { space } = placeOf(sample('commercial-service'));
  const { rect, floorY } = space.roofs[0]!.room;
  const target = (y: number) => new THREE.Vector3((rect[0] + rect[2]) / 2, y, (rect[1] + rect[3]) / 2);
  it('is cut before the machines from above, and whole for a walker, from the room under it and for who looks at what stands on it', () => {
    expect(roofShown({ high: true, walking: false, target: target(0.6) }, space.roofs, true)).toBe('back');
    expect(roofShown({ high: true, walking: false, target: target(floorY + 1) }, space.roofs, true)).toBe('all');
    expect(roofShown({ high: false, walking: false, target: target(1) }, space.roofs, true)).toBe('all');
    expect(roofShown({ high: true, walking: true, target: target(1) }, space.roofs, true)).toBe('all');
  });
  it('is never drawn over a wall that is cut away, so its machines are not on air', () => {
    expect(roofShown({ high: true, walking: false, target: target(0.6) }, space.roofs, false)).toBe('none');
    expect(roofShown({ high: false, walking: false, target: target(0.6) }, space.roofs, false)).toBe('none');
  });
  it.each(['commercial-service', 'server-room'])('carries every machine on it with a hand of deck around it: %s', (name) => {
    const { space: s, plan } = placeOf(sample(name));
    for (const r of s.roofs) {
      expect(wallUnder(r, s.walls)).toBeGreaterThanOrEqual(0);
      const mine = plan.units.filter((u) => u.room === r.room.id);
      expect(mine.length).toBeGreaterThan(0);
      for (const u of mine) expect(roofCut(r.room, mine) - footprint(u).z1).toBeGreaterThan(0.1);
      // and leaves the lineups under it in sight
      expect(roofCut(r.room, mine) - r.room.rect[1]).toBeLessThan(1.6);
    }
  });
});

describe('yard gates', () => {
  it('close the whole opening with two leaves, open outwards and carry one sign that looks out', () => {
    let n = 0;
    for (const name of SAMPLES) {
      const { space, model } = placeOf(sample(name));
      const leaves = gateLeaves(space);
      const fences = space.fences.filter((f) => f.gate);
      expect(leaves).toHaveLength(fences.length * 2);
      fences.forEach((f, i) => {
        n++;
        const mine = leaves.filter((l) => l.gate === i);
        const g = f.gate!;
        // the free ends meet in the middle
        const ends = mine.map((l) => [l.hinge[0] + Math.cos(l.rest) * l.width, l.hinge[1] - Math.sin(l.rest) * l.width] as const);
        for (const [x, z] of ends) expect(Math.hypot(x - g.x, z - g.z)).toBeLessThan(0.08);
        const signed = mine.filter((l) => l.sign);
        expect(signed).toHaveLength(1);
        const { rest } = signed[0]!;
        expect(space.roomAt(g.x + Math.sin(rest) * 2, g.z + Math.cos(rest) * 2)).toBeNull();
        for (const l of mine) {
          const a = l.rest + l.swing * 1.5;
          expect(space.roomAt(l.hinge[0] + Math.cos(a), l.hinge[1] - Math.sin(a))).toBeNull();
        }
        expect(voltsBehind(space, model, f)).toBeGreaterThan(100);
      });
    }
    expect(n).toBeGreaterThan(6);
  });
  it('warn of high voltage where the yard has a medium voltage line', () => {
    const { space, model } = placeOf(sample('industrial-mv'));
    expect(voltsBehind(space, model, space.fences.find((f) => f.gate)!)).toBe(13800);
  });
});

describe('a wall on its way out of the picture', () => {
  it('leaves no low bar behind, and is where it belongs at once in a room that just came', () => {
    expect(nextCut(4, 0, 0, 0.016, true)).toBe(0);
    let h = 4;
    const seen: number[] = [];
    for (let i = 0; i < 200; i++) seen.push((h = nextCut(h, 0, 0, 0.016, false)));
    expect(h).toBe(0);
    expect(seen.filter((v) => v > 0 && v < 0.12)).toEqual([]);
    // the sill of the overview is no such bar
    expect(nextCut(1.05, 1, 0, 0.016, false)).toBeGreaterThan(1);
  });
});

describe('marks of the selection', () => {
  it('lie in one plane before the front, for a whole unit as for one device', () => {
    for (const body of [true, false]) {
      const p = bracketSegments({ size: [2, 2.3, 0.6], body });
      const z = p.filter((_, i) => i % 3 === 2);
      expect(new Set(z).size).toBe(1);
      expect(z[0]).toBeGreaterThan(0.3);
      expect(p).toHaveLength(4 * 2 * 6);
    }
  });
  it('keep the tag off a relay and lamps that the model does not name', () => {
    const group = new THREE.Group();
    const put = (w: number, h: number, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.03), new THREE.MeshBasicMaterial());
      m.position.set(x, y, z);
      group.add(m);
    };
    // the door, a relay high on it, and something in the cubicle that nobody sees
    put(0.9, 1.1, 0, 1, 0.5);
    put(0.2, 0.3, -0.2, 1.3, 0.53);
    put(0.2, 0.3, 0.2, 0.7, 0.1);
    group.position.set(3, 0, 2);
    group.rotation.y = Math.PI / 2;
    group.updateMatrixWorld(true);
    const t = { center: [3.5, 1, 2] as V3, size: [0.9, 1.1, 0.04] as V3, rotY: Math.PI / 2, normal: [1, 0, 0] as V3 };
    const on = busyOn(group, t);
    expect(on.length).toBeGreaterThan(0);
    const all = new THREE.Box3();
    for (const q of on) for (const s of [-0.5, 0.5]) all.expandByPoint(new THREE.Vector3(q.center[0], q.center[1] + s * q.size[1], q.center[2] + s * q.size[0]));
    expect(all.min.y).toBeGreaterThan(1.1);
    expect(all.max.y).toBeLessThan(1.5);
    expect(all.min.z).toBeGreaterThan(2.05);

    const own: Rect = [200, 100, 500, 500];
    const relay: Rect = [250, 150, 400, 260];
    const around: Around = { own, body: false, mine: [[280, 105, 420, 135]], read: [], cells: [], pane: { width: 800, height: 600 } };
    const covers = (a: Around) => {
      const p = spotFor(150, 44, a);
      return p.x < relay[2] && p.x + 150 > relay[0] && p.y < relay[3] && p.y + 44 > relay[1];
    };
    expect(covers(around)).toBe(true);
    expect(covers({ ...around, busy: [relay] })).toBe(false);
  });
});
