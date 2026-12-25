import * as THREE from 'three';
import { expect, it } from 'vitest';
import { firstSeen } from './pick';

it('a click from above goes through a roof that is cut away, and stops at one that is not', () => {
  const slab = (name: string, y: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(4, 0.2, 4));
    m.name = name;
    m.position.y = y;
    m.updateMatrixWorld();
    return m;
  };
  const building = new THREE.Group().add(slab('floor', 0), slab('roof', 4));
  const ray = new THREE.Raycaster(new THREE.Vector3(0, 10, 0), new THREE.Vector3(0, -1, 0));
  const cut = new THREE.Plane(new THREE.Vector3(0, -1, 0), 2.2);
  expect(firstSeen(ray, building, [])!.object.name).toBe('roof');
  expect(firstSeen(ray, building, [cut])!.object.name).toBe('floor');
});
