import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { compact, tilesAsJpeg, type Compact } from '../src/export/compact';
import { mergeable } from '../src/units/batch';

describe('a shape for a file', () => {
  const g = new THREE.TorusKnotGeometry(1.7, 0.4, 60, 12).translate(12, 3, -40);

  it('keeps every point within a tenth of a millimetre, and every normal within a degree', () => {
    const c = compact(g, true, new Map());
    const box = new THREE.Box3().setFromBufferAttribute(g.attributes.position as THREE.BufferAttribute);
    const out = new THREE.Box3().setFromBufferAttribute(c.geometry.attributes.position as THREE.BufferAttribute);
    for (const k of ['min', 'max'] as const) expect(out[k].multiplyScalar(c.scale).add(c.center).distanceTo(box[k])).toBeLessThan(1e-4);
    const [a, b] = [new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < g.index!.count; i += 7) {
      const [p, q] = [g.index!.getX(i), c.geometry.index!.getX(i)];
      a.fromBufferAttribute(g.attributes.position!, p);
      b.fromBufferAttribute(c.geometry.attributes.position!, q).multiplyScalar(c.scale).add(c.center);
      expect(a.distanceTo(b)).toBeLessThan(1e-4);
      a.fromBufferAttribute(g.attributes.normal!, p);
      b.fromBufferAttribute(c.geometry.attributes.normal!, q).normalize();
      expect(a.angleTo(b)).toBeLessThan(0.0175);
    }
  });
  it('takes less than half the room, and none for a second copy somewhere else', () => {
    const size = (x: THREE.BufferGeometry) => [...Object.values(x.attributes), ...(x.index ? [x.index] : [])].reduce((n, a) => n + a.array.byteLength, 0);
    const seen = new Map<string, Compact>();
    const flat = g.toNonIndexed();
    const one = compact(flat, true, seen);
    expect(size(one.geometry)).toBeLessThan(size(flat) / 4);
    const two = compact(g.clone().translate(0, 0, 8), true, seen);
    expect(two.geometry.index!.count).toBe(one.geometry.index!.count);
    const same = compact(flat.clone(), true, seen);
    expect(same.geometry).toBe(one.geometry);
    expect(compact(new THREE.BoxGeometry(1, 1, 1), true, seen).geometry).not.toBe(one.geometry);
  });
  it('writes the coordinates of a surface that repeats by the metre', () => {
    const wall = new THREE.PlaneGeometry(6, 3).translate(10, 1.5, 0);
    const uv = compact(wall, true, new Map(), 1.5).geometry.attributes.uv!;
    const u = Array.from({ length: uv.count }, (_, i) => uv.getX(i));
    expect(Math.max(...u) - Math.min(...u)).toBeCloseTo(4);
  });
});

it('writes tiled surfaces as JPEG and leaves sheets of labels sharp, then puts the textures back', () => {
  const tile = new THREE.Texture();
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping;
  const label = new THREE.Texture();
  const mesh = tile.clone();
  const back = tilesAsJpeg([new THREE.MeshStandardMaterial({ map: tile, normalMap: label }), new THREE.MeshStandardMaterial({ map: mesh, transparent: true })]);
  expect([tile, label, mesh].map((t) => t.userData.mimeType)).toEqual(['image/jpeg', undefined, undefined]);
  back();
  expect(tile.userData.mimeType).toBeUndefined();
});

it('does not merge a part that a unit took out of the picture through its layers', () => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  expect(mergeable(m)).toBe(true);
  m.layers.set(3);
  expect(mergeable(m)).toBe(false);
});
