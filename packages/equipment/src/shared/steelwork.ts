/** Small parts that outdoor and floor-standing steel enclosures share. Each draws into a Batch in the caller's frame, facing +z. */
import * as THREE from 'three';
import { brass, brushedSteel, darkSteel, hashRng, once, rubber, type Batch, type V3 } from '@openline3d/scene-kit';

/** Hex heads with a washer, facing +z. */
export function hexBolts(b: Batch, mat: THREE.Material, points: readonly V3[], r = 0.009) {
  for (const p of points) {
    b.cyl(mat, r * 1.5, r * 1.5, 0.002, 12, [p[0], p[1], p[2] + 0.001], [Math.PI / 2, 0, 0]);
    b.cyl(mat, r, r, r * 0.9, 6, [p[0], p[1], p[2] + 0.002 + r * 0.45], [Math.PI / 2, 0, 0]);
  }
}

/** Sloped fixed blades in an opening `w` x `h` centred on the frame, set back from z = 0. The outer edge is the low one, so rain runs off. */
export function louvers(b: Batch, mat: THREE.Material, w: number, h: number, opts: { depth?: number; pitch?: number; tilt?: number } = {}) {
  const depth = opts.depth ?? 0.085;
  const tilt = opts.tilt ?? 0.62;
  const n = Math.max(1, Math.round(h / (opts.pitch ?? 0.075)));
  const run = (depth * Math.cos(tilt)) / 2;
  for (let i = 0; i < n; i++) {
    const y = -h / 2 + (h / n) * (i + 0.5);
    b.box(mat, w, 0.004, depth, [0, y, -run - 0.004], [tilt, 0, 0]);
    // rolled drip edge
    b.box(mat, w, 0.014, 0.004, [0, y - (depth / 2) * Math.sin(tilt) - 0.004, -0.004]);
  }
}

/** A keyed padlock hanging from `p` (the centre of its shackle). */
export function padlock(b: Batch, p: V3, s = 1, body: THREE.Material = brass()) {
  b.torus(brushedSteel(), 0.013 * s, 0.0032 * s, [p[0], p[1], p[2]], undefined, Math.PI);
  for (const x of [-1, 1]) b.cyl(brushedSteel(), 0.0032 * s, 0.0032 * s, 0.016 * s, 8, [p[0] + x * 0.013 * s, p[1] - 0.008 * s, p[2]]);
  b.bevel(body, 0.042 * s, 0.036 * s, 0.018 * s, 0.003 * s, [p[0], p[1] - 0.034 * s, p[2]]);
  b.cyl(darkSteel(), 0.004 * s, 0.004 * s, 0.003 * s, 10, [p[0], p[1] - 0.0535 * s, p[2]]);
}

/** Two-hole ground pad with a bare copper conductor down to the ground at local y = `floor`. */
export function groundPad(b: Batch, p: V3, floor: number) {
  const [x, y, z] = p;
  b.box(brushedSteel(), 0.05, 0.09, 0.01, [x, y, z + 0.005]);
  b.box(oldCopper(), 0.028, 0.07, 0.006, [x, y - 0.012, z + 0.013]);
  hexBolts(
    b,
    brushedSteel(),
    [
      [x, y + 0.012, z + 0.016],
      [x, y - 0.026, z + 0.016],
    ],
    0.007,
  );
  const len = y - 0.045 - floor;
  if (len > 0.02) b.cyl(oldCopper(), 0.0058, 0.0058, len, 10, [x, floor + len / 2, z + 0.013]);
}

/** Continuous neoprene seal strip or gasket line. */
export const gasket = () => rubber();

/**
 * Rain streaks and splash dirt on outdoor paint: a see-through print to lay just off a face.
 * `rise` is dense at the bottom and fades upward; `run` starts at the top and fades down.
 */
export function grime(kind: 'rise' | 'run', seed = 1): THREE.MeshStandardMaterial {
  return once(`grime|${kind}|${seed}`, () => {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 256;
    const g = c.getContext('2d')!;
    const rnd = hashRng(seed * 7919);
    const { width: W, height: H } = c;
    if (kind === 'rise') {
      const base = g.createLinearGradient(0, H, 0, 0);
      base.addColorStop(0, 'rgba(74,66,54,0.34)');
      base.addColorStop(0.35, 'rgba(74,66,54,0.1)');
      base.addColorStop(1, 'rgba(74,66,54,0)');
      g.fillStyle = base;
      g.fillRect(0, 0, W, H);
      for (let i = 0; i < 900; i++) {
        const y = H - Math.pow(rnd(), 2.4) * H;
        g.fillStyle = `rgba(66,58,46,${0.04 + rnd() * 0.1})`;
        g.beginPath();
        g.arc(rnd() * W, y, 0.3 + rnd() * 0.7, 0, 7);
        g.fill();
      }
    } else {
      for (let i = 0; i < 150; i++) {
        const x = rnd() * W;
        const len = (0.15 + Math.pow(rnd(), 2) * 0.85) * H;
        const a = 0.03 + rnd() * 0.1;
        const s = g.createLinearGradient(0, 0, 0, len);
        s.addColorStop(0, `rgba(58,54,46,${a})`);
        s.addColorStop(1, 'rgba(58,54,46,0)');
        g.fillStyle = s;
        g.fillRect(x, 0, 1 + rnd() * 5, len);
      }
    }
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    map.wrapS = THREE.RepeatWrapping;
    return new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1 });
  });
}

/** Heat-stained steel for exhaust pipes and stacks. */
export const exhaustSteel = () => once('exhaust-steel', () => new THREE.MeshStandardMaterial({ color: '#7d7468', roughness: 0.52, metalness: 0.75, envMapIntensity: 0.8 }));
/** Matt black behind louvers and grilles, so an opening reads as depth. */
export const cavity = () => once('cavity', () => new THREE.MeshStandardMaterial({ color: '#0c0d0e', roughness: 1, metalness: 0, envMapIntensity: 0.15 }));
/** Weathered hot-dip zinc: duller than new galvanized steel. */
export const oldZinc = () => once('old-zinc', () => new THREE.MeshStandardMaterial({ color: '#8b9093', roughness: 0.62, metalness: 0.6, envMapIntensity: 0.6 }));
/** Copper that has been outdoors: brown, not bright. */
export const oldCopper = () => once('old-copper', () => new THREE.MeshStandardMaterial({ color: '#6b4a34', roughness: 0.6, metalness: 0.5 }));
/** Galvanized conduit and fittings. Light enough to read as zinc where nothing bright reflects in it. */
export const conduit = () => once('conduit-zinc', () => new THREE.MeshStandardMaterial({ color: '#b2b8bb', roughness: 0.46, metalness: 0.35, envMapIntensity: 0.8 }));
