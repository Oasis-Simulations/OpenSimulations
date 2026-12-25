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
