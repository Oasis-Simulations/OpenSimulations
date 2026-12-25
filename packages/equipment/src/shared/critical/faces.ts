/** Printed faces for the UPS, transfer and distribution cabinets. A unit lays them out on one label sheet. */
import { fitText, roundRect, SANS } from '@openline3d/scene-kit';
import type { Draw, Label } from '../sheet';

type G = CanvasRenderingContext2D;
const fill = (g: G, W: number, H: number, c: string) => {
  g.fillStyle = c;
  g.fillRect(0, 0, W, H);
};
const say = (g: G, t: string, x: number, y: number, w: number, px: number, c: string, weight = 700, align: CanvasTextAlign = 'center') => {
  g.fillStyle = c;
  g.textAlign = align;
  g.textBaseline = 'middle';
  fitText(g, t, x, y, w, px, weight, SANS);
};

/** Engraved nameplate: the tag large, the lines below smaller. */
export const nameplate = (w: number, h: number, lines: readonly string[], bg = '#f0f0ea', fg = '#14171a'): Label => ({
  w,
  h,
  draw: (g, W, H) => {
    fill(g, W, H, bg);
    g.strokeStyle = fg;
    g.globalAlpha = 0.6;
    g.lineWidth = Math.max(1, H * 0.014);
    roundRect(g, H * 0.045, H * 0.045, W - H * 0.09, H * 0.91, H * 0.05);
    g.stroke();
    g.globalAlpha = 1;
    const rows = lines.filter(Boolean);
    const u = H * 0.84;
    const h1 = rows.length === 1 ? u : u * (rows.length > 2 ? 0.42 : 0.56);
    say(g, rows[0] ?? '', W / 2, H * 0.08 + h1 / 2, W * 0.9, h1 * (rows.length === 1 ? 0.62 : 0.82), fg);
    const h2 = rows.length > 1 ? (u - h1) / (rows.length - 1) : 0;
    rows.slice(1).forEach((l, i) => say(g, l, W / 2, H * 0.08 + h1 + h2 * (i + 0.5), W * 0.9, h2 * 0.72, fg, 600));
  },
});

/** Rating plate: a title and rows of name and value. */
export const ratingPlate = (w: number, h: number, title: string, rows: readonly (readonly [string, string])[]): Label => ({
  w,
  h,
  draw: (g, W, H) => {
    fill(g, W, H, '#c9cdcf');
    const n = rows.length + 1.35;
    const lh = (H * 0.92) / n;
    g.fillStyle = '#1b1f22';
    g.fillRect(0, 0, W, lh * 1.25);
    say(g, title, W / 2, lh * 0.66, W * 0.92, lh * 0.72, '#eceeee', 800);
    rows.forEach(([k, v], i) => {
      const y = lh * (1.4 + i + 0.5);
      say(g, k, W * 0.05, y, W * 0.34, lh * 0.56, '#3a4145', 600, 'left');
      say(g, v, W * 0.42, y, W * 0.54, lh * 0.66, '#14171a', 700, 'left');
      g.fillStyle = 'rgba(20,23,26,0.25)';
      g.fillRect(W * 0.04, y + lh * 0.46, W * 0.92, Math.max(1, H * 0.004));
    });
  },
});

const HEAD = { DANGER: ['#c8102e', '#ffffff'], WARNING: ['#f26b1d', '#111111'], CAUTION: ['#f5c400', '#111111'] } as const;
/** ANSI Z535 sign: signal word with the alert symbol, then plain lines. */
export const sign = (w: number, h: number, word: keyof typeof HEAD, lines: readonly string[]): Label => ({
  w,
  h,
  draw: (g, W, H) => {
    const [bg, ink] = HEAD[word];
    fill(g, W, H, '#ffffff');
    const band = H * 0.28;
    g.fillStyle = bg;
    g.fillRect(0, 0, W, band);
    g.font = `900 ${band * 0.66}px ${SANS}`;
    const tw = g.measureText(word).width;
    const s = band * 0.36;
    const x = (W - tw - s * 2.6) / 2 + s;
    g.fillStyle = ink;
    g.beginPath();
    g.moveTo(x, band * 0.16);
    g.lineTo(x + s, band * 0.82);
    g.lineTo(x - s, band * 0.82);
    g.closePath();
    g.fill();
    say(g, '!', x, band * 0.6, s, band * 0.46, bg, 900);
    say(g, word, x + s * 1.6, band * 0.54, W, band * 0.66, ink, 900, 'left');
    const lh = (H - band) / (lines.length + 0.4);
    lines.forEach((l, i) => say(g, l, W / 2, band + lh * (i + 0.7), W * 0.92, lh * 0.7, '#111111', i === 0 ? 800 : 600));
    g.strokeStyle = '#111111';
    g.lineWidth = Math.max(1, H * 0.012);
    g.strokeRect(0, 0, W, H);
  },
});

/** Printed words. `bg` null: ink on the paint of the part, without a ground of its own. */
export const words = (w: number, h: number, t: string, bg: string | null, fg: string, weight = 800): Label => ({
  w,
  h,
  ink: bg === null,
  draw: (g, W, H) => {
    if (bg) fill(g, W, H, bg);
    say(g, t, W / 2, H * 0.53, W * 0.94, H * 0.76, fg, weight);
  },
});
export const face = (w: number, h: number, draw: Draw): Label => ({ w, h, draw });
export { fill, say };
