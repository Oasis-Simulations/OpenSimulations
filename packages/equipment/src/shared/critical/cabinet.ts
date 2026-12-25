/** Sheet steel and hardware shared by the UPS, transfer and distribution cabinets. Static parts only. */
import * as THREE from 'three';
import {
  ansi61,
  ansi61Dark,
  blackPlastic,
  bezelMaterial,
  brushedSteel,
  buttonRed,
  chrome,
  coatedMaterial,
  darkSteel,
  filterMedia,
  once,
  perforatedSteel,
  safetyYellow,
  type Batch,
  type V3,
} from '@openline3d/scene-kit';

export interface Finish {
  body: () => THREE.Material;
  door: () => THREE.Material;
  base: () => THREE.Material;
  /** perforated fields and pressed parts */
  mesh: string;
}
/** Graphite, for UPS and battery cabinets. */
export const DARK_PAINT = '#5a6167';
export const DARK: Finish = { body: () => coatedMaterial('#545b61', 0.46, 0.22, 0.8), door: () => coatedMaterial(DARK_PAINT, 0.44, 0.22, 0.85), base: darkSteel, mesh: '#3a4045' };
/** Light grey, for distribution units. */
export const LIGHT_PAINT = '#cbcecc';
export const LIGHT: Finish = { body: () => coatedMaterial('#c3c7c5', 0.5, 0.18, 0.55), door: () => coatedMaterial(LIGHT_PAINT, 0.46, 0.18, 0.6), base: darkSteel, mesh: '#6c7274' };
/** Switchgear grey, for transfer switches. */
export const GREY: Finish = { body: ansi61, door: ansi61, base: ansi61Dark, mesh: '#a9adab' };

/** Door thickness. The outer face of a door is the front plane of the unit. */
export const DOOR = 0.024;
export const GAP = 0.003;
export type Rect = [x0: number, x1: number, y0: number, y1: number];

const FACE: V3 = [Math.PI / 2, 0, 0];

const panels = new Map<string, THREE.BufferGeometry>();
/** A folded sheet with rectangular openings and a small edge break. Outer face at `z`, body behind it. */
export function sheet(b: Batch, mat: THREE.Material, [x0, x1, y0, y1]: Rect, z: number, t = DOOR, holes: readonly Rect[] = [], shadow = false) {
  const r = Math.min(0.0025, t / 3);
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const key = [x1 - x0, y1 - y0, t, ...holes.flatMap((h) => [h[0] - cx, h[1] - cx, h[2] - cy, h[3] - cy])].map((v) => v.toFixed(4)).join('|');
  let g = panels.get(key);
  if (!g) {
    const loop = (p: THREE.Path, a: number, c: number, d: number, e: number) => p.moveTo(a, d).lineTo(c, d).lineTo(c, e).lineTo(a, e).closePath();
    const s = new THREE.Shape();
    loop(s, x0 - cx + r, x1 - cx - r, y0 - cy + r, y1 - cy - r);
    for (const h of holes) s.holes.push(loop(new THREE.Path(), h[0] - cx - r, h[1] - cx + r, h[2] - cy - r, h[3] - cy + r) as THREE.Path);
    g = new THREE.ExtrudeGeometry(s, { depth: t - 2 * r, bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelSegments: 1, curveSegments: 1 });
    g.translate(0, 0, -t + r);
    panels.set(key, g);
  }
  b.add(g, mat, [cx, cy, z], undefined, undefined, shadow);
}

const TILE = 0.105;
/** Perforated steel. The hole pitch comes from the UVs, so every field shares one material. */
export function perforated(b: Batch, color: string, w: number, h: number, pos: V3, rot?: V3) {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / TILE, (uv.getY(i) * h) / TILE);
  b.add(g, perforatedSteel(TILE, TILE, color), pos, rot);
  g.dispose();
}

/** Black behind an opening. */
export const cavity = () => once('critical-cavity', () => new THREE.MeshStandardMaterial({ color: '#0b0c0d', roughness: 1, metalness: 0, envMapIntensity: 0.15 }));

