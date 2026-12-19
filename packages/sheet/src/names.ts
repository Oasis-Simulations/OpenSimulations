/** What a person hears or reads for one item. */
import { amps, ASSEMBLY_NAMES, type Model, type NodeType } from '@openline3d/core';
import type { GroupView, NodeView } from '@openline3d/session';

const WORDS: Readonly<Record<NodeType, string>> = {
  utility: 'Utility',
  generator: 'Generator',
  transformer: 'Transformer',
  bus: 'Bus',
  breaker: 'Breaker',
  switch: 'Switch',
  fuse: 'Fuse',
  ats: 'Transfer switch',
  sts: 'Static transfer switch',
  ups: 'UPS',
  battery: 'Battery',
  pdu: 'Power distribution unit',
  panel: 'Panel',
  load: 'Load',
};
const POSITION: Readonly<Record<string, string>> = { open: 'open', closed: 'closed', tripped: 'tripped', 'racked-out': 'racked out' };

export function typeWord(t: NodeType): string {
  return WORDS[t];
}

function toneWords(v: NodeView): string {
  switch (v.tone) {
    case 'live':
      return v.loadBackfed ? 'live on both sides, backfed from the load side' : 'live';
    case 'backfeed':
      return 'backfed, power comes from the load side';
    case 'split':
      if (v.loadBackfed) return v.lineState === 'unknown' ? 'backfed from the load side, supply side unknown' : 'backfed from the load side only';
      if (v.lineState === 'unknown' || v.loadState === 'unknown')
        return v.lineState === 'live' ? 'live on the supply side, load side unknown' : 'live on the load side, supply side unknown';
      return v.lineState === 'live' ? 'live on the supply side only' : 'live on the load side only';
    case 'unknown':
      return 'state unknown';
    case 'dead':
      return 'de-energized in the model';
  }
}

/** `label`: what stands beside the symbol, tag first. The name repeats it word for word, because a person who speaks to the page says what stands there. */
export function nodeName(v: NodeView, label: readonly string[] = []): string {
  const parts = [`${WORDS[v.type]} ${label.length ? label.join(' ') : v.tag}`];
  if (v.position) parts.push(v.positionKnown ? POSITION[v.position]! : `position unknown, last known ${POSITION[v.position]!}`);
  parts.push(toneWords(v));
  if (v.loadKnown && v.amps >= 0.5) parts.push(amps(v.amps));
  if (v.alert) parts.push(v.alert === 'critical' ? 'critical finding' : 'warning');
  if (v.automatic === false) parts.push('not in automatic');
  if (v.stale) parts.push('the live feed no longer reports it');
  if (v.lockCount) parts.push(`${v.lockCount} ${v.lockCount === 1 ? 'lock' : 'locks'} reported by another system`);
  if (v.label) parts.push(v.label);
  if (v.conflict) parts.push(v.conflict);
  return parts.join(', ');
}

const GROUP_WORDS: Readonly<Record<GroupView['tone'], string>> = {
  live: 'live',
  dead: 'de-energized in the model',
  split: 'live in part',
  backfeed: 'backfed, power comes from the load side',
  unknown: 'state unknown',
};
export function groupName(model: Model, id: string, v?: GroupView): string {
  const a = model.assemblies.get(id);
  const parts = [a ? `${ASSEMBLY_NAMES[a.kind]} ${a.tag}, ${a.buses.length + a.devices.length} items` : id];
  if (v) parts.push(GROUP_WORDS[v.tone]);
  if (v?.lockCount) parts.push(`${v.lockCount} ${v.lockCount === 1 ? 'lock' : 'locks'} reported by another system`);
  if (v?.label) parts.push(v.label);
  return parts.join(', ');
}
