import { Hmi, UI } from '../shared/critical/hmi';
import { stateHead } from '../ups/head';

export interface BatteryReading {
  tag: string;
  /** a UPS stands behind it in the document */
  used: boolean;
  /** every breaker on a way between this battery and its UPS is closed; null when a feed does not know one of them, or the battery */
  connected: boolean | null;
  /** what the UPS does with its battery: `charge` keeps a full one ready and fills another; null when nobody can tell */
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
