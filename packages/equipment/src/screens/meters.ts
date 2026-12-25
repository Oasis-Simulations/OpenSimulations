/** The backlit displays of meters, relays and trip units. */
import { volts, type NodeInfo } from '@openline3d/core';
import { fitText, SANS } from '@openline3d/scene-kit';
import type { NodeView, Side } from '@openline3d/session';
import { NOT_KNOWN } from './head';

export type Row = readonly [value: string, unit: string];
/** Rows, `null` for a display without supply, `unknown` when nobody can tell whether it has one. */
export type Reading = readonly Row[] | null | 'unknown';
/** The parts of a view that an instrument reads. */
export type Seen = Pick<NodeView, 'lineState' | 'loadState' | 'position' | 'positionKnown' | 'amps' | 'kw' | 'pct' | 'loadKnown'>;

const num = (v: number) => (v >= 100 ? Math.round(v).toLocaleString('en-US') : v >= 10 ? v.toFixed(1) : v === 0 ? '0' : v.toFixed(2));
/** Power as a meter shows it: MW from 1000 kW. */
const power = (kw: number): Row => (Math.abs(kw) >= 1000 ? [(kw / 1000).toFixed(2), 'MW'] : [num(kw), 'kW']);
const load = (v: Seen): Row[] =>
  v.loadKnown
    ? [[num(v.amps), 'A'], power(v.kw)]
    : [
        ['--', 'A'],
        ['--', 'kW'],
      ];
const voltage = (nominal: number, live: boolean): Row[] => (!nominal ? [] : live ? [volts(nominal).split(' ') as unknown as Row] : [['0', nominal >= 1000 ? 'kV' : 'V']]);

/** Whether anything supplies a device: one side that is certainly live is enough, one that nobody knows is not. */
export const supplyOf = (v: Pick<NodeView, 'lineState' | 'loadState'>): Side =>
  v.lineState === 'live' || v.loadState === 'live' ? 'live' : v.lineState === 'unknown' || v.loadState === 'unknown' ? 'unknown' : 'dead';

/**
 * A trip unit takes its supply from its own breaker: dark on a dead one, and dark on one that is racked out,
 * because the control contacts part on the way out.
 */
export function tripRows(v: Seen, nominal: number): Reading {
  if (v.position === 'racked-out' && v.positionKnown) return null;
  const s = supplyOf(v);
  return s === 'dead' ? null : s === 'unknown' || !v.positionKnown ? 'unknown' : [...load(v), ...voltage(nominal, true)];
}
/** A relay or meter on a station battery stays lit without a source and reads zero. */
export function batteryRows(v: Seen, nominal: number): Reading {
  const s = supplyOf(v);
  return s === 'unknown' ? 'unknown' : [...load(v), ...voltage(nominal, s === 'live')];
}
/** A panel meter. Without a battery it takes its supply from the bus it reads. */
export function meterRows(v: Seen, n: NodeInfo, battery = false): Reading {
  const s = supplyOf(v);
  if (s === 'dead' && !battery) return null;
  const rows = batteryRows(v, n.vLoad || n.vLine);
  return rows === 'unknown' || s === 'dead' || v.pct === null || !v.loadKnown || !n.node.rating?.a ? rows : [...rows!, [String(Math.round(v.pct)), '%']];
}

const MONO = '"Courier New", Courier, monospace';
const fill = (g: CanvasRenderingContext2D, W: number, H: number, c: string) => {
  g.fillStyle = c;
  g.fillRect(0, 0, W, H);
};
const text = (g: CanvasRenderingContext2D, t: string, x: number, y: number, maxW: number, px: number, c: string, weight: number) => {
  g.fillStyle = c;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  fitText(g, t, x, y, maxW, px, weight, SANS);
};
const LCD_ON = '#c3d0bd';
const LCD_OFF = '#1c211d';
const LCD_INK = '#10160f';

/** A small backlit display. Null: no power, so nothing is shown. `unknown`: nobody can tell, and the glass says so. */
export const lcd =
  (rows: Reading, head = ''): ((g: CanvasRenderingContext2D, W: number, H: number) => void) =>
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
