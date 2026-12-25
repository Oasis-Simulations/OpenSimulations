/**
 * Diesel standby generator with its controller: the start sequence (start delay, crank, rest, a
 * set number of attempts, run-up, synchronizing to a live bus or closing onto a dead bus,
 * cooldown), latched alarms, engine readings and fuel burn from a fuel-against-load curve.
 *
 * Pure and deterministic: no clock, no Math.random. The host gives the generator breaker, the
 * "another source is on the bus" check and the start signal. Voltage is modelled on a 480 V
 * base; the host scales it to the rating. The machine has four poles: hertz are rpm / 30.
 */
import { approach, clamp, interp, r1, r2, r3, r4 } from './math';

export type GenStateName =
  | 'off'
  | 'auto_standby'
  | 'start_delay'
  | 'cranking'
  | 'rest'
  | 'warming'
  | 'running_unloaded'
  | 'syncing'
  | 'on_bus'
  | 'cooldown'
  | 'fail_to_start'
  | 'shutdown_alarm'
  | 'e_stop';

export interface GenState {
  type: 'generator';
  state: GenStateName;
  /** only in `auto` does it start by itself when a transfer switch calls for it */
  mode: 'auto' | 'manual';
  timer: number;
  attempts: number;
  lastResult: 'ok' | 'fail' | null;
  rpm: number;
  /** always rpm / 30 */
  hz: number;
  v: number;
  kw: number;
  kva: number;
  pf: number;
  oilPsi: number;
  coolantC: number;
  fuelPct: number;
  fuelLph: number;
  battV: number;
  hours: number;
  /** remote start from the ATS */
  startSignal: boolean;
  /** manual start requested from the controller */
  manualRun: boolean;
  /** why the controller may not close the generator breaker now, in words */
  closeRefused: string | null;
  /** injected fail-to-start cause */
  fts: boolean;
  shutdownCause: string | null;
  slipHz: number;
  phaseDeg: number;
  /** what is left of the last load steps, as a share of the rating */
  dip: number;
  /** speed of the engine as a share of the rated one, without the dips of the load: what the controller goes by. 0 is standing still. */
  speed: number;
}

/** Sequence timers in seconds and the fuel curve. */
export interface GenSettings {
  start_delay_s: number;
  crank_s: number;
  rest_s: number;
  attempts: number;
  runup_s: number;
  sync_s: number;
  cooldown_s: number;
  tank_l: number;
  /** [load fraction, litres per hour] */
  fuel_curve_lph: [number, number][];
}

/** The generator breaker as the controller sees it. */
export interface GeneratorBreaker {
  readonly pos: 'closed' | 'open' | 'tripped' | 'racked-out';
  /** False when the controller has no say over it: a hand toggle, opened by a person, or moved by a live feed. */
  readonly automatic: boolean;
  /** Close it. Returns why not, or null when it closed. The host logs a success. */
  close(how: 'dead-bus' | 'in-sync'): string | null;
  /** Open it if the controller may. */
  open(): void;
}

export interface GenResult {
  ok: boolean;
  reason?: string;
}

/** The generator, its breaker, and what it tells its host. Every call is for this generator. */
export interface GeneratorIo {
  readonly g: GenState;
  readonly cb: GeneratorBreaker;
  readonly settings: GenSettings;
  readonly ratedKw: number;
  /** 50 or 60 */
  readonly ratedHz: number;
  /** day tank litres */
  readonly tankL: number;
  /** True when another source holds the bus. Read when the controller needs it. */
  busLiveExcept(): boolean;
  log(kind: 'state' | 'action' | 'alarm', text: string): void;
  /** the breaker did not close; called once for each reason */
  refused(reason: string): void;
}

