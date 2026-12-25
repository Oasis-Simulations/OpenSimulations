/**
 * One canvas that holds many small prints: nameplates, legends, screens. A lineup has dozens of
 * them, and a texture and a draw call for each would cost more than the steel. Tiles are placed
 * while the model is built and drawn at the end, when the height of the canvas is known.
 */
import * as THREE from 'three';
import type { Batch, V3 } from '@openline3d/scene-kit';

export type Draw = (g: CanvasRenderingContext2D, W: number, H: number) => void;

interface Tile {
  x: number;
  y: number;
  W: number;
  H: number;
  draw: Draw;
  geo: THREE.BufferGeometry;
  round?: THREE.BufferGeometry;
}
const WIDTH = 2048;
const MAX_H = 4096;
/** empty pixels round a tile, so that mipmaps do not mix neighbours */
const PAD = 4;

export class Sheet {
  readonly material: THREE.MeshStandardMaterial;
  private tiles = new Map<string, Tile>();
  private cx = PAD;
  private cy = PAD;
  private rowH = 0;
  private canvas: HTMLCanvasElement | null = null;
  private texture: THREE.CanvasTexture | null = null;
  private k = 1;

  /** `glow` makes it a lit screen; without it the prints only take the light of the room. */
  constructor(
    private readonly pxPerM: number,
    private readonly glow = 0,
  ) {
    this.material = new THREE.MeshStandardMaterial({
      color: glow ? '#000000' : '#ffffff',
      ...(glow ? { emissive: '#ffffff', emissiveIntensity: glow } : {}),
      roughness: glow ? 0.18 : 0.5,
      metalness: 0,
      envMapIntensity: 0.55,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
  }

  /** Reserve a tile of `w` x `h` metres. The same key gives the same tile. */
  tile(key: string, w: number, h: number, draw: Draw): THREE.BufferGeometry {
    const hit = this.tiles.get(key);
    if (hit) return hit.geo;
    const k = Math.min(1, (WIDTH - 2 * PAD) / (w * this.pxPerM));
    const W = Math.max(4, Math.round(w * this.pxPerM * k));
    const H = Math.max(4, Math.round(h * this.pxPerM * k));
    if (this.cx + W + PAD > WIDTH) {
      this.cx = PAD;
      this.cy += this.rowH + PAD;
      this.rowH = 0;
    }
    const { cx: x, cy: y } = this;
    this.cx += W + PAD;
    this.rowH = Math.max(this.rowH, H);
    // u and v are in pixels here; the texture's own transform turns them into 0..1 once the size is known
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([x, -y, x + W, -y, x, -y - H, x + W, -y - H], 2));
    this.tiles.set(key, { x, y, W, H, draw, geo });
    return geo;
  }

  /** Reserve a tile and lay it on the batch, facing +z of the batch frame. */
  put(b: Batch, key: string, w: number, h: number, draw: Draw, pos: V3, rot?: V3) {
    b.add(this.tile(key, w, h, draw), this.material, pos, rot, [w, h, 1]);
  }
  /** Lay an existing tile. */
  lay(b: Batch, key: string, w: number, h: number, pos: V3, rot?: V3) {
    b.add(this.tiles.get(key)!.geo, this.material, pos, rot, [w, h, 1]);
  }

  /** Lay an existing tile as a round face of radius `r`. */
  layRound(b: Batch, key: string, r: number, pos: V3) {
    const t = this.tiles.get(key)!;
    if (!t.round) {
      const g = new THREE.CircleGeometry(0.5, 28);
      const uv = g.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, t.x + uv.getX(i) * t.W, -(t.y + (1 - uv.getY(i)) * t.H));
      t.round = g;
    }
    b.add(t.round, this.material, pos, undefined, [2 * r, 2 * r, 1]);
  }

  finish(): this {
    const needed = this.cy + this.rowH + PAD;
    this.k = Math.min(1, MAX_H / needed);
    const c = document.createElement('canvas');
    c.width = Math.round(WIDTH * this.k);
    c.height = Math.max(4, Math.ceil(needed * this.k));
    this.canvas = c;
    const g = c.getContext('2d')!;
    g.fillStyle = this.glow ? '#000000' : '#8d9290';
    g.fillRect(0, 0, c.width, c.height);
    for (const t of this.tiles.values()) this.paint(t);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.repeat.set(1 / WIDTH, 1 / (c.height / this.k));
    tex.offset.set(0, 1);
    this.texture = tex;
    if (this.glow) this.material.emissiveMap = tex;
    else this.material.map = tex;
    this.material.needsUpdate = true;
    return this;
  }

  private paint(t: Tile) {
    const g = this.canvas!.getContext('2d')!;
    g.save();
    g.setTransform(this.k, 0, 0, this.k, t.x * this.k, t.y * this.k);
    g.beginPath();
    g.rect(0, 0, t.W, t.H);
    g.clip();
    t.draw(g, t.W, t.H);
    g.restore();
  }
  /** Draw one tile again. */
  redraw(key: string, draw: Draw) {
    const t = this.tiles.get(key);
    if (!t || !this.texture) return;
    t.draw = draw;
    this.paint(t);
    this.texture.needsUpdate = true;
  }
  dispose() {
    this.texture?.dispose();
    this.material.dispose();
    for (const t of this.tiles.values()) {
      t.geo.dispose();
      t.round?.dispose();
    }
  }
}
