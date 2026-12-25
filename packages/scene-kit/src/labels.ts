// Cached label materials (engraved plates, ANSI Z535 signs, flags, legends) so identical labels
// in a room share one texture, and labels can go into a static Batch. Lit, never glowing.

import * as THREE from 'three';
import { drawPlate, drawSign, type SignWord } from './faces';
import { drawText, fitText, printMaterial, SANS } from './print';
import type { Batch, V3 } from './batch';
import { once } from './materials';

export type { SignWord };

/** Engraved laminated plate (lamacoid). First line large, the rest smaller. */
export function plateMaterial(lines: readonly string[], w: number, h: number, bg = '#f1f1ec', fg = '#121417', first = 0.5, align: 'center' | 'left' = 'center') {
  return printMaterial(`plate|${JSON.stringify([lines, bg, fg, first, align])}`, w, h, drawPlate(lines, h, bg, fg, first, align), { roughness: 0.42 });
}

/** ANSI Z535 sign: header band (DANGER red, WARNING orange, CAUTION yellow, NOTICE blue) and body lines. */
export function signMaterial(word: SignWord, lines: readonly string[], w: number, h: number) {
  return printMaterial(`sign|${word}|${JSON.stringify(lines)}`, w, h, drawSign(word, lines));
}

/** A state flag window face (CLOSED red / OPEN green / CHARGED yellow ...). */
export function flagMaterial(text: string, bg: string, fg = '#ffffff', w = 0.06, h = 0.022) {
  return printMaterial(`flag|${text}|${bg}|${fg}`, w, h, (g, W, H) => {
    g.fillStyle = '#101112';
    g.fillRect(0, 0, W, H);
    g.fillStyle = bg;
    g.fillRect(W * 0.04, H * 0.1, W * 0.92, H * 0.8);
    g.fillStyle = fg;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    fitText(g, text, W / 2, H / 2, W * 0.84, H * 0.62, 800, SANS);
  });
}

/** Printed text on a flat ground (button legends, small panel markings). */
export function textMaterial(text: string, w: number, h: number, bg = '#16181a', fg = '#e9e5d8', weight = 800, align: 'center' | 'left' = 'center') {
  return printMaterial(`text|${text}|${bg}|${fg}|${weight}|${align}`, w, h, drawText(text, bg, fg, weight, align));
}

const backing = (color: string) => once(`label-back-${color}`, () => new THREE.MeshStandardMaterial({ color, roughness: 0.55 }));

/** Adds a label (thin backing plus printed face) facing +Z of the batch frame at `pos` (back face). */
export function addLabel(b: Batch, mat: THREE.Material, w: number, h: number, pos: V3, opts: { d?: number; back?: string; rot?: V3 } = {}) {
  const d = opts.d ?? 0.0015;
  b.push(pos, opts.rot);
  if (d > 0) b.box(backing(opts.back ?? '#f4f3ee'), w, h, d, [0, 0, d / 2]);
  b.plane(mat, w, h, [0, 0, d + 0.0003]);
  b.pop();
  return b;
}
