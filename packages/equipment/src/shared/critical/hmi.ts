/**
 * Drawing kit for the displays on these cabinets. One look for all of them: a dark ground, white
 * figures, one blue for a path that carries power, amber behind a state that needs attention.
 * Positions are in units of 1/100 of the screen width.
 */
import { SANS } from '@openline3d/scene-kit';

export const UI = { ground: '#11171b', panel: '#1c252b', rule: '#46535b', ink: '#f2f5f6', dim: '#a3b0b7', live: '#62b4ff', warn: '#f4b73a', dark: '#10151a' } as const;

export class Hmi {
  readonly u: number;
  /** screen height in units */
  readonly h: number;
  constructor(
    readonly g: CanvasRenderingContext2D,
    W: number,
    H: number,
  ) {
    this.u = W / 100;
    this.h = H / this.u;
    g.fillStyle = UI.ground;
    g.fillRect(0, 0, W, H);
    g.lineCap = 'round';
    g.lineJoin = 'round';
  }
  rect(x: number, y: number, w: number, h: number, c: string) {
    this.g.fillStyle = c;
    this.g.fillRect(x * this.u, y * this.u, w * this.u, h * this.u);
  }
  text(t: string, x: number, y: number, size: number, o: { c?: string; bold?: number; align?: CanvasTextAlign; max?: number } = {}) {
    const { g, u } = this;
    const set = (s: number) => (g.font = `${o.bold ?? 600} ${s * u}px ${SANS}`);
    set(size);
    const w = g.measureText(t).width / u;
    if (o.max && w > o.max) set((size * o.max) / w);
    g.fillStyle = o.c ?? UI.ink;
    g.textAlign = o.align ?? 'left';
    g.textBaseline = 'middle';
    g.fillText(t, x * u, y * u);
  }
  /** Top line: the tag on the left, the state on the right. Amber when the state is not the normal one. */
  head(tag: string, state: string, normal: boolean) {
    this.rect(0, 0, 100, 9.5, normal ? UI.panel : UI.warn);
    const c = normal ? UI.ink : UI.dark;
    this.text(tag, 3, 5, 5.2, { c, bold: 800, max: 42 });
    this.text(state, 97, 5, 5, { c, bold: 700, align: 'right', max: 50 });
  }
  /** A run of the mimic. A live run is thick and blue, a dead one thin and grey. */
  wire(pts: readonly (readonly [number, number])[], live: boolean) {
    const { g, u } = this;
    g.strokeStyle = live ? UI.live : UI.rule;
    g.lineWidth = (live ? 1.3 : 0.55) * u;
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x * u, y * u) : g.moveTo(x * u, y * u)));
    g.stroke();
  }
  /** A block of the mimic, centred on x, y. */
  block(x: number, y: number, w: number, h: number, live: boolean, symbol?: (g: CanvasRenderingContext2D, s: number) => void) {
    const { g, u } = this;
    g.fillStyle = UI.panel;
    g.strokeStyle = live ? UI.live : UI.rule;
    g.lineWidth = (live ? 0.8 : 0.5) * u;
    g.beginPath();
    g.rect((x - w / 2) * u, (y - h / 2) * u, w * u, h * u);
    g.fill();
    g.stroke();
    if (symbol) {
      g.save();
      g.translate(x * u, y * u);
      g.strokeStyle = g.fillStyle = live ? UI.ink : UI.dim;
      g.lineWidth = 0.55 * u;
      symbol(g, u);
      g.restore();
    }
  }
  /** Name above, value below. No value: a dash. */
  cell(name: string, value: string | null, x: number, y: number, w: number, size = 6.4) {
    this.text(name, x, y, 3.3, { c: UI.dim, max: w });
    this.text(value ?? '-', x, y + size * 0.95, size, { bold: 700, max: w });
  }
  rule(y: number) {
    this.rect(3, y, 94, 0.28, UI.rule);
  }
  /** Horizontal bar, 0..1. */
  bar(x: number, y: number, w: number, h: number, f: number, c: string = UI.live) {
    this.rect(x, y, w, h, UI.panel);
    this.rect(x, y, w * Math.min(1, Math.max(0, f)), h, c);
    this.g.strokeStyle = UI.rule;
    this.g.lineWidth = 0.3 * this.u;
    this.g.strokeRect(x * this.u, y * this.u, w * this.u, h * this.u);
  }
}

