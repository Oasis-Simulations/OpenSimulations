import type { LoadKind } from '@openline3d/core';
import { inch } from '../shared/resolve';
import { HUB } from '../disconnect/sizes';

export type LoadForm = 'relay' | 'ev-wall' | 'ev-post' | 'elevator' | 'bank' | 'roof' | 'junction';

export interface LoadSize {
  form: LoadForm;
  /** the enclosure itself */
  W: number;
  H: number;
  D: number;
  /** bottom of the enclosure above the floor; 0 when it stands on it */
  y0: number;
  /** relays in a lighting panel, or cabinets in a load bank */
  count: number;
}

/** Lighting relay panels, inches: relays, width, height. All 4 11/32 deep. */
const RELAY: readonly (readonly [number, number, number])[] = [
  [8, 13, 13],
  [24, 20, 34],
  [48, 20, 54],
];
/** One 20 A relay on a 277 V circuit loaded to 80 percent. */
const KW_PER_RELAY = 4.4;

/** Plain screw-cover boxes, inches: amperes, width, height, depth. Common catalogue sizes, no single source. */
const JUNCTION: readonly (readonly [number, number, number, number])[] = [
  [60, 12, 12, 6],
  [200, 18, 18, 8],
  [400, 24, 24, 8],
  [800, 30, 36, 10],
  [Infinity, 36, 48, 12],
];

const TOP = 1.75;
const standing = (form: LoadForm, W: number, H: number, D: number, count = 1): LoadSize => ({ form, W, H, D, y0: 0, count });
const hung = (form: LoadForm, W: number, H: number, D: number, top = TOP, count = 1): LoadSize => ({ form, W, H, D, y0: Math.max(0.15, top - H), count });

/** 50 kW charger: the body, the cable arms beside it, and the room its connectors and cables take in front. */
export const SLIM = { w: 0.653, d: 0.235, arm: 0.075, reach: 0.17 };
/** What the coiled cable of a small charger takes beside and in front of its box. */
const COIL = { w: 0.32, reach: 0.12 };
/** Strut stand of a box that has no wall behind it. */
const STAND = { w: 0.6, d: 0.6 };

/** Width and depth of everything that is drawn, and how far behind the middle the enclosure sits. */
export function outline(s: LoadSize): { W: number; D: number; back: number } {
  if (s.form === 'ev-wall') return { W: COIL.w, D: s.D + COIL.reach, back: -COIL.reach / 2 };
  if (s.form === 'roof' && s.y0 > 0) return { W: Math.max(s.W, STAND.w), D: Math.max(s.D, STAND.d), back: 0 };
  return { W: s.W, D: s.D, back: 0 };
}

const BANK_GAP = 0.12;
/** Width of one load bank cabinet in a row of `count`. */
export const bankWidth = (s: LoadSize) => (s.W - (s.count - 1) * BANK_GAP) / s.count;
export const bankX = (s: LoadSize, i: number) => (i - (s.count - 1) / 2) * (bankWidth(s) + BANK_GAP);

export function loadSizeFor(kind: LoadKind | undefined, kw: number | null, amps: number | null, roof: boolean): LoadSize {
  if (kind === 'lighting') {
    const r = RELAY.find((x) => (kw ?? 50) <= x[0] * KW_PER_RELAY) ?? RELAY[2]!;
    return hung('relay', inch(r[1]), inch(r[2]), inch(4 + 11 / 32), TOP, r[0]);
  }
  if (kind === 'ev-charger') {
    if ((kw ?? 19.2) <= 19.2) return hung('ev-wall', 0.23, 0.4, 0.125, 1.5);
    return (kw ?? 0) <= 50 ? standing('ev-post', SLIM.w + 2 * SLIM.arm, 1.967, SLIM.d + SLIM.reach) : standing('ev-post', 1.133, 2.024, 0.896);
  }
  if (kind === 'elevator') return standing('elevator', inch(30), inch(66.25), inch(19.5));
  if (kind === 'load-bank') {
    if ((kw ?? 500) <= 250) return standing('bank', inch(36), inch(56), inch(43));
    // more than 1000 kW is several cabinets under one controller
    const n = Math.min(4, Math.ceil((kw ?? 500) / 1000));
    return standing('bank', n * inch(46) + (n - 1) * BANK_GAP, inch(85), inch(58), n);
  }
  const j = JUNCTION.find((x) => (amps ?? 0) <= x[0])!;
  return hung(roof ? 'roof' : 'junction', inch(j[1]), inch(j[2]), inch(j[3]), 1.6);
}

/** Conduit stub on top of a box, by amperes. */
export const stub = HUB;