export function initGenerator(fuelPct: number, hours: number): GenState {
  return {
    type: 'generator',
    state: 'auto_standby',
    mode: 'auto',
    timer: 0,
    attempts: 0,
    lastResult: null,
    rpm: 0,
    hz: 0,
    v: 0,
    kw: 0,
    kva: 0,
    pf: 0,
    oilPsi: 0,
    coolantC: 43,
    fuelPct,
    fuelLph: 0,
    battV: 27.2,
    hours,
    startSignal: false,
    manualRun: false,
    closeRefused: null,
    fts: false,
    shutdownCause: null,
    slipHz: 0,
    phaseDeg: 0,
    dip: 0,
    speed: 0,
  };
}

/** Running states: the engine turns at speed. */
export const GEN_RUNNING: readonly GenStateName[] = ['warming', 'running_unloaded', 'syncing', 'on_bus', 'cooldown'];
/** Latched: nothing starts it until somebody resets it. */
export const GEN_FAILED: readonly GenStateName[] = ['fail_to_start', 'shutdown_alarm', 'e_stop'];

/** Shut down on an alarm: breaker open, latched until reset. */
function shutdown(io: GeneratorIo, cause: string): void {
  const gen = io.g;
  gen.state = 'shutdown_alarm';
  gen.shutdownCause = cause;
  gen.manualRun = false;
  io.cb.open();
  io.log('alarm', `Shut down, ${cause.toLowerCase()}`);
}