export function screw(b: Batch, x: number, y: number, z: number, r = 0.006) {
  b.cyl(brushedSteel(), r * 0.86, r, 0.003, 8, [x, y, z + 0.0015], FACE);
}
export function screws(b: Batch, [x0, x1, y0, y1]: Rect, z: number, pitch = 0.45, inset = 0.018) {
  const n = Math.max(2, Math.round((y1 - y0) / pitch) + 1);
  for (let i = 0; i < n; i++) for (const x of [x0 + inset, x1 - inset]) screw(b, x, y0 + inset + ((y1 - y0 - 2 * inset) * i) / (n - 1), z);
}

export interface Shell {
  x0: number;
  x1: number;
  /** top of the base */
  y0: number;
  y1: number;
  d: number;
  /** space taken by the doors and by the rear cover */
  front?: number;
  left?: boolean;
  right?: boolean;
  /** one folded box, as a wall enclosure is: no removable sheets */
  plain?: boolean;
  /** depth kept free for a second front at the rear; no rear covers then */
  back?: number;
  /** openings in the rear covers: louvres high and low, a row of grilles along the top edge, or none */
  outlet?: 'louvres' | 'grilles' | 'none';
}
/** Closed body behind the doors: side sheets, rear covers, roof edge. `left` and `right` say which sides are open to view. */
export function shell(b: Batch, f: Finish, s: Shell) {
  const w = s.x1 - s.x0;
  const cx = (s.x0 + s.x1) / 2;
  const h = s.y1 - s.y0;
  const cy = (s.y0 + s.y1) / 2;
  const front = s.d / 2 - (s.front ?? DOOR) - 0.004;
  const rear = -s.d / 2 + (s.back ?? 0) + 0.004;
  const zc = (front + rear) / 2;
  b.bevel(f.body(), w - 0.006, h, front - rear, 0.004, [cx, cy, zc], undefined, true);
  b.box(cavity(), w - 0.02, h - 0.02, 0.001, [cx, cy, front + 0.001]);
  if (s.plain) return;
  // side sheets hang on the frame and stop short of its corners
  for (const [on, x, dir] of [
    [s.left !== false, s.x0, -1],
    [s.right !== false, s.x1, 1],
  ] as const) {
    if (!on) {
      // no light through the joint to the next cabinet
      b.box(cavity(), 0.006, h - 0.01, front - rear - 0.02, [x, cy, zc]);
      continue;
    }
    b.push([x, 0, zc], [0, (dir * Math.PI) / 2, 0]);
    const r: Rect = [-(front - rear) / 2 + 0.022, (front - rear) / 2 - 0.022, s.y0 + 0.022, s.y1 - 0.03];
    sheet(b, f.body(), r, 0, 0.0028);
    screws(b, r, 0, 0.6, 0.016);
    b.pop();
  }
  if (s.back) {
    b.box(cavity(), w - 0.02, h - 0.02, 0.001, [cx, cy, rear - 0.001]);
    return;
  }
  b.push([cx, 0, -s.d / 2], [0, Math.PI, 0]);
  rearCovers(b, f, w, s.y0, s.y1, s.outlet ?? 'louvres');
  b.pop();
}

/** Bolted rear covers, one or two high and as many wide as a person can lift. Frame looks out of the rear. */
function rearCovers(b: Batch, f: Finish, w: number, y0: number, y1: number, outlet: NonNullable<Shell['outlet']>) {
  const n = Math.max(1, Math.round(w / 0.9));
  const cw = (w - 0.02) / n;
  const mid = y0 + (y1 - y0) * 0.52;
  for (let i = 0; i < n; i++) {
    const x0 = -(w - 0.02) / 2 + cw * i;
    for (const [a, c] of [
      [y0 + 0.012, mid],
      [mid, y1 - 0.02],
    ] as const) {
      const r: Rect = [x0 + GAP / 2, x0 + cw - GAP / 2, a + GAP / 2, c - GAP / 2];
      const open = outlet === 'grilles' && c > mid ? grilles(r) : [];
      sheet(b, f.body(), r, 0, 0.0035, open);
      for (const [g0, g1, g2, g3] of open) {
        const at = [(g0 + g1) / 2, (g2 + g3) / 2] as const;
        b.box(cavity(), g1 - g0 + 0.004, g3 - g2 + 0.004, 0.0006, [at[0], at[1], -0.0036]);
        perforated(b, f.mesh, g1 - g0, g3 - g2, [at[0], at[1], -0.0012]);
      }
      screws(b, r, 0, 0.5, 0.016);
    }
    if (outlet !== 'louvres') continue;
    const vw = Math.min(cw - 0.14, 0.5);
    louvres(b, f.body(), x0 + cw / 2, y1 - 0.2, vw, 7, 0);
    louvres(b, f.body(), x0 + cw / 2, y0 + 0.2, vw, 7, 0);
  }
}

