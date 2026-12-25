/** The motor's own plate: what is printed on it, how, and where it sits. */
import { kw as kwText } from '@openline3d/core';
import { fitText, SANS } from '@openline3d/scene-kit';
import type { MotorFrame } from '../shared/nema';

export type PlateRow = readonly [name: string, value: string];
export const PLATE = { w: 0.12, h: 0.07 } as const;

/** The power of a small motor keeps its hundredths: 0.75 kW is not 0.8 kW. */
export const ratedKw = (kw: number) => (kw < 10 ? `${Number(kw.toFixed(2))} kW` : kwText(kw));

/**
 * Only what the document gives, and nothing in the place of the rest. The motor itself is chosen by the kW,
 * which makes its horsepower, its frame and its enclosure ours, so none of them is printed.
 */
export const motorRows = (f: { kw: number | null; v: number | null; phases: 1 | 3 | null; hz: number }): PlateRow[] => {
  const rows: PlateRow[] = [
    ['Load', f.kw ? ratedKw(f.kw) : ''],
    ['Volts', f.v ? String(Math.round(f.v)) : ''],
    ['Phase', f.phases ? String(f.phases) : ''],
    ['Hz', String(f.hz)],
  ];
  return rows.filter(([, v]) => v);
};

/** Stamped metal, two columns. Name and value have a place of their own, whatever the number of rows. */
export function drawMotorPlate(g: CanvasRenderingContext2D, W: number, H: number, title: string, rows: readonly PlateRow[]) {
  g.fillStyle = '#c3c7c9';
  g.fillRect(0, 0, W, H);
  g.strokeStyle = '#2a2d30';
  g.lineWidth = Math.max(1, H * 0.012);
  g.strokeRect(W * 0.025, H * 0.04, W * 0.95, H * 0.92);
  g.fillStyle = '#1b1e20';
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  fitText(g, title, W * 0.06, H * 0.18, W * 0.88, H * 0.15, 800, SANS);
  const pitch = 0.62 / Math.max(2, Math.ceil(rows.length / 2));
  rows.forEach(([name, value], i) => {
    const x = W * (i % 2 ? 0.53 : 0.06);
    const y = H * (0.3 + pitch * (Math.floor(i / 2) + 0.5));
    fitText(g, name, x, y, W * 0.16, H * 0.11, 600, SANS);
    fitText(g, value, x + W * 0.18, y, W * 0.23, H * 0.14, 800, SANS);
  });
}

const IN = 0.0254;
/** Between the plate and the terminal box under it, and the lifting eye behind it. */
const CLEAR = 0.004;
/** On the smallest frames the lifting eye is near, so the plate is smaller. */
export const plateScale = (f: MotorFrame) => (f.P < 7.5 ? 0.75 : 1);
/**
 * The plate lies on the fins above the terminal box. On a small frame the box reaches up to it, so the plate
 * climbs until its lower edge is free. `top` is the upper edge of the box over the shaft. The angle is the one
 * over the horizontal, and `r` is the distance from the shaft.
 */
export function platePlace(f: MotorFrame, top: number): { angle: number; r: number } {
  const r = (f.P * IN) / 2 + 0.004;
  // half of the steel behind the print
  const half = (0.076 / 2) * plateScale(f);
  const free = Math.asin(Math.min(1, (top + CLEAR) / Math.hypot(r, half))) + Math.atan2(half, r);
  return { angle: Math.max(0.86, free), r };
}
