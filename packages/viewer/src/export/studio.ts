/** Access to the running scene for pictures and files. */
import type { RootState } from '@react-three/fiber';
import * as THREE from 'three';
import type { Model } from '@openline3d/core';
import { paintedOf, type Tag } from '../overlay/Labels';
import { paintNotice, paintTags } from '../overlay/tagText';
import type { Place, View } from '../view';

export interface Studio {
  get: () => RootState;
  view: View;
  place: Place;
  tags: { current: Tag[] };
  tagText: (id: string) => string;
  model: () => Model;
}

export const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/** Draw one frame now, so that the canvas can be read in the same task. */
export function drawNow(s: Studio): void {
  s.get().advance(performance.now(), true);
}
/** What is in these has the names that the plant and the building file give it. */
const NAMED_BY_OTHERS = new Set(['units', 'building']);
/** Show or hide everything that is not part of the building: status, brackets, floor marks, flow. */
export function setMarks(scene: THREE.Object3D, visible: boolean): () => void {
  const changed: THREE.Object3D[] = [];
  const own = scene.children.filter((o) => !NAMED_BY_OTHERS.has(o.name));
  for (const root of own)
    root.traverse((o) => {
      if ((o.name === 'marks' || o.name === 'floor-marks') && o.visible !== visible) {
        o.visible = visible;
        changed.push(o);
      }
    });
  return () => changed.forEach((o) => (o.visible = !visible));
}

export function toBlob(c: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('The browser could not write the picture.'))), type, quality));
}

export async function screenshot(s: Studio): Promise<Blob> {
  const { gl, size } = s.get();
  drawNow(s);
  const src = gl.domElement;
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  const g = c.getContext('2d')!;
  g.drawImage(src, 0, 0);
  const k = src.width / Math.max(1, size.width);
  paintTags(g, paintedOf(s.tags.current, s.tagText), k);
  paintNotice(g, src.width, src.height, k);
  return toBlob(c, 'image/png');
}
