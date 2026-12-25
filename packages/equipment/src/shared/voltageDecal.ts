/** The orange decal on the electrical cover of a machine: WARNING, and the voltage where the document has one. */
import { fitText } from '@openline3d/scene-kit';

/** Shares of the height: the black band, then the middle and the size of the word on it and of the text below it. */
interface Rows {
  band: number;
  word: readonly [y: number, size: number];
  text: readonly [y: number, size: number];
}
const ROWS: Rows = { band: 0.4, word: [0.21, 0.3], text: [0.7, 0.36] };

export function drawVoltage(g: CanvasRenderingContext2D, W: number, H: number, volts: number | null, { band, word, text }: Rows = ROWS) {
  g.fillStyle = '#e8721c';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#111';
  g.fillRect(0, 0, W, H * band);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#e8721c';
  fitText(g, 'WARNING', W / 2, H * word[0], W * 0.8, H * word[1], 800);
  g.fillStyle = '#111';
  fitText(g, volts ? `${Math.round(volts)} V inside` : 'Electric shock hazard', W / 2, H * text[0], W * 0.9, H * text[1], 800);
}