type Sym = (g: CanvasRenderingContext2D, u: number) => void;
const sine = (g: CanvasRenderingContext2D, u: number, x: number, y: number, a: number) => {
  g.beginPath();
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const px = (x + (t - 0.5) * a * 2.4) * u;
    const py = (y - Math.sin(t * Math.PI * 2) * a * 0.7) * u;
    if (i) g.lineTo(px, py);
    else g.moveTo(px, py);
  }
  g.stroke();
};
const flat = (g: CanvasRenderingContext2D, u: number, x: number, y: number) => {
  g.beginPath();
  g.moveTo((x - 1.7) * u, (y - 0.6) * u);
  g.lineTo((x + 1.7) * u, (y - 0.6) * u);
  g.stroke();
  g.beginPath();
  g.setLineDash([0.75 * u, 0.55 * u]);
  g.lineCap = 'butt';
  g.moveTo((x - 1.7) * u, (y + 0.7) * u);
  g.lineTo((x + 1.7) * u, (y + 0.7) * u);
  g.stroke();
  g.setLineDash([]);
};
const slash: Sym = (g, u) => {
  g.beginPath();
  g.moveTo(-4.6 * u, 3.6 * u);
  g.lineTo(4.6 * u, -3.6 * u);
  g.stroke();
};
/** IEC converter blocks: alternating current at one corner, direct current at the other. */
export const rectifier: Sym = (g, u) => {
  slash(g, u);
  sine(g, u, -2.4, -1.7, 1.2);
  flat(g, u, 2.4, 1.7);
};
export const inverter: Sym = (g, u) => {
  slash(g, u);
  flat(g, u, -2.4, -1.7);
  sine(g, u, 2.4, 1.7, 1.2);
};
/** Two thyristors back to back: a static switch. */
export const thyristors: Sym = (g, u) => {
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(-1.6 * s * u, (s * 1.7 - 1.3) * u);
    g.lineTo(-1.6 * s * u, (s * 1.7 + 1.3) * u);
    g.lineTo(1.5 * s * u, s * 1.7 * u);
    g.closePath();
    g.stroke();
    g.beginPath();
    g.moveTo(1.5 * s * u, (s * 1.7 - 1.3) * u);
    g.lineTo(1.5 * s * u, (s * 1.7 + 1.3) * u);
    g.stroke();
  }
};
export const cells: Sym = (g, u) => {
  for (const x of [-2.6, 0, 2.6]) {
    g.beginPath();
    g.moveTo((x - 0.6) * u, -2.2 * u);
    g.lineTo((x - 0.6) * u, 2.2 * u);
    g.moveTo((x + 0.6) * u, -1.1 * u);
    g.lineTo((x + 0.6) * u, 1.1 * u);
    g.stroke();
  }
};
export const windings: Sym = (g, u) => {
  for (const s of [-1, 1]) {
    g.beginPath();
    g.arc(0, s * 1.35 * u, 2.1 * u, 0, Math.PI * 2);
    g.stroke();
  }
};

/** The whole glass when a feed does not know what stands behind it. */
export function drawNotKnown(g: CanvasRenderingContext2D, W: number, H: number, tag: string) {
  const s = new Hmi(g, W, H);
  s.text(tag, 50, s.h * 0.36, 7, { bold: 800, align: 'center', max: 90 });
  s.text('State not known', 50, s.h * 0.6, 6, { c: UI.dim, align: 'center', max: 90 });
}

export const figure = (v: number, digits = 0) => v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
