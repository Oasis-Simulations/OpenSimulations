/** What is live in a lineup, in words. The state itself comes from the session: `groups`. */
import type { AssemblyInfo, Model } from '@openline3d/core';
import type { GroupView, NodeView } from '@openline3d/session';
import { BACKFED, list, tagOf } from '../plant/words';

export function groupWord(g: Pick<GroupView, 'tone'>): string {
  switch (g.tone) {
    case 'live':
      return 'Live';
    case 'backfeed':
      return 'Backfed';
    case 'split':
      return 'Partly live';
    case 'unknown':
      return 'Unknown';
    case 'dead':
      return 'De-energized in the model';
  }
}

/** One sentence for each thing a person in front of a partly live lineup has to know: which bus, and which open device has a live side. */
export function lineupReason(model: Model, a: AssemblyInfo, views: Readonly<Record<string, NodeView>>, g: Pick<GroupView, 'tone'>, undrawn: readonly string[] = []): string[] {
  if (!a.buses.length && !a.devices.length) return ['The one-line shows nothing inside it.'];
  const tags = (ids: readonly string[]) => list(ids.map((id) => tagOf(model, id)));
  const out: string[] = [];
  const buses = (tone: (v: NodeView) => boolean) => a.buses.filter((id) => tone(views[id]!));
  const liveBus = buses((v) => v.tone === 'live' || v.tone === 'backfeed' || v.tone === 'split');
  const unknownBus = buses((v) => v.tone === 'unknown');
  const deadBus = buses((v) => v.tone === 'dead');
  const be = (ids: readonly string[]) => (ids.length === 1 ? 'is' : 'are');
  const bus = (ids: readonly string[]) => (a.buses.length === 1 ? 'The bus' : tags(ids));
  if (g.tone === 'split' || unknownBus.length) {
    if (liveBus.length) out.push(`${bus(liveBus)} ${be(liveBus)} live.`);
    if (unknownBus.length) {
      // the drawing leaves the source out: that is another thing than a feed that is silent
      const bare = unknownBus.filter((id) => undrawn.includes(id));
      const rest = unknownBus.filter((id) => !undrawn.includes(id));
      if (rest.length) out.push(`${bus(rest)} ${be(rest)} unknown.`);
      if (bare.length)
        out.push(`No source is drawn for ${a.buses.length === 1 ? 'the bus' : tags(bare)}, so nobody knows whether ${bare.length === 1 ? 'it is' : 'they are'} live.`);
    }
    if (deadBus.length) out.push(`${bus(deadBus)} ${be(deadBus)} de-energized.`);
  }
  // with every bus live, a live side of an open feeder is no news
  if (g.tone === 'split' && liveBus.length < a.buses.length) {
    const onlyLine = a.devices.filter((id) => views[id]!.lineState === 'live' && views[id]!.loadState !== 'live');
    const onlyLoad = a.devices.filter((id) => views[id]!.loadState === 'live' && views[id]!.lineState !== 'live');
    const side = (ids: string[], name: string) => ids.length && out.push(`The ${name} side of ${tags(ids)} is live.`);
    // the side towards a live bus of the same lineup was said with the bus
    const near = (id: string, way: 'incoming' | 'outgoing') => (model[way].get(id) ?? []).some((e) => liveBus.includes(way === 'incoming' ? e.from : e.to));
    side(
      onlyLine.filter((id) => !near(id, 'incoming')),
      'line',
    );
    const far = onlyLoad.filter((id) => !near(id, 'outgoing'));
    side(
      far.filter((id) => !views[id]!.loadBackfed),
      'load',
    );
    const behind = far.filter((id) => views[id]!.loadBackfed);
    if (behind.length) out.push(`${tags(behind)} ${be(behind)} ${BACKFED.toLowerCase()}.`);
  }
  const hazy = a.devices.filter((id) => !views[id]!.positionKnown);
  if (hazy.length) out.push(`The position of ${tags(hazy)} is not known.`);
  return out;
}
