/** Drawings that every lineup uses, on one shared sheet: legends, flags, signs, breaker faces. */
import { fitText, MONO, roundRect, SANS, type Batch, type V3 } from '@openline3d/scene-kit';
import { NOT_KNOWN, UNKNOWN_FLAG } from '../known';
import type { Reading } from './readings';
import { Sheet, type Draw } from './sheet';
import { BEZEL } from './touch';

type G = CanvasRenderingContext2D;
const INK = '#dfe3e5';
const DIM = '#b7bec2';

const fill = (g: G, W: number, H: number, c: string) => {
  g.fillStyle = c;
  g.fillRect(0, 0, W, H);
};
const text = (g: G, t: string, x: number, y: number, w: number, px: number, c: string, weight = 700, align: CanvasTextAlign = 'center') => {
  g.fillStyle = c;
  g.textAlign = align;
  g.textBaseline = 'middle';
  fitText(g, t, x, y, w, px, weight, SANS);
};

/** Engraved plate: first line large, the others smaller. */
export const plate =
  (lines: readonly string[], o: { bg?: string; fg?: string; first?: number } = {}): Draw =>
  (g, W, H) => {
    const { bg = '#f0f0ea', fg = '#14171a' } = o;
    const rows = lines.filter(Boolean);
    const first = rows.length === 1 ? 1 : (o.first ?? 0.5);
    fill(g, W, H, bg);
    g.strokeStyle = fg;
    g.globalAlpha = 0.6;
    g.lineWidth = Math.max(1, H * 0.018);
    roundRect(g, H * 0.05, H * 0.05, W - H * 0.1, H * 0.9, H * 0.06);
    g.stroke();
    g.globalAlpha = 1;
    const usable = H * 0.86;
    const h1 = usable * first;
    if (rows[0]) text(g, rows[0], W / 2, H * 0.07 + h1 / 2, W - H * 0.24, h1 * (rows.length === 1 ? 0.62 : 0.82), fg);
    const h2 = rows.length > 1 ? (usable - h1) / (rows.length - 1) : 0;
    rows.slice(1).forEach((l, i) => text(g, l, W / 2, H * 0.07 + h1 + h2 * (i + 0.5), W - H * 0.24, h2 * 0.78, fg, 600));
  };

/** Plain printed words on a flat ground. */
export const words =
  (t: string, bg: string, fg: string, weight = 800): Draw =>
  (g, W, H) => {
    fill(g, W, H, bg);
    text(g, t, W / 2, H * 0.53, W * 0.92, H * 0.74, fg, weight);
  };

const flag =
  (t: string, bg: string, fg = '#ffffff'): Draw =>
  (g, W, H) => {
    fill(g, W, H, '#0e0f10');
    g.fillStyle = bg;
    g.fillRect(W * 0.02, H * 0.06, W * 0.96, H * 0.88);
    text(g, t, W / 2, H * 0.53, W * 0.88, H * 0.66, fg, 800);
  };

const sign =
  (word: string, lines: readonly string[], head: string, ink: string): Draw =>
  (g, W, H) => {
    fill(g, W, H, '#ffffff');
    const band = H * 0.3;
    g.fillStyle = head;
    g.fillRect(0, 0, W, band);
    const s = band * 0.34;
    const word_ = W * 0.6;
    const x = W * 0.2;
    g.fillStyle = ink;
    g.beginPath();
    g.moveTo(x, band * 0.18);
    g.lineTo(x + s * 1.05, band * 0.82);
    g.lineTo(x - s * 1.05, band * 0.82);
    g.closePath();
    g.fill();
    text(g, '!', x, band * 0.6, s, band * 0.46, head, 900);
    text(g, word, W * 0.58, band * 0.54, word_, band * 0.66, ink, 900);
    const lh = (H - band) / (lines.length + 0.5);
    // one size for all lines, set by the longest
    const weight = (i: number) => (i === 0 ? 800 : 600);
    const px = lines.reduce((min, l, i) => {
      g.font = `${weight(i)} ${lh * 0.72}px ${SANS}`;
      return Math.min(min, (lh * 0.72 * W * 0.92) / g.measureText(l).width);
    }, lh * 0.72);
    lines.forEach((l, i) => text(g, l, W / 2, band + lh * (i + 0.75), W, px, '#111111', weight(i)));
    g.strokeStyle = '#111111';
    g.lineWidth = Math.max(1, H * 0.014);
    g.strokeRect(0, 0, W, H);
  };