/** Openings of 149 mm in a row under the top edge of a cover, with a rib between them. */
function grilles([x0, x1, , y1]: Rect): Rect[] {
  const rib = 0.024;
  const run = x1 - x0 - 0.09;
  const n = Math.max(1, Math.round(run / 0.18));
  const w = (run - rib * (n - 1)) / n;
  return Array.from({ length: n }, (_, i): Rect => [x0 + 0.045 + i * (w + rib), x0 + 0.045 + i * (w + rib) + w, y1 - 0.06 - 0.149, y1 - 0.06]);
}

/** Rows of pressed louvres. */
export function louvres(b: Batch, mat: THREE.Material, cx: number, cy: number, w: number, rows: number, z: number, pitch = 0.024) {
  for (let i = 0; i < rows; i++) {
    const y = cy + (i - (rows - 1) / 2) * pitch;
    b.box(cavity(), w, 0.008, 0.001, [cx, y - 0.005, z + 0.001]);
    b.box(mat, w + 0.006, 0.0075, 0.007, [cx, y + 0.003, z + 0.0022], [0.5, 0, 0]);
  }
}

/** Zinc-plated channel and brackets. Dull enough to read as steel under any light. */
export const zinc = () => once('critical-zinc', () => new THREE.MeshStandardMaterial({ color: '#a4aaae', roughness: 0.5, metalness: 0.45, envMapIntensity: 0.9 }));

/** Channel base that bolts to the floor, set back a little under the doors. */
export function channelBase(b: Batch, f: Finish, x0: number, x1: number, h: number, d: number) {
  b.box(f.base(), x1 - x0 - 0.004, h, d - 0.05, [(x0 + x1) / 2, h / 2, 0], undefined, true);
  for (const s of [-1, 1]) for (const x of [x0 + 0.09, x1 - 0.09]) b.cyl(brushedSteel(), 0.009, 0.009, 0.006, 6, [x, h * 0.45, s * (d / 2 - 0.022)], FACE);
}

/** Recessed base with fork openings, a kick plate and leveling feet. */
export function plinth(b: Batch, x0: number, x1: number, h: number, d: number) {
  const w = x1 - x0;
  const cx = (x0 + x1) / 2;
  const zf = d / 2 - 0.045;
  b.box(darkSteel(), w - 0.03, h - 0.022, d - 0.09, [cx, 0.022 + (h - 0.022) / 2, 0], undefined, true);
  if (w > 0.45)
    for (const s of [-1, 1]) {
      const fx = cx + s * Math.min(0.32, w * 0.27);
      for (const z of [zf, -zf]) b.box(cavity(), 0.15, h * 0.52, 0.002, [fx, 0.022 + (h - 0.022) / 2, z + Math.sign(z) * 0.0008]);
    }
  for (const sx of [x0 + 0.055, x1 - 0.055])
    for (const sz of [-d / 2 + 0.09, d / 2 - 0.09]) {
      b.cyl(brushedSteel(), 0.026, 0.03, 0.01, 18, [sx, 0.005, sz]);
      b.cyl(brushedSteel(), 0.009, 0.009, 0.02, 10, [sx, 0.018, sz]);
    }
}

