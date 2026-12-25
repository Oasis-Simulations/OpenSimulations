/**
 * What every pane shows for one item. The model's own result and the live feed meet here once,
 * so the sheet and the 3D room can never disagree.
 */
import {
  STATE_COLORS,
  SWITCHING,
  type AssemblyInfo,
  type EdgeSolution,
  type ExternalState,
  type Model,
  type NodeType,
  type Plant,
  type Solution,
  type SwitchPos,
  type TerminalState,
  isReference,
} from '@openline3d/core';

/**
 * live:     energized
 * dead:     no modelled source reaches it. Not a statement that it is safe to touch.
 * split:    an open device with one live side
 * backfeed: live from the load side only
 * unknown:  the live feed does not know it, or it depends on something that the feed does not know
 */
export type Tone = 'live' | 'dead' | 'split' | 'backfeed' | 'unknown';
/** One side of a device. */
export type Side = 'live' | 'dead' | 'unknown';

export interface NodeView {
  id: string;
  tag: string;
  type: NodeType;
  tone: Tone;
  /** each side of the device; the same on both for a bus or a load. On a UPS the battery counts to the line side. */
  lineState: Side;
  loadState: Side;
  /** false only when that side is de-energized. True for a side that is live and for one that nobody knows. */
  line: boolean;
  load: boolean;
  /** power arrives from the load side */
  reverse: boolean;
  /** the device is open, its load side is live, and that power comes from behind. Show that side as backfed. False on a closed device. */
  loadBackfed: boolean;
  position: SwitchPos | null;
  /**
   * false when `position` is only the last one that the feed knew. Also false on a UPS, a transfer
   * switch or a generator when nobody knows what it did, because it depends on something that the
   * feed does not know: show no mode and no source then.
   */
  positionKnown: boolean;
  /**
   * Whether a pane may offer to operate this item. `here`: yes, and the plant still says no when an
   * interlock or a trip forbids it. `feed`: its position comes from the live feed, so offer nothing and
   * say `FEED_POSITION`. null: it has nothing to operate.
   */
  operate: 'here' | 'feed' | null;
  /** why this open device cannot be closed now, in words: an interlock forbids it. Offer no close then, and say this. */
  closeRefused: string | null;
  kw: number;
  amps: number;
  /** false when there is power and no voltage in the document: show no amperes then */
  ampsKnown: boolean;
  pct: number | null;
  /** false when nobody can tell the power, or when a part of the load has none in the document: show no number then */
  kwKnown: boolean;
  /** the power and the current are both known: a meter that shows both shows no number when it is false */
  loadKnown: boolean;
  /** false on a generator or a transfer switch that will not act by itself, because a person took it out of automatic; null when it has no such mode */
  automatic: boolean | null;
  /** on a generator: the devices that keep it from a transfer switch that calls for it, as a controller would write it: `GCB-2 OPEN` */
  shut: string[];
  /** on a generator: none of the transfer switches that call for it can be reached, so it would start in vain */
  stranded: boolean;
  sources: string[];
  /** the worst finding that names this item */
  alert: 'critical' | 'warning' | null;
  /** `feed` when another system set the state or the position */
  from: 'model' | 'feed';
  /** time of the feed reading */
  at: string | null;
  /** the reading is too old, or the feed no longer sends it */
  stale: boolean;
  /** set by the feed: locks reported on the device and a colour of its own */
  lockCount: number;
  /** the label of the feed when it is a reference such as `JOB 4711`, else null. Every pane and export may show it. */
  label: string | null;
  /** the label as the feed sent it, whatever it says. Only for the panel of the item, in quotation marks, as "Label from the feed". */
  feedLabel: string | null;
  color: string | null;
  /** the feed and the model disagree; the text says how */
  conflict: string | null;
}

/** What a pane says in the place of a control when `operate` is `feed`. */
export const FEED_POSITION = 'Position comes from the feed';
/** the kinds that take a command: contacts, sources, and equipment that a person sets to a mode */
const OPERATED: ReadonlySet<NodeType> = new Set<NodeType>([...SWITCHING, 'utility', 'generator', 'ats', 'sts', 'ups', 'load']);