/** Panel face of a power circuit breaker: legends round the parts that are modelled in relief. */
const acbFace =
  (drawout: boolean): Draw =>
  (g, W, H) => {
    const X = (m: number) => W / 2 + (m / ACB.w) * W;
    const Y = (m: number) => H / 2 - (m / ACB.h) * H;
    const px = (m: number) => (m / ACB.h) * H;
    const grad = g.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#4b5156');
    grad.addColorStop(1, '#3d4347');
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,0.10)';
    g.lineWidth = px(0.0012);
    roundRect(g, px(0.005), px(0.005), W - px(0.01), H - px(0.01), px(0.008));
    g.stroke();
    const t = (s: string, x: number, y: number, w: number, h: number, c = DIM, weight = 700) => text(g, s, X(x), Y(y), px(w), px(h), c, weight);
    t('CONTACTS', ACB.contacts[0], ACB.contacts[1] + 0.0185, 0.062, 0.0066);
    t('CLOSING SPRING', ACB.spring[0], ACB.spring[1] + 0.0185, 0.066, 0.0066);
    t('PUSH TO OPEN', ACB.open[0], ACB.open[1] - 0.027, 0.066, 0.0066, INK);
    t('PUSH TO CLOSE', ACB.close[0], ACB.close[1] - 0.027, 0.066, 0.0066, INK);
    t('SPRING CHARGING HANDLE', ACB.handle[0], ACB.handle[1] - 0.0235, 0.12, 0.006);
    t('FAULT TRIP', ACB.trip[0], ACB.trip[1] + 0.0165, 0.06, 0.0062);
    if (!drawout) return;
    t('RACKING', ACB.rack[0], ACB.rack[1] + 0.0205, 0.045, 0.0062);
    t('POSITION', ACB.position[0], ACB.position[1] + 0.0185, 0.05, 0.0062);
    // turning directions beside the racking port
    g.strokeStyle = DIM;
    g.lineWidth = px(0.0012);
    g.beginPath();
    g.arc(X(ACB.rack[0]), Y(ACB.rack[1]), px(0.0155), Math.PI * 1.15, Math.PI * 1.85);
    g.stroke();
  };

/** Trip unit module: a frame for the display, keys, and the usual settings of an LSIG unit. */
const tripFace: Draw = (g, W, H) => {
  const u = W / 0.096;
  fill(g, W, H, '#24282b');
  text(g, 'ELECTRONIC TRIP UNIT', W / 2, 0.0085 * u, W * 0.86, 0.0062 * u, INK);
  g.strokeStyle = '#4a5156';
  g.lineWidth = u * 0.0008;
  g.strokeRect(0.01 * u, 0.0165 * u, 0.076 * u, 0.044 * u);
  // keys under the display
  for (let i = 0; i < 4; i++) {
    g.fillStyle = '#50585d';
    roundRect(g, (0.0125 + i * 0.0185) * u, 0.066 * u, 0.0155 * u, 0.009 * u, 0.0015 * u);
    g.fill();
  }
  // a time-current curve and the four functions it stands for
  const gx = 0.012 * u;
  const gy = 0.084 * u;
  g.strokeStyle = '#7c868c';
  g.lineWidth = u * 0.001;
  g.beginPath();
  g.moveTo(gx, gy);
  g.lineTo(gx, gy + 0.05 * u);
  g.lineTo(gx + 0.042 * u, gy + 0.05 * u);
  g.stroke();
  g.strokeStyle = '#d8dde0';
  g.lineWidth = u * 0.0014;
  g.beginPath();
  g.moveTo(gx + 0.007 * u, gy);
  g.lineTo(gx + 0.016 * u, gy + 0.02 * u);
  g.lineTo(gx + 0.016 * u, gy + 0.028 * u);
  g.lineTo(gx + 0.028 * u, gy + 0.028 * u);
  g.lineTo(gx + 0.028 * u, gy + 0.043 * u);
  g.lineTo(gx + 0.041 * u, gy + 0.043 * u);
  g.stroke();
  [
    ['L', 'Long time'],
    ['S', 'Short time'],
    ['I', 'Instant'],
    ['G', 'Ground'],
  ].forEach(([k, n], i) => {
    const y = (0.088 + i * 0.0135) * u;
    g.fillStyle = '#50585d';
    g.beginPath();
    g.arc(0.0635 * u, y, 0.0042 * u, 0, Math.PI * 2);
    g.fill();
    text(g, k!, 0.0635 * u, y + 0.0003 * u, 0.007 * u, 0.0062 * u, '#ffffff', 800);
    text(g, n!, 0.0705 * u, y, 0.022 * u, 0.0048 * u, DIM, 600, 'left');
  });
  // rating plug and test port
  g.fillStyle = '#2b3034';
  roundRect(g, 0.012 * u, 0.145 * u, 0.034 * u, 0.02 * u, 0.002 * u);
  g.fill();
  text(g, 'RATING PLUG', 0.029 * u, 0.155 * u, 0.03 * u, 0.0052 * u, DIM);
  g.fillStyle = '#0b0c0d';
  roundRect(g, 0.054 * u, 0.146 * u, 0.028 * u, 0.0125 * u, 0.0015 * u);
  g.fill();
  text(g, 'TEST', 0.068 * u, 0.1625 * u, 0.02 * u, 0.0046 * u, DIM);
};

