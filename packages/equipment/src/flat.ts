import * as THREE from 'three';
import type { Batch, V3 } from '@openline3d/scene-kit';

/** Add `geo` with one point of a colour sheet on all of it. */
export function addFlat(b: Batch, material: THREE.Material, [u, v]: readonly [number, number], geo: THREE.BufferGeometry, pos: V3, rot?: V3, scale?: V3) {
  const g = geo.clone();
  const uv = new Float32Array(g.getAttribute('position').count * 2);
  for (let i = 0; i < uv.length; i += 2) {
    uv[i] = u;
    uv[i + 1] = v;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  b.add(g, material, pos, rot, scale);
  g.dispose();
}
