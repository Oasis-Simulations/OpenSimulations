/** Finishes of the building and the ground. Equipment finishes come from scene-kit. */
import * as THREE from 'three';
import { applyWorldUv, blockWallMaterial, cached, hashRng, once, raisedFloorTexture } from '@openline3d/scene-kit';
import { calmMap, sawCuts } from './patch';

const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);

// ------------------------------------------------------------------ walls: a new material per room set, because they are patched

export const paintedBlock = () => {
  const m = calmMap(blockWallMaterial('#dcdbd4', 0.82, 0.35), 0.86, 0.26);
  m.normalScale.set(0.42, 0.42);
  return m;
};
export const gypsum = () => std({ color: '#e7e8e6', roughness: 0.9, envMapIntensity: 0.35 });
export const wallBase = () => std({ color: '#3b4146', roughness: 0.62, envMapIntensity: 0.4 });
/** Insulated metal panel outside: flat ribs 0.3 m apart. */
export const facade = () => applyWorldUv(std({ map: ribs(), color: '#c3c9ca', roughness: 0.62, metalness: 0.15, envMapIntensity: 0.5 }), 1.2, 'facade');
export const frameSteel = () => std({ color: '#4d555b', roughness: 0.5, metalness: 0.35, envMapIntensity: 0.6 });
export const leafSteel = () => std({ color: '#6f7a80', roughness: 0.52, metalness: 0.3, envMapIntensity: 0.55 });
export const satin = () => std({ color: '#aab0b4', roughness: 0.34, metalness: 0.85, envMapIntensity: 0.9 });
export const lite = () => std({ color: '#1d2529', roughness: 0.12, metalness: 0.1, envMapIntensity: 1.2 });
export const fireRed = () => std({ color: '#b3231c', roughness: 0.38, metalness: 0.15, envMapIntensity: 0.6 });

function ribs() {
  return cached('viewer-ribs', () => {
    const c = canvas(256);
    const g = c.getContext('2d')!;
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 4; i++) {
      const x = i * 64;
      const gr = g.createLinearGradient(x, 0, x + 12, 0);
      gr.addColorStop(0, '#9aa1a4');
      gr.addColorStop(0.35, '#7d8589');
      gr.addColorStop(0.7, '#ffffff');
      gr.addColorStop(1, '#f2f4f4');
      g.fillStyle = gr;
      g.fillRect(x, 0, 12, 256);
    }
    return finish(c, true);
  });
}
function canvas(size: number) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}
function finish(c: HTMLCanvasElement, srgb: boolean) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ------------------------------------------------------------------ floors

export interface SlabTextures {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
}
/** Sealed concrete, 3.6 m to a repeat. */
export const slab = (t: SlabTextures) =>
  sawCuts(
    calmMap(
      applyWorldUv(
        std({
          map: t.map,
          normalMap: t.normalMap,
          normalScale: new THREE.Vector2(0.08, 0.08),
          roughnessMap: t.roughnessMap,
          color: '#84847f',
          roughness: 0.55,
          metalness: 0,
          envMapIntensity: 0,
        }),
        3.6,
        'viewer-slab',
      ),
      0.155,
      0.12,
    ),
    6,
    0.008,
  );
/** Access floor panels, 0.6 m, high pressure laminate. */
export const raised = (kind: 'solid' | 'perf') => {
  const t = raisedFloorTexture(kind).clone();
  t.repeat.set(1, 1);
  t.needsUpdate = true;
  return applyWorldUv(std({ map: t, color: kind === 'perf' ? '#b4b9bc' : '#bcc1c3', roughness: 0.5, envMapIntensity: 0 }), 0.6, `viewer-tile-${kind}`);
};
export const plinth = () =>
  once('viewer-plinth', () =>
    applyWorldUv(std({ map: grit('viewer-pad', '#a9aaa6', ['#9b9c98', '#b5b6b1']), color: '#c4c4c1', roughness: 0.88, envMapIntensity: 0.3 }), 2, 'viewer-pad'),
  );

/** Broomed concrete out of doors, with a joint every 1.5 m. */
export const paving = () =>
  sawCuts(
    applyWorldUv(std({ map: grit('viewer-pad', '#a9aaa6', ['#9b9c98', '#b5b6b1']), color: '#d2cfc6', roughness: 0.92, envMapIntensity: 0.3 }), 2, 'viewer-paving'),
    1.5,
    0.012,
  );

// ------------------------------------------------------------------ overhead

