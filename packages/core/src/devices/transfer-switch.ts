/**
 * Open-transition automatic transfer switch: source sensing with pickup and dropout, the four
 * time delays (TDES engine start, TDNE normal to emergency, TDEN emergency to normal, TDEC
 * engine cooldown), the pass through neutral, automatic and manual modes and manual transfer.
 *
 * Pure and deterministic: no clock, no Math.random. The host gives the source readings and
 * sends the start signal on to its generators.
 */
import { r2 } from './math';

export interface AtsState {
  type: 'ats';
  mode: 'auto' | 'manual';
  position: 'normal' | 'emergency' | 'neutral';
  timer: { name: 'TDES' | 'TDNE' | 'TDEN' | 'TDEC' | 'XFER'; remaining: number } | null;
  s1V: number;
  s2V: number;
  s1Ok: boolean;
  s2Ok: boolean;
  /** engine start signal to the generators */
  startSignal: boolean;
  /** target position while passing through neutral */
  target: 'normal' | 'emergency' | null;
}

/** Time delays in seconds and the voltage window in percent of rating. */
export interface AtsSettings {
  tdes_s: number;
  tdne_s: number;
  tden_s: number;
  tdec_s: number;
  pickup_pct: number;
  dropout_pct: number;
}

export interface AtsResult {
  ok: boolean;
  reason?: string;
}

/** A source as the ATS senses it on one side. */
export interface AtsSource {
  live: boolean;
  v: number;
  hz: number;
}

/** What the ATS tells its host. Every call is for this ATS. */
export interface AtsEvents {
  log(kind: 'state', text: string): void;
}

export function initAts(): AtsState {
  return { type: 'ats', mode: 'auto', position: 'normal', timer: null, s1V: 480, s2V: 0, s1Ok: true, s2Ok: false, startSignal: false, target: null };
}

/**
 * Sense both sources (pickup going up, dropout going down, 110 % high limit,
 * rated frequency +-2 Hz).
 */
export function senseSources(a: AtsState, s1: AtsSource, s2: AtsSource, ratedV: number, ratedHz: number, st: AtsSettings): void {
  a.s1V = s1.live ? s1.v : 0;
  a.s2V = s2.live ? s2.v : 0;
  const okV = (en: AtsSource, wasOk: boolean) => {
    if (!en.live) return false;
    const pct = (en.v / ratedV) * 100;
    const lo = wasOk ? st.dropout_pct : st.pickup_pct;
    return pct >= lo && pct <= 110 && Math.abs(en.hz - ratedHz) <= 2;
  };
  a.s1Ok = okV(s1, a.s1Ok);
  a.s2Ok = okV(s2, a.s2Ok);
}

/** Start an open transition: neutral for 0.1 s, then the target source. */
export function beginTransfer(a: AtsState, to: 'normal' | 'emergency'): void {
  a.position = 'neutral';
  a.target = to;
  a.timer = { name: 'XFER', remaining: 0.1 };
}

/**
 * One tick of the ATS controller. Returns false on a tick spent passing through
 * neutral: then the start signal output to the generators holds (the host does
 * not send it on).
 */
