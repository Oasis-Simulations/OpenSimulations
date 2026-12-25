import * as THREE from 'three';

// Helpers for textures that are drawn in code. They add nothing to the download.

/** A small repeatable random source, so every load draws the same texture. */
export function hashRng(seed: number) {
  let h = seed >>> 0 || 1;
  return () => {
    h ^= h << 13;
    h >>>= 0;
    h ^= h >>> 17;
    h ^= h << 5;
    h >>>= 0;
    return (h % 100000) / 100000;
  };
}

/** Pixels to a texture that repeats in both directions. */
export function pixelTexture(img: ImageData, o: { srgb?: boolean; anisotropy?: number } = {}): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  canvas.getContext('2d')!.putImageData(img, 0, 0);
  return repeating(canvas, o);
}
export function repeating(canvas: HTMLCanvasElement, { srgb = false, anisotropy = 8 }: { srgb?: boolean; anisotropy?: number } = {}): THREE.Texture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Tileable multi-octave value noise in 0..1 (wrapped lattice), deterministic. */
export function tileNoise(size: number, cells: number[], weights: number[], seed: number): Float32Array {
  const rnd = hashRng(seed);
  const out = new Float32Array(size * size);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  cells.forEach((g, oi) => {
    const lat = Array.from({ length: g * g }, () => rnd());
    const L = (x: number, y: number) => lat[(((y % g) + g) % g) * g + (((x % g) + g) % g)]!;
    const w = weights[oi]!;
    for (let y = 0; y < size; y++) {
      const fy0 = (y / size) * g;
      const y0 = Math.floor(fy0);
      const fy = smooth(fy0 - y0);
      for (let x = 0; x < size; x++) {
        const fx0 = (x / size) * g;
        const x0 = Math.floor(fx0);
        const fx = smooth(fx0 - x0);
        const a = L(x0, y0) + (L(x0 + 1, y0) - L(x0, y0)) * fx;
        const b = L(x0, y0 + 1) + (L(x0 + 1, y0 + 1) - L(x0, y0 + 1)) * fx;
        const i = y * size + x;
        out[i] = (out[i] ?? 0) + (a + (b - a) * fy) * w;
      }
    }
  });
  return out;
}

/** Grey values 0..1 to a texture. */
export function grayTexture(size: number, value: (i: number, x: number, y: number) => number): THREE.Texture {
  const img = new ImageData(size, size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const v = Math.max(0, Math.min(255, Math.round(255 * value(i, x, y))));
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
      img.data[i * 4 + 3] = 255;
    }
  return pixelTexture(img);
}
/** A height field that repeats to a tangent-space normal map. */
export function reliefTexture(size: number, height: Float32Array, strength: number): THREE.Texture {
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)]!;
  const img = new ImageData(size, size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      setNormal(img, (y * size + x) * 4, -dx, dy);
    }
  return pixelTexture(img);
}
/** Write the direction (x, y, 1) as a colour. */
export function setNormal(img: ImageData, o: number, x: number, y: number) {
  const inv = 1 / Math.hypot(x, y, 1);
  img.data[o] = (x * inv * 0.5 + 0.5) * 255;
  img.data[o + 1] = (y * inv * 0.5 + 0.5) * 255;
  img.data[o + 2] = (inv * 0.5 + 0.5) * 255;
  img.data[o + 3] = 255;
}
