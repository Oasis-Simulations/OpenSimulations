/** The artwork of plates and signs, for the components in `detail.tsx` and the shared materials in `labels.ts`. */
import { fitText, roundRect, SANS } from './print';

export type SignWord = 'DANGER' | 'WARNING' | 'NOTICE' | 'CAUTION';
type Draw = (g: CanvasRenderingContext2D, W: number, H: number) => void;

/** An engraved plate that is `h` metres high. The first line takes the share `first` of the height, the rest are smaller. */
export function drawPlate(lines: readonly string[], h: number, bg: string, fg: string, first: number, align: 'center' | 'left'): Draw {
  return (g, W, H) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    // Engraved border line, 1.5 mm in.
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
      fitText(g, lines[0]!, x, H / 2, W - 2 * pad, H * 0.56);
      return;
    }
    const h1 = H * first,
      h2 = (H - h1 - H * 0.08) / rest;
    fitText(g, lines[0]!, x, H * 0.06 + h1 / 2, W - 2 * pad, h1 * 0.78);
    lines.slice(1).forEach((l, i) => fitText(g, l, x, H * 0.06 + h1 + h2 * (i + 0.5), W - 2 * pad, h2 * 0.74, 600));
  };
}

/** ANSI Z535 sign: a header band with the word, and the lines below it. */
export function drawSign(word: SignWord, lines: readonly string[]): Draw {
  const head = word === 'DANGER' ? '#c8102e' : word === 'WARNING' ? '#f26b1d' : word === 'CAUTION' ? '#f5c400' : '#0a5aa8';
  const ink = word === 'CAUTION' ? '#111' : '#fff';
  return (g, W, H) => {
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
    // Safety alert symbol before the word.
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
  };
}
