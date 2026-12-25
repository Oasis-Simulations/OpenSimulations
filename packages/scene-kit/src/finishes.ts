import * as THREE from 'three';
import { cached, once } from './cache';
import { hashRng, pixelTexture, setNormal } from './drawn';
export const galvanized = () => once('galv', () => new THREE.MeshStandardMaterial({ color: '#9aa0a6', roughness: 0.42, metalness: 0.88, envMapIntensity: 1.0 }));
export const hitMaterial = () => once('hit', () => new THREE.MeshBasicMaterial({ visible: false }));
export function cableBundleTextures(): { map: THREE.Texture; normalMap: THREE.Texture } {
  const build = (kind: 'map' | 'normal') => {
    const w = 256;
    const h = 64;
    const n = 24;
    const rnd = hashRng(31);
    const shade = Array.from({ length: n }, () => 0.82 + 0.18 * rnd());
    const img = new ImageData(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const f = (x / w) * n;
        const k = Math.floor(f);
        const t = f - k; // 0..1 across one jacket
        const round = Math.sin(t * Math.PI); // jacket profile
        const o = (y * w + x) * 4;
        if (kind === 'map') {
          const v = shade[k % n]! * (0.55 + 0.45 * Math.pow(round, 0.6));
          img.data[o] = img.data[o + 1] = img.data[o + 2] = Math.round(255 * v);
        } else {
          const slope = Math.cos(t * Math.PI) * 0.9; // d(profile)/du
          setNormal(img, o, -slope, 0);
        }
        img.data[o + 3] = 255;
      }
    }
    return pixelTexture(img, { srgb: kind === 'map' });
  };
  return { map: cached('bundle-map', () => build('map')), normalMap: cached('bundle-normal', () => build('normal')) };
}
