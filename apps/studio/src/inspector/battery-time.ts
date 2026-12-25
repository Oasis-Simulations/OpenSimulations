/** What a panel may say about a battery, and the time in words. The numbers are the plant's own; the rule is the one of the displays in the room. */
import { SWITCHING, type Model, type Plant } from '@openline3d/core';
import type { SessionState } from '@openline3d/session';

/** Units that carry their load from a battery now. One of which nobody knows what it does is not among them. */
export const onBattery = (plant: Plant): string[] => Object.entries(plant.state.ups).flatMap(([id, u]) => (u.mode === 'battery' && plant.positionKnown(id) ? [id] : []));
/** Units that may do so: nobody knows, and their input is not there for certain. */
export const maybeOnBattery = (plant: Plant): string[] =>
  Object.entries(plant.state.ups).flatMap(([id, u]) => (u.want !== 'off' && !plant.positionKnown(id) && plant.solution.nodes[id]!.senses?.input !== true ? [id] : []));

interface Bank {
  id: string;
  /** every breaker between it and the UPS */
  path: readonly string[];
}
const banks = new WeakMap<Model, Map<string, Bank[]>>();
/** The batteries behind each UPS, past breakers and DC buses. A UPS with its battery inside has none. */
function banksOf(model: Model): Map<string, Bank[]> {
  const had = banks.get(model);
  if (had) return had;
  const all = new Map<string, Bank[]>();
  const walk = (id: string, path: readonly string[], seen: ReadonlySet<string>): Bank[] => {
    const { type } = model.nodes.get(id)!.node;
    if (type === 'battery') return [{ id, path }];
    if (seen.has(id) || (type !== 'bus' && !SWITCHING.has(type))) return [];
    const on = SWITCHING.has(type) ? [...path, id] : path;
    return model.incoming.get(id)!.flatMap((e) => walk(e.from, on, new Set([...seen, id])));
  };
  for (const { node } of model.nodes.values())
    if (node.type === 'ups')
      all.set(
        node.id,
        model.links.filter((l) => l.b === `${node.id}#dc`).flatMap((l) => walk(l.edge.from, [], new Set())),
      );
  banks.set(model, all);
  return all;
}

export interface BatteryFacts {
  /** `apart`: a breaker on the way is known to be open. `unknown`: nobody knows whether it can give power, or how full it is */
  is: 'joined' | 'apart' | 'unknown';
  /** the open breakers of a battery that is apart */
  open: string[];
  /** 0..1, or null when nobody knows */
  charge: number | null;
  minutes: number | null;
  /** the one-line does not describe this battery, so the minutes are those of a typical one */
  typical: boolean;
}
/**
 * What is known of the battery of a UPS, or of one battery that is drawn. A battery behind a breaker
 * that is known to be open is apart, whatever its charge is. For one that is joined, or may be, every
 * doubt counts: its own state, a breaker on the way, what the UPS did, and what it gave in a gap of a feed.
 */
export function batteryOf({ model, plant, views }: Pick<SessionState, 'model' | 'plant' | 'views'>, id: string): BatteryFacts {
  const at = plant.state.switches;
  const all = banksOf(model);
  const isUps = !!plant.state.ups[id];
  const mine = isUps ? all.get(id)! : [...all.values()].flat().filter((b) => b.id === id);
  const shut = (b: Bank) => b.path.filter((x) => plant.positionKnown(x) && at[x] !== 'closed');
  const ups = isUps ? id : [...all].find(([, list]) => list.some((b) => b.id === id))?.[0];
  const typical = plant.batteryAssumed(id);
  const sure = (x: string) => views[x]!.tone !== 'unknown' && plant.chargeKnown(x, true);
  /** a typical battery has a time, and says so, but no charge that anybody should read as one of the real battery */
  const charge = (x: string, now: number | null | undefined) => (plant.chargeKnown(x) ? (now ?? null) : null);
  const open = [...new Set(mine.flatMap(shut))];
  if (mine.length && mine.every((b) => shut(b).length)) return { is: 'apart', open, charge: !isUps && sure(id) ? charge(id, plant.state.soc[id]) : null, minutes: null, typical };
  const tied = mine.filter((b) => !shut(b).length);
  const known =
    (!ups || (plant.positionKnown(ups) && views[ups]!.tone !== 'unknown')) &&
    (mine.length ? tied.every((b) => sure(b.id) && b.path.every((x) => plant.positionKnown(x))) : sure(id));
  if (!known) return { is: 'unknown', open, charge: null, minutes: null, typical };
  return { is: 'joined', open, charge: charge(id, isUps ? plant.upsCharge(id) : plant.state.soc[id]), minutes: ups ? plant.batteryMinutes(id) : null, typical };
}

/** The same for a battery that is not in use: how long it would last at this load. */
export const wouldLast = (m: number | null): string => (m === null ? 'not known' : minutesText(m).replace(/ left$/, ''));

/** The shortest form, for the status bar. A time that rests on a typical battery says so wherever it stands. */
export const timeLeft = ({ minutes, typical }: Pick<BatteryFacts, 'minutes' | 'typical'>): string =>
  `${minutesText(minutes).replace(/^about | left$/g, '')}${typical && minutes !== null ? ', typical' : ''}`;

/** "about 14 min left". Seconds only in the last minute, since the model is no better than that. */
export function minutesText(m: number | null): string {
  if (m === null) return 'time left not known';
  if (m <= 0) return 'battery empty';
  if (m < 1) return `about ${Math.max(1, Math.round(m * 60))} s left`;
  if (m < 10) return `about ${m.toFixed(1)} min left`;
  if (m < 600) return `about ${Math.round(m)} min left`;
  return 'more than 10 hours left';
}
