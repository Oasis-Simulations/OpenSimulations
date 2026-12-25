import type * as THREE from 'three';
import { cached } from './cache';
import { hashRng, pixelTexture, repeating } from './drawn';

/** Diagonal yellow and black stripes for floor marking tape. */
export function hazardStripeTexture(repeat = 6): THREE.Texture {
  return cached(`hazard-${repeat}`, () => {
    // Tileable 45 degree stripes: the stripe phase is (x + y) mod period and
    // the period divides the canvas, so tiles meet with no zigzag seam. Edges
    // are anti-aliased in the canvas and the texture is mipmapped with full
    // anisotropy, so floor tape stays crisp at a grazing angle.
    const size = 256;
    const period = size / 4;
    const img = new ImageData(size, size);
    const ink = [13, 13, 13];
    const yellow = [240, 160, 32];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const p = (x + y + 0.5) % period;
        // distance (px, along the diagonal) to the nearest stripe edge
        const d = Math.min(Math.abs(p - period / 2), p, period - p) / Math.SQRT2;
        const inYellow = p < period / 2;
        const edge = Math.min(1, d / 0.9);
        const t = inYellow ? 0.5 + 0.5 * edge : 0.5 - 0.5 * edge;
        // faint paint wear: a cheap hash breaks the perfect flat fill
        const wear = (((x * 73856093) ^ (y * 19349663)) & 255) / 255;
        const k = 1 - 0.06 * wear;
        const i = (y * size + x) * 4;
        img.data[i] = (ink[0]! + (yellow[0]! - ink[0]!) * t) * k;
        img.data[i + 1] = (ink[1]! + (yellow[1]! - ink[1]!) * t) * k;
        img.data[i + 2] = (ink[2]! + (yellow[2]! - ink[2]!) * t) * k;
        img.data[i + 3] = 255;
      }
    }
    const tex = pixelTexture(img, { srgb: true, anisotropy: 16 });
    tex.repeat.set(repeat, 1);
    return tex;
  });
}

/**
 * Raised access-floor tile, one 600 mm tile per texture repeat (set
 * `.repeat` to the floor size divided by 0.6 so the tiles stay square; see
 * `tiled`).
 *
 *  - "solid": light gray high-pressure laminate with a fine speckle and the
 *    dark seam + edge trim real tiles show between neighbours.
 *  - "perf":  a cold-aisle supply tile: a solid 30 mm rim around a grid of
 *    round holes at about 25% open area. The holes show the dark plenum, and
 *    because the pattern is in the colour map (not an alpha cut) it mips to an
 *    even gray down the aisle with no shimmer.
 */
export function raisedFloorTexture(kind: 'solid' | 'perf' = 'solid'): THREE.Texture {
  return cached(`raised-floor-${kind}`, () => {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = kind === 'perf' ? '#c9ccd0' : '#bfc2c6';
    ctx.fillRect(0, 0, size, size);
    const rnd = hashRng(kind === 'perf' ? 7 : 3);
    for (let i = 0; i < 5200; i++) {
      ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.10)' : 'rgba(40,44,50,0.10)';
      ctx.fillRect(rnd() * size, rnd() * size, 1.4, 1.4);
    }
    if (kind === 'perf') {
      const rim = Math.round(size * 0.05); // 30 mm of 600 mm
      const n = 30; // holes per side
      const pitch = (size - 2 * rim) / n;
      const r = pitch * 0.282; // pi r^2 / pitch^2 = 0.25 open
      for (let iy = 0; iy < n; iy++) {
        for (let ix = 0; ix < n; ix++) {
          const x = rim + pitch * (ix + 0.5);
          const y = rim + pitch * (iy + 0.5);
          // the far hole wall catches a little light
          ctx.fillStyle = '#8e949b';
          ctx.beginPath();
          ctx.arc(x, y + r * 0.18, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#23282f';
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    // tile edge: dark seam, then a lighter bevel inside it
    ctx.strokeStyle = '#3e434a';
    ctx.lineWidth = 4;
    ctx.strokeRect(0, 0, size, size);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(4, 4, size - 8, size - 8);
    ctx.strokeStyle = 'rgba(60,66,74,0.35)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(7, 7, size - 14, size - 14);
    return repeating(canvas, { srgb: true, anisotropy: 16 });
  });
}
