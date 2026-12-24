import type { CommandResult } from '../plant';
import { r3 } from './math';

export interface AtsSettings {
  tdes_s: number;
  tdne_s: number;
  tden_s: number;
  tdec_s: number;
  pickup_pct: number;
  dropout_pct: number;
}

export interface AtsSource {
  live: boolean;
  v: number;
  hz: number;
}

type Input = 'normal' | 'emergency';
type Delay = 'TDES' | 'TDNE' | 'TDEN' | 'TDEC';

export interface AtsState {
  mode: 'auto' | 'manual';
  position: Input | 'neutral';
  target: Input | null;
  timer: { name: Delay | 'XFER'; remaining: number } | null;
  startSignal: boolean;
  s1Ok: boolean;
  s2Ok: boolean;
  s1V: number;
  s2V: number;
}

export function initAts(): AtsState {
  return {
    mode: 'auto',
    position: 'normal',
    target: null,
    timer: null,
    startSignal: false,
    s1Ok: false,
    s2Ok: false,
    s1V: 0,
    s2V: 0,
  };
}

/** Voltage has separate pickup and dropout thresholds. We assume a fixed 5% frequency window. */
export function senseSources(a: AtsState, normal: AtsSource, emergency: AtsSource, volts: number, hz: number, settings: AtsSettings): void {
  const good = (source: AtsSource, wasGood: boolean) => {
    const threshold = (volts * (wasGood ? settings.dropout_pct : settings.pickup_pct)) / 100;
    return source.live && source.v >= threshold && Math.abs(source.hz - hz) <= 0.05 * hz;
  };
  a.s1Ok = good(normal, a.s1Ok);
  a.s2Ok = good(emergency, a.s2Ok);
  a.s1V = normal.v;
  a.s2V = emergency.v;
}

const sourceName = (input: Input) => (input === 'normal' ? 'utility' : 'generator');

/** Both contacts stay open for an assumed 0.3 s. Once the switch starts moving, it finishes that stroke. */
function transfer(a: AtsState, target: Input): void {
  a.position = 'neutral';
  a.target = target;
  a.timer = { name: 'XFER', remaining: 0.3 };
}

export function setMode(a: AtsState, manual: boolean, log: (text: string) => void): CommandResult {
  const mode = manual ? 'manual' : 'auto';
  if (mode === a.mode) return { ok: false, reason: `Switch is already in ${mode}` };
  a.mode = mode;
  // Manual mode stops automatic transfers. The engine call still follows loss of normal power.
  if (a.timer?.name === 'TDEN' || a.timer?.name === 'TDNE') a.timer = null;
  log(manual ? 'Set to manual' : 'Set to automatic');
  return { ok: true };
}

export function manualTransfer(a: AtsState, to: Input, log: (text: string) => void): CommandResult {
  if (a.mode !== 'manual') return { ok: false, reason: 'Transfer switch is in automatic' };
  if (a.position === 'neutral') return { ok: false, reason: 'Transfer already in progress' };
  if (a.position === to) return { ok: false, reason: `Already on ${sourceName(to)}` };
  if (!(to === 'normal' ? a.s1Ok : a.s2Ok)) return { ok: false, reason: `Interlock: ${sourceName(to)} source not available` };
  transfer(a, to);
  log(`Manual transfer to ${sourceName(to)}`);
  return { ok: true };
}

/** Pick the delay afresh each tick. A brief recovery cancels a pending start, and a new loss cancels a pending stop. */
function delay(a: AtsState): Delay | null {
  if (!a.s1Ok) {
    if (!a.startSignal) return 'TDES';
    if (a.mode === 'auto' && a.position === 'normal' && a.s2Ok) return 'TDNE';
  } else if (a.position === 'emergency') {
    if (a.mode === 'auto') return 'TDEN';
  } else if (a.startSignal) return 'TDEC';
  return null;
}

export function stepAts(a: AtsState, settings: AtsSettings, dt: number, io: { log: (kind: 'state', text: string) => void }): void {
  if (a.timer?.name === 'XFER') {
    a.timer.remaining = r3(a.timer.remaining - dt);
    if (a.timer.remaining <= 0) {
      a.position = a.target!;
      a.target = null;
      a.timer = null;
      io.log('state', `Transferred to ${sourceName(a.position)}`);
    }
    return;
  }

  const next = delay(a);
  if (!next) {
    a.timer = null;
    return;
  }
  if (next !== a.timer?.name) {
    const seconds = { TDES: settings.tdes_s, TDNE: settings.tdne_s, TDEN: settings.tden_s, TDEC: settings.tdec_s };
    a.timer = { name: next, remaining: seconds[next] };
  }
  a.timer.remaining = r3(a.timer.remaining - dt);
  // Skip the wait for normal to stabilize if emergency power also failed.
  if (a.timer.remaining > 0 && !(next === 'TDEN' && !a.s2Ok)) return;
  a.timer = null;
  if (next === 'TDES' || next === 'TDEC') {
    a.startSignal = next === 'TDES';
    io.log('state', a.startSignal ? 'Generator start requested' : 'Generator start request cleared');
  } else {
    transfer(a, next === 'TDNE' ? 'emergency' : 'normal');
  }
}
