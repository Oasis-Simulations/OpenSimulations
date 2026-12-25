import type { SwitchPos } from '@openline3d/core';
import type { NodeView, SessionState } from '@openline3d/session';
import { joined } from '../shared/critical/banks';
import { fills } from '../ups/banks';
import { inputSupplied, sideOf } from '../ups/head';
import type { BatteryReading } from './screen';
import type { BatteryProps } from './spec';

/**
 * How the lever of a breaker stands. Where nobody knows its position it rests in the middle, as a tripped
 * one does: that is neither on nor off, and the flag under it says NOT KNOWN.
 */
export function leverOf(view: Pick<NodeView, 'position' | 'positionKnown'> | undefined): { position: SwitchPos; known: boolean } {
  return view?.position && view.positionKnown ? { position: view.position, known: true } : { position: 'tripped', known: false };
}

/** What the monitor on the first cabinet shows. It never goes dark: it runs from the battery. */
export function readBattery(s: SessionState, id: string, p: Pick<BatteryProps, 'tag' | 'ups' | 'ways'>): BatteryReading {
  const { plant, views } = s;
  const state = p.ups ? plant.state.ups[p.ups] : undefined;
  const mode = state?.mode;
  // it also gives while the load goes back to the input step by step
  const gives = mode === 'battery' || (mode === 'inverter' && state!.walk < 1);
  const input = sideOf(s, p.ups ?? '', 'input');
  const hazy = !!p.ups && (views[p.ups]?.tone === 'unknown' || input === 'unknown');
  // a feed that does not know the battery leaves nothing to say about it, whatever its breaker does
  const lost = views[id]?.tone === 'unknown';
  const connected = lost ? null : joined(p.ways, plant);
  // a battery behind an open breaker keeps its charge, whatever the UPS does
  // after a gap in the feed it may have given power for a time that nobody knows
  const known = plant.chargeKnown(id) && (connected === false || (connected === true && !hazy));
  // tenths of a percent, so that a slow recharge still shows movement
  const charge = known ? Math.round((plant.state.soc[id] ?? 0) * 1000) / 10 : null;
  // a full battery is ready while the input is there; one that is not full charges only when the plant fills it
  const filled = !!p.ups && mode !== 'off' && inputSupplied(s, p.ups) && (charge === 100 || fills(s, p.ups));
  return {
    tag: p.tag,
    used: p.ups !== null,
    connected,
    ups: hazy ? null : gives ? 'discharge' : filled ? 'charge' : 'nothing',
    charge,
  };
}