/** The one place that decides which text of a feed may leave the panel of its item. */
const labels = (ext: ExternalState | undefined) => {
  const feedLabel = ext?.label?.trim() || null;
  return { label: feedLabel && isReference(feedLabel) ? feedLabel : null, feedLabel };
};

/** What a set that stands by can do: two different things, and one word for both would be wrong for one of them. */
function standby(model: Model, plant: Plant, id: string): Pick<NodeView, 'automatic' | 'shut' | 'stranded'> {
  const g = plant.state.generators[id];
  if (!g) return { automatic: plant.inAutomatic(id), shut: [], stranded: false };
  const { ids, none } = plant.wayOut(id);
  return { automatic: g.mode === 'auto', shut: ids.map((x) => `${model.nodes.get(x)!.tag} ${plant.state.switches[x]!.replace('-', ' ').toUpperCase()}`), stranded: none };
}

export interface EdgeView {
  id: string;
  tone: 'live' | 'dead' | 'backfeed' | 'unknown';
  /** 1 supply to load, -1 the other way, 0 none */
  flow: 1 | -1 | 0;
  kw: number;
  /** false when nobody can tell the power, or when a part of the load has none in the document: show no number then */
  kwKnown: boolean;
  amps: number;
}

export function nodeView(model: Model, plant: Plant, sol: Solution, id: string, ext: ExternalState | undefined, alert: NodeView['alert'], conflict: string | null): NodeView {
  const info = model.nodes.get(id)!;
  const s = sol.nodes[id]!;
  const t = s.terminals;
  const line = (t.line ?? t.bus ?? t.out ?? t.input ?? t.normal ?? t.s1 ?? Object.values(t)[0])!;
  const load = (t.load ?? line)!;
  const of = (ends: TerminalState[]): Side => (ends.some((x) => x.live && !x.unknown) ? 'live' : ends.some((x) => x.live) ? 'unknown' : 'dead');
  const isLoad = info.node.type === 'load';
  // several inputs count as one line side: it is live when any of them is
  const lineState = of(t.load && !t.line ? Object.entries(t).flatMap(([k, x]) => (k === 'load' ? [] : [x])) : isLoad ? Object.values(t) : [line]);
  const loadState = isLoad ? lineState : of([load]);
  const switching = SWITCHING.has(info.node.type);
  const positionKnown = plant.positionKnown(id);
  const chooses = info.node.type === 'ats' || info.node.type === 'sts' || info.node.type === 'ups';
  const opened = switching ? positionKnown && plant.state.switches[id] !== 'closed' : chooses;
  let tone: Tone = s.status === 'energized' ? 'live' : s.status === 'backfed' ? 'backfeed' : s.status;
  // where the feed says dead and the model says live, live is what is shown, whatever became of the position
  const disputed = ext?.state === 'dead' && conflict !== null;
  if (ext?.state === 'unknown' || (switching && !positionKnown && !disputed)) tone = 'unknown';
  // the feed's word that something is live is enough, as long as nothing took its source away since; its word that something is dead is not
  else if (ext?.state === 'energized' && plant.wordHolds(id) && (tone === 'dead' || tone === 'unknown')) tone = 'live';
  return {
    id,
    tag: info.tag,
    type: info.node.type,
    tone,
    lineState,
    loadState,
    line: lineState !== 'dead',
    load: loadState !== 'dead',
    reverse: line.reverse || (load.reverse && lineState !== 'live'),
    loadBackfed: opened && loadState === 'live' && load.reverse,
    position: switching ? (plant.state.switches[id] ?? 'closed') : null,
    positionKnown,
    operate: !OPERATED.has(info.node.type) ? null : plant.follows(id) ? 'feed' : 'here',
    closeRefused: plant.whyNotClose(id),
    kw: s.kw,
    amps: s.amps,
    ampsKnown: s.ampsKnown,
    pct: s.pct,
    kwKnown: s.loadKnown && s.rated,
    loadKnown: s.loadKnown && s.rated && s.ampsKnown,
    ...standby(model, plant, id),
    sources: s.sources,
    alert,
    from: ext && (ext.state || ext.position) ? 'feed' : 'model',
    at: ext?.at ?? null,
    stale: !!ext?.stale,
    lockCount: ext?.lockCount ?? 0,
    ...labels(ext),
    color: ext?.color ?? null,
    conflict,
  };
}

