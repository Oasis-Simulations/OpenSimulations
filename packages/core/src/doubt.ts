/**
 * What nobody knows, and for how long.
 *
 * The rule: an item is shown as dead only if it is dead in every history that fits what the feed has
 * said, as live only if it is live in every such history, and as unknown otherwise.
 *
 * How it is kept. The plant runs once, as if everything were still as it was last known. Beside it
 * this record says which automatic devices may have done something else. A device comes in when it is
 * about to act on something that is not certain. From then on it may stand in any state that it has. It
 * comes out in one way only: what it senses has been certain, and the same, for so long that the device
 * ends in one and the same state from every state it could have been in. The plant has sensed the same
 * for that time, so its own device stands there too. `packages/core/tests/doubt.test.ts` tries those
 * times from every state of the devices themselves.
 */
import type { Sure } from './solver';

/** Seconds after which a device stands in one state, whatever it did before. Each is a little longer than the longest way. */
export const SETTLES = {
  /** transfer switch, normal source lost: it calls for its generators */
  atsCalls: 2,
  /** normal source lost and the other one good: it stands on the other one */
  atsEmergency: 5,
  /** normal source good: it stands on it */
  atsNormal: 23,
  /** and it has stopped calling for its generators */
  atsAtRest: 55,
  /** a set that is called for runs at rated speed */
  genRuns: 24,
  /** and its breaker is closed, where it can close */
  genOnBus: 40,
  /** a set that is not called for stands still */
  genAtRest: 32,
} as const;

interface Timed {
  /** ticks for which `sees` has been certain and the same */
  n: number;
  /** what it did when it was last known, in words */
  was: string;
}
export interface AtsDoubt extends Timed {
  /** the normal source */
  sees: Sure;
  other: Sure;
  /** ticks for which both have been certain and the same */
  both: number;
  /** ticks for which the other source has certainly been good */
  o?: number;
  /** the position is certain. Only what it wants from its generators is not. */
  position: boolean;
  /** whether it calls for its generators */
  calls: Sure;
  /** a person moved it to this source, in manual, so that is where it stands once it has moved */
  moved?: 'normal' | 'emergency';
}
export interface GenDoubt extends Timed {
  /** whether it is called for */
  sees: Sure;
  /** ticks for which it has been called for and its breaker could close */
  closing: number;
  /** it runs at rated speed for certain. Only its breaker is in doubt. */
  runs: boolean;
}
export interface UpsDoubt extends Timed {
  /** its input */
  sees: Sure;
}
export interface MtmDoubt extends Timed {
  /** the two supplies, as text */
  sees: string;
  /** only what it did before the feed began is not known */
  begun?: boolean;
}

/** Part of the plant's state, so that saving and restoring never makes something certain that was not. */
export interface Doubt {
  ats: Record<string, AtsDoubt>;
  generators: Record<string, GenDoubt>;
  ups: Record<string, UpsDoubt>;
  sts: Record<string, { was: string }>;
  mtm: Record<string, MtmDoubt>;
  /**
   * Breakers that a controller may have moved. true: a person closed it while its generator stood
   * still, so that not even a stop of the set tells where it stands.
   */
  breakers: Record<string, boolean>;
  /** what the model took for granted until the feed spoke against it: utilities, positions that no feed gives, devices that are not in automatic */
  shaken: string[];
  /** items that the feed calls dead although the model found them live for certain */
  disputed: string[];
  /** items that the feed calls energized although nothing that was possible explained it: what the model took for granted is shaken because of them */
  against?: string[];
  /** least and most charge, 0..1, of a battery or of the battery inside a UPS */
  charge: Record<string, [number, number]>;
  /** how much lower the fuel of a generator may be than the plant says, in percent of the tank */
  fuel: Record<string, number>;
}

export const noDoubt = (): Doubt => ({ ats: {}, generators: {}, ups: {}, sts: {}, mtm: {}, breakers: {}, shaken: [], disputed: [], charge: {}, fuel: {} });
export const isEmpty = (d: Doubt): boolean => Object.values(d).every((x: object) => (Array.isArray(x) ? !x.length : !Object.keys(x).length));

/** One of them certainly: true. None of them certainly: false. */
export function anyOf(xs: readonly Sure[]): Sure {
  return xs.includes(true) ? true : xs.includes(null) ? null : false;
}
