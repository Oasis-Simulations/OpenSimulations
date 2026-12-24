import type { CommandResult } from '../plant';
import type { SwitchPos } from '../solver';
import { r3 } from './math';

type FuelPoint = readonly [loadFraction: number, litresPerHour: number];

export interface GenSettings {
  start_delay_s: number;
  crank_s: number;
  rest_s: number;
  attempts: number;
  runup_s: number;
  sync_s: number;
  cooldown_s: number;
  tank_l: number;
  /** Points in order of increasing fraction of rated kW. */
  fuel_curve_lph: readonly [FuelPoint, ...FuelPoint[]];
}

type Phase =
  | 'auto_standby'
  | 'off'
  | 'start_delay'
  | 'cranking'
  | 'rest'
  | 'warming'
  | 'running_unloaded'
  | 'syncing'
  | 'on_bus'
  | 'cooldown'
  | 'fail_to_start'
  | 'shutdown';

export const GEN_RUNNING: readonly Phase[] = ['warming', 'running_unloaded', 'syncing', 'on_bus', 'cooldown'];
export const GEN_FAILED: readonly Phase[] = ['fail_to_start', 'shutdown'];

export interface GenState {
  state: Phase;
  mode: 'auto' | 'manual';
  startSignal: boolean;
  manualRun: boolean;
  /** Seconds left in this phase. */
  timer: number;
  attempt: number;
  /** Simulate a failure to start until reset. */
  fts: boolean;
  shutdownCause: string | null;
  closeRefused: string | null;
  /** Shaft speed as a fraction of rated speed. */
  speed: number;
  rpm: number;
  hz: number;
  v: number;
  kw: number;
  kva: number;
  fuelPct: number;
  fuelLph: number;
  hours: number;
  coolantC: number;
  oilPsi: number;
  battV: number;
}

export interface GeneratorBreaker {
  readonly pos: SwitchPos;
  automatic: boolean;
  /** The plant owns the breaker and returns a reason if it cannot close. */
  close: (how: 'in-sync' | 'dead-bus') => string | null;
  open: () => void;
}

export interface GeneratorIo {
  g: GenState;
  cb: GeneratorBreaker;
  settings: GenSettings;
  ratedKw: number;
  ratedHz: number;
  tankL: number;
  busLiveExcept: () => boolean;
  log: (kind: 'state' | 'alarm', text: string) => void;
  refused: (why: string) => void;
}

export function initGenerator(fuelPct: number, hours: number): GenState {
  return {
    state: 'auto_standby',
    mode: 'auto',
    manualRun: false,
    startSignal: false,
    timer: 0,
    attempt: 0,
    fts: false,
    shutdownCause: null,
    closeRefused: null,
    speed: 0,
    rpm: 0,
    hz: 0,
    v: 0,
    kw: 0,
    kva: 0,
    fuelPct,
    fuelLph: 0,
    hours,
    coolantC: 25,
    oilPsi: 0,
    battV: 25,
  };
}

/** Residual voltage while turning counts as live. Only the phases at rated speed can supply the load. */
export const generatorTurns = (g: GenState): boolean => g.speed > 0;
export const generatorGood = (g: GenState): boolean => g.state !== 'warming' && GEN_RUNNING.includes(g.state);

function enter(g: GenState, phase: Phase, seconds = 0): void {
  g.state = phase;
  g.timer = seconds;
}

function stop(g: GenState): void {
  enter(g, g.mode === 'auto' ? 'auto_standby' : 'off');
  g.attempt = 0;
  g.closeRefused = null;
}

export function generatorCommand(io: GeneratorIo, key: 'start' | 'stop' | 'auto' | 'reset', log: (text: string) => void): CommandResult {
  const { g } = io;
  const failed = GEN_FAILED.includes(g.state);
  if (key === 'reset') {
    if (!failed) return { ok: false, reason: 'No generator alarm to reset' };
    if (g.fuelPct <= 0) return { ok: false, reason: 'Fuel tank is empty' };
    g.fts = false;
    g.shutdownCause = null;
    g.manualRun = false;
    stop(g);
    log('Generator alarm reset');
    return { ok: true };
  }
  if (key === 'start' && failed) return { ok: false, reason: 'Generator has an active alarm' };
  g.mode = key === 'auto' ? 'auto' : 'manual';
  g.manualRun = key === 'start';
  if (g.state === 'off' || g.state === 'auto_standby') {
    if (key === 'start') enter(g, 'start_delay', io.settings.start_delay_s);
    else stop(g);
  }
  log(key === 'auto' ? 'Set to automatic' : key === 'start' ? 'Manual start requested' : 'Manual stop requested');
  return { ok: true };
}

function crank(io: GeneratorIo): void {
  const { g, settings } = io;
  g.attempt++;
  enter(g, 'cranking', settings.crank_s);
  io.log('state', `Cranking, attempt ${g.attempt}`);
}

/** A live bus adds a fixed wait to represent synchronization. The model does not calculate phase angles. */
function connect(io: GeneratorIo): void {
  const { g, cb, settings } = io;
  if (cb.pos === 'closed') {
    g.closeRefused = null;
    enter(g, 'on_bus');
    return;
  }
  if (g.mode !== 'auto' || !cb.automatic || cb.pos !== 'open') {
    g.closeRefused = null;
    enter(g, 'running_unloaded');
    return;
  }
  const live = io.busLiveExcept();
  if (live && g.state !== 'syncing') enter(g, 'syncing', settings.sync_s);
  if (live && g.timer > 0) return;
  const reason = cb.close(live ? 'in-sync' : 'dead-bus');
  if (reason && g.closeRefused !== reason) io.refused(reason);
  g.closeRefused = reason;
  enter(g, reason ? 'running_unloaded' : 'on_bus');
}

