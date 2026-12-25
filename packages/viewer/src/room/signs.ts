/** Printed signs of the building, all on one texture so they cost one draw. */
import * as THREE from 'three';
import { fitText, roundRect, SANS } from '@openline3d/scene-kit';
import type { V3 } from '@openline3d/core';
import type { RoomBatch } from './batch';

type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;
const W = 1024;
const ROW = 128;

export class SignSheet {
  private items: { key: string; w: number; draw: Draw; x: number; row: number }[] = [];
  private cursor: number[] = [];
  readonly material: THREE.MeshStandardMaterial;
  private readonly glow: boolean;

  /** `clear`: only the words are there, as paint on a surface */
  constructor(glow = false, clear = false) {
    this.glow = glow;
    this.material = new THREE.MeshStandardMaterial({
      roughness: 0.55,
      envMapIntensity: 0.4,
      ...(clear ? { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 } : {}),
    });
  }
  /** Reserve space for a sign of this shape; the same key is drawn once. */
  private slot(key: string, aspect: number, draw: Draw) {
    const hit = this.items.find((i) => i.key === key);
    if (hit) return hit;
    const w = Math.min(W, Math.ceil(ROW * aspect));
    let row = this.cursor.findIndex((c) => c + w <= W);
    if (row < 0) row = this.cursor.push(0) - 1;
    const item = { key, w, draw, x: this.cursor[row]!, row };
    this.cursor[row] = item.x + w;
    this.items.push(item);
    return item;
  }
  private pending: { geometry: THREE.PlaneGeometry; item: { x: number; w: number; row: number } }[] = [];
  /** Put a sign into a batch. The face looks along `rotY` from +z. */
  add(b: RoomBatch, key: string, c: V3, w: number, h: number, rotY: number, draw: Draw): void {
    this.put(b, key, w, h, new THREE.Matrix4().makeRotationY(rotY).setPosition(...c), draw);
  }
  /** Paint on the ground, read by someone who looks north. */
  floor(b: RoomBatch, key: string, c: V3, w: number, h: number, draw: Draw): void {
    this.put(b, key, w, h, new THREE.Matrix4().makeRotationX(-Math.PI / 2).setPosition(...c), draw);
  }
  private put(b: RoomBatch, key: string, w: number, h: number, at: THREE.Matrix4, draw: Draw): void {
    const item = this.slot(key, w / h, draw);
    const geometry = new THREE.PlaneGeometry(w, h);
    this.pending.push({ geometry, item });
    // UVs need the final height of the sheet, which is known in finish()
    this.later.push(() => b.push(geometry, this.material, at));
  }
  private later: (() => void)[] = [];
  /** Draw the sheet and add the faces that were asked for. Call it once, before the batch is built. */
  finish(wrap: (f: () => void, i: number) => void = (f) => f()): void {
    const rows = THREE.MathUtils.ceilPowerOfTwo(Math.max(1, this.cursor.length));
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = rows * ROW;
    const g = canvas.getContext('2d')!;
    for (const i of this.items) {
      g.save();
      g.translate(i.x, i.row * ROW);
      g.beginPath();
      g.rect(0, 0, i.w, ROW);
      g.clip();
      i.draw(g, i.w, ROW);
      g.restore();
    }
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    this.material.map = t;
    if (this.glow) {
      this.material.emissive.set('#ffffff');
      this.material.emissiveMap = t;
      this.material.emissiveIntensity = 0.75;
    }
    for (const { geometry, item } of this.pending) {
      const uv = geometry.getAttribute('uv');
      const top = 1 - item.row / rows;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (item.x + uv.getX(i) * item.w) / W, top - (1 - uv.getY(i)) / rows);
    }
    this.later.forEach(wrap);
    this.later = [];
    this.pending = [];
  }
  dispose(): void {
    this.material.map?.dispose();
    this.material.dispose();
  }
}

export const exitSign: Draw = (g, w, h) => {
  g.fillStyle = '#f7f8f6';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#157a41';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  fitText(g, 'EXIT', w / 2, h * 0.54, w * 0.86, h * 0.86, 800);
};
export const roomPlate =
  (name: string, rule: string): Draw =>
  (g, w, h) => {
    g.fillStyle = '#1b2226';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#e9ecec';
    g.lineWidth = 2;
    roundRect(g, 6, 6, w - 12, h - 12, 6);
    g.stroke();
    g.fillStyle = '#f5f6f5';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    fitText(g, name.toUpperCase(), w / 2, rule ? h * 0.4 : h / 2, w * 0.88, h * 0.34, 700);
    if (rule) {
      g.fillStyle = '#c9cfd1';
      fitText(g, rule, w / 2, h * 0.72, w * 0.88, h * 0.18, 500, SANS);
    }
  };
/** Tag of a service, black on white, large enough to read across a yard. */
export const serviceSign =
  (tag: string): Draw =>
  (g, w, h) => {
    g.fillStyle = '#f4f5f2';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#15181b';
    g.lineWidth = 3;
    g.strokeRect(6, 6, w - 12, h - 12);
    g.fillStyle = '#15181b';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    fitText(g, tag, w / 2, h * 0.54, w * 0.9, h * 0.86, 800);
  };
export const extinguisherSign: Draw = (g, w, h) => {
  g.fillStyle = '#b3231c';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  fitText(g, 'FIRE EXTINGUISHER', w / 2, h / 2, w * 0.86, h * 0.42, 800);
};
