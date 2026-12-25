import { SWITCHING, type Model } from '@openline3d/core';
import type { SessionState } from '@openline3d/session';
import { connected } from './batteries';
import { inputSupplied, sideOf, stateHead } from './head';
import { Hmi, UI } from './hmi';

export interface BatteryReading {
  tag: string;
  /** a UPS stands behind it in the document */
  used: boolean;
  /** every breaker between this battery and its UPS is closed; null when a feed does not know one of them, or the battery */
  connected: boolean | null;
  /** what the UPS does with its battery; null when nobody can tell */
  ups: 'discharge' | 'charge' | 'nothing' | null;
  /** 0..100, tenths of a percent; null when nobody can tell, since the charge follows from what the UPS did */
  charge: number | null;
}

/** Header of the display. It follows the breakers of this battery, not the DC bus it shares with others. */
export function batteryState(r: BatteryReading): { state: string; note: string | null; normal: boolean } {
  const empty = r.charge !== null && r.charge <= 0;
  // a battery holds voltage at every charge, so the display never says less
  const note = empty ? '0 %, terminals live' : null;
  if (!r.used) return { state: 'Not in use', note, normal: false };
  if (r.connected === null || (r.connected && r.ups === null)) return { state: 'State not known', note: note ?? 'Terminals live', normal: false };
  if (!r.connected) return { state: 'Breaker open', note: note ?? 'Terminals live', normal: false };
  // after a gap in a feed nobody knows how long it gave power
  if (r.charge === null)
    return r.ups === 'discharge' ? { state: 'Discharging', note: 'Charge not known', normal: false } : { state: 'Charge not known', note: 'Terminals live', normal: false };
  if (r.ups === 'discharge') return { state: empty ? 'Empty' : 'Discharging', note, normal: false };
  if (r.ups === 'charge') return r.charge < 100 ? { state: 'Charging', note, normal: true } : { state: 'Ready', note: null, normal: true };
  if (empty) return { state: 'Empty', note, normal: false };
  return { state: 'Not charging', note: null, normal: false };
}

export function drawBattery(g: CanvasRenderingContext2D, W: number, H: number, r: BatteryReading) {
  const s = new Hmi(g, W, H);
  const head = batteryState(r);
  stateHead(s, r.tag, head.state, head.note, head.normal);
  s.text('State of charge', 5, 17, 4.6, { c: UI.dim });
  const { charge } = r;
  s.text(charge === null ? '-' : `${charge === 100 || charge === 0 ? charge : charge.toFixed(1)} %`, 5, 30, 17, { bold: 700, max: 88 });
  // ten blocks, the last one part filled, all of them empty when nobody knows
  for (let i = 0; i < 10; i++) s.bar(5 + i * 9.1, 43, 7.9, 12, Math.min(1, Math.max(0, (charge ?? 0) / 10 - i)), head.normal ? UI.live : UI.warn);
}

/** What the monitor on the first cabinet shows. It never goes dark: it runs from the battery. */
export function readBattery(s: SessionState, id: string, p: { tag: string; ups: string | null; path: string[] }): BatteryReading {
  const { plant, views } = s;
  const state = p.ups ? plant.state.ups[p.ups] : undefined;
  const mode = state?.mode;
  // it also gives while the load goes back to the input step by step
  const gives = mode === 'battery' || (mode === 'inverter' && state!.walk < 1);
  const input = sideOf(s, p.ups ?? '', 'input');
  const hazy = !!p.ups && (views[p.ups]?.tone === 'unknown' || input === 'unknown');
  // a feed that does not know the battery leaves nothing to say about it, whatever its breaker does
  const lost = views[id]?.tone === 'unknown';
  const joined = !lost && p.path.every((b) => plant.positionKnown(b)) ? connected({ id, path: p.path }, plant.state.switches) : null;
  // a battery behind an open breaker keeps its charge, whatever the UPS does
  // after a gap in the feed it may have given power for a time that nobody knows
  const known = plant.chargeKnown(id) && (joined === false || (joined === true && !hazy));
  return {
    tag: p.tag,
    used: p.ups !== null,
    connected: joined,
    ups: hazy ? null : gives ? 'discharge' : mode !== 'off' && inputSupplied(s, p.ups ?? '') ? 'charge' : 'nothing',
    // tenths of a percent, so that a slow recharge still shows movement
    charge: known ? Math.round((plant.state.soc[id] ?? 0) * 1000) / 10 : null,
  };
}

/** The UPS that a battery supports, past breakers and DC buses. */
export function upsOf(model: Model, id: string, seen = new Set<string>()): string | null {
  for (const e of model.outgoing.get(id) ?? []) {
    const t = model.nodes.get(e.to)!.node.type;
    if (t === 'ups') return e.to;
    if ((!SWITCHING.has(t) && t !== 'bus') || seen.has(e.to)) continue;
    seen.add(e.to);
    const up = upsOf(model, e.to, seen);
    if (up) return up;
  }
  return null;
}
