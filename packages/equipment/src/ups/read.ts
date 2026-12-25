import { UPS_HOLD_S } from '@openline3d/core';
import type { SessionState } from '@openline3d/session';
import { joined } from '../shared/critical/banks';
import { fills, waysOf } from './banks';
import { maybeBeside } from './beside';
import { inputSupplied, sideOf, type Shown } from './head';
import type { UpsReading } from './screen';
import type { UpsProps } from './spec';

/** What the display of a UPS shows at this moment. */
export function readUps(s: SessionState, id: string, p: Pick<UpsProps, 'facts' | 'bypass' | 'output'>): Shown<UpsReading> {
  const { plant, model, views } = s;
  const view = views[id];
  const sides = ['input', 'bypass', 'dc', 'load'].map((t) => sideOf(s, id, t));
  if (!view || sides.includes('unknown') || view.tone === 'unknown' || !view.positionKnown) return 'unknown';
  // with every supply off, a live output still has to be told
  if (!sides.includes('live')) return null;
  const [input, bypass, dc, load] = sides.map((x) => x === 'live') as [boolean, boolean, boolean, boolean];
  const state = plant.state.ups[id];
  const mode = state?.mode ?? 'off';
  const banks = [...waysOf(model, id)].map(([bat, ways]) => ({ id: bat, joined: joined(ways, plant) }));
  // a feed may not know a battery, or a breaker on the way to it: then nobody knows what is left either.
  // One that is parted for certain gives nothing, however full it is
  const lost = banks.filter((b) => b.joined !== false && (b.joined === null || views[b.id]?.tone === 'unknown' || !plant.chargeKnown(b.id)));
  // the same after a gap in the feed, when it may have given power for a time that nobody knows
  const inside = !banks.length && !plant.chargeKnown(id);
  const charge = lost.length || inside ? null : plant.upsCharge(id);
  // a time that rests on a typical battery is no reading: the document has to give the rating and the battery time
  const left = mode === 'battery' && charge !== null && !plant.batteryAssumed(id) ? plant.batteryMinutes(id) : null;
  const sol = s.solution.nodes[id]!;
  const beside = (sol.terminals.load?.sources ?? []).filter((x) => x !== id);
  const own = sol.terminals.load?.sources.includes(id);
  return {
    tag: p.facts.tag,
    mode,
    input,
    supply: input && sol.senses ? sol.senses.input : false,
    proof: Math.ceil(UPS_HOLD_S - (state?.ok ?? UPS_HOLD_S)),
    // in steps of 5, so that the glass is not drawn again for every frame; 100 only when it is all
    walk: Math.floor((state?.walk ?? 1) * 20) * 5,
    bypass,
    dc,
    load,
    twoFeeds: p.bypass !== null,
    parallel: !own ? null : beside.length ? (beside.every((x) => model.nodes.get(x)?.node.type === 'ups') ? 'ups' : 'bypass') : maybeBeside(s, id) ? 'maybe' : null,
    banks: Math.max(1, banks.length),
    banksIn: banks.length ? banks.filter((b) => b.joined && !lost.includes(b)).length : inside ? 0 : 1,
    banksLost: inside ? 1 : lost.length,
    charge: charge === null ? null : Math.round(charge * 100),
    ...(charge !== null && charge < 1 && inputSupplied(s, id) && !fills(s, id) && { held: true }),
    // tenths of a minute, then whole seconds
    minutes: left === null ? null : left < 1 ? Math.round(left * 60) / 60 : Math.round(left * 10) / 10,
    kw: view.kwKnown ? Math.round(view.kw) : null,
    pct: view.pct === null || !view.kwKnown ? null : Math.round(view.pct),
    volts: p.output ?? p.facts.volts,
  };
}
