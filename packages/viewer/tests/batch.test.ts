import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Merged } from '../src/units/batch';

const steel = new THREE.MeshStandardMaterial();
const parts = (n: number) => Array.from({ length: n }, (_, i) => new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1 + (i % 3)), steel));

describe('the merged copies of the equipment', () => {
  it('come back after all units were exchanged', () => {
    const scene = new THREE.Scene();
    const root = new THREE.Group();
    scene.add(root);
    root.add(...parts(60));
    const merged = new Merged(root);
    merged.build();
    merged.swapIn(scene, null, 0.001, 0);
    merged.swapOut();
    expect(merged.stale).toBe(false);

    // another drawing: the old units go, new ones come
    root.clear();
    root.add(...parts(80));
    merged.swapIn(scene, null, 0.001, 1);
    merged.swapOut();
    expect(merged.stale).toBe(true);
    merged.build();
    expect(merged.size).toBe(80);
    // asked before the next picture is drawn: a yes would build again, for ever
    expect(merged.stale).toBe(false);
  });
});
