/**
 * Many labels on one texture. A machine carries a dozen small plates; one material per plate would
 * be a dozen draw calls, so a unit draws all of its own on one sheet and lands them with UVs.
 */
import * as THREE from 'three';
import { once, type Batch, type V3 } from '@openline3d/scene-kit';
import { addFlat } from '../flat';

export type Draw = (g: CanvasRenderingContext2D, W: number, H: number) => void;
export interface Label {
  /** metres */
  w: number;
  h: number;
  draw: Draw;
  /** The drawing has no ground of its own: it is ink on whatever is behind it. */
  ink?: boolean;
}
export interface LabelSheet {
  material: THREE.MeshStandardMaterial;
  /** Face +z at `pos` in the batch frame. */
  put(b: Batch, name: string, pos: V3, rot?: V3): void;
}

const SIZE = 2048;
const PAD = 6;
/**
 * A sheet takes 16 MB, so this map alone does not keep one. Its material does: a sheet stays as long as
 * something that is drawn or cached uses the material, and goes when nothing does.
 */
const sheets = new Map<string, WeakRef<LabelSheet>>();

/** Shelf packing, tallest first. Returns null when it does not fit at this scale. */
function pack(items: [string, Label][], pxPerM: number): Map<string, [number, number, number, number]> | null {
  const out = new Map<string, [number, number, number, number]>();
  let x = PAD;
  let y = PAD;
  let shelf = 0;
  for (const [name, l] of items) {
    const w = Math.ceil(l.w * pxPerM);
    const h = Math.ceil(l.h * pxPerM);
    if (x + w + PAD > SIZE) {
      x = PAD;
      y += shelf + PAD;
      shelf = 0;
    }
    if (x + w + PAD > SIZE || y + h + PAD > SIZE) return null;
    out.set(name, [x, y, w, h]);
    x += w + PAD;
    shelf = Math.max(shelf, h);
  }
  return out;
}

/** `key` must name everything the drawings depend on. */
export function labelSheet(key: string, labels: Readonly<Record<string, Label>>, maxPxPerM = 4200): LabelSheet {
  const hit = sheets.get(key)?.deref();
  if (hit) return hit;
  const items = Object.entries(labels).sort((a, b) => b[1].h - a[1].h || a[0].localeCompare(b[0]));
  let scale = maxPxPerM;
  let at = pack(items, scale);
  while (!at) at = pack(items, (scale *= 0.9));
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const g = canvas.getContext('2d')!;
  for (const [name, l] of items) {
    const [x, y, w, h] = at.get(name)!;
    // first a little too large, then in place: the smaller steps of the texture mix a label with what
    // is round it, and that has to be its own ground or it gets a faint border
    for (const o of l.ink ? [0] : [PAD / 2, 0]) {
      g.save();
      g.translate(x - o, y - o);
      g.beginPath();
      g.rect(0, 0, w + 2 * o, h + 2 * o);
      g.clip();
      l.draw(g, w + 2 * o, h + 2 * o);
      g.restore();
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 16;
  const material = new THREE.MeshStandardMaterial({
    map,
    roughness: 0.5,
    metalness: 0,
    envMapIntensity: 0.55,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    transparent: items.some(([, l]) => l.ink),
  });
  const sheet: LabelSheet = {
    material,
    put(b, name, pos, rot) {
      const [x, y, w, h] = at!.get(name)!;
      const l = labels[name]!;
      const geo = new THREE.PlaneGeometry(l.w, l.h);
      const uv = geo.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + uv.getX(i) * w) / SIZE, 1 - (y + (1 - uv.getY(i)) * h) / SIZE);
      b.add(geo, material, pos, rot);
      geo.dispose();
    },
  };
  material.userData.sheet = sheet;
  for (const [k, ref] of sheets) if (!ref.deref()) sheets.delete(k);
  sheets.set(key, new WeakRef(sheet));
  return sheet;
}

// ------------------------------------------------------------------ small coloured parts

const colours: string[] = [];
const CELLS = 32;
let swatch: { g: CanvasRenderingContext2D; tex: THREE.CanvasTexture } | null = null;
/** One matte material whose colour comes from the UV, so handles, cords and lenses share a draw call. */
const swatchMaterial = () =>
  once('swatch', () => {
    const c = document.createElement('canvas');
    c.width = CELLS * 4;
    c.height = 4;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = tex.magFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    swatch = { g: c.getContext('2d')!, tex };
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.52, metalness: 0.08, envMapIntensity: 0.7 });
  });

/** Add `geo` in a flat colour. Up to 32 colours in the whole scene. */
export function tint(b: Batch, colour: string, geo: THREE.BufferGeometry, pos: V3, rot?: V3, scale?: V3) {
  const mat = swatchMaterial();
  let i = colours.indexOf(colour);
  if (i < 0) {
    if (colours.length === CELLS) throw new Error('No room for another flat colour');
    i = colours.push(colour) - 1;
    swatch!.g.fillStyle = colour;
    swatch!.g.fillRect(i * 4, 0, 4, 4);
    swatch!.tex.needsUpdate = true;
  }
  addFlat(b, mat, [(i + 0.5) / CELLS, 0.5], geo, pos, rot, scale);
}
const box = new THREE.BoxGeometry(1, 1, 1);
const cyls = new Map<number, THREE.CylinderGeometry>();
export const tintBox = (b: Batch, colour: string, w: number, h: number, d: number, pos: V3, rot?: V3) => tint(b, colour, box, pos, rot, [w, h, d]);
/** Cylinder along local +z, as a button or lens on a front. */
export function tintDisc(b: Batch, colour: string, r: number, depth: number, seg: number, pos: V3, rot: V3 = [Math.PI / 2, 0, 0]) {
  let g = cyls.get(seg);
  if (!g) cyls.set(seg, (g = new THREE.CylinderGeometry(1, 1, 1, seg)));
  tint(b, colour, g, pos, rot, [r, depth, r]);
}
