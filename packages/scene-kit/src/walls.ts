import * as THREE from 'three';
import { cached } from './cache';
import { hashRng, pixelTexture, reliefTexture } from './drawn';
import { applyWorldUv } from './shading';

/**
 * Painted concrete block wall, the usual wall of an electrical room. One
 * repeat covers 0.8 m x 0.8 m
 * (two 400 x 200 mm blocks per course, four courses, running bond). The
 * colour map is white so the consuming material's `color` sets the paint;
 * it only carries faint per-block value variation and slightly darker
 * mortar. The normal map recesses the struck mortar joints and adds the fine
 * pitting of block under paint. Pair with `applyWorldUv(material, 0.8)` so
 * the blocks stay true size on any wall box.
 */
export function blockWallTextures(): { map: THREE.Texture; normalMap: THREE.Texture } {
  const map = cached('block-wall-map', () => buildBlockWall('map'));
  const normalMap = cached('block-wall-normal', () => buildBlockWall('normal'));
  return { map, normalMap };
}

/** A painted block-wall material in `color`, tiled at true size on any box. */
export function blockWallMaterial(color: THREE.ColorRepresentation, roughness = 0.9, envMapIntensity = 0.3): THREE.MeshStandardMaterial {
  const { map, normalMap } = blockWallTextures();
  return applyWorldUv(new THREE.MeshStandardMaterial({ color, map, normalMap, normalScale: new THREE.Vector2(0.9, 0.9), roughness, metalness: 0, envMapIntensity }), 0.8, 'block');
}

function buildBlockWall(kind: 'map' | 'normal'): THREE.Texture {
  const size = 512;
  const course = size / 4; // 200 mm
  const block = size / 2; // 400 mm
  const joint = 6; // ~9 mm struck mortar joint
  const rnd = hashRng(23);
  const tone = Array.from({ length: 16 }, () => rnd());
  const grain = new Float32Array(size * size);
  for (let i = 0; i < grain.length; i++) grain[i] = rnd();
  // height: 1 on the block face, 0 in the joint, smooth shoulder
  const height = new Float32Array(size * size);
  const blockId = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / course);
    const offset = row % 2 ? block / 2 : 0;
    const dy = Math.min(y % course, course - (y % course));
    for (let x = 0; x < size; x++) {
      const xs = (x + offset) % size;
      const dx = Math.min(xs % block, block - (xs % block));
      const d = Math.min(dx, dy);
      const shoulder = Math.min(1, Math.max(0, (d - joint * 0.5) / joint));
      const i = y * size + x;
      height[i] = shoulder * (0.92 + 0.08 * grain[i]!);
      blockId[i] = row * 2 + Math.floor(xs / block);
    }
  }
  if (kind === 'normal') return reliefTexture(size, height, 1.6);
  const img = new ImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = (0.93 + 0.05 * tone[blockId[i]! % 16]!) * (0.74 + 0.26 * height[i]!) * (0.985 + 0.015 * grain[i]!);
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = Math.round(255 * v);
    img.data[i * 4 + 3] = 255;
  }
  return pixelTexture(img, { srgb: true });
}
