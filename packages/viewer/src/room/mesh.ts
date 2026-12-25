/** Chain link of a fence and its gates. */
import * as THREE from 'three';
import { patch } from './patch';

/** Side of a diamond in metres. */
const DIAMOND = 0.07;
/** A piece of mesh; its UVs count diamonds. */
export function meshPanel(w: number, h: number): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / DIAMOND, (uv.getY(i) * h) / DIAMOND);
  return g;
}
/** What a fence covers from afar. Its wires are thinner than a pixel there, and their true share is next to nothing on screen. */
export const VEIL = 0.4;
/** Wires near by; further off, where they would dissolve into the ground behind them, an even grey veil. */
export function asVeil<M extends THREE.MeshStandardMaterial>(m: M): M {
  return patch(m, 'veil', (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      '#include <alphamap_fragment>',
      `#include <alphamap_fragment>
  {
    vec2 step1 = fwidth(vAlphaMapUv);
    diffuseColor.a = mix(diffuseColor.a, ${VEIL.toFixed(2)}, smoothstep(0.16, 0.6, max(step1.x, step1.y)));
  }`,
    );
  });
}
