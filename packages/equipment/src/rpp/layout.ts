/** Where things sit on the front of a remote power panel. Metres from the floor. */
export const BASE = 0.075;
/** The dead front stands this far behind the door. */
export const RECESS = 0.08;
export const WINDOW = { y0: 0.17, y1: 1.7, side: 0.07 } as const;
/** The nameplate over a door. */
export const NAME = { w: 0.26, h: 0.062 };
/** Height of one 42 circuit panelboard: main breaker, then seven rows of three-pole breakers a side. */
export const PANEL_H = 0.75;
export const ROWS = 7;
export const PER_PANEL = ROWS * 2;
/** One inch a pole. */
export const POLE = 0.0254;
export const panelTop = (k: number) => WINDOW.y1 - 0.015 - k * PANEL_H;
export const rowY = (k: number, row: number) => panelTop(k) - 0.205 - POLE * 3 * (row + 0.5);
