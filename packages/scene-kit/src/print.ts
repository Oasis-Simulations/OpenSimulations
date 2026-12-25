/** Printed and engraved faces, drawn at print resolution. They are lit, so a label never glows. */
import * as T from 'three';
import { Shelf } from './shelf';

/**
 * A printed or engraved face: about 4000 px per metre, capped at 2048 px,
 * with mipmaps and full anisotropic filtering so text stays sharp at an angle.
 */
export function printTexture(wM: number, hM: number, draw: (g: CanvasRenderingContext2D, W: number, H: number) => void, pxPerM = 4000): T.CanvasTexture {
  const scale = Math.min(pxPerM, 2048 / Math.max(wM, hM));
  const W = Math.max(64, Math.round(wM * scale)),
    H = Math.max(32, Math.round(hM * scale));
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  draw(c.getContext('2d')!, W, H);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 16;
  t.generateMipmaps = true;
  t.minFilter = T.LinearMipmapLinearFilter;
  return t;
}

/** Fonts available on every machine (canvas draws before web fonts load). */
export const SANS = 'Arial, Helvetica, sans-serif';
export const CONDENSED = '"Arial Narrow", Arial, Helvetica, sans-serif';
export const MONO = '"Courier New", Courier, monospace';

/** Text that fits a box: shrinks the size until the line fits `maxW`. */
export function fitText(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, px: number, weight = 700, font = SANS) {
  let size = px;
  g.font = `${weight} ${size}px ${font}`;
  const w = g.measureText(text).width;
  if (w > maxW) {
    size = Math.floor((px * maxW) / w);
    g.font = `${weight} ${size}px ${font}`;
  }
  g.fillText(text, x, y);
  return size;
}

/** A rounded rectangle path. */
export function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** A lit material for a printed face. It lies a little in front of what it is printed on. */
export function faceMaterial(map: T.Texture, opts: { roughness?: number; metalness?: number } = {}): T.MeshStandardMaterial {
  return new T.MeshStandardMaterial({
    map,
    roughness: opts.roughness ?? 0.55,
    metalness: opts.metalness ?? 0,
    envMapIntensity: 0.55,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
}

export const prints = new Shelf<T.MeshStandardMaterial>(
  64,
  (m) => [m],
  (m) => {
    m.map?.dispose();
    m.dispose();
  },
);
/**
 * A shared lit material for a printed face that never changes (labels,
 * button legends, nameplates). Cached by `key`: identical labels in a
 * room share one texture and one material. Never dispose the result.
 */
export function printMaterial(
  key: string,
  wM: number,
  hM: number,
  draw: (g: CanvasRenderingContext2D, W: number, H: number) => void,
  opts: { roughness?: number; metalness?: number } = {},
): T.MeshStandardMaterial {
  return prints.get(`${key}|${wM}|${hM}`, () => faceMaterial(printTexture(wM, hM, draw), opts));
}

/** One line of text on a flat ground. */
export function drawText(text: string, bg: string, fg: string, weight: number, align: 'center' | 'left' = 'center') {
  return (g: CanvasRenderingContext2D, W: number, H: number) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    g.fillStyle = fg;
    g.textAlign = align;
    g.textBaseline = 'middle';
    fitText(g, text, align === 'center' ? W / 2 : W * 0.04, H / 2, W * 0.92, H * 0.72, weight);
  };
}

/** A one-line legend (white or dark text on a flat ground), cached. */
export function legendMaterial(text: string, wM: number, hM: number, bg = '#16181a', fg = '#e9e5d8', weight = 800): T.MeshStandardMaterial {
  return printMaterial(`legend|${text}|${bg}|${fg}|${weight}`, wM, hM, drawText(text, bg, fg, weight));
}