/** Painted steel deck seen from below: flutes 0.15 m apart. */
export const deck = () => applyWorldUv(std({ map: flutes(), color: '#d5d9da', roughness: 0.75, metalness: 0.1, envMapIntensity: 0.35 }), 1.2, 'viewer-deck');
export const joist = () => std({ color: '#b9bfc2', roughness: 0.65, metalness: 0.2, envMapIntensity: 0.4 });
export const layIn = () => applyWorldUv(std({ map: tiles(), color: '#ffffff', roughness: 0.95, envMapIntensity: 0.3 }), 1.2, 'viewer-layin');
export const lampBody = () => std({ color: '#dfe3e4', roughness: 0.5, metalness: 0.2, envMapIntensity: 0.6 });
export const lens = () => std({ color: '#000000', emissive: '#f3f7ff', emissiveIntensity: 3.4, roughness: 0.4 });
export const pipeRed = () => std({ color: '#a7261f', roughness: 0.42, metalness: 0.2, envMapIntensity: 0.6 });
export const rodSteel = () => std({ color: '#8f969b', roughness: 0.45, metalness: 0.75, envMapIntensity: 0.8 });
/** Hot dip zinc on a tray or a conduit: pale and dull, so it stays metal from above as well. */
export const galvanizedRail = () => std({ color: '#cdd2d4', roughness: 0.5, metalness: 0.45, envMapIntensity: 0.85 });
export const brassHead = () => std({ color: '#c3a24a', roughness: 0.3, metalness: 0.85, envMapIntensity: 0.9 });
export const ductSteel = () => std({ color: '#b3b9bd', roughness: 0.38, metalness: 0.75, envMapIntensity: 0.8 });

function flutes() {
  return cached('viewer-flutes', () => {
    const c = canvas(256);
    const g = c.getContext('2d')!;
    for (let i = 0; i < 8; i++) {
      const x = i * 32;
      const gr = g.createLinearGradient(x, 0, x + 32, 0);
      for (const [o, col] of [
        [0, '#8b9194'],
        [0.12, '#a9afb1'],
        [0.2, '#ffffff'],
        [0.55, '#f1f3f3'],
        [0.64, '#b7bcbe'],
        [0.74, '#767c7f'],
        [1, '#7e8487'],
      ] as const)
        gr.addColorStop(o, col);
      g.fillStyle = gr;
      g.fillRect(x, 0, 32, 256);
    }
    return finish(c, true);
  });
}
function tiles() {
  return cached('viewer-tiles', () => {
    const c = canvas(512);
    const g = c.getContext('2d')!;
    g.fillStyle = '#f3f3f0';
    g.fillRect(0, 0, 512, 512);
    const r = hashRng(5);
    for (let i = 0; i < 5200; i++) {
      g.fillStyle = `rgba(90,92,92,${0.08 + r() * 0.2})`;
      g.fillRect(r() * 512, r() * 512, 1 + r() * 1.4, 1 + r());
    }
    g.fillStyle = '#ffffff';
    for (const k of [0, 256]) {
      g.fillRect(k - 5, 0, 10, 512);
      g.fillRect(0, k - 5, 512, 10);
    }
    g.fillRect(507, 0, 5, 512);
    g.fillRect(0, 507, 512, 5);
    g.fillStyle = 'rgba(60,64,66,0.35)';
    for (const k of [5, 251, 261, 506]) {
      g.fillRect(k, 0, 1, 512);
      g.fillRect(0, k, 512, 1);
    }
    return finish(c, true);
  });
}

// ------------------------------------------------------------------ ground

