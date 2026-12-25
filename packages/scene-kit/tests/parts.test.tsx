/** The ready parts, mounted: where they are, and what they give back when they change. */
import * as THREE from 'three';
import { afterEach, expect, it } from 'vitest';
import { CableDrop, ConduitBank, LinearLight, Plate, Printed, type KitMaterials } from '../src';
import { painted } from '../../equipment/tests/canvas';
import { disposals, stage } from './stage';

const plain = new THREE.MeshStandardMaterial();
const mats = new Proxy({}, { get: () => plain }) as KitMaterials;
let s: Awaited<ReturnType<typeof stage>>;
afterEach(() => s.end());

it('a linear light hangs on its rods', async () => {
  s = await stage(<LinearLight mats={mats} position={[0, 0, 0]} />);
  const [a, b, housing] = s.meshes().map((m) => new THREE.Box3().setFromObject(m));
  for (const rod of [a!, b!]) {
    expect(rod.max.y).toBeCloseTo(0);
    expect(rod.min.y).toBeLessThanOrEqual(housing!.max.y);
    expect(rod.min.y).toBeGreaterThan(housing!.min.y);
  }
});
it('a bank of conduits has room for each one after it grew', async () => {
  s = await stage(<ConduitBank mats={mats} position={[0, 0, 0]} count={2} />);
  await s.show(<ConduitBank mats={mats} position={[0, 0, 0]} count={5} />);
  s.frame();
  const run = s.meshes().find((m): m is THREE.InstancedMesh => m instanceof THREE.InstancedMesh)!;
  expect([run.count, run.instanceMatrix.count, run.instanceColor!.count]).toEqual([5, 5, 5]);
});
it('a cable gives its old shape back when an end moves, and the last one when it goes', async () => {
  s = await stage(<CableDrop from={[0, 2, 0]} to={[1, 0, 0]} />);
  const first = s.meshes()[0]!.geometry;
  const a = disposals(first);
  await s.show(<CableDrop from={[0, 2, 0]} to={[2, 0, 0]} />);
  const second = s.meshes()[0]!.geometry;
  const b = disposals(second);
  expect(second).not.toBe(first);
  expect([a, b]).toEqual([[1], [0]]);
  await s.show(null);
  expect([a, b]).toEqual([[1], [1]]);
});
it.each([
  ['plate', (c: string) => <Plate lines={['A']} w={0.2} h={0.1} position={[0, 0, 0]} bg={c} />],
  ['printed label', (c: string) => <Printed k="a" draw={() => {}} w={0.2} h={0.1} position={[0, 0, 0]} backing={c} />],
])('a %s gives the finish of its body back', async (_, draw) => {
  s = await stage(draw('#ff0000'));
  const body = () => s.meshes()[0]!;
  const a = disposals(body().material as THREE.Material);
  await s.show(draw('#00ff00'));
  const b = disposals(body().material as THREE.Material);
  expect([a, b]).toEqual([[1], [0]]);
  await s.show(null);
  expect([a, b]).toEqual([[1], [1]]);
});
it('a plate is printed again when a bar moves to another line', async () => {
  const plate = (...lines: string[]) => <Plate lines={lines} w={0.2} h={0.1} position={[0, 0, 0]} />;
  s = await stage(plate('A|B', 'C'));
  painted.length = 0;
  await s.show(plate('A', 'B|C'));
  expect(painted).toEqual(['A', 'B|C']);
});
