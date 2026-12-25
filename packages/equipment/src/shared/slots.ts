import type * as THREE from 'three';
import type { Batch } from '@openline3d/scene-kit';
import { cavity } from './steelwork';

/** Rows of pressed louver slots, in a frame facing +z. */
export function slots(b: Batch, mat: THREE.Material, w: number, y0: number, rows: number) {
  for (let i = 0; i < rows; i++) {
    b.box(cavity(), w, 0.008, 0.002, [0, y0 + i * 0.028, 0.0012]);
    b.box(mat, w, 0.013, 0.005, [0, y0 + i * 0.028 + 0.008, 0.004], [0.5, 0, 0]);
  }
}