export interface DoorOptions {
  /** perforated openings */
  vents?: readonly Rect[];
  /** openings that something else fills */
  cut?: readonly Rect[];
  hinge: 'left' | 'right';
  handleY?: number;
}
/** A door leaf over `r`, outer face at `z`, with filter media behind its perforated openings. */
export function door(b: Batch, f: Finish, r: Rect, z: number, o: DoorOptions) {
  const [x0, x1, y0, y1] = r;
  const leaf: Rect = [x0 + GAP / 2, x1 - GAP / 2, y0 + GAP / 2, y1 - GAP / 2];
  sheet(b, f.door(), leaf, z, DOOR, [...(o.vents ?? []), ...(o.cut ?? [])], true);
  for (const [a, c, d, e] of o.vents ?? []) {
    const p = [(a + c) / 2, (d + e) / 2] as const;
    perforated(b, f.mesh, c - a, e - d, [p[0], p[1], z - 0.007]);
    b.plane(filterMedia(), c - a, e - d, [p[0], p[1], z - 0.019]);
  }
  const hx = o.hinge === 'left' ? x0 + 0.004 : x1 - 0.004;
  const n = y1 - y0 > 1.2 ? 3 : 2;
  for (let i = 0; i < n; i++) b.cyl(darkSteel(), 0.0065, 0.0065, 0.075, 10, [hx, y0 + 0.16 + ((y1 - y0 - 0.32) * i) / (n - 1), z + 0.0012]);
  if (o.handleY !== undefined) swingHandle(b, o.hinge === 'left' ? x1 - 0.036 : x0 + 0.036, o.handleY, z);
}

/** Flush swing handle in its dish, with a key cylinder. */
export function swingHandle(b: Batch, x: number, y: number, z: number) {
  b.push([x, y, z]);
  b.bevel(blackPlastic(), 0.032, 0.19, 0.007, 0.0035, [0, 0, 0.0035]);
  b.bevel(bezelMaterial(), 0.021, 0.128, 0.013, 0.005, [0, -0.018, 0.0125]);
  b.disc(chrome(), 0.0085, 0.006, 20, [0, 0.068, 0.0095]);
  b.box(cavity(), 0.0018, 0.008, 0.001, [0, 0.068, 0.0129]);
  b.pop();
}

/** Quarter-turn latch with a slotted head. */
export function quarterTurn(b: Batch, x: number, y: number, z: number, r = 0.014) {
  b.cyl(blackPlastic(), r, r * 1.12, 0.006, 20, [x, y, z + 0.003], FACE);
  b.cyl(brushedSteel(), r * 0.66, r * 0.66, 0.003, 16, [x, y, z + 0.0072], FACE);
  b.box(cavity(), r * 1.05, 0.0022, 0.0008, [x, y, z + 0.009]);
}

/** Handle of a three-point latch: a round boss and a lever hanging down. */
export function leverHandle(b: Batch, x: number, y: number, z: number, s = 1) {
  b.push([x, y, z]);
  b.disc(blackPlastic(), 0.026 * s, 0.01, 24, [0, 0, 0.005]);
  b.disc(chrome(), 0.014 * s, 0.02, 20, [0, 0, 0.018]);
  b.bevel(chrome(), 0.02 * s, 0.13 * s, 0.013, 0.005, [0, -0.045 * s, 0.031]);
  b.pop();
}

export const coverGlass = () =>
  once(
    'critical-cover',
    () => new THREE.MeshStandardMaterial({ color: '#e9eef2', roughness: 0.08, metalness: 0, transparent: true, opacity: 0.24, envMapIntensity: 1.4, depthWrite: false }),
  );

/** Emergency power-off button on a yellow plate, under a hinged clear cover. */
export function emergencyOff(b: Batch, x: number, y: number, z: number) {
  b.push([x, y, z]);
  b.bevel(safetyYellow(), 0.07, 0.07, 0.006, 0.003, [0, 0, 0.003]);
  b.disc(blackPlastic(), 0.021, 0.01, 28, [0, 0, 0.011]);
  b.cyl(buttonRed(), 0.0165, 0.0185, 0.013, 28, [0, 0, 0.0225], FACE);
  b.box(coverGlass(), 0.062, 0.062, 0.002, [0, -0.001, 0.036]);
  for (const s of [-1, 1]) {
    b.box(coverGlass(), 0.002, 0.062, 0.029, [s * 0.03, -0.001, 0.0205]);
    b.box(coverGlass(), 0.058, 0.002, 0.029, [0, -0.001 + s * 0.03, 0.0205]);
  }
  b.cyl(blackPlastic(), 0.0032, 0.0032, 0.066, 10, [0, 0.032, 0.0355], [0, 0, Math.PI / 2]);
  b.pop();
}

