/** What the plan could not meet, and what it took for granted, in words for the person who reads the room. */
import type { RoomDraft } from './rooms';
import type { Flow, Item } from './items';
import { saysRoof } from './open';
import { abroad, PANIC_AMPS } from './rules';

export interface PlanNote {
  /** name of the rule, always the same for the same kind of note */
  id: string;
  /** `warning`: look at this twice. `info`: what the plan assumes. */
  severity: 'warning' | 'info';
  text: string;
  /** keys of the units it is about, each the id of a node or an assembly */
  units: string[];
}

/** What feeds a unit without a transfer switch in between: the utility, generators, or both. */
function sourcesOf(it: Item, flow: Flow, byKey: ReadonlyMap<string, Item>): { utility: boolean; generator: boolean } {
  const out = { utility: false, generator: false };
  const seen = new Set<string>();
  const stack = [it.key];
  while (stack.length) {
    const k = stack.pop()!;
    if (seen.has(k)) continue;
    seen.add(k);
    const { base } = byKey.get(k)!.req;
    if (base === 'utility-service') out.utility = true;
    else if (base === 'generator') out.generator = true;
    // from here on it is fed by both, and which of them is a matter of the moment
    else if (base === 'ats' || base === 'sts') out.utility = out.generator = true;
    else stack.push(...flow.up.get(k)!);
  }
  return out;
}
const LINEUPS = new Set(['mv-switchgear', 'lv-switchgear', 'switchboard', 'panelboard']);
/** Lineups that only the utility feeds and lineups that only generators feed, side by side in one room. */
function mixed(room: Item[], flow: Flow, byKey: ReadonlyMap<string, Item>): [normal: Item[], standby: Item[]] | null {
  const gear = room.filter((it) => LINEUPS.has(it.req.base)).map((it) => ({ it, from: sourcesOf(it, flow, byKey) }));
  const standby = gear.filter((g) => g.from.generator && !g.from.utility).map((g) => g.it);
  const normal = gear.filter((g) => g.from.utility && !g.from.generator).map((g) => g.it);
  if (!standby.length || !normal.length) return null;
  // the lineup that the service lands on speaks for what it feeds
  const depth = Math.min(...normal.map((it) => it.depth));
  return [normal.filter((it) => it.depth === depth), standby];
}
const names = (items: Item[]) => items.map((it) => it.tag).join(' and ');

const keys = (items: Item[]) => items.map((it) => it.key);

export function assumptions(items: Item[], drafts: RoomDraft[], sides: string[], twoWays: Item[], flow: Flow): PlanNote[] {
  const out: PlanNote[] = [];
  const say = (id: string, text: string, units: string[] = []) => out.push({ id, severity: 'info', text, units });
  const inside = items.filter((it) => drafts.some((d) => !d.outdoor && d.items.includes(it)));
  const of = (job: RoomDraft['job']) => drafts.filter((d) => d.job === job).flatMap((d) => d.items);
  const elsewhere = items.length ? abroad(items[0]!.req.ctx.model.doc) : null;
  if (inside.length && elsewhere)
    out.push({
      id: 'other-country',
      severity: 'warning',
      text: `This plant has ${elsewhere}, so it probably stands outside the United States. The room was laid out by US rules all the same: the working space, the doors and the article numbers in this list come from the NEC and other US codes. Local rules differ. Have the room checked against them.`,
      units: [],
    });
  if (inside.length)
    say(
      'working-space',
      `Working space follows the depth tables of NEC 110.26 and 110.34${elsewhere ? ', which are US rules' : ''}. Voltage to ground is worked out for a solidly grounded wye system.`,
    );
  const unknown = inside.filter((it) => !it.volts && it.req.base !== 'battery-cabinet' && it.live);
  if (unknown.length) say('voltage-unknown', 'No voltage is known for some units. Their working space is that of a 480 V system.', keys(unknown));
  if (twoWays.length)
    say('two-entrances', 'Rooms with gear over 1.83 m wide that is rated 1200 A or more, or above 1000 V, have two entrances (NEC 110.26(C)(2) and 110.33(A)).', keys(twoWays));
  const panic = inside.filter((it) => it.live && it.amps >= PANIC_AMPS);
  if (panic.length)
    say('panic-hardware', 'Personnel doors within 7.6 m of gear rated 800 A or more must open in the direction of egress and need panic hardware (NEC 110.26(C)(3)).', keys(panic));
  if (sides.length) say('side-wall', `Sides ${sides.join(' and ')} have electrical rooms with a wall between them. The fire rating of that wall is for the design team.`);
  const byKey = new Map(items.map((it) => [it.key, it]));
  for (const d of drafts) {
    const both = d.outdoor ? null : mixed(d.items, flow, byKey);
    if (!both) continue;
    const [normal, standby] = both;
    say(
      'normal-with-emergency',
      `${names(normal)} on the utility and ${names(standby)} on the generators stand in one room. Rules for emergency systems may ask for a separate room, for example NFPA 110 for a level 1 system. Check this before you rely on the arrangement.`,
      keys([...normal, ...standby]),
    );
  }
  const packed = drafts.filter((d) => !d.outdoor && d.items.some((it) => it.req.base === 'ups') && d.items.some((it) => it.req.base === 'battery-cabinet'));
  if (packed.length)
    say(
      'batteries-with-ups',
      'Batteries stand in the same room as their UPS. Check the limits on stored energy, ventilation and separation for the chosen battery.',
      keys(packed.flatMap((d) => d.items.filter((it) => it.req.base === 'battery-cabinet'))),
    );
  const up = of('roof');
  if (up.length)
    say(
      'roof-units',
      'The room shows the switches at the rooftop equipment on a strip of the roof. The equipment itself is not drawn, and its real place on the roof is not in the drawing.',
      keys(up),
    );
  const below = items.filter((it) => saysRoof(it) && !up.includes(it));
  if (below.length) say('roof-units-below', 'The drawing puts these units on the roof. The room shows them at ground level.', keys(below));
  const bays = of('parking');
  if (bays.length) say('charger-bays', 'Vehicle chargers stand at parking bays beside the building. The drawing does not give their place.', keys(bays));
  const yard = drafts.filter((d) => d.outdoor && d.job !== 'roof' && d.job !== 'parking').flatMap((d) => d.items);
  if (yard.length && inside.length) say('yard-distance', 'Units in the yards stand at least 3 m from the building. The utility and the fire code may ask for more.', keys(yard));
  return out;
}
