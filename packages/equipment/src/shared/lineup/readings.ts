/** What meters, trip units, relays, flags and lamps of a lineup show. Plain data, so that a test can read it without a canvas. */
import { volts, type NodeInfo, type SwitchPos } from '@openline3d/core';
import type { NodeView, Side } from '@openline3d/session';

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
/** The figures of a view as a display prints them: it is drawn again when this changes. */
export const figuresOf = (v: Seen) => `${load(v).join(' ')} ${v.pct === null ? '' : Math.round(v.pct)}`;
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

/** What a lamp group tells. `null`: all dark. */
export type Lit = SwitchPos | 'unknown' | null;
/** Which lamp of a breaker is lit. None without control power or with the breaker withdrawn. */
export function lampsLit(l: { supply: Side; pos: SwitchPos; known: boolean } | undefined, battery = false): Lit {
  if (!l) return null;
  if (!l.known) return 'unknown';
  if (l.pos === 'racked-out') return null;
  if (!battery && l.supply !== 'live') return l.supply === 'dead' ? null : 'unknown';
  return l.pos;
}
/** The words of a position flag. */
export const flagOf = (l: { pos: SwitchPos; known: boolean; on: number }): 'closed' | 'open' | 'tripped' | 'racked-out' | 'not-known' =>
  !l.known ? 'not-known' : l.pos === 'racked-out' ? 'racked-out' : l.pos === 'tripped' ? 'tripped' : l.on > 0.75 ? 'closed' : 'open';