/** A bezel round a display. Returns the plane the screen sits in. */
export function bezel(b: Batch, x: number, y: number, w: number, h: number, z: number, t = 0.012): number {
  const m = 0.016;
  const o: Rect = [x - w / 2 - m, x + w / 2 + m, y - h / 2 - m, y + h / 2 + m];
  sheet(b, bezelMaterial(), o, z + t, t, [[x - w / 2, x + w / 2, y - h / 2, y + h / 2]]);
  b.box(cavity(), w + 0.004, h + 0.004, 0.001, [x, y, z + 0.004]);
  return z + 0.0065;
}

const glandPlate = () => once('critical-gland', () => new THREE.MeshStandardMaterial({ color: '#a9aeb2', roughness: 0.4, metalness: 0.8 }));
/** Cable entry: a curb on the roof at `y` with a removable gland plate at the height of the unit. */
export function glandCurb(b: Batch, f: Finish, x: number, z: number, w: number, d: number, y: number, top: number) {
  b.bevel(f.body(), w, top - y - 0.0035, d, 0.003, [x, (y + top - 0.0035) / 2, z]);
  b.box(glandPlate(), w - 0.02, 0.003, d - 0.02, [x, top - 0.002, z]);
  const n = Math.max(2, Math.round(w / 0.2) + 1);
  for (let i = 0; i < n; i++)
    for (const s of [-1, 1]) b.cyl(brushedSteel(), 0.0055, 0.0065, 0.003, 8, [x - w / 2 + 0.026 + ((w - 0.052) * i) / (n - 1), top + 0.001, z + s * (d / 2 - 0.024)]);
}
/** Square fan opening in the roof: a black well with a wire guard over it. */
export function fanGuard(b: Batch, x: number, y: number, z: number, r: number) {
  b.push([x, y, z], [-Math.PI / 2, 0, 0]);
  b.box(cavity(), r * 2.06, r * 2.06, 0.001, [0, 0, 0.0008]);
  for (const k of [0.3, 0.5, 0.7, 0.9]) b.torus(chrome(), r * k, 0.0014, [0, 0, 0.028]);
  for (const a of [0, Math.PI / 2]) b.box(chrome(), r * 2, 0.003, 0.003, [0, 0, 0.0265], [0, 0, a + Math.PI / 4]);
  const m = r * 1.1;
  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const) {
    b.cyl(brushedSteel(), 0.004, 0.004, 0.028, 8, [sx * m * 0.68, sy * m * 0.68, 0.014], FACE);
  }
  b.pop();
}
/** Capped holes of the lifting eye bolts, which come out after rigging. */
export function eyeCaps(b: Batch, x0: number, x1: number, y: number, d: number) {
  for (const x of [x0 + 0.05, x1 - 0.05]) for (const z of [-d / 2 + 0.07, d / 2 - 0.09]) b.cyl(blackPlastic(), 0.014, 0.016, 0.006, 16, [x, y + 0.003, z]);
}

/** Surface-mounted pilot device ring: the bezel of a lamp or button. */
export function ring22(b: Batch, x: number, y: number, z: number, r = 0.0145) {
  b.cyl(blackPlastic(), r * 0.94, r, 0.004, 24, [x, y, z + 0.002], FACE);
  b.cyl(brushedSteel(), r * 0.8, r * 0.8, 0.0015, 24, [x, y, z + 0.0046], FACE);
}

/** Perforated outlet in the roof of a cabinet that cools by convection. */
export function roofGrille(b: Batch, f: Finish, x: number, z: number, w: number, d: number, y: number) {
  b.box(cavity(), w, 0.001, d, [x, y + 0.0008, z]);
  perforated(b, f.mesh, w, d, [x, y + 0.005, z], [-Math.PI / 2, 0, 0]);
  for (const s of [-1, 1]) {
    b.box(f.body(), w + 0.02, 0.007, 0.01, [x, y + 0.0035, z + s * (d / 2 + 0.005)]);
    b.box(f.body(), 0.01, 0.007, d, [x + s * (w / 2 + 0.005), y + 0.0035, z]);
  }
}
