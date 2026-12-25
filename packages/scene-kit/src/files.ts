import { use, useMemo } from 'react';
import * as THREE from 'three';
import { assetUrl } from './assets';
import { tiled } from './cache';

// Textures that come as files (CC0, see assets/textures/LICENSE.txt).

type Sort = 'color' | 'normal' | 'roughness';
/** What stands in for a file that did not arrive: middle grey, flat, and as rough as the material says. */
const PLAIN: Record<Sort, [number, number, number]> = { color: [158, 158, 154], normal: [128, 128, 255], roughness: [255, 255, 255] };

const listeners = new Set<(file: string, error: unknown) => void>();
/** Hear of texture files that could not be loaded. Returns a function that ends it. */
export function onMissingFile(listener: (file: string, error: unknown) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const files = new Map<string, Promise<THREE.Texture>>();
/**
 * A texture file, or a plain surface when it is missing. The promise never fails: one lost file
 * must not take the whole room away.
 */
export function loadSurface(path: string, sort: Sort): Promise<THREE.Texture> {
  const url = assetUrl(path);
  let p = files.get(url);
  if (!p) {
    p = new THREE.TextureLoader().loadAsync(url).catch((error: unknown) => {
      for (const f of listeners)
        try {
          f(url, error);
        } catch (fault) {
          // the plain surface and the other listeners still get their turn
          console.error(fault);
        }
      const t = new THREE.DataTexture(new Uint8Array([...PLAIN[sort], 255]), 1, 1);
      t.needsUpdate = true;
      return t;
    });
    files.set(url, p);
  }
  return p;
}

/** One file with its own repeat. The clone shares the image, so it costs no extra texture memory. */
function useSurface(path: string, sort: Sort, repeatX: number, repeatY: number): THREE.Texture {
  const file = use(loadSurface(path, sort));
  return useMemo(() => {
    const t = tiled(file, repeatX, repeatY);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    if (sort === 'color') t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [file, sort, repeatX, repeatY]);
}
function useSet(name: string, repeatX: number, repeatY: number) {
  const map = useSurface(`textures/${name}/color.jpg`, 'color', repeatX, repeatY);
  const normalMap = useSurface(`textures/${name}/normal.jpg`, 'normal', repeatX, repeatY);
  const roughnessMap = useSurface(`textures/${name}/roughness.jpg`, 'roughness', repeatX, repeatY);
  return useMemo(() => ({ map, normalMap, roughnessMap }), [map, normalMap, roughnessMap]);
}

/** Bare concrete, for pads and unfinished floors. */
export const useConcreteFloorTextures = (repeatX = 6, repeatY = 6) => useSet('concrete', repeatX, repeatY);
/** Sealed slab, for equipment room floors. The colour map is warm, so tint it with the material's
 * `color` or leave the map out and use only the relief. */
export const useSealedConcreteTextures = (repeatX = 6, repeatY = 6) => useSet('sealedconcrete', repeatX, repeatY);
/** Relief and roughness of sheet steel, with no colour map: the material keeps its own clean
 * colour, and the small variation stops painted steel from looking like flat plastic. */
export function useMetalDetailTextures(repeatX = 2, repeatY = 2) {
  const normalMap = useSurface('textures/galvsteel/normal.jpg', 'normal', repeatX, repeatY);
  const roughnessMap = useSurface('textures/galvsteel/roughness.jpg', 'roughness', repeatX, repeatY);
  return useMemo(() => ({ normalMap, roughnessMap }), [normalMap, roughnessMap]);
}
