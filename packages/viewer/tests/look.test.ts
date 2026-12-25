import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { loadBuilding, writeIfc, type Building, type BuildingElement } from '@openline3d/bim';
import type { V3 } from '@openline3d/core';
import { isRoof } from '@openline3d/layout';
import { sample } from '../../layout/tests/room-cases';
import { elementUnder } from '../src/building/under';
import { machinesOf, sectionHeight } from '../src/building/BuildingView';
import { FOV, overviewPose } from '../src/camera/poses';
import { besides, leads, type Spot } from '../src/flow/lead';
import { tagged } from '../src/overlay/Labels';
import { textRect, zonesOf } from '../src/overlay/zones';
import { driveOf } from '../src/room/Site';
import { besideDoor } from '../src/room/spots';
import { spaceOfBuilding } from '../src/space/building';
import { fenceBetween } from '../src/space/space';
import { Merged, mergeable } from '../src/units/batch';
import { compiled, placeOf } from './fixtures';

describe.each(['data-hall-2n', 'industrial-mv', 'commercial-service', 'server-room'])('the room of %s', (name) => {
  const { plan, space, all } = placeOf(sample(name));

  it('names every item once', () => {
    const ids = tagged(all).map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    const hosts = tagged(all)
      .filter((t) => t.body)
      .map((t) => t.host);
    for (const u of plan.units) expect(hosts).toContain(u.key);
  });

  it('has walls that never lie in each other', () => {
    const box = (w: (typeof space.walls)[number]) =>
      (w.axis === 'x' ? [w.a0, w.c - w.t / 2, w.a1, w.c + w.t / 2] : [w.c - w.t / 2, w.a0, w.c + w.t / 2, w.a1]) as [number, number, number, number];
    const bad: string[] = [];
    for (const a of space.walls)
      for (const b of space.walls) {
        if (a.index >= b.index) continue;
        const [p, q] = [box(a), box(b)];
        if (Math.min(p[2], q[2]) - Math.max(p[0], q[0]) > 1e-4 && Math.min(p[3], q[3]) - Math.max(p[1], q[1]) > 1e-4) bad.push(`${a.index} and ${b.index}`);
      }
    expect(bad).toEqual([]);
  });

  it('hangs an extinguisher by a way out, clear of equipment and working spaces', () => {
    let hung = 0;
    for (const w of space.walls)
      for (const o of w.openings)
        for (const side of [-1, 1] as const) {
          if (!plan.doors[o.door]!.exit) continue;
          const a = besideDoor(space, w, o, side, { half: 0.17, deep: 0.2, gap: 0.42, first: 1, working: true });
          if (a === null) continue;
          const d = w.c + side * (w.t / 2 + 0.1);
          const [x, z] = w.axis === 'x' ? [a, d] : [d, a];
          for (const c of plan.clear) expect(x > c.rect[0] && x < c.rect[2] && z > c.rect[1] && z < c.rect[3]).toBe(false);
          hung++;
        }
    expect(hung).toBeGreaterThan(0);
  });

  it('writes the texts of the working spaces beside each other', () => {
    const rects = zonesOf(plan.clear, plan.units)
      .map(textRect)
      .filter((r) => r !== null);
    expect(rects.length).toBeGreaterThan(0);
    rects.forEach((a, i) => {
      for (const b of rects.slice(i + 1)) expect(Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 0.01 && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 0.01).toBe(false);
    });
  });

  it.each([830 / 550, 2.2, 0.62])('fills a pane of shape %f with the building, from above', (aspect) => {
    const { eye, at } = overviewPose(space, all, FOV.overview, aspect);
    expect(eye[1]).toBeGreaterThan(8);
    const cam = new THREE.PerspectiveCamera(FOV.overview, aspect, 0.1, 1000);
    cam.position.set(...eye);
    cam.lookAt(...at);
    cam.updateMatrixWorld();
    const p = plan.rooms
      .filter((r) => !r.outdoor || isRoof(r))
      .flatMap((r) => [0, 2].flatMap((x) => [1, 3].map((z) => new THREE.Vector3(r.rect[x]!, r.floorY, r.rect[z]!).project(cam))));
    const most = (k: 'x' | 'y') => Math.max(...p.map((v) => v[k])) - Math.min(...p.map((v) => v[k]));
    for (const v of p) expect(Math.max(Math.abs(v.x), Math.abs(v.y))).toBeLessThanOrEqual(1);
    // the floors and the strip of the roof alone: walls and yards take the rest
    expect(Math.max(most('x'), most('y')) / 2).toBeGreaterThan(0.55);
  });

  it('cuts a storey open over the equipment and under its ceiling', () => {
    const y = sectionHeight({ ...space, roofAt: () => 9 }, all);
    expect(y).toBeLessThan(9);
    for (const u of plan.units) if (u.size[1] < 9 && !space.room(u.room)?.outdoor) expect(y).toBeGreaterThan(u.pos[1] + u.size[1]);
  });
});

