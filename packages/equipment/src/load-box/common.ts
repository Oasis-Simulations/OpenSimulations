/** Finishes and small parts that every form of load box shares. */
import * as THREE from 'three';
import { plateMaterial, type Batch, type V3 } from '@openline3d/scene-kit';
import type { LabelSheet } from '../shared/labelSheet';
import { cavity, conduit } from '../shared/steelwork';
import { paint } from '../ups/hardware';
import { stub, type LoadSize } from './sizes';
import { portX, portZ, type LoadBoxProps } from './spec';

export interface LoadText extends LoadBoxProps {
  tag: string;
}
export const plate = (t: LoadText) => [t.tag, t.what, t.rating, t.from && `FED FROM ${t.from}`].filter(Boolean);
export const BLACK = '#17191b';

export const grey = () => paint('#b4b8b6', 0.5, 0.15, 0.6);
export const greyDark = () => paint('#8f9492', 0.52, 0.15, 0.55);

export function nameplate(b: Batch, ls: LabelSheet, t: LoadText, w: number, at: V3) {
  const h = w * 0.44;
  ls.add(b, plateMaterial(plate(t), w, h, BLACK, '#f1f1ec', 0.38), w, h, at, { d: 0.002, back: BLACK });
}

export function tube(b: Batch, mat: THREE.Material, pts: readonly V3[], r: number, seg = 40, round = 14) {
  const g = new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(
      pts.map((p) => new THREE.Vector3(...p)),
      false,
      'centripetal',
    ),
    seg,
    r,
    round,
  );
  b.add(g, mat, undefined, undefined, undefined, true);
  g.dispose();
}

export function stubs(b: Batch, s: LoadSize, r: number) {
  const top = s.y0 + s.H;
  for (const e of [-1, 1]) {
    b.cyl(conduit(), r * 1.28, r * 1.42, stub * 0.55, 20, [e * portX(s), top + stub * 0.275, portZ(s)]);
    b.cyl(conduit(), r * 1.12, r * 1.12, stub, 20, [e * portX(s), top + stub / 2, portZ(s)]);
  }
}

/** Rows of pressed louver slots, in a frame facing +z. */
export function slots(b: Batch, mat: THREE.Material, w: number, y0: number, rows: number) {
  for (let i = 0; i < rows; i++) {
    b.box(cavity(), w, 0.008, 0.002, [0, y0 + i * 0.028, 0.0012]);
    b.box(mat, w, 0.013, 0.005, [0, y0 + i * 0.028 + 0.008, 0.004], [0.5, 0, 0]);
  }
}