/**
 * What a pane shows for a whole lineup. A cabinet with one live terminal in it is not a dead cabinet:
 * `dead` needs every bus and both sides of every device to be dead.
 */
export interface GroupView {
  id: string;
  tag: string;
  /** `split`: some parts live, some not */
  tone: Tone;
  /** buses and device terminals that are live for certain, of all there are; and those that nobody knows */
  live: number;
  unknown: number;
  total: number;
  alert: NodeView['alert'];
  from: NodeView['from'];
  /** locks reported on the lineup itself, not the sum of its devices */
  lockCount: number;
  /** as in `NodeView`: a reference for every pane, and the text as it was sent for the panel */
  label: string | null;
  feedLabel: string | null;
  color: string | null;
}

const livelier = ({ lineState: a, loadState: b }: NodeView): Side => (a === 'live' || b === 'live' ? 'live' : a === 'unknown' || b === 'unknown' ? 'unknown' : 'dead');

export function groupView(asm: AssemblyInfo, views: Readonly<Record<string, NodeView>>, ext: ExternalState | undefined): GroupView {
  const mine = [...asm.buses, ...asm.devices].map((id) => views[id]!).filter(Boolean);
  let live = 0;
  let unknown = 0;
  let total = 0;
  for (const v of mine) {
    // an item without contacts counts once, by its livelier side: the output of a transfer switch may be live with nothing at its inputs
    const sides = v.position === null ? [livelier(v)] : [v.lineState, v.loadState];
    total += sides.length;
    live += sides.filter((x) => x === 'live').length;
    unknown += sides.filter((x) => x === 'unknown').length;
  }
  const whole = mine.filter((v) => v.position === null || v.position === 'closed');
  const tone: Tone =
    live === 0
      ? unknown || mine.some((v) => v.tone === 'unknown')
        ? 'unknown'
        : 'dead'
      : whole.some((v) => v.tone === 'dead' || v.tone === 'unknown') || !whole.length
        ? 'split'
        : whole.every((v) => v.tone === 'backfeed')
          ? 'backfeed'
          : 'live';
  return {
    id: asm.id,
    tag: asm.tag,
    tone,
    live,
    unknown,
    total,
    alert: mine.some((v) => v.alert === 'critical') ? 'critical' : mine.some((v) => v.alert) ? 'warning' : null,
    from: ext?.state || mine.some((v) => v.from === 'feed') ? 'feed' : 'model',
    lockCount: ext?.lockCount ?? 0,
    ...labels(ext),
    color: ext?.color ?? null,
  };
}

export function edgeView(s: EdgeSolution): EdgeView {
  return { id: s.id, tone: s.status === 'energized' ? 'live' : s.status === 'backfed' ? 'backfeed' : s.status, flow: s.flow, kw: s.kw, kwKnown: s.kwKnown, amps: s.amps };
}

export function same<T extends object>(a: T, b: T): boolean {
  const ka = Object.keys(a) as (keyof T)[];
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => {
    const x = a[k];
    const y = b[k];
    return x === y || (Array.isArray(x) && Array.isArray(y) && x.length === y.length && x.every((item, i) => item === y[i]));
  });
}

/** Colours of the states, for screens. Never the only sign: every use also has a shape or a word. */
export const TONES: Readonly<Record<Tone, { hex: string; word: string }>> = {
  live: { hex: STATE_COLORS.live, word: 'Live' },
  dead: { hex: STATE_COLORS.dead, word: 'De-energized' },
  split: { hex: STATE_COLORS.live, word: 'One side live' },
  backfeed: { hex: STATE_COLORS.backfeed, word: 'Backfed' },
  unknown: { hex: '#7d858c', word: 'Unknown' },
};
