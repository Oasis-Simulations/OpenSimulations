/** The one panel display layout that the mechanical units share. It shows what the model has and nothing else. */
import { kw } from '@openline3d/core';
import { fitText, SANS } from '@openline3d/scene-kit';
import type { LoadFacts } from './facts';

export interface PanelState {
  /** word in the state bar, for example "Running" */
  state: string;
  rows: readonly [string, string][];
}
/** Lit panel. Draw nothing for a panel without control power: the glass is then dark. */
export function drawPanel(g: CanvasRenderingContext2D, W: number, H: number, f: LoadFacts, p: PanelState) {
  g.fillStyle = '#0f1b26';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#1d3346';
  g.fillRect(0, 0, W, H * 0.2);
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.fillStyle = '#eef4f8';
  fitText(g, f.tag, W * 0.05, H * 0.105, W * 0.9, H * 0.13, 700);
  g.fillStyle = '#e4edf3';
  fitText(g, p.state, W * 0.05, H * 0.335, W * 0.9, H * 0.17, 700);
  const n = Math.max(3, p.rows.length);
  p.rows.forEach(([k, v], i) => {
    const y = H * (0.5 + (0.46 * (i + 0.5)) / n);
    g.fillStyle = 'rgba(160,190,210,0.22)';
    g.fillRect(W * 0.05, y - (H * 0.23) / n, W * 0.9, Math.max(1, H * 0.006));
    g.textAlign = 'left';
    g.fillStyle = '#9db4c4';
    fitText(g, k, W * 0.05, y, W * 0.42, (H * 0.25) / n + H * 0.012, 400);
    g.textAlign = 'right';
    g.fillStyle = '#eef4f8';
    fitText(g, v, W * 0.95, y, W * 0.5, (H * 0.25) / n + H * 0.02, 700);
  });
  g.textAlign = 'left';
}
export const powerText = (v: number) => kw(Math.round(v * 10) / 10);
/** Name plate: tag large, then what the document says about the unit. */
export function drawNameplate(g: CanvasRenderingContext2D, W: number, H: number, f: LoadFacts, title: string, dark = true) {
  g.fillStyle = dark ? '#16181c' : '#f0efe9';
  g.fillRect(0, 0, W, H);
  g.fillStyle = dark ? '#eef0f2' : '#15181d';
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  fitText(g, f.tag, W * 0.05, H * 0.24, W * 0.9, H * 0.32, 800);
  const from = f.fedFrom.map((x) => x.text).join(' and ');
  const lines = [f.name ?? title, f.ratings.join('   '), from ? `Fed from ${from}` : ''].filter(Boolean);
  lines.forEach((t, i) => fitText(g, t, W * 0.05, H * (0.52 + i * 0.17), W * 0.9, H * 0.135, 600));
}
/** Motor or machine data plate in stamped metal: only values that come from the document or the frame table. */
export function drawDataPlate(g: CanvasRenderingContext2D, W: number, H: number, title: string, rows: readonly [string, string][]) {
  g.fillStyle = '#c3c7c9';
  g.fillRect(0, 0, W, H);
  g.strokeStyle = '#2a2d30';
  g.lineWidth = Math.max(1, H * 0.012);
  g.strokeRect(W * 0.025, H * 0.04, W * 0.95, H * 0.92);
  g.fillStyle = '#1b1e20';
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  fitText(g, title, W * 0.06, H * 0.16, W * 0.88, H * 0.14, 800);
  const n = Math.ceil(rows.length / 2);
  rows.forEach(([k, v], i) => {
    const x = W * (i % 2 ? 0.53 : 0.06);
    const y = H * (0.3 + (0.62 * (Math.floor(i / 2) + 0.5)) / n);
    g.font = `600 ${(H * 0.3) / n}px ${SANS}`;
    g.fillText(k, x, y);
    fitText(g, v, x + W * 0.16, y, W * 0.27, (H * 0.36) / n, 800);
  });
}
