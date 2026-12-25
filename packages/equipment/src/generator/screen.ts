/** What the controller of a set shows. Plain data and one drawing, so that a test can read the words. */
import { GEN_FAILED, GEN_RUNNING, type GenState } from '@openline3d/core';
import type { NodeView } from '@openline3d/session';
import { fitText, SANS } from '@openline3d/scene-kit';
import { shortTag } from '../ups/head';

const WORDS: Partial<Record<string, string>> = {
  off: 'STOPPED',
  start_delay: 'START DELAY',
  cranking: 'CRANKING',
  rest: 'CRANK REST',
  warming: 'WARMING UP',
  running_unloaded: 'RUNNING, NO LOAD',
  syncing: 'SYNCHRONIZING',
  on_bus: 'ON LOAD',
  cooldown: 'COOLING DOWN',
  fail_to_start: 'FAILED TO START',
  shutdown_alarm: 'SHUTDOWN',
  e_stop: 'EMERGENCY STOP',
};
export type Cell = readonly [label: string, value: string, unit: string];
export interface Reading {
  word: string;
  look: 'fault' | 'running' | 'still';
  /** false when the set will not take the load by itself after a loss of supply */
  auto: boolean;
  /**
   * What stands in the way of that, for the strip across the screen; null when nothing does. This strip is
   * ours: the controller of a real set knows its own breaker and nothing of the ones behind it.
   */
  strip: string | null;
  cells: readonly Cell[];
}

/** False when nobody knows what the engine does: the feed says so, or it follows from something that nobody knows. */
export const engineKnown = (view: Pick<NodeView, 'tone' | 'positionKnown'> | undefined) => !!view && view.tone !== 'unknown' && view.positionKnown;

export function readController(
  g: GenState,
  view: (Pick<NodeView, 'automatic' | 'kwKnown'> & Partial<Pick<NodeView, 'shut' | 'stranded'>>) | undefined,
  volts: number | null,
  /** `plant.fuelKnown`: false when it burnt fuel for a load or for a time that nobody knows */
  fuelKnown: boolean,
): Reading {
  const is = (list: readonly string[]) => list.includes(g.state);
  const run = g.rpm > 1;
  const big = volts !== null && volts >= 1000;
  // the voltage of a set that runs is a share of the rated one, so without that there is no figure
  const v = !run ? 0 : volts === null ? null : (g.v / 480) * volts;
  const inAuto = view ? view.automatic !== false : g.mode === 'auto';
  // the machine calls itself unloaded until it parallels; a transfer switch can load it before that
  const kw = Math.round(g.kw);
  // a set that carries load has a way out, whatever stands open beside it
  const vain = !!view?.stranded && kw === 0;
  const auto = inAuto && !vain;
  const shut = view?.shut ?? [];
  // a load without a power in the document: the kW of the plant leave it out
  const blank = view?.kwKnown === false;
  const loaded = g.state === 'running_unloaded' && kw > 0;
  // on the bus is a place, not a load: the words must agree with the kW beside them
  const empty = g.state === 'on_bus' && (kw === 0 || blank);
  return {
    word: loaded
      ? 'RUNNING, ON LOAD'
      : g.state === 'running_unloaded' && blank
        ? 'RUNNING'
        : empty
          ? 'ON THE BUS'
          : g.state === 'auto_standby'
            ? auto
              ? 'READY, IN AUTO'
              : 'STANDING BY'
            : (WORDS[g.state] ?? g.state),
    look: is(GEN_FAILED) ? 'fault' : is(GEN_RUNNING) ? 'running' : 'still',
    auto,
    // out of automatic it will not start; with every way out shut it starts in vain; with one of them shut, that one is named
    strip: !inAuto ? 'NOT IN AUTO' : vain ? 'CANNOT TAKE LOAD' : shut.length > 2 ? `${shut[0]} AND ${shut.length - 1} MORE` : shut.join(', ') || null,
    cells: [
      ['ENGINE SPEED', String(Math.round(g.rpm / 10) * 10), 'rpm'],
      ['VOLTAGE L-L', v === null ? '--' : big ? (v / 1000).toFixed(2) : String(Math.round(v)), big ? 'kV' : 'V'],
      ['FREQUENCY', run ? g.hz.toFixed(1) : '0.0', 'Hz'],
      ['LOAD', run && blank ? '--' : String(Math.round(g.kw)), 'kW'],
      ['OIL PRESSURE', String(run ? Math.round(g.oilPsi) : 0), 'psi'],
      ['COOLANT', String(Math.round(g.coolantC)), 'C'],
      ['FUEL', fuelKnown ? String(Math.round(g.fuelPct)) : '--', '%'],
      ['START BATTERY', g.battV.toFixed(1), 'V'],
      ['ENGINE HOURS', g.hours.toFixed(1), 'h'],
    ],
  };
}

const LOOK = { fault: '#b3261e', running: '#1f7a4a', still: '#27404f' } as const;

export function drawController(g: CanvasRenderingContext2D, W: number, H: number, title: string, r: Reading) {
  g.fillStyle = '#0e1a22';
  g.fillRect(0, 0, W, H);
  g.fillStyle = LOOK[r.look];
  g.fillRect(0, 0, W, H * 0.18);
  g.textBaseline = 'middle';
  g.fillStyle = '#ffffff';
  g.textAlign = 'left';
  fitText(g, r.word, W * 0.03, H * 0.095, W * 0.6, H * 0.115, 700, SANS);
  g.textAlign = 'right';
  // a long tag loses its middle and stays large enough to read
  g.font = `600 ${H * 0.08}px ${SANS}`;
  let most = 24;
  while (most > 9 && g.measureText(shortTag(title, most)).width > W * 0.32) most--;
  fitText(g, shortTag(title, most), W * 0.97, H * 0.095, W * 0.32, H * 0.105, 600, SANS);
  // the strip that a person has to see from the gate of the yard: dark ink on amber, across the whole glass
  const strip = r.strip ? 0.16 : 0;
  if (r.strip) {
    g.fillStyle = '#f4b73a';
    g.fillRect(0, H * 0.18, W, H * strip);
    g.fillStyle = '#14100a';
    g.textAlign = 'center';
    fitText(g, r.strip, W * 0.5, H * (0.18 + strip * 0.53), W * 0.9, H * 0.125, 800, SANS);
  }
  const top = 0.205 + strip;
  const pitch = (0.985 - top) / 3;
  const h = pitch * 0.92;
  r.cells.forEach(([label, value, unit], i) => {
    const x = W * (0.03 + (i % 3) * 0.323);
    const y = H * (top + Math.floor(i / 3) * pitch);
    g.fillStyle = '#162833';
    g.fillRect(x, y, W * 0.3, H * h);
    g.textAlign = 'left';
    g.fillStyle = '#8fb0c2';
    fitText(g, label, x + W * 0.012, y + H * h * 0.22, W * 0.27, H * h * 0.27, 600, SANS);
    g.fillStyle = '#eaf6ff';
    fitText(g, value, x + W * 0.012, y + H * h * 0.65, W * 0.19, H * h * 0.54, 700, SANS);
    g.textAlign = 'right';
    g.fillStyle = '#8fb0c2';
    fitText(g, unit, x + W * 0.29, y + H * h * 0.72, W * 0.09, H * h * 0.28, 600, SANS);
  });
}