describe('lines in a tray', () => {
  const row = (edge: number, z: number, dir = 1): Spot[] => [0, 1, 2].map((x) => ({ p: [x, 3, z] as V3, t: [dir, 0, 0] as V3, edge }));
  const spots = [...row(0, 0), ...row(1, 0.1, -1), ...row(2, 0.2), ...row(3, 4)];
  it('lets one line speak for its neighbours of the same state, and never for another state', () => {
    const near = besides(spots);
    const r = (key: string, rank: number) => ({ key, rank });
    const lead = leads(spots, near, [r('live', 1), r('live', 2), r('dead', 1), r('live', 1)]);
    const of = (e: number) => lead.filter((_, i) => spots[i]!.edge === e);
    expect([of(0), of(1), of(2), of(3)]).toEqual([
      [0, 0, 0],
      [1, 1, 1],
      [1, 1, 1],
      [1, 1, 1],
    ]);
  });
});

describe('the site', () => {
  it('leads the road to the yard gate', () => {
    const d = driveOf({ bounds: { x0: -5, x1: 5, z0: -12, z1: 5 }, fences: [{ a: [-5, -12], b: [5, -12], gate: { x: 2, z: -12, w: 3 } }] });
    expect(d.axis).toBe('z');
    expect(d.c).toBe(2);
    expect(d.to).toBeLessThan(-12);
  });
  it('knows which fence is in front of an item', () => {
    const f = { a: [0, 0] as [number, number], b: [4, 0] as [number, number] };
    expect(fenceBetween(f, 2, 3, 2, -3)).toBe(true);
    expect(fenceBetween(f, 9, 3, 9, -3)).toBe(false);
    expect(fenceBetween(f, 2, 3, 2, 1)).toBe(false);
  });
});

describe('a click on a building model', () => {
  const slab = (y: number, planes: THREE.Plane[]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(4, 0.2, 4), new THREE.MeshBasicMaterial({ clippingPlanes: planes }));
    m.position.y = y;
    m.name = `slab ${y}`;
    return m;
  };
  const cut = [new THREE.Plane(new THREE.Vector3(0, -1, 0), 2.5)];
  const [roof, floor] = [slab(4, cut), slab(0, cut)];
  const object = new THREE.Group().add(roof, floor);
  object.updateMatrixWorld(true);
  const building = { object, elementAt: (h: THREE.Intersection) => ({ name: h.object.name }) as unknown as BuildingElement } as unknown as Pick<Building, 'object' | 'elementAt'>;
  const ray = new THREE.Raycaster(new THREE.Vector3(0, 10, 0), new THREE.Vector3(0, -1, 0));
  it('goes through a roof that is cut away, and through what is hidden', () => {
    expect(elementUnder(building, ray)).toMatchObject({ name: 'slab 0' });
    floor.visible = false;
    expect(elementUnder(building, ray)).toBeNull();
    floor.visible = true;
    floor.material.visible = false;
    expect(elementUnder(building, ray)).toBeNull();
    floor.material.visible = true;
  });
  it('meets a machine that is taller than the cut, because that is drawn whole', () => {
    const named = { object, elementAt: (h: THREE.Intersection) => ({ id: h.object.name }) as unknown as BuildingElement } as unknown as Pick<Building, 'object' | 'elementAt'>;
    object.userData.whole = new Set(['slab 4']);
    expect(elementUnder(named, ray)).toMatchObject({ id: 'slab 4' });
    object.userData.whole = new Set();
    expect(elementUnder(named, ray)).toMatchObject({ id: 'slab 0' });
  });
  it('meets the roof while it is there', () => {
    cut[0]!.constant = 1e4;
    expect(elementUnder(building, ray)).toMatchObject({ name: 'slab 4' });
  });
});

