/** Paint, bases, latches and vents of the UPS, battery, transfer and distribution cabinets. Static parts only. */
import * as THREE from 'three';
import { applyWorldUv, bezelMaterial, blackPlastic, brushedSteel, once, powderCoatNormalTexture, rubber, type Batch, type V3 } from '@openline3d/scene-kit';
import { cavity, sheet, type Finish, type Rect } from '../shared/critical/cabinet';

/**
 * Powder coat with its fine relief and nothing else. The shared coat also carries long scuffs, which
 * read as creases on the large plain doors of these cabinets.
 */
export const paint = (color: string, roughness = 0.5, metalness = 0.12, env = 0.7) =>
  once(`even-coat|${color}|${roughness}|${metalness}|${env}`, () =>
    applyWorldUv(
      new THREE.MeshStandardMaterial({ color, roughness, metalness, envMapIntensity: env, normalMap: powderCoatNormalTexture(), normalScale: new THREE.Vector2(0.014, 0.014) }),
      0.14,
      'peel',
    ),
  );

/** Graphite, for UPS and battery cabinets. The mesh has the colour of the door, as on the real ones. */
export const GRAPHITE_PAINT = '#50575d';
export const GRAPHITE: Finish = {
  body: () => paint('#4a5157', 0.5, 0.16, 0.8),
  door: () => paint(GRAPHITE_PAINT, 0.47, 0.16, 0.85),
  base: () => paint('#34393d', 0.55, 0.16, 0.8),
  mesh: '#565d63',
};
/** Light grey, for transfer switches and distribution units. */
export const PALE_PAINT = '#cdd0ce';
export const PALE: Finish = {
  body: () => paint('#c4c8c6', 0.52, 0.1, 0.55),
  door: () => paint(PALE_PAINT, 0.48, 0.1, 0.6),
  base: () => paint('#5b6165', 0.55, 0.12, 0.7),
  mesh: '#b4b8b6',
};

const FACE: V3 = [Math.PI / 2, 0, 0];

function levellers(b: Batch, x0: number, x1: number, y: number, d: number) {
  for (const x of [x0 + 0.05, x1 - 0.05])
    for (const z of [-d / 2 + 0.085, d / 2 - 0.085]) {
      b.cyl(brushedSteel(), 0.027, 0.031, 0.011, 20, [x, 0.0055, z]);
      b.cyl(brushedSteel(), 0.008, 0.008, y - 0.011, 10, [x, (y + 0.011) / 2, z]);
      b.cyl(brushedSteel(), 0.015, 0.015, 0.009, 6, [x, y - 0.012, z]);
    }
}

/** Welded base of a large cabinet: a channel frame with openings for a pallet jack, on levelling feet. */
export function channelFrame(b: Batch, f: Finish, x0: number, x1: number, h: number, d: number) {
  const w = x1 - x0;
  const cx = (x0 + x1) / 2;
  const y0 = 0.024;
  const zf = d / 2 - 0.036;
  const c = f.base();
  const pocket = 0.15;
  const at = Math.min(0.32, w * 0.27);
  const fork = w > 0.45;
  for (const s of [-1, 1]) {
    // the web stands between two lips that catch the light
    const web = s * (zf - 0.012);
    const runs: [number, number][] = fork
      ? [
          [x0 + 0.004, cx - at - pocket / 2],
          [cx - at + pocket / 2, cx + at - pocket / 2],
          [cx + at + pocket / 2, x1 - 0.004],
        ]
      : [[x0 + 0.004, x1 - 0.004]];
    for (const [a, e] of runs) if (e - a > 0.01) b.box(c, e - a, h - y0 - 0.012, 0.006, [(a + e) / 2, (h + y0) / 2, web], undefined, true);
    for (const y of [y0 + 0.003, h - 0.004]) b.box(c, w - 0.008, 0.006, 0.03, [cx, y, s * (zf - 0.015)]);
    if (fork) for (const e of [-1, 1]) for (const k of [-1, 1]) b.box(c, 0.004, h - y0 - 0.012, 0.03, [cx + e * at + k * (pocket / 2 + 0.002), (h + y0) / 2, s * (zf - 0.015)]);
  }
  for (const x of [x0 + 0.007, x1 - 0.007]) b.box(c, 0.006, h - y0, 2 * zf - 0.03, [x, (h + y0) / 2, 0], undefined, true);
  // dark under the floor of the cabinet, also behind the openings
  b.box(cavity(), w - 0.03, h - y0 - 0.01, 2 * zf - 0.16, [cx, (h + y0) / 2 - 0.004, 0]);
  levellers(b, x0, x1, y0 + 0.004, d);
}

