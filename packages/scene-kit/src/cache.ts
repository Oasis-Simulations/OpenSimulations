import * as THREE from 'three';

/**
 * Everything in here is made once and shared by every model that asks for it. Never dispose or
 * change what these functions return: some other unit draws with it too.
 */

const textures = new Map<string, THREE.Texture>();
/** One shared texture per key. */
export function cached(key: string, build: () => THREE.Texture): THREE.Texture {
  const hit = textures.get(key);
  if (hit) return hit;
  const tex = build();
  textures.set(key, tex);
  return tex;
}

const materials = new Map<string, THREE.Material>();
/** One shared material per key, so that panels of one finish merge into one mesh. */
export function once<M extends THREE.Material>(key: string, make: () => M): M {
  const hit = materials.get(key);
  if (hit) return hit as M;
  const m = make();
  materials.set(key, m);
  return m;
}

/** A clone of a cached texture with its own repeat (world-scale tiling). The
 * clone shares the uploaded image, so it costs no extra texture memory. */
export function tiled(tex: THREE.Texture, repeatX: number, repeatY: number): THREE.Texture {
  const t = tex.clone();
  t.repeat.set(repeatX, repeatY);
  t.needsUpdate = true;
  return t;
}
