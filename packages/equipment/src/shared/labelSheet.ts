/**
 * One texture for all the printed labels of a unit. A cabinet has a dozen small labels, and each
 * would be its own draw call; on a sheet they are one. Small coloured plastic parts (buttons,
 * plates, label backings) take their colour from a swatch on the same sheet.
 */
import * as THREE from 'three';
import { bevel, type Batch, type V3 } from '@openline3d/scene-kit';

const GAP = 6;
const SWATCH = 16;
const unitBox = new THREE.BoxGeometry(1, 1, 1);

export class LabelSheet {
  readonly material: THREE.MeshStandardMaterial;
  private readonly canvas: HTMLCanvasElement;
  private readonly texture: THREE.CanvasTexture;
  private readonly placed = new Map<string, readonly [number, number, number, number]>();
  private readonly swatches = new Map<string, readonly [number, number]>();
  private x = GAP;
  private y = GAP;
  private row = 0;

  constructor(
    width = 2048,
    height = 1024,
    private readonly pxPerM = 2400,
  ) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 16;
    this.material = new THREE.MeshStandardMaterial({ map: this.texture, roughness: 0.5, envMapIntensity: 0.55, polygonOffset: true, polygonOffsetFactor: -2 });
  }

  /** Where the face of `mat` sits on the sheet, or null when the sheet is full. */
  private place(mat: THREE.MeshStandardMaterial, w: number, h: number) {
    const key = `${mat.uuid}|${w}|${h}`;
    const hit = this.placed.get(key);
    if (hit) return hit;
    const H = this.canvas.height;
    const W = this.canvas.width - SWATCH;
    const full = this.canvas.width;
    const pw = Math.min(W - 2 * GAP, Math.ceil(w * this.pxPerM));
    const ph = Math.ceil((pw * h) / w);
    if (this.x + pw + GAP > W) {
      this.x = GAP;
      this.y += this.row + GAP;
      this.row = 0;
    }
    if (this.y + ph + GAP > H) return null;
    const g = this.canvas.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(mat.map!.image as HTMLCanvasElement, this.x, this.y, pw, ph);
    const uv = [this.x / full, 1 - (this.y + ph) / H, (this.x + pw) / full, 1 - this.y / H] as const;
    this.x += pw + GAP;
    this.row = Math.max(this.row, ph);
    this.placed.set(key, uv);
    this.texture.needsUpdate = true;
    return uv;
  }

  /** Same as `addLabel`: a thin backing and the printed face, facing +z of the batch frame. */
  add(b: Batch, mat: THREE.MeshStandardMaterial, w: number, h: number, pos: V3, opts: { d?: number; back?: string; rot?: V3 } = {}) {
    const d = opts.d ?? 0.0015;
    const uv = this.place(mat, w, h);
    b.push(pos, opts.rot);
    if (d > 0) this.box(b, opts.back ?? '#f4f3ee', w, h, d, [0, 0, d / 2]);
    if (!uv) b.plane(mat, w, h, [0, 0, d + 0.001]);
    else {
      const g = new THREE.PlaneGeometry(1, 1);
      const [u0, v0, u1, v1] = uv;
      g.setAttribute('uv', new THREE.Float32BufferAttribute([u0, v1, u1, v1, u0, v0, u1, v0], 2));
      b.add(g, this.material, [0, 0, d + 0.001], undefined, [w, h, 1]);
      g.dispose();
    }
    b.pop();
  }

  /** A round printed face, such as a gauge dial: the circle that fits in `mat`'s square. */
  round(b: Batch, mat: THREE.MeshStandardMaterial, r: number, pos: V3) {
    const uv = this.place(mat, r * 2, r * 2);
    const g = new THREE.CircleGeometry(1, 40);
    if (uv) {
      const t = g.getAttribute('uv') as THREE.BufferAttribute;
      const [u0, v0, u1, v1] = uv;
      for (let i = 0; i < t.count; i++) t.setXY(i, u0 + t.getX(i) * (u1 - u0), v0 + t.getY(i) * (v1 - v0));
    }
    b.add(g, uv ? this.material : mat, pos, undefined, [r, r, 1]);
    g.dispose();
  }

  private swatch(color: string): readonly [number, number] {
    const hit = this.swatches.get(color);
    if (hit) return hit;
    const { width: W, height: H } = this.canvas;
    const x = W - SWATCH;
    const y = this.swatches.size * SWATCH;
    const g = this.canvas.getContext('2d')!;
    g.fillStyle = color;
    g.fillRect(x, y, SWATCH, SWATCH);
    this.texture.needsUpdate = true;
    const uv = [(x + SWATCH / 2) / W, 1 - (y + SWATCH / 2) / H] as const;
    this.swatches.set(color, uv);
    return uv;
  }
  /** Any geometry in one flat colour. */
  solid(b: Batch, color: string, geo: THREE.BufferGeometry, pos: V3, rot?: V3, scale?: V3) {
    const g = geo.clone();
    const [u, v] = this.swatch(color);
    const n = g.getAttribute('position').count;
    g.setAttribute(
      'uv',
      new THREE.Float32BufferAttribute(
        Array.from({ length: n * 2 }, (_, i) => (i % 2 ? v : u)),
        2,
      ),
    );
    b.add(g, this.material, pos, rot, scale);
    g.dispose();
  }
  box(b: Batch, color: string, w: number, h: number, d: number, pos: V3) {
    this.solid(b, color, unitBox, pos, undefined, [w, h, d]);
  }
  bevel(b: Batch, color: string, w: number, h: number, d: number, r: number, pos: V3) {
    this.solid(b, color, bevel(w, h, d, r), pos);
  }
  /** Round part facing +z. `front` is the radius of the outer face when it differs. */
  disc(b: Batch, color: string, r: number, depth: number, seg: number, pos: V3, front = r) {
    const g = new THREE.CylinderGeometry(front, r, depth, seg);
    this.solid(b, color, g, pos, [Math.PI / 2, 0, 0]);
    g.dispose();
  }
}