/** Base of a cabinet that is rolled into place: a low rail, swivel casters, and feet that take the load once it stands. */
export function casterFrame(b: Batch, f: Finish, x0: number, x1: number, h: number, d: number) {
  const w = x1 - x0;
  const cx = (x0 + x1) / 2;
  const rail = Math.min(0.045, h * 0.45);
  const zf = d / 2 - 0.03;
  b.box(f.base(), w - 0.008, rail, 2 * zf, [cx, h - rail / 2, 0], undefined, true);
  const top = h - rail;
  const r = Math.min(0.032, top * 0.42);
  for (const x of [x0 + 0.13, x1 - 0.13])
    for (const z of [-d / 2 + 0.13, d / 2 - 0.13]) {
      b.cyl(rubber(), r, r, 0.024, 22, [x, r, z], [0, 0, Math.PI / 2]);
      b.cyl(brushedSteel(), r * 0.42, r * 0.42, 0.027, 12, [x, r, z], [0, 0, Math.PI / 2]);
      for (const e of [-1, 1]) b.box(brushedSteel(), 0.003, top - r * 0.7, r * 1.1, [x + e * 0.0165, (top + r * 0.7) / 2, z]);
      b.box(brushedSteel(), 0.06, 0.004, 0.07, [x, top - 0.003, z]);
    }
  levellers(b, x0, x1, top + 0.004, d);
}

/** Small paddle latch: a recessed plate with a lever that lies flush. */
export function paddle(b: Batch, x: number, y: number, z: number) {
  b.bevel(blackPlastic(), 0.03, 0.078, 0.005, 0.0022, [x, y, z + 0.0025]);
  b.bevel(bezelMaterial(), 0.021, 0.042, 0.007, 0.0025, [x, y + 0.011, z + 0.0072], [-0.06, 0, 0]);
  b.cyl(brushedSteel(), 0.0062, 0.0062, 0.003, 18, [x, y - 0.024, z + 0.006], FACE);
  b.box(cavity(), 0.0016, 0.0062, 0.0008, [x, y - 0.024, z + 0.0079]);
}

/** Pressed slots, short and upright, in groups with a rib between them. */
export function slots(b: Batch, [x0, x1, y0, y1]: Rect, z: number) {
  const pitch = 0.013;
  const rows = Math.max(1, Math.round((y1 - y0) / 0.046));
  const ph = (y1 - y0) / rows;
  const n = Math.floor((x1 - x0) / pitch);
  const pad = (x1 - x0 - n * pitch) / 2;
  const middle = n > 14 ? Math.floor(n / 2) : -1;
  for (let i = 0; i < n; i++) {
    if (i === middle) continue;
    for (let k = 0; k < rows; k++) b.plane(cavity(), 0.0066, ph - 0.012, [x0 + pad + pitch * (i + 0.5), y0 + ph * (k + 0.5), z + 0.0012]);
  }
}

/** Operator panel on a door: a deep frame with a satin strip below the glass. Returns the plane of the screen. */
export function operatorPanel(b: Batch, x: number, y: number, w: number, h: number, z: number): number {
  const m = 0.02;
  const foot = 0.036;
  const t = 0.016;
  sheet(b, bezelMaterial(), [x - w / 2 - m, x + w / 2 + m, y - h / 2 - foot, y + h / 2 + m], z + t, t, [[x - w / 2, x + w / 2, y - h / 2, y + h / 2]]);
  b.box(cavity(), w + 0.004, h + 0.004, 0.001, [x, y, z + 0.005]);
  b.bevel(brushedSteel(), w + 2 * m - 0.01, 0.017, 0.003, 0.001, [x, y - h / 2 - foot + 0.013, z + t + 0.0012]);
  return z + 0.0075;
}
/** Where the status light of `operatorPanel` sits. */
export const panelLight = (y: number, h: number, z: number) => ({ y: y - h / 2 - 0.0095, z: z + 0.0168 });
