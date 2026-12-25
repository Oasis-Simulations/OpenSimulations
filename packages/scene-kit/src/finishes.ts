import * as THREE from 'three';
import { cached, once } from './cache';
import { grayTexture, hashRng, pixelTexture, reliefTexture, setNormal, tileNoise } from './drawn';

// One material per finish: metals, plastics, buttons, cable and lamps.

export const blackPlastic = () => once('black-plastic', () => new THREE.MeshStandardMaterial({ color: '#141618', roughness: 0.55, metalness: 0.05, envMapIntensity: 0.7 }));
export const darkSteel = () => once('dark-steel', () => new THREE.MeshStandardMaterial({ color: '#1c1f21', roughness: 0.45, metalness: 0.6, envMapIntensity: 0.8 }));
export const brushedSteel = () => once('brushed-steel', () => new THREE.MeshStandardMaterial({ color: '#a7adb2', roughness: 0.32, metalness: 0.9, envMapIntensity: 1 }));
export const chrome = () => once('chrome', () => new THREE.MeshStandardMaterial({ color: '#c9ced2', roughness: 0.18, metalness: 1, envMapIntensity: 1.1 }));
export const rubber = () => once('rubber', () => new THREE.MeshStandardMaterial({ color: '#0e1011', roughness: 0.92, metalness: 0 }));
export const cableJacket = () => once('cable-jacket', () => new THREE.MeshStandardMaterial({ color: '#16181a', roughness: 0.62, metalness: 0.05, envMapIntensity: 0.6 }));
export const bezelMaterial = () => once('bezel', () => new THREE.MeshStandardMaterial({ color: '#26292c', roughness: 0.36, metalness: 0.2, envMapIntensity: 0.9 }));
/** Dark glass over a display that is off. */
export const glass = () => once('glass', () => new THREE.MeshStandardMaterial({ color: '#07090b', roughness: 0.08, metalness: 0.2, envMapIntensity: 1.2 }));
export const copper = () => once('copper', () => new THREE.MeshStandardMaterial({ color: '#b5652a', roughness: 0.32, metalness: 0.9 }));
export const galvanized = () => once('galv', () => new THREE.MeshStandardMaterial({ color: '#9aa0a6', roughness: 0.42, metalness: 0.88, envMapIntensity: 1.0 }));
export const brass = () => once('brass', () => new THREE.MeshStandardMaterial({ color: '#b9a24a', metalness: 0.85, roughness: 0.3 }));
/** Push-button and flag colours by the power industry's convention: red closed, green open. */
export const buttonRed = () => once('btn-red', () => new THREE.MeshStandardMaterial({ color: '#c62828', roughness: 0.38 }));
export const buttonGreen = () => once('btn-green', () => new THREE.MeshStandardMaterial({ color: '#2f8f5b', roughness: 0.38 }));
export const buttonBlack = () => once('btn-black', () => new THREE.MeshStandardMaterial({ color: '#1a1c1e', roughness: 0.4 }));
export const safetyYellow = () => once('safety-yellow', () => new THREE.MeshStandardMaterial({ color: '#e5c21a', roughness: 0.45 }));
export const lockRed = () => once('lock-red', () => new THREE.MeshStandardMaterial({ color: '#b0242a', roughness: 0.4, metalness: 0.3 }));
/** Invisible enlarged hit target for small parts (raycast still hits it). */
export const hitMaterial = () => once('hit', () => new THREE.MeshBasicMaterial({ visible: false }));

/**
 * Brushed / satin stainless as roughness + normal: fine long grain along U.
 * Handles, kick plates and trim.
 */
export function brushedMetalTextures(): { roughnessMap: THREE.Texture; normalMap: THREE.Texture } {
  const size = 256;
  // one random value per row, slightly smeared: long streaks along x
  const streaks = (seed: number) => {
    const rnd = hashRng(seed);
    const rows = Array.from({ length: size }, () => rnd());
    return rows.map((r, y) => r * 0.5 + rows[(y + 1) % size]! * 0.25 + rows[(y + size - 1) % size]! * 0.25);
  };
  const rough = () => {
    const sm = streaks(61);
    return grayTexture(size, (_i, x, y) => 0.78 + 0.22 * sm[y]! * (0.9 + 0.1 * Math.sin(x * 0.05 + y)));
  };
  const relief = () => {
    const sm = streaks(67);
    return reliefTexture(
      size,
      Float32Array.from({ length: size * size }, (_, i) => sm[Math.floor(i / size)]!),
      0.9,
    );
  };
  return { roughnessMap: cached('brushed-r', () => rough()), normalMap: cached('brushed-n', () => relief()) };
}

/**
 * The fine leather-like grain of molded plastic as a normal map. Without it a
 * molded cover looks like a smooth painted box.
 */
export function moldedGrainNormalTexture(): THREE.Texture {
  return cached('molded-grain', () => reliefTexture(256, tileNoise(256, [32, 64], [0.6, 0.4], 73), 5));
}

/**
 * Dressed cable bundle surface for a cylinder (u around, v along): 24
 * individual jackets side by side with dark grooves between them and a faint
 * per-cable value shift, plus a matching normal map. Turns a single smooth
 * tube into a bundle of separate cables. The colour map is near white so the
 * material colour keeps the cable's colour code.
 */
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

/**
 * Indicator lens (LED or pilot lamp). A lit lens has an emissiveIntensity of 2
 * or more, which is what the bloom effect picks up; an unlit lens is dark,
 * slightly tinted plastic. Cached per colour and state.
 */
export function lampMaterial(color: string, lit: boolean, intensity = 2.6): THREE.MeshStandardMaterial {
  return once(`lamp-${color}-${lit ? intensity : 'off'}`, () => {
    const off = new THREE.Color(color).multiplyScalar(0.16);
    return new THREE.MeshStandardMaterial({
      color: lit ? new THREE.Color(color).multiplyScalar(0.4) : off,
      emissive: color,
      emissiveIntensity: lit ? intensity : 0,
      roughness: 0.25,
      metalness: 0,
      toneMapped: true,
    });
  });
}

/** Status lamp and status bar colours: green normal, yellow warning, red alarm. */
export type Tone = 'green' | 'yellow' | 'red' | 'off';
export const TONE_HEX: Readonly<Record<Exclude<Tone, 'off'>, string>> = { green: '#3fae49', yellow: '#f2c21b', red: '#d6332b' };
