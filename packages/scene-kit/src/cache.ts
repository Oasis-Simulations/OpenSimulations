import * as THREE from 'three';

/**
 * Everything in here is made once and shared by every model that asks for it. Never dispose or
 * change what these functions return: some other unit draws with it too.
 */

/** What is kept under the key, made on the first call. */
function kept<T>(all: Map<string, T>, key: string, make: () => T): T {
  const hit = all.get(key);
  if (hit) return hit;
  const made = make();
  all.set(key, made);
  return made;
}

const textures = new Map<string, THREE.Texture>();
/** One shared texture per key. */
export const cached = (key: string, build: () => THREE.Texture): THREE.Texture => kept(textures, key, build);

const materials = new Map<string, THREE.Material>();
/** One shared material per key, so that panels of one finish merge into one mesh. */
export const once = <M extends THREE.Material>(key: string, make: () => M): M => kept(materials, key, make) as M;
/** Does `once` hand out this material? */
export function isShared(material: THREE.Material): boolean {
  for (const m of materials.values()) if (m === material) return true;
  return false;
}

/** A clone of a cached texture with its own repeat (world-scale tiling). The
 * clone shares the uploaded image, so it costs no extra texture memory. */
export function tiled(tex: THREE.Texture, repeatX: number, repeatY: number): THREE.Texture {
  const t = tex.clone();
  t.repeat.set(repeatX, repeatY);
  t.needsUpdate = true;
  return t;
}