describe('the section through a loaded building', () => {
  const load = async (name: string) => {
    const { model, plan } = compiled(sample(name));
    const b = await loadBuilding(new TextEncoder().encode(await writeIfc(plan, model)).buffer as ArrayBuffer, `${name}.ifc`);
    return { plan, b };
  };
  it.each(['data-hall-2n', 'commercial-service', 'server-room'])('spares every machine of %s, also when the one-line knows none of them', async (name) => {
    const { plan, b } = await load(name);
    const space = spaceOfBuilding(b, {});
    const whole = new Set(machinesOf(b.elements, space.ground, new Set()).map((e) => e.name));
    const up = new Set(plan.rooms.filter((r) => isRoof(r)).map((r) => r.id));
    for (const u of plan.units)
      if (!up.has(u.room))
        expect(
          [...whole].some((n) => n.includes(u.tag)),
          u.tag,
        ).toBe(true);
    for (const e of b.elements) if (/WALL|SLAB|DOOR|SEGMENT/.test(e.type)) expect(whole.has(e.name), e.name).toBe(false);
    b.dispose();
  });
  it('spares them under a low ceiling and under a high one, and cuts the walls below the ceiling', async () => {
    const { b } = await load('data-hall-2n');
    const space = spaceOfBuilding(b, {});
    const machines = machinesOf(b.elements, space.ground, new Set());
    const tall = machines.filter((e) => e.center[1] + e.size[1] / 2 > space.ground + 2.2);
    expect(tall.length).toBeGreaterThan(4);
    for (const roof of [2.2, 2.6, 3.4, 9]) {
      const y = sectionHeight({ ...space, roofAt: () => space.ground + roof }, machines);
      expect(y).toBeLessThan(space.ground + roof);
    }
    b.dispose();
  });
  it('cuts the storey above with everything on it, and what hangs under the ceiling', () => {
    const e = (id: string, type: string, y: number, size: V3, more = {}) => ({ id, name: id, type, texts: [], center: [0, y, 0] as V3, size, ...more });
    const got = machinesOf(
      [
        e('board', 'IfcElectricDistributionBoard', 1.1, [2, 2.2, 1]),
        e('door of the board', 'IfcBuildingElementProxy', 1.1, [0.6, 2, 0.02], { parent: 'board' }),
        e('chiller', 'IfcChiller', 2.4, [5, 4.8, 2]),
        e('box', 'IfcBuildingElementProxy', 1, [1, 2, 1]),
        e('ceiling', 'IfcBuildingElementProxy', 3, [12, 0.1, 9]),
        e('lamp', 'IfcLightFixture', 1.5, [1, 0.1, 0.1]),
        e('duct', 'IfcDuctSegment', 3.2, [9, 0.4, 0.4]),
        e('above', 'IfcElectricDistributionBoard', 5.4, [2, 2.2, 1]),
        e('wall', 'IfcWallStandardCase', 2, [9, 4, 0.2]),
        e('known', 'Node', 6, [1, 1, 1]),
      ],
      0,
      new Set(['known']),
    );
    expect(got.map((q) => q.id)).toEqual(['board', 'door of the board', 'chiller', 'box', 'known']);
  });
});

describe('merged equipment', () => {
  const steel = new THREE.MeshStandardMaterial();
  const set = (first = 1) => {
    const root = new THREE.Group();
    const parts = [0, 1, 2].map((x) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), steel);
      m.position.x = x * 2;
      root.add(m);
      return m;
    });
    parts[0]!.scale.setScalar(first);
    const scene = new THREE.Scene().add(root);
    const merged = new Merged(root);
    merged.build();
    return { scene, parts, merged };
  };
  it('takes the place of the parts for one render, and gives them back', () => {
    const { scene, parts, merged } = set();
    expect(merged.size).toBe(3);
    merged.swapIn(scene, null, 0, 1);
    expect(parts.map((p) => p.layers.mask)).toEqual([0, 0, 0]);
    expect(merged.group.children).toHaveLength(1);
    expect(merged.group.parent).toBe(scene);
    merged.swapOut();
    expect(parts.map((p) => p.layers.mask)).toEqual([1, 1, 1]);
    expect(merged.group.parent).toBeNull();
    expect(scene.matrixWorldAutoUpdate).toBe(true);
  });
  it('draws a part that moves by itself until it rests', () => {
    const { scene, parts, merged } = set();
    parts[1]!.rotation.y = 0.4;
    expect(merged.swapIn(scene, null, 0, 1)).toBe(true);
    expect(parts.map((p) => p.layers.mask)).toEqual([0, 1, 0]);
    merged.swapOut();
    expect(merged.swapIn(scene, null, 0, 4)).toBe(false);
    expect(parts.map((p) => p.layers.mask)).toEqual([0, 0, 0]);
    merged.swapOut();
  });
  it('knows how large a part is after it was scaled', () => {
    const { scene, parts, merged } = set(0.001);
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.z = 10;
    camera.updateMatrixWorld();
    const drawn = () => {
      const batch = merged.group.children[0] as THREE.BatchedMesh;
      return [0, 1, 2].map((i) => batch.getVisibleAt(i));
    };
    merged.swapIn(scene, camera, 0.002, 1);
    merged.swapOut();
    expect(drawn()).toEqual([false, true, true]);
    parts[0]!.scale.setScalar(1);
    merged.swapIn(scene, camera, 0.002, 1);
    merged.swapOut();
    merged.swapIn(scene, camera, 0.002, 4);
    merged.swapOut();
    expect(drawn()).toEqual([true, true, true]);
  });
  it('leaves out what is hidden, or has another finish now', () => {
    const { scene, parts, merged } = set();
    parts[0]!.visible = false;
    parts[2]!.material = new THREE.MeshStandardMaterial();
    merged.swapIn(scene, null, 0, 1);
    expect(parts.map((p) => p.layers.mask)).toEqual([1, 0, 1]);
    merged.swapOut();
  });
  it('keeps its hands off glass and instanced parts', () => {
    expect(mergeable(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ transparent: true })))).toBe(false);
    expect(mergeable(new THREE.InstancedMesh(new THREE.BoxGeometry(), steel, 2))).toBe(false);
    expect(mergeable(new THREE.Mesh(new THREE.BoxGeometry(), steel))).toBe(true);
  });
});
