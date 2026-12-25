import type { Model } from '@openline3d/core';

/**
 * Phases of an item for its plate: null when nobody gave them. The model takes three where nothing says
 * how many there are. That is good enough to work out a current, and it is no fact to print.
 */
export function phasesOf(model: Model, id: string): 1 | 3 | null {
  const n = model.nodes.get(id)!;
  return n.phases === 1 ? 1 : (n.rating.phases ?? null);
}
/** A supply as a plate prints it: "480 V, 3 phase, 60 Hz". */
export const supplyWords = (volts: string, phases: 1 | 3 | null, hz: number) => [volts, phases && `${phases} phase`, `${hz} Hz`].filter(Boolean).join(', ');
