import * as THREE from 'three';
import { cached, once } from './cache';
import { grayTexture, reliefTexture, tileNoise } from './drawn';
import { applyWorldUv } from './shading';

/**
 * Powder-coat "orange peel" micro-relief as a tangent-space normal map. Real
 * powder-coated steel is never optically flat: a fine, soft bumpiness breaks
 * the reflection into a satin sheen, and without it a cabinet looks like smooth
 * plastic. Use it at a small normalScale. It tiles.
 */
export function powderCoatNormalTexture(): THREE.Texture {
  return cached('powder-coat-normal', () => {
    const size = 256;
    // two octaves: soft peel and a finer grain
    return reliefTexture(size, tileNoise(size, [32, 64], [0.7, 0.3], 11), 6);
  });
}

/**
 * How evenly a used powder coat shines, as a factor on the roughness of the material (0.74 to 1).
 * Soft blotches only, where hands and carts have polished it. Scratches do not belong here: on a
 * flat door, in grazing light, a line in the roughness looks like a crease in the sheet. Meant for
 * world-scale coordinates at about 1 m per repeat (see `applyWorldUv`'s roughness scale).
 */
export function wearRoughnessTexture(): THREE.Texture {
  return cached('wear-rough', () => {
    const size = 256;
    const n = tileNoise(size, [4, 9, 23], [0.55, 0.3, 0.15], 41);
    return grayTexture(size, (i) => 0.74 + 0.26 * n[i]!);
  });
}

/**
 * Powder-coated steel, a new material on each call: orange-peel relief at true scale (0.14 m) and
 * handled-wear roughness variation (1.1 m), both on world-space UVs so any panel size tiles
 * correctly. The wear map averages about 0.87, so the base roughness is raised to keep the sheen
 * that the caller asked for. The scale of the relief stays small: it is there to break up a
 * reflection, not to be seen.
 */
export function powderCoat(color: string, roughness: number, metalness: number, envMapIntensity: number): THREE.MeshStandardMaterial {
  return applyWorldUv(
    new THREE.MeshStandardMaterial({
      color,
      roughness: Math.min(1, roughness / 0.87),
      metalness,
      envMapIntensity,
      normalMap: powderCoatNormalTexture(),
      normalScale: new THREE.Vector2(0.014, 0.014),
      roughnessMap: wearRoughnessTexture(),
    }),
    0.14,
    'peel',
    1.1,
  );
}

/**
 * Powder-coated steel, the finish of most cabinets. Cached per colour/finish, so every panel of one
 * colour shares one material (and static batching can merge them).
 */
export function coatedMaterial(color: string, roughness = 0.5, metalness = 0.25, envMapIntensity = 0.6): THREE.MeshStandardMaterial {
  return once(`coat-${color}|${roughness}|${metalness}|${envMapIntensity}`, () => powderCoat(color, roughness, metalness, envMapIntensity));
}

/** ANSI 61 light grey, the usual indoor switchgear and panelboard paint in North America. */
export const ansi61 = (): THREE.MeshStandardMaterial => coatedMaterial('#b4b8b6', 0.5, 0.22, 0.6);
export const ansi61Dark = (): THREE.MeshStandardMaterial => coatedMaterial('#8f9492', 0.52, 0.22, 0.55);