export function stepAts(a: AtsState, st: AtsSettings, dt: number, ev: AtsEvents): boolean {
  if (a.timer) a.timer.remaining = Math.max(0, r2(a.timer.remaining - dt));

  if (a.timer?.name === 'XFER') {
    if (a.timer.remaining <= 0 && a.target) {
      a.position = a.target;
      a.target = null;
      a.timer = null;
      ev.log('state', a.position === 'emergency' ? 'Transferred to generator' : 'Retransferred to utility');
      if (a.position === 'normal' && a.startSignal) a.timer = { name: 'TDEC', remaining: st.tdec_s };
    }
    return false;
  }

  if (a.mode === 'auto') {
    if (a.position === 'normal') {
      if (!a.s1Ok) {
        if (!a.startSignal) {
          if (!a.timer || a.timer.name !== 'TDES') {
            a.timer = { name: 'TDES', remaining: st.tdes_s };
            ev.log('state', 'Utility loss detected');
          } else if (a.timer.remaining <= 0) {
            a.startSignal = true;
            a.timer = null;
            ev.log('state', 'Engine start signal sent');
          }
        } else if (a.s2Ok) {
          if (!a.timer || a.timer.name !== 'TDNE') a.timer = { name: 'TDNE', remaining: st.tdne_s };
          else if (a.timer.remaining <= 0) beginTransfer(a, 'emergency');
        } else if (a.timer?.name === 'TDNE' || a.timer?.name === 'TDEC') a.timer = null;
      } else {
        if (a.timer?.name === 'TDES' || a.timer?.name === 'TDNE') {
          a.timer = null;
          if (!a.startSignal) ev.log('state', 'Utility back within limits');
        }
        if (a.startSignal && (!a.timer || a.timer.name !== 'TDEC')) a.timer = { name: 'TDEC', remaining: st.tdec_s };
        if (a.timer?.name === 'TDEC' && a.timer.remaining <= 0) {
          a.startSignal = false;
          a.timer = null;
          ev.log('state', 'Engine cooldown done, start signal removed');
        }
      }
    } else if (a.position === 'emergency') {
      // a person moved it here: from now on the engines run because this switch needs them
      if (!a.startSignal && !a.s1Ok) {
        a.startSignal = true;
        a.timer = null;
        ev.log('state', 'Engine start signal sent');
      }
      if (a.s1Ok && a.s2Ok) {
        if (!a.timer || a.timer.name !== 'TDEN') {
          a.timer = { name: 'TDEN', remaining: st.tden_s };
          ev.log('state', 'Utility restored, retransfer timer started');
        } else if (a.timer.remaining <= 0) beginTransfer(a, 'normal');
      } else if (a.s1Ok && !a.s2Ok) {
        beginTransfer(a, 'normal');
      } else if (a.timer?.name === 'TDEN') {
        a.timer = null;
      }
    }
  }
  if (a.mode === 'manual') {
    // the normal source went away again while the engines were to stop
    if (!a.s1Ok && a.timer?.name === 'TDEC') a.timer = null;
    // transfer inhibit: the engines still start on a utility loss, only transfers wait for the operator
    if (!a.s1Ok && !a.startSignal) {
      if (!a.timer || a.timer.name !== 'TDES') {
        a.timer = { name: 'TDES', remaining: st.tdes_s };
        ev.log('state', 'Utility loss detected, transfer inhibited');
      } else if (a.timer.remaining <= 0) {
        a.startSignal = true;
        a.timer = null;
        ev.log('state', 'Engine start signal sent');
      }
    } else if (a.s1Ok && a.timer?.name === 'TDES') a.timer = null;
    else if (a.s1Ok && a.position === 'normal' && a.startSignal) {
      if (!a.timer || a.timer.name !== 'TDEC') a.timer = { name: 'TDEC', remaining: st.tdec_s };
      else if (a.timer.remaining <= 0) {
        a.startSignal = false;
        a.timer = null;
        ev.log('state', 'Engine cooldown done, start signal removed');
      }
    }
  }
  return true;
}

/** Automatic, or manual (transfers inhibited). A manual switch drops a running TDNE or TDEN. */
export function setMode(a: AtsState, manual: boolean, act: (text: string) => void): AtsResult {
  a.mode = manual ? 'manual' : 'auto';
  if (a.mode === 'manual' && a.timer && (a.timer.name === 'TDNE' || a.timer.name === 'TDEN')) a.timer = null;
  act(a.mode === 'auto' ? 'Set to automatic' : 'Set to manual, transfers inhibited');
  return { ok: true };
}

/** Manual transfer, in manual mode, to an available source only. */
export function manualTransfer(a: AtsState, to: 'normal' | 'emergency', act: (text: string) => void): AtsResult {
  if (a.mode !== 'manual') return { ok: false, reason: 'Set the ATS to manual before a manual transfer' };
  if (a.position === to) return { ok: false, reason: `Already on ${to === 'normal' ? 'utility' : 'generator'}` };
  const ok = to === 'normal' ? a.s1Ok : a.s2Ok;
  if (!ok) return { ok: false, reason: `Interlock: ${to === 'normal' ? 'utility' : 'generator'} source not available` };
  beginTransfer(a, to);
  act(`Manual transfer to ${to === 'normal' ? 'utility' : 'generator'}`);
  return { ok: true };
}