/** Where things are on the face of a drawout power breaker, from the middle of the face, in metres. */
export const ACB = {
  /** bezel on the door */
  bw: BEZEL.w,
  bh: BEZEL.h,
  /** breaker face inside the bezel */
  w: 0.302,
  h: 0.342,
  trip: [-0.088, -0.108] as const,
  unit: { x: -0.088, y: 0.036, w: 0.096, h: 0.17 },
  rating: { x: 0.056, y: 0.138, w: 0.15, h: 0.034 },
  contacts: [0.018, 0.078] as const,
  spring: [0.098, 0.078] as const,
  open: [0.018, 0.022] as const,
  close: [0.098, 0.022] as const,
  handle: [0.056, -0.052] as const,
  rack: [0.113, -0.128] as const,
  position: [0.034, -0.128] as const,
  hasp: [-0.028, -0.09] as const,
} as const;

/** Numeric protection relay: display window, target lamps with their names, keys. */
export const RELAY = { w: 0.176, h: 0.236, sx: 0, sy: 0.07, sw: 0.1, sh: 0.05 } as const;
/** Names beside the lamps of a relay. The first two follow the state of the breaker. */
const TARGETS = ['ENABLED', 'TRIP', 'INST OC', 'TIME OC', 'GROUND'] as const;
export const relayLed = (i: number): [number, number] => [-0.068, 0.018 - i * 0.0165];
const relayFace: Draw = (g, W, H) => {
  const u = W / RELAY.w;
  const X = (x: number) => W / 2 + x * u;
  const Y = (y: number) => H / 2 - y * u;
  fill(g, W, H, '#2b3034');
  text(g, 'PROTECTION RELAY', W / 2, 0.0095 * u, W * 0.8, 0.0085 * u, INK);
  TARGETS.forEach((t, i) => {
    const [x, y] = relayLed(i);
    g.fillStyle = '#111315';
    g.beginPath();
    g.arc(X(x), Y(y), 0.0042 * u, 0, Math.PI * 2);
    g.fill();
    text(g, t, X(x + 0.009), Y(y), 0.045 * u, 0.0066 * u, DIM, 600, 'left');
  });
  const key = (x: number, y: number, w: number, t: string) => {
    g.fillStyle = '#4d555b';
    roundRect(g, X(x) - (w * u) / 2, Y(y) - 0.0065 * u, w * u, 0.013 * u, 0.002 * u);
    g.fill();
    text(g, t, X(x), Y(y) + 0.0004 * u, w * u * 0.86, 0.006 * u, '#ffffff', 700);
  };
  ['ESC', 'ENT', 'RESET'].forEach((t, i) => key(0.0 + i * 0.03, 0.02, 0.026, t));
  [
    ['\u25B2', 0.03, 0.002],
    ['\u25C0', 0.004, -0.015],
    ['\u25B6', 0.056, -0.015],
    ['\u25BC', 0.03, -0.032],
  ].forEach(([t, x, y]) => key(x as number, y as number, 0.022, t as string));
  key(0.03, -0.015, 0.022, 'OK');
  // front port and the slot for the settings label
  g.fillStyle = '#0c0d0e';
  roundRect(g, X(-0.072), Y(-0.082), 0.026 * u, 0.012 * u, 0.0015 * u);
  g.fill();
  text(g, 'PORT F', X(-0.059), Y(-0.101), 0.03 * u, 0.006 * u, DIM, 600);
};

