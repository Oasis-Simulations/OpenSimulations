/** Which tags stay when there is no room for all of them. */
import type { Shown } from './tones';

/**
 * Weight of the tag of a unit in the overview, by its part in the power path: where power comes from,
 * where it is shared out, what keeps it up, what changes its voltage, and then everything it feeds.
 */
const ROLE: Readonly<Record<string, number>> = {
  'utility-service': 1000,
  generator: 1000,
  'mv-switchgear': 900,
  'lv-switchgear': 900,
  ats: 850,
  ups: 850,
  switchboard: 800,
  sts: 700,
  'padmount-transformer': 600,
  'dry-transformer': 600,
  mcc: 500,
  'bypass-cabinet': 400,
  pdu: 400,
  panelboard: 350,
  rpp: 300,
  'battery-cabinet': 250,
};
const REST = 100;
/** From here up a tag also goes further off, with a line to its unit, before it is left out. */
export const FIRST = 700;
export const roleOf = (kind: string | undefined) => (kind ? (ROLE[kind] ?? REST) : REST);

/** the selection, then what somebody has reported locks on, then what the pointer is on */
export const SELECTED = 5000;
export const LOCKED = 4000;
export const HOVERED = 3000;
/** what a feed says something about */
export const FED = 1500;

export function hasFeed(v: Pick<Shown, 'lockCount' | 'label' | 'conflict' | 'from'>): boolean {
  return v.lockCount > 0 || !!v.label || !!v.conflict || v.from === 'feed';
}

/** Something that nobody may miss, and that the tag of its lineup does not say. */
export const hasNews = (v: Pick<Shown, 'lockCount' | 'label' | 'conflict'> | null): boolean => !!v && (v.lockCount > 0 || !!v.label || !!v.conflict);

/** -1 for an item that has no tag now. `size` breaks a tie between two of the same rank. */
export function weightOf(v: Shown | null, q: { selected: boolean; hovered: boolean; named: boolean; kind?: string; size: number }): number {
  const base = q.selected ? SELECTED : v && v.lockCount > 0 ? LOCKED : q.hovered ? HOVERED : v && hasFeed(v) ? FED : q.named ? roleOf(q.kind) : -1;
  if (base < 0) return -1;
  return base + (v?.conflict ? 300 : 0) + Math.min(90, q.size * 10);
}