function outOfFuel(io: GeneratorIo): void {
  const { g, cb } = io;
  if (cb.automatic) cb.open();
  g.fuelLph = 0;
  g.closeRefused = null;
  g.shutdownCause = 'Fuel tank empty';
  enter(g, 'shutdown');
  io.log('alarm', g.shutdownCause);
}

function advance(io: GeneratorIo, dt: number): void {
  const { g, settings, cb } = io;
  if (GEN_FAILED.includes(g.state)) return;
  const run = g.mode === 'auto' ? g.startSignal : g.manualRun;
  if (run && g.fuelPct <= 0) return outOfFuel(io);
  g.timer = Math.max(0, r3(g.timer - dt));
  if (!run) {
    if (generatorGood(g) && g.state !== 'cooldown') {
      if (cb.automatic) cb.open();
      g.closeRefused = null;
      enter(g, 'cooldown', settings.cooldown_s);
      io.log('state', 'Cooling down');
    }
    if (g.state === 'cooldown' && g.timer > 0) return;
    if (g.state !== 'off' && g.state !== 'auto_standby') io.log('state', 'Stopping');
    stop(g);
    return;
  }

  switch (g.state) {
    case 'auto_standby':
    case 'off':
      if (settings.start_delay_s > 0) enter(g, 'start_delay', settings.start_delay_s);
      else crank(io);
      break;
    case 'start_delay':
    case 'rest':
      if (!g.timer) crank(io);
      break;
    case 'cranking':
      if (g.timer) break;
      if (!g.fts) {
        enter(g, 'warming', settings.runup_s);
        io.log('state', 'Engine started');
      } else if (g.attempt < settings.attempts) enter(g, 'rest', settings.rest_s);
      else {
        enter(g, 'fail_to_start');
        io.log('alarm', 'Failed to start');
      }
      break;
    case 'warming':
      if (!g.timer) {
        enter(g, 'running_unloaded');
        io.log('state', 'At rated speed and voltage');
      }
      break;
    case 'cooldown':
      enter(g, 'running_unloaded');
      io.log('state', 'Cooling interrupted by start request');
      break;
    case 'on_bus':
      // The plant checks the breaker position and interlocks for uncertainty before the next close.
      if (cb.pos !== 'closed') enter(g, 'running_unloaded');
      break;
    case 'running_unloaded':
    case 'syncing':
      connect(io);
      break;
  }
}

function fuelRate(points: GenSettings['fuel_curve_lph'], fraction: number): number {
  let [low, rate] = points[0];
  if (fraction <= low) return rate;
  for (let i = 1; i < points.length; i++) {
    const [high, next] = points[i]!;
    if (fraction <= high) return rate + ((fraction - low) / (high - low)) * (next - rate);
    low = high;
    rate = next;
  }
  return rate;
}

/** Preserve the full increments here. Rounding each tick can erase a whole shift of run time or fuel use. */
function burn(io: GeneratorIo, dt: number): void {
  const { g, settings, ratedKw, tankL } = io;
  g.fuelLph = 0;
  if (!GEN_RUNNING.includes(g.state)) return;
  g.fuelLph = fuelRate(settings.fuel_curve_lph, g.kw / ratedKw);
  g.hours += dt / 3600;
  g.fuelPct = Math.max(0, g.fuelPct - ((g.fuelLph * dt) / 3600 / tankL) * 100);
  if (g.fuelPct === 0) outOfFuel(io);
}

// The plant uses one 480 V reference for the generator and both transfer switch inputs.
const VOLTS = 480;

/** Approximate a brief voltage dip when load increases. The solver decides which loads are connected. */
export function loadGenerator(g: GenState, kw: number, kva: number, ratedKw: number): void {
  const rise = Math.max(0, (kw - g.kw) / ratedKw);
  if (generatorGood(g)) g.v = Math.max(VOLTS * 0.8, g.v - VOLTS * 0.15 * rise);
  g.kw = kw;
  g.kva = kva;
}

/** Illustrative meters for a four pole machine. Speed ramps linearly during runup and falls to zero within six seconds of stopping. */
function meters(io: GeneratorIo, dt: number): void {
  const { g, ratedHz, settings } = io;
  const crankSpeed = 0.12;
  if (g.state === 'cranking') g.speed = Math.min(crankSpeed, g.speed + dt * 0.4);
  else if (g.state === 'warming') g.speed = settings.runup_s ? 1 - ((1 - crankSpeed) * g.timer) / settings.runup_s : 1;
  else if (generatorGood(g)) g.speed = 1;
  else g.speed = Math.max(0, g.speed - dt / 6);
  g.hz = g.speed * ratedHz;
  g.rpm = g.hz * 30;
  if (generatorGood(g)) g.v = g.state === 'running_unloaded' ? VOLTS : g.v + (VOLTS - g.v) * Math.min(1, dt * 2);
  else g.v = VOLTS * g.speed * (g.state === 'warming' ? g.speed : 0.05);
  const running = GEN_RUNNING.includes(g.state);
  g.coolantC += ((running ? 85 : 25) - g.coolantC) * Math.min(1, dt / (running ? 120 : 600));
  g.oilPsi = 55 * g.speed;
  g.battV = g.state === 'cranking' ? 21 : running ? 27.5 : 25;
}

export function stepGenerator(io: GeneratorIo, dt: number): void {
  advance(io, dt);
  burn(io, dt);
  meters(io, dt);
}
