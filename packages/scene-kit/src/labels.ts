// Cached label materials (engraved plates, ANSI Z535 signs, flags, legends) so identical labels
// in a room share one texture, and labels can go into a static Batch. Lit, never glowing.

import * as THREE from 'three';
import { fitText, printMaterial, roundRect, SANS } from './print';
import type { Batch, V3 } from './batch';
import { once } from './materials';

export type SignWord = 'DANGER' | 'WARNING' | 'NOTICE' | 'CAUTION';

/** Engraved laminated plate (lamacoid). First line large, the rest smaller. */
export function plateMaterial(lines: readonly string[], w: number, h: number, bg = '#f1f1ec', fg = '#121417', first = 0.5, align: 'center' | 'left' = 'center') {
  return printMaterial(
    `plate|${lines.join('|')}|${bg}|${fg}|${first}|${align}`,
    w,
    h,
    (g, W, H) => {
      g.fillStyle = bg;
      g.fillRect(0, 0, W, H);
      const m = Math.max(2, Math.round((0.0015 / h) * H));
      g.strokeStyle = fg;
      g.globalAlpha = 0.85;
      g.lineWidth = Math.max(1.5, H * 0.018);
      roundRect(g, m, m, W - 2 * m, H - 2 * m, H * 0.06);
      g.stroke();
      g.globalAlpha = 1;
      g.fillStyle = fg;
      g.textBaseline = 'middle';
      g.textAlign = align;
      const pad = W * 0.05,
        x = align === 'center' ? W / 2 : pad;
      const rest = lines.length - 1;
      if (!rest) {
        fitText(g, lines[0], x, H / 2, W - 2 * pad, H * 0.56);
        return;
      }
      const h1 = H * first,
        h2 = (H - h1 - H * 0.08) / rest;
      fitText(g, lines[0], x, H * 0.06 + h1 / 2, W - 2 * pad, h1 * 0.78);
      lines.slice(1).forEach((l, i) => fitText(g, l, x, H * 0.06 + h1 + h2 * (i + 0.5), W - 2 * pad, h2 * 0.74, 600));
    },
    { roughness: 0.42 },
  );
}

/** ANSI Z535 sign: header band (DANGER red, WARNING orange, CAUTION yellow, NOTICE blue) and body lines. */
export function signMaterial(word: SignWord, lines: readonly string[], w: number, h: number) {
  const head = word === 'DANGER' ? '#c8102e' : word === 'WARNING' ? '#f26b1d' : word === 'CAUTION' ? '#f5c400' : '#0a5aa8';
  const ink = word === 'CAUTION' ? '#111' : '#fff';
  return printMaterial(`sign|${word}|${lines.join('|')}`, w, h, (g, W, H) => {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, W, H);
    const band = H * 0.3;
    g.fillStyle = '#111';
    g.fillRect(0, 0, W, band);
    g.fillStyle = head;
    roundRect(g, W * 0.03, band * 0.14, W * 0.94, band * 0.72, band * 0.12);
    g.fill();
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const sx = W * 0.5 - band * (word.length * 0.19) - band * 0.4,
      sy = band * 0.5,
      s = band * 0.26;
    if (word !== 'NOTICE') {
      g.beginPath();
      g.moveTo(sx, sy - s);
      g.lineTo(sx + s * 1.1, sy + s * 0.85);
      g.lineTo(sx - s * 1.1, sy + s * 0.85);
      g.closePath();
      g.fill();
      g.fillStyle = head;
      g.font = `900 ${s * 1.2}px ${SANS}`;
      g.fillText('!', sx, sy + s * 0.2);
      g.fillStyle = ink;
    }
    fitText(g, word, W / 2 + (word === 'NOTICE' ? 0 : band * 0.25), band * 0.52, W * 0.7, band * 0.5, 900);
    g.fillStyle = '#111';
    const lh = (H - band) / (lines.length + 0.6);
    lines.forEach((l, i) => fitText(g, l, W / 2, band + lh * (i + 0.8), W * 0.9, lh * 0.62, i === 0 ? 800 : 600));
    g.strokeStyle = '#111';
    g.lineWidth = H * 0.012;
    g.strokeRect(0, 0, W, H);
  });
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
  return printMaterial(`text|${text}|${bg}|${fg}|${weight}|${align}`, w, h, (g, W, H) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    g.fillStyle = fg;
    g.textAlign = align;
    g.textBaseline = 'middle';
    fitText(g, text, align === 'center' ? W / 2 : W * 0.04, H / 2, W * 0.92, H * 0.72, weight, SANS);
  });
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