const glyph =
  (t: string, bg: string, fg = '#ffffff'): Draw =>
  (g, W, H) => {
    fill(g, W, H, bg);
    text(g, t, W / 2, H * 0.53, W * 0.6, H * 0.5, fg, 900);
  };

/** Plate behind the operating handle of a unit door: on at the top, tripped in the middle, off below. */
const handlePlate: Draw = (g, W, H) => {
  fill(g, W, H, '#1b1d1f');
  const u = W / 0.074;
  for (const [t, y, c] of [
    ['I  ON', 0.022, RED],
    ['TRIPPED', 0.098, '#3a3f43'],
    ['O  OFF', 0.174, GREEN],
  ] as const) {
    g.fillStyle = c;
    g.fillRect(0.047 * u, (y - 0.0075) * u, 0.025 * u, 0.015 * u);
    text(g, t, 0.0595 * u, (y + 0.0004) * u, 0.0225 * u, 0.0085 * u, '#ffffff', 800);
  }
};

const RED = '#c4261d';
const GREEN = '#1f8a4c';
const YELLOW = '#e8c22a';
const ORANGE = '#e8701a';

type Print = readonly [w: number, h: number, draw: Draw];
/** name: width, height in metres, drawing */
const PRINTS = {
  'acb-face': [ACB.w, ACB.h, acbFace(true)],
  'acb-fixed': [ACB.w, ACB.h, acbFace(false)],
  'trip-face': [ACB.unit.w, ACB.unit.h, tripFace],
  relay: [RELAY.w, RELAY.h, relayFace],
  closed: [0.066, 0.022, flag('CLOSED', RED)],
  open: [0.066, 0.022, flag('OPEN', GREEN)],
  tripped: [0.066, 0.022, flag('TRIPPED', ORANGE, '#1a1208')],
  'no-trip': [0.066, 0.022, words('', '#191b1d', '#191b1d')],
  charged: [0.066, 0.022, flag('CHARGED', YELLOW, '#17150c')],
  discharged: [0.066, 0.022, flag('DISCHARGED', '#e9e9e4', '#17150c')],
  connected: [0.088, 0.022, flag('CONNECTED', '#e9e9e4', '#17150c')],
  disconnected: [0.088, 0.022, flag('DISCONNECTED', YELLOW, '#17150c')],
  'racked-out': [0.066, 0.022, flag('RACKED OUT', YELLOW, '#17150c')],
  'not-known': [0.066, 0.022, flag('NOT KNOWN', UNKNOWN_FLAG.bg, UNKNOWN_FLAG.fg)],
  'handle-plate': [0.074, 0.196, handlePlate],
  'lamp-run': [0.034, 0.011, words('RUN', '#f0f0ea', '#14171a')],
  'lamp-stop': [0.034, 0.011, words('OFF', '#f0f0ea', '#14171a')],
  'lamp-trip': [0.034, 0.011, words('TRIP', '#f0f0ea', '#14171a')],
  reset: [0.034, 0.011, words('RESET', '#f0f0ea', '#14171a')],
  hoa: [0.066, 0.012, words('HAND  OFF  AUTO', '#f0f0ea', '#14171a')],
  'mc-on': [0.034, 0.013, words('I  ON', RED, '#ffffff')],
  'mc-off': [0.034, 0.013, words('O  OFF', GREEN, '#ffffff')],
  'mc-trip': [0.05, 0.009, words('PUSH TO TRIP', '#26292c', '#dfe3e5')],
  'btn-i': [0.03, 0.03, glyph('I', RED)],
  'btn-o': [0.03, 0.03, glyph('O', GREEN)],
  'lamp-closed': [0.05, 0.011, words('CLOSED', '#f0f0ea', '#14171a')],
  'lamp-open': [0.05, 0.011, words('OPEN', '#f0f0ea', '#14171a')],
  arc: [0.115, 0.075, sign('WARNING', ['Arc flash and shock hazard', 'Follow the site electrical', 'safety program'], '#f26b1d', '#111111')],
  danger: [0.24, 0.15, sign('DANGER', ['Hazardous voltage inside', 'Qualified persons only'], '#c8102e', '#ffffff')],
  'danger-hv': [0.3, 0.19, sign('DANGER', ['HIGH VOLTAGE', 'Keep out', 'Qualified persons only'], '#c8102e', '#ffffff')],
  'two-sources': [0.16, 0.075, sign('CAUTION', ['More than one source', 'can feed this lineup'], '#f5c400', '#111111')],
} satisfies Record<string, Print>;
export type PrintName = keyof typeof PRINTS;