/** One tick: the controller sequence, then the engine readings and the fuel. */
export function stepGenerator(io: GeneratorIo, dt: number): void {
  const g = io.g;
  const gc = io.settings;
  const cb = io.cb;
  const demand = (g.mode === 'auto' && g.startSignal) || (g.mode === 'manual' && g.manualRun);
  const ratedRpm = io.ratedHz * 30;
  const close = (how: 'dead-bus' | 'in-sync') => {
    const why = cb.close(how);
    if (why && why !== g.closeRefused) io.refused(why);
    g.closeRefused = why;
    if (why) return;
    g.state = 'on_bus';
    g.slipHz = 0;
    g.phaseDeg = 0;
  };
  const coolDown = () => {
    // also when a person closed it before the set was ready: a set that is about to stop leaves the bus
    cb.open();
    g.state = 'cooldown';
    g.timer = gc.cooldown_s;
    g.closeRefused = null;
  };
  const crank = () => {
    g.state = 'cranking';
    g.attempts += 1;
    g.timer = gc.crank_s;
    io.log('state', `Cranking, attempt ${g.attempts}`);
  };

  if (g.timer > 0) g.timer = Math.max(0, r2(g.timer - dt));

  switch (g.state) {
    case 'off':
      if (g.mode === 'auto') g.state = 'auto_standby';
      if (g.mode === 'manual' && g.manualRun) {
        g.state = 'start_delay';
        g.timer = gc.start_delay_s;
        g.attempts = 0;
      }
      break;
    case 'auto_standby':
      if (g.mode !== 'auto') g.state = 'off';
      else if (demand) {
        g.state = 'start_delay';
        g.timer = gc.start_delay_s;
        g.attempts = 0;
      }
      break;
    case 'start_delay':
      if (!demand) g.state = g.mode === 'auto' ? 'auto_standby' : 'off';
      else if (g.timer <= 0) crank();
      break;
    case 'cranking': {
      const fired = !g.fts && g.timer <= gc.crank_s - 1.8;
      if (fired) {
        g.state = 'warming';
        g.timer = gc.runup_s;
        g.lastResult = 'ok';
        io.log('state', 'Engine fired, running up');
      } else if (g.timer <= 0) {
        g.lastResult = 'fail';
        if (g.attempts >= gc.attempts) {
          g.state = 'fail_to_start';
          io.log('alarm', `Failed to start after ${g.attempts} attempts`);
        } else {
          g.state = 'rest';
          g.timer = gc.rest_s;
        }
      }
      break;
    }
    case 'rest':
      if (!demand) g.state = g.mode === 'auto' ? 'auto_standby' : 'off';
      else if (g.timer <= 0) crank();
      break;
    case 'warming':
      if (g.timer <= 0 && g.speed >= 1) {
        g.state = 'running_unloaded';
        io.log('state', 'At rated speed and voltage');
      }
      break;
    case 'running_unloaded':
      if (!demand) coolDown();
      else if (cb.pos === 'closed') g.state = 'on_bus';
      else if (g.mode === 'auto' && cb.automatic && cb.pos === 'open') {
        if (io.busLiveExcept()) {
          g.state = 'syncing';
          g.timer = gc.sync_s;
          g.slipHz = 0.35;
          // the same start each time, so that it always takes the same time
          g.phaseDeg = 0;
          io.log('state', 'Synchronizing to the bus');
        } else close('dead-bus');
      }
      break;
    case 'syncing':
      if (!demand) coolDown();
      else if (cb.pos === 'closed') g.state = 'on_bus';
      else if (cb.pos !== 'open' || !cb.automatic) g.state = 'running_unloaded';
      else if (!io.busLiveExcept()) close('dead-bus');
      else {
        g.slipHz = r2(Math.max(0.06, g.slipHz - 0.08 * dt));
        if (g.timer <= 0 && Math.abs(g.phaseDeg) < 8) close('in-sync');
      }
      break;
    case 'on_bus':
      if (!demand) {
        coolDown();
        io.log('state', 'No longer needed, cooling down');
      } else if (cb.pos !== 'closed') g.state = 'running_unloaded';
      break;
    case 'cooldown':
      if (demand && g.speed > AT_SPEED) g.state = 'running_unloaded';
      else if (g.timer <= 0) {
        g.state = g.mode === 'auto' ? 'auto_standby' : 'off';
        g.manualRun = false;
        io.log('state', 'Stopped');
      }
      break;
    case 'fail_to_start':
    case 'shutdown_alarm':
    case 'e_stop':
      if (cb.pos === 'closed') cb.open();
      break;
  }

  // engine physics
  const running = GEN_RUNNING.includes(g.state);
  const loadFrac = clamp(g.kw / io.ratedKw, 0, 2);
  g.dip = r3(approach(g.dip, 0, dt, 0.7));
  if (g.state === 'syncing') g.phaseDeg = turn(g.phaseDeg, g.slipHz, dt);
  else if (g.state === 'running_unloaded') {
    g.slipHz = 0.4;
    g.phaseDeg = turn(g.phaseDeg, 0.4, dt);
  } else g.slipHz = 0;

  if (g.state === 'warming') {
    // the ramp ends when its timer does, however fast the starter turned the engine
    const ticks = Math.round(g.timer / dt);
    g.speed = ticks <= 0 ? 1 : r4(g.speed + (1 - g.speed) / (ticks + 1));
    g.rpm = r1(ratedRpm * g.speed);
  } else {
    const toward = g.state === 'cranking' ? 0.1 : running ? 1 : 0;
    g.speed = r4(approach(g.speed, toward, dt, running ? 0.4 : 1.2));
    if (Math.abs(toward - g.speed) < 0.003) g.speed = toward;
    g.rpm = running ? r1(approach(g.rpm, ratedRpm * (g.speed - DIP_HZ * g.dip) + 30 * g.slipHz, dt, 0.4)) : r1(ratedRpm * g.speed);
  }
  g.hz = r2(g.rpm / 30);
  const atSpeed = g.rpm / ratedRpm;
  // the regulator lets the voltage follow the speed only while the engine runs up
  const held = g.state === 'warming' ? clamp(g.speed * 3 - 2, 0, 1) : 1;
  g.v = running ? Math.round(480 * held * (1 - DIP_V * g.dip)) : 0;
  g.oilPsi = r4(running ? approach(g.oilPsi, 52 + 10 * atSpeed + 4 * loadFrac, dt, 1) : g.state === 'cranking' ? approach(g.oilPsi, 14, dt, 0.8) : approach(g.oilPsi, 0, dt, 1.5));
  g.coolantC = r4(approach(g.coolantC, running ? 82 + 10 * loadFrac : 43, dt, running ? 240 : 900));
  g.battV = r4(approach(g.battV, g.state === 'cranking' ? 20.6 : running ? 28.1 : 27.2, dt, g.state === 'cranking' ? 0.3 : 4));
  // never rounded: a tick is 0.00003 h, and a sum that is rounded at each of them stands still
  if (running && atSpeed > 0.33) g.hours += dt / 3600;
  g.fuelLph = running ? Math.round(interp(gc.fuel_curve_lph, loadFrac)) : 0;
  if (g.fuelLph > 0) g.fuelPct = Math.max(0, g.fuelPct - ((g.fuelLph * dt) / 3600 / io.tankL) * 100);
  if (g.fuelPct <= 0 && running) shutdown(io, 'Out of fuel');
}
const turn = (deg: number, hz: number, dt: number) => r1(((((deg + 360 * hz * dt + 180) % 360) + 360) % 360) - 180);