/** Ground that repeats without a seam: soft patches, then stones or grain. */
function ground(key: string, base: string, patches: readonly string[], grain: readonly [string, number, number][], strength = 1) {
  return cached(key, () => {
    const size = 1024;
    const c = canvas(size);
    const g = c.getContext('2d')!;
    g.fillStyle = base;
    g.fillRect(0, 0, size, size);
    const r = hashRng(key.length * 131 + size);
    const blot = (x: number, y: number, rad: number, color: string, alpha: number) => {
      for (const ox of [-size, 0, size])
        for (const oy of [-size, 0, size]) {
          const [cx, cy] = [x + ox, y + oy];
          if (cx + rad < 0 || cx - rad > size || cy + rad < 0 || cy - rad > size) continue;
          const gr = g.createRadialGradient(cx, cy, 0, cx, cy, rad);
          gr.addColorStop(0, color);
          gr.addColorStop(1, `${color}00`);
          g.globalAlpha = alpha;
          g.fillStyle = gr;
          g.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
        }
    };
    for (let i = 0; i < 40; i++) blot(r() * size, r() * size, size * (0.08 + r() * 0.16), patches[i % patches.length]!, (0.14 + r() * 0.12) * strength);
    for (let i = 0; i < 300; i++) blot(r() * size, r() * size, size * (0.01 + r() * 0.025), patches[(i * 7) % patches.length]!, (0.1 + r() * 0.1) * strength);
    for (const [color, n, big] of grain) {
      g.fillStyle = color;
      for (let i = 0; i < n; i++) {
        const q = 0.4 + r() * big;
        g.globalAlpha = 0.45 + r() * 0.5;
        g.beginPath();
        g.ellipse(r() * size, r() * size, q, q * (0.6 + r() * 0.4), r() * Math.PI, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.globalAlpha = 1;
    return finish(c, true);
  });
}
function grit(key: string, base: string, spots: readonly string[]) {
  return cached(key, () => {
    const c = canvas(256);
    const g = c.getContext('2d')!;
    g.fillStyle = base;
    g.fillRect(0, 0, 256, 256);
    const r = hashRng(key.length * 97);
    for (const s of spots) {
      g.fillStyle = s;
      for (let i = 0; i < 1500; i++) g.fillRect(r() * 256, r() * 256, 1 + r() * 1.6, 1 + r() * 1.6);
    }
    return finish(c, true);
  });
}
/** Crushed stone, 3 m to a repeat. */
export const gravel = () =>
  once('viewer-gravel', () =>
    applyWorldUv(
      std({
        map: ground(
          'viewer-gravel',
          '#a39f97',
          ['#8b877f', '#b4b0a8', '#97938b'],
          [
            ['#757169', 9000, 2.7],
            ['#c5c1b8', 8000, 2.4],
            ['#8f8b83', 7000, 2.1],
            ['#dcd8cf', 1800, 1.6],
          ],
        ),
        color: '#b3b1ac',
        roughness: 0.97,
        envMapIntensity: 0.25,
      }),
      3,
      'viewer-gravel',
    ),
  );
export const asphalt = () =>
  once('viewer-asphalt', () =>
    applyWorldUv(
      std({
        map: ground(
          'viewer-asphalt',
          '#7c8083',
          ['#707477', '#878b8d', '#767a7d'],
          [
            ['#606467', 14000, 1.1],
            ['#969a9c', 9000, 1],
          ],
          0.8,
        ),
        color: '#b9b8b4',
        roughness: 0.94,
        envMapIntensity: 0.25,
      }),
      9,
      'viewer-asphalt',
    ),
  );
export const grass = () =>
  once('viewer-grass', () =>
    applyWorldUv(
      std({
        map: ground(
          'viewer-grass',
          '#8b967a',
          ['#808c70', '#98a286', '#959a7e'],
          [
            ['#76836a', 20000, 1.1],
            ['#a5ae92', 15000, 1],
          ],
          0.45,
        ),
        color: '#b4b3a6',
        roughness: 1,
        envMapIntensity: 0.2,
      }),
      14,
      'viewer-grass',
    ),
  );
export const roofSteel = () => once('viewer-roof-steel', () => std({ color: '#a9afb3', roughness: 0.5, metalness: 0.5, envMapIntensity: 0.7 }));
export const insulation = () => once('viewer-roof-insulation', () => std({ color: '#d9c48d', roughness: 0.95, envMapIntensity: 0.3 }));
export const membrane = () => once('viewer-roof-membrane', () => std({ color: '#b3b8b7', roughness: 0.88, envMapIntensity: 0.35 }));
export const roadPaint = () => once('viewer-road-paint', () => std({ color: '#e9ebe8', roughness: 0.8, envMapIntensity: 0.4 }));
export const post = () => once('viewer-post', () => std({ color: '#9ba2a7', roughness: 0.42, metalness: 0.75, envMapIntensity: 0.8 }));
export const bollard = () => once('viewer-bollard', () => std({ color: '#e0ad1d', roughness: 0.5, metalness: 0.1, envMapIntensity: 0.5 }));
/** Chain link: one repeat of the texture is one diamond, so UVs count diamonds. */
export const chainLink = () =>
  once('viewer-chain', () => {
    const c = canvas(128);
    const g = c.getContext('2d')!;
    g.strokeStyle = '#ffffff';
    g.lineWidth = 9;
    g.beginPath();
    for (const [a, b, d, e] of [
      [-16, -16, 144, 144],
      [144, -16, -16, 144],
    ] as const) {
      g.moveTo(a, b);
      g.lineTo(d, e);
    }
    g.stroke();
    const t = finish(c, false);
    return std({ color: '#aeb5ba', alphaMap: t, transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.6 });
  });