let stock: Sheet | null = null;
/** The shared sheet. Made on first use, kept for the life of the page. */
export function stockSheet(): Sheet {
  if (!stock) {
    stock = new Sheet(3600);
    for (const [k, [w, h, draw]] of Object.entries(PRINTS) as [string, Print][]) stock.tile(k, w, h, draw);
    stock.finish();
  }
  return stock;
}
/** Lay a stock print at its own size, or scaled to width `w`. */
export function print(b: Batch, name: PrintName, pos: V3, w?: number, rot?: V3) {
  const [w0, h0] = PRINTS[name];
  const k = (w ?? w0) / w0;
  stockSheet().lay(b, name, w0 * k, h0 * k, pos, rot);
}
/** Lay a stock print on a round face, such as a button. */
export const printRound = (b: Batch, name: PrintName, r: number, pos: V3) => stockSheet().layRound(b, name, r, pos);
/** Height of a stock print at width `w`. */
export const printH = (name: PrintName, w?: number) => (PRINTS[name][1] * (w ?? PRINTS[name][0])) / PRINTS[name][0];

// ------------------------------------------------------------------ screens

const LCD_ON = '#c3d0bd';
const LCD_OFF = '#1c211d';
const LCD_INK = '#10160f';

/** A small backlit display. Null: no power, so nothing is shown. `unknown`: nobody can tell, and the glass says so. */
export const lcd =
  (rows: Reading, head = ''): Draw =>
  (g, W, H) => {
    if (rows === 'unknown') {
      fill(g, W, H, '#4a4e54');
      if (head) text(g, head, W / 2, H * 0.26, W * 0.9, H * 0.2, '#d6d9dd', 700);
      return text(g, NOT_KNOWN, W / 2, H * (head ? 0.62 : 0.5), W * 0.88, H * 0.26, '#d6d9dd', 700);
    }
    fill(g, W, H, rows ? LCD_ON : LCD_OFF);
    if (!rows) return;
    const n = rows.length + (head ? 0.75 : 0);
    const lh = (H * 0.92) / n;
    let y = H * 0.04;
    if (head) {
      g.fillStyle = LCD_INK;
      g.fillRect(0, 0, W, y + lh * 0.7);
      text(g, head, W / 2, (y + lh * 0.7) / 2 + 1, W * 0.94, lh * 0.52, LCD_ON, 700);
      y += lh * 0.75;
    }
    for (const [v, unit] of rows) {
      g.fillStyle = LCD_INK;
      g.textBaseline = 'middle';
      g.textAlign = 'right';
      fitText(g, v, W * 0.7, y + lh * 0.54, W * 0.64, lh * 0.86, 700, MONO);
      g.textAlign = 'left';
      fitText(g, unit, W * 0.75, y + lh * 0.58, W * 0.22, lh * 0.56, 700, SANS);
      y += lh;
    }
  };
