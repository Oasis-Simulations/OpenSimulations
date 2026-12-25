/** The parts of the scene at work: the camera, the pointer, the units and the site, frame by frame. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { extend } from '@react-three/fiber';
import * as THREE from 'three';
import type { Building, BuildingElement } from '@openline3d/bim';
import { catalogOf, type PlacedUnit, type V3 } from '@openline3d/core';
import type { Registry } from '@openline3d/scene-kit';
import { sample } from '../../layout/tests/room-cases';
import { BuildingView } from '../src/building/BuildingView';
import { Picker } from '../src/camera/Picker';
import { FOV } from '../src/camera/poses';
import { Rig } from '../src/camera/Rig';
import { Stick } from '../src/camera/Stick';
import { EYE } from '../src/camera/walk';
import { sceneForFile } from '../src/export/glb';
import type { CameraMode } from '../src/index';
import type { Tag } from '../src/overlay/Labels';
import { Gates } from '../src/room/Gates';
import type { RoofSkin } from '../src/room/open';
import { useRoof } from '../src/room/Site';
import { useLoaded } from '../src/Scene';
import { Units } from '../src/units/Units';
import type { Place } from '../src/view';
import { open, placeOf } from './fixtures';
import { mount, type Mounted } from './mount';

const NAME = 'commercial-service';
const { plan, space, all } = placeOf(sample(NAME));
const place: Place = { plan, space, targets: all, fixtures: [], water: [], building: null };
let m: Mounted;
afterEach(() => m.end());

describe('the camera', () => {
  const start = async (mode: CameraMode, at = place, session = open(NAME)) => {
    m = await mount(session, ({ root }) => <Rig place={at} mode={mode} root={root} />);
    m.frames(3);
  };
  const { eye } = plan.start;
  const pose = { eye: [eye[0], EYE, eye[2]] as V3, at: [eye[0] + 2, EYE + 1, eye[2] - 3] as V3 };
  const ahead = () => m.camera.getWorldDirection(new THREE.Vector3());

  it('brings a walker back to the same view, also one that looks up', async () => {
    await start('walk');
    m.view.camera!.put(pose);
    m.frames(3);
    const was = ahead();
    expect(was.y).toBeGreaterThan(0.2);
    m.view.camera!.put(m.view.pose!);
    m.frames(3);
    expect(ahead().distanceTo(was)).toBeLessThan(1e-3);
  });
  it('keeps the lens that the page asked for while walking, until the next flight', async () => {
    await start('walk');
    m.view.camera!.put(pose, 35);
    m.frames(60);
    expect(m.camera.fov).toBeCloseTo(35);
    m.view.camera!.put(pose);
    m.frames(60);
    expect(m.camera.fov).toBeCloseTo(35);
    m.view.camera!.home();
    m.frames(600);
    expect(m.camera.fov).toBeCloseTo(FOV.walk);
  });
  it('keeps the lens that the page asked for after the wheel changed the distance', async () => {
    await start('orbit');
    m.send(m.root, 'wheel', { deltaY: 10, deltaMode: 0 });
    m.frames(3);
    m.view.camera!.put(pose, 35);
    m.frames(60);
    expect(m.camera.fov).toBeCloseTo(35);
  });
  it('holds a walker who moves by the wheel on the strip of roof', async () => {
    await start('walk');
    const { room, bounds } = space.roofs[0]!;
    const z = bounds.z1 - 0.1;
    // backwards and off the edge, a step at a time
    m.view.camera!.put({ eye: [bounds.x0 + 0.2, room.floorY + EYE, z], at: [bounds.x0 + 5, room.floorY + EYE, z] });
    m.frames(3);
    for (let i = 0; i < 9; i++) m.send(m.root, 'wheel', { deltaY: 120, deltaMode: 0, preventDefault() {} });
    expect(m.camera.position.x).toBeGreaterThanOrEqual(bounds.x0);
    expect(m.camera.position.y).toBeCloseTo(room.floorY + EYE);
  });
  it('frames an item called overview, and not the whole plant, when a building takes the place of the room', async () => {
    const session = open(NAME);
    const target = { ...all.find((t) => t.body)!, id: 'overview' };
    await start('orbit', place, session);
    session.setState({ selected: 'overview' });
    const building = { ...place, targets: [target], building: {} as Building };
    await m.show(<Rig place={building} mode="orbit" root={m.root} />);
    expect(m.view.framed).toEqual({ id: 'overview' });
  });
});

describe('a click on a tag in a building model', () => {
  const target = all.find((t) => t.body)!;
  const element = { id: target.host } as BuildingElement;
  const tags = { current: [{ target, shown: true, weight: 1, x: 100, y: 100, w: 60, h: 20 } as Tag] };
  it.each([true, false])('gives the page the element of the tag first, and the page can keep it: %s', async (keep) => {
    const session = open(NAME);
    const onElement = vi.fn(() => keep);
    const at = { ...place, building: { elements: [element] } as unknown as Building };
    m = await mount(session, ({ root }) => <Picker place={at} root={root} tags={tags} onElement={onElement} onOperate={null} />);
    for (const type of ['pointerdown', 'pointerup']) m.send(m.canvas, type, { button: 0, isPrimary: true, clientX: 100, clientY: 90 });
    expect(onElement.mock.calls).toEqual([[element]]);
    expect(session.getState().selected).toBe(keep ? null : target.id);
  });
});

it('gives a file the building with its own large slab, and not the field round it', async () => {
  const slab = new THREE.Mesh(new THREE.BoxGeometry(900, 1, 900), new THREE.MeshStandardMaterial());
  const building = { object: new THREE.Group().add(slab), elements: [], bounds: { min: [-450, 0, -450], max: [450, 1, 450] } } as unknown as Building;
  m = await mount(open(NAME), () => <BuildingView place={{ ...place, targets: [], building }} />);
  let drawn = 0;
  m.scene.traverse((o) => (drawn += Number(o instanceof THREE.Mesh)));
  expect(drawn).toBe(2);
  const sizes: number[] = [];
  sceneForFile(m.scene, 100).out.traverse((o) => o instanceof THREE.Mesh && sizes.push(new THREE.Box3().setFromObject(o).max.x));
  expect(sizes).toHaveLength(1);
  expect(sizes[0]).toBeCloseTo(450, 0);
});

it('lets go of the walk when the pad goes away under the thumb', async () => {
  extend({
    Div: THREE.Group,
    Span: class extends THREE.Group {
      style = {};
    },
  });
  m = await mount(open(NAME), ({ view }) => <Stick view={view} />);
  const pad = m.scene.children[0] as THREE.Object3D & { __r3f: { props: Record<string, (e: object) => void> } };
  const e = { currentTarget: m.canvas, pointerId: 1, clientX: 450, clientY: 300 };
  const { onPointerDown, onPointerMove, onPointerUp } = pad.__r3f.props;
  onPointerDown!(e);
  onPointerMove!({ ...e, clientY: 260 });
  const { stick } = m.view;
  expect(stick.forward).toBeGreaterThan(0.5);
  onPointerUp!({ ...e, pointerId: 2 });
  expect(stick.forward).toBeGreaterThan(0.5);
  await m.show(null);
  expect(stick).toEqual({ forward: 0, right: 0 });
});

it('counts as loaded with a building, also when that comes while the units still load', async () => {
  const seen: boolean[] = [];
  const Part = ({ building }: { building: boolean }) => {
    seen.push(useLoaded(building)[0]);
    return null;
  };
  m = await mount(open(NAME), () => <Part building={false} />);
  expect(seen.at(-1)).toBe(false);
  await m.show(<Part building />);
  expect(seen.at(-1)).toBe(true);
});

it('tries again when a unit whose model failed gets another one', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const unit = plan.units[0]!;
  const one = { ...place, plan: { ...plan, units: [unit] } };
  const registry = (Model: () => null | React.JSX.Element) => ({ catalog: catalogOf([]), unit: () => ({ Model }) }) as unknown as Registry;
  const broken = registry(() => {
    throw new Error('broken');
  });
  const works = registry(() => <group name="the model" />);
  const onDone = vi.fn();
  const failed = vi.fn();
  m = await mount(open(NAME), ({ view }) => {
    view.fail = failed;
    return <Units place={one} registry={broken} onDone={onDone} />;
  });
  expect(failed).toHaveBeenCalledTimes(1);
  expect(onDone).toHaveBeenCalled();
  expect(m.scene.getObjectByName('the model')).toBeUndefined();
  await m.show(<Units place={one} registry={works} onDone={onDone} />);
  expect(m.scene.getObjectByName('the model')).toBeDefined();
  vi.restoreAllMocks();
});

it('draws the light map again when a gate came to rest, and not on the way', async () => {
  const fence = { a: [0, 0] as [number, number], b: [10, 0] as [number, number], gate: { x: 5, z: 0, w: 4 } };
  const yard = { ...place, plan: { ...plan, units: [] as PlacedUnit[] }, space: { ...space, fences: [fence] } };
  const steel = new THREE.MeshStandardMaterial();
  m = await mount(open(NAME), () => <Gates place={yard} cut={{ value: [3] }} steel={steel} link={steel} />);
  m.camera.position.set(5, EYE, 1);
  m.view.rig.walking = true;
  m.view.shadows = false;
  m.frames(10);
  expect(m.view.shadows).toBe(false);
  m.frames(200);
  expect(m.view.shadows).toBe(true);
  m.view.shadows = false;
  m.frames(10);
  expect(m.view.shadows).toBe(false);
});

it('leaves the front of the roof out from above, also after the site was built anew', async () => {
  const skin = (): RoofSkin => ({ deck: new THREE.Material(), core: new THREE.Material(), top: new THREE.Material(), steel: new THREE.Material() });
  const Roof = ({ back, front }: { back: RoofSkin; front: RoofSkin }) => {
    useRoof(place, back, front);
    return null;
  };
  const drawn = (s: RoofSkin) => Object.values(s).map((q: THREE.Material) => q.visible);
  const [back, first, second] = [skin(), skin(), skin()];
  m = await mount(open(NAME), ({ view }) => {
    view.cut = space.walls.map((w) => w.y1);
    return <Roof back={back} front={first} />;
  });
  m.frames(3);
  expect(drawn(first)).toEqual([false, false, false, false]);
  await m.show(<Roof back={back} front={second} />);
  m.frames(3);
  expect(drawn(second)).toEqual([false, false, false, false]);
  expect(drawn(back)).toEqual([true, true, true, true]);
});
