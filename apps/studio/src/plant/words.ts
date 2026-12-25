import type { GenState, AtsState, Model } from '@openline3d/core';
import type { NodeView, Tone } from '@openline3d/session';

/** "a", "a and b", "a, b and c"; a long list ends with a count. */
export function list(items: readonly string[], max = 3): string {
  const shown = items.length > max ? [...items.slice(0, max), `${items.length - max} more`] : items;
  return shown.length < 2 ? (shown[0] ?? '') : `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
}

export const tagOf = (model: Model, id: string) => model.nodes.get(id)?.tag ?? model.assemblies.get(id)?.tag ?? id;

/** The tag of an item or a cabinet, and both ends of a connection. */
export function nameOf(model: Model, id: string): string {
  const e = model.edges.get(id);
  return e ? `${tagOf(model, e.from)} to ${tagOf(model, e.to)}` : tagOf(model, id);
}

/** The one word for a side that is live because power comes to it from behind. The room and the drawing say the same. */
export const BACKFED = 'Backfed from the load side';
/** The mark of an item. One that is live on its load side only, from behind, has the mark and the colour of a backfed one, as on the drawing. */
export const markOf = (v: Pick<NodeView, 'tone' | 'loadBackfed' | 'lineState'>): Tone => (v.tone === 'split' && v.loadBackfed && v.lineState !== 'live' ? 'backfeed' : v.tone);

export const GEN_WORDS: Record<GenState['state'], string> = {
  off: 'Off',
  auto_standby: 'Standing by in automatic',
  start_delay: 'Start delay',
  cranking: 'Cranking',
  rest: 'Resting between start attempts',
  warming: 'Running up to speed',
  running_unloaded: 'Running, breaker open',
  syncing: 'Synchronizing to the bus',
  on_bus: 'Running, on the bus',
  cooldown: 'Cooling down',
  fail_to_start: 'Failed to start',
  shutdown_alarm: 'Shut down on an alarm',
  e_stop: 'Emergency stop',
};

export const ATS_TIMERS: Record<NonNullable<AtsState['timer']>['name'], string> = {
  TDES: 'Engine start in',
  TDNE: 'To generator in',
  TDEN: 'Back to utility in',
  TDEC: 'Engine stop in',
  XFER: 'Between sources',
};

export const UPS_WORDS = { inverter: 'On inverter', battery: 'On battery', bypass: 'On bypass', off: 'Inverter off' } as const;

export const POSITION_WORDS = { open: 'Open', closed: 'Closed', tripped: 'Tripped', 'racked-out': 'Racked out' } as const;

export const PORT_WORDS: Record<string, string> = {
  normal: 'normal',
  emergency: 'emergency',
  s1: 'source 1',
  s2: 'source 2',
  input: 'input',
  bypass: 'bypass',
  dc: 'battery',
  feedA: 'cord A',
  feedB: 'cord B',
};

/** Seconds of plant time as m:ss.s */
export function clockText(t: number): string {
  const m = Math.floor(t / 60);
  return `${m}:${(t - m * 60).toFixed(1).padStart(4, '0')}`;
}

export function ageText(s: number): string {
  if (s < 1) return 'now';
  if (s < 90) return `${Math.round(s)} s ago`;
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

/** Why nobody can pause the model or run it faster now. */
export const PACED = 'The live feed sets the pace: the model runs in real time, so that it keeps up with the site. Pause and speed work again when the feed has ended.';