/**
 * How far the full load at one stroke pulls a set of the right size down: 20 % of the voltage and
 * 10 % of the frequency, back within 6 s. These are the limits of performance class G2 in table 4 of
 * ISO 8528-5:2018. A smaller step dips in proportion.
 */
const DIP_V = 0.2;
const DIP_HZ = 0.1;

/** share of the rated speed from which a set that ran up can take load again */
const AT_SPEED = 0.94;

/**
 * Good enough for what it feeds: at rated speed and voltage. A load step does not change that. A set
 * dips no further than `DIP_V`, and the rectifier of a UPS takes an input of +15 % to -20 % (sources in
 * docs/SAFETY.md). A transfer switch rides through a dip as well.
 */
export const generatorGood = (g: GenState): boolean => GEN_RUNNING.includes(g.state) && g.state !== 'warming' && g.speed > AT_SPEED;
/** A shaft that turns has residual voltage at its terminals, long before the set is any use and until it stands still. */
export const generatorTurns = (g: GenState): boolean => g.speed > 0;

/** The load the bus takes from this generator this tick, and the dip of a load step. */
export function loadGenerator(g: GenState, kw: number, kva: number, ratedKw: number): void {
  const prev = g.kw;
  g.kw = r1(kw);
  g.kva = r1(kva);
  g.pf = g.kva > 0 ? r2(g.kw / g.kva) : 0;
  if (kw > prev) g.dip = r3(Math.min(1, g.dip + (kw - prev) / ratedKw));
}

/** A key at the controller. `act` writes the operator's action to the log. */
export function generatorCommand(io: GeneratorIo, key: 'auto' | 'start' | 'stop' | 'reset', act: (text: string) => void): GenResult {
  const gen = io.g;
  switch (key) {
    case 'auto':
      gen.mode = 'auto';
      gen.manualRun = false;
      gen.closeRefused = null;
      if (gen.state === 'off') gen.state = 'auto_standby';
      act('Set to automatic');
      return { ok: true };
    case 'start':
      if (GEN_FAILED.includes(gen.state)) return { ok: false, reason: 'Reset the alarm before starting' };
      gen.mode = 'manual';
      gen.manualRun = true;
      if (gen.state === 'off' || gen.state === 'auto_standby') {
        gen.state = 'start_delay';
        gen.timer = 0;
        gen.attempts = 0;
      }
      act('Started by hand, not in automatic now');
      return { ok: true };
    case 'stop':
      gen.mode = 'manual';
      gen.manualRun = false;
      io.cb.open();
      if (GEN_RUNNING.includes(gen.state)) {
        gen.state = 'cooldown';
        gen.timer = io.settings.cooldown_s;
      } else if (!GEN_FAILED.includes(gen.state)) gen.state = 'off';
      act('Stopped by hand, not in automatic now');
      return { ok: true };
    case 'reset': {
      if (!GEN_FAILED.includes(gen.state)) return { ok: false, reason: 'No alarm to reset' };
      gen.fts = false;
      gen.state = gen.mode === 'auto' ? 'auto_standby' : 'off';
      gen.shutdownCause = null;
      gen.attempts = 0;
      gen.lastResult = null;
      act('Alarm reset');
      return { ok: true };
    }
  }
}
