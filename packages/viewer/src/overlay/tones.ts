/** From a node or an assembly to the view the marks show. The session holds the state; this only picks. */
import type { ExternalState, Model } from '@openline3d/core';
import type { NodeView, SessionState } from '@openline3d/session';

type FromView =
  | 'tone'
  | 'lineState'
  | 'loadState'
  | 'loadBackfed'
  | 'reverse'
  | 'position'
  | 'positionKnown'
  | 'stale'
  | 'lockCount'
  | 'label'
  | 'color'
  | 'conflict'
  | 'from'
  | 'operate'
  | 'closeRefused';
/** What a mark or a tag says about one item: a device, a load, a cable, or a whole lineup. */
export interface Shown extends Pick<NodeView, FromView> {
  /** a lineup: its tone speaks for all buses and devices in it */
  lineup: boolean;
  /** who says that it is live or de-energized; a feed can report a position and leave the rest to the model */
  said: 'model' | 'feed';
  /** what the feed itself says, which can differ from what is shown; null when it says neither */
  fed: { state: ExternalState['state'] | null; position: ExternalState['position'] | null } | null;
}

type States = Pick<SessionState, 'model' | 'views' | 'groups' | 'edges' | 'external'>;

/**
 * The view of an item. A lineup answers for everything in it: with one live bus it is partly live,
 * never de-energized, whichever of its buses comes first in the document.
 */
export function viewOf(s: States, id: string): Shown | null {
  const v = s.views[id];
  if (v) {
    const x = s.external[id];
    const fed = x && (x.state || x.position) ? { state: x.state ?? null, position: x.position ?? null } : null;
    return { ...v, lineup: false, said: x?.state ? 'feed' : 'model', fed };
  }
  const e = s.edges[id];
  if (e) return { ...plain(e.tone), lineup: false };
  const g = s.groups[id];
  if (!g) return null;
  // a feed that names one breaker says nothing about the lineup
  const from = g.lockCount > 0 || g.label ? g.from : 'model';
  return { ...plain(g.tone), lockCount: g.lockCount, label: g.label, color: g.color, from, lineup: true };
}
function plain(tone: NodeView['tone']): Omit<Shown, 'lineup'> {
  const side = tone === 'dead' || tone === 'unknown' ? tone : 'live';
  return {
    tone,
    lineState: side,
    loadState: side,
    loadBackfed: false,
    reverse: tone === 'backfeed',
    position: null,
    positionKnown: true,
    stale: false,
    lockCount: 0,
    label: null,
    color: null,
    conflict: null,
    from: 'model',
    operate: null,
    closeRefused: null,
    said: 'model',
    fed: null,
  };
}
/** The nodes behind an id: the node itself, or the buses of a lineup (its devices when it has no bus). */
export function nodesOf(model: Model, id: string): string[] {
  if (model.nodes.has(id)) return [id];
  const a = model.assemblies.get(id);
  return a ? (a.buses.length ? a.buses : a.devices) : [];
}
export function tagOf(model: Model, id: string): string {
  const e = model.edges.get(id);
  if (e) return `${tagOf(model, e.from)} to ${tagOf(model, e.to)}`;
  return model.nodes.get(id)?.tag ?? model.assemblies.get(id)?.tag ?? id;
}
export const CODE = { dead: 0, live: 1, backfeed: 2, unknown: 3, partly: 4 } as const;
/** The one mark of an item. An open device that is live from behind only has the mark and the colour of a backfed one, as on the drawing. */
export const markOf = (v: Pick<Shown, 'tone' | 'lineState' | 'loadBackfed'>): Shown['tone'] =>
  v.tone === 'split' && v.loadBackfed && v.lineState !== 'live' ? 'backfeed' : v.tone;
type Sides = Pick<Shown, 'tone' | 'lineState' | 'loadState' | 'loadBackfed' | 'reverse' | 'lineup'>;
/** Codes for the supply side and the load side of a mark. */
export function sidesOf(v: Sides): [number, number] {
  if (v.lineup && v.tone === 'split') return [CODE.partly, CODE.partly];
  const on = v.tone === 'backfeed' ? CODE.backfeed : CODE.live;
  // a side is shown de-energized only when the item as a whole is not in doubt
  const code = (side: Shown['lineState'], live: number) =>
    side === 'live' ? live : side === 'unknown' || v.tone === 'unknown' ? CODE.unknown : v.tone === 'live' ? CODE.live : CODE.dead;
  return [code(v.lineState, v.reverse ? CODE.backfeed : on), code(v.loadState, v.loadBackfed ? CODE.backfeed : on)];
}
/** One code for the strip and the outline of a unit. Of two sides the live one counts, then the one in doubt. */
export function stripOf(v: Sides): number {
  const [line, load] = sidesOf(v);
  // live from its own side as well: the side marks tell which one is fed from behind
  if (v.loadBackfed && v.lineState === 'live') return line;
  const rank = [CODE.dead, CODE.unknown, CODE.live, CODE.backfeed, CODE.partly];
  return rank.indexOf(load as 0) > rank.indexOf(line as 0) ? load : line;
}
/** What the middle of a mark shows: closed or without contacts, open, or a position that is only the last one known. */
export const BREAK = { none: 0, open: 1, doubt: 2 } as const;
export const breakOf = (v: Pick<Shown, 'position' | 'positionKnown'>): number =>
  v.position === null ? BREAK.none : !v.positionKnown ? BREAK.doubt : v.position === 'closed' ? BREAK.none : BREAK.open;
