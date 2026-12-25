/**
 * Why an item is in the state it is in, in words. Everything here is read from the solver's
 * result; nothing is worked out a second time, and nothing here says what to operate.
 */
import { closesItself, GEN_RUNNING, GEN_FAILED, SWITCHING, traceUpstream, type GenState, type Model, type Plant, type Solution, UPS_HOLD_S } from '@openline3d/core';
import { TONES, type NodeView } from '@openline3d/session';
import { batteryOf } from '../inspector/battery-time';
import { BACKFED, GEN_WORDS, list, POSITION_WORDS, tagOf, UPS_WORDS } from './words';

export type Side = 'line' | 'load';
interface Facts {
  model: Model;
  plant: Plant;
  solution: Solution;
  views: Readonly<Record<string, NodeView>>;
}

/** For each source that reaches the item, or one terminal of it: the source and the nearest device on the way to it. */
export function livePaths(
  { model, plant, solution }: Pick<Facts, 'model' | 'plant' | 'solution'>,
  id: string,
  terminal?: Side | 'input',
): { source: string; through: string | null }[] {
  const node = solution.nodes[id];
  if (!node) return [];
  const wanted = new Set(terminal ? (node.terminals[terminal]?.sources ?? node.sources) : node.sources);
  wanted.delete(id);
  const trace = traceUpstream(model, plant.electrical(), id, solution);
  const elsewhere = new Set(
    terminal && node.terminals[terminal]
      ? model.links.filter((l) => (l.a.startsWith(`${id}#`) && l.a !== `${id}#${terminal}`) || (l.b.startsWith(`${id}#`) && l.b !== `${id}#${terminal}`)).map((l) => l.edge.id)
      : [],
  );
  const up = new Map<string, string[]>();
  for (const e of trace.edges) {
    const edge = model.edges.get(e)!;
    const flow = solution.edges[e]!.flow;
    const [at, from] = flow === 1 ? [edge.to, edge.from] : [edge.from, edge.to];
    if (at === id && elsewhere.has(e)) continue;
    up.set(at, [...(up.get(at) ?? []), from]);
  }
  const via = new Map<string, string | null>([[id, null]]);
  const queue = [id];
  while (queue.length) {
    const x = queue.shift()!;
    for (const y of up.get(x) ?? []) {
      if (via.has(y)) continue;
      const type = model.nodes.get(y)!.node.type;
      via.set(y, via.get(x) ?? (type === 'bus' || wanted.has(y) ? null : y));
      queue.push(y);
    }
  }
  return [...wanted].map((source) => ({ source, through: via.get(source) ?? null }));
}

function liveFrom(f: Facts, id: string, terminal?: Side | 'input'): string {
  const paths = livePaths(f, id, terminal);
  if (!paths.length) {
    const node = f.solution.nodes[id]!;
    const ends = terminal ? [node.terminals[terminal]] : Object.values(node.terminals);
    // live for certain, by one way or by another
    return ends.some((t) => t?.live && !t.unknown) && ends.every((t) => !t?.sources.length) ? 'from a source that nobody can name now' : '';
  }
  const name = (source: string) => (f.solution.reported.includes(source) ? `${tagOf(f.model, source)}, which the live feed reports as energized,` : tagOf(f.model, source));
  const text = list(paths.map((p) => (p.through ? `${name(p.source)} through ${tagOf(f.model, p.through)}` : name(p.source))));
  return `from ${text.replace(/,$/, '')}`;
}

/** The devices and items that nobody knows and that this one depends on, met first in any direction. */
function doubts({ model, plant, solution }: Facts, id: string, unknown: ReadonlySet<string>): string[] {
  const found: string[] = [];
  const seen = new Set([id]);
  const queue = [id];
  while (queue.length) {
    const x = queue.shift()!;
    if (x !== id && unknown.has(x)) {
      found.push(x);
      continue;
    }
    // what is certain behind an open device does not depend on what lies beyond it
    if (x !== id && plant.state.switches[x] && plant.state.switches[x] !== 'closed' && plant.positionKnown(x)) continue;
    for (const e of [...model.incoming.get(x)!, ...model.outgoing.get(x)!]) {
      const y = e.from === x ? e.to : e.from;
      if (seen.has(y) || solution.edges[e.id]!.status !== 'unknown') continue;
      seen.add(y);
      queue.push(y);
    }
  }
  return found;
}

/** "52-M-A, and nobody knows the state of that now": what an automatic device or an item hangs on. */
function hangsOn(f: Facts, id: string): string | null {
  const facts = f.plant.electrical();
  const open = new Set([...(facts.unknownPositions ?? []), ...(facts.unknownNodes ?? [])]);
  // what the feed leaves open comes first. With nothing of that, it is a device that has not settled after a gap
  const near = [open, new Set(facts.unsure ?? [])].map((x) => doubts(f, id, x)).find((x) => x.length);
  const on = near ?? [...open];
  return on.length ? `${list(on.map((x) => tagOf(f.model, x)))}, and nobody knows the state of ${on.length > 1 ? 'those' : 'that'} now` : null;
}

const GAP = 'What it did while a reading was missing shows when it has settled.';
/** Once taken for granted, and then the feed spoke against it or left it open: only a new reading or a person ends that. */
const isShaken = (plant: Plant, id: string): boolean => !!plant.state.doubt?.shaken.includes(id);

/** What a device did that acts by itself. */
function whatItDid(f: Facts, id: string): string {
  const on = hangsOn(f, id);
  return on ? `What it did depends on ${on}.` : GAP;
}

function whyUnknown(f: Facts, v: NodeView): string {
  const tag = v.tag;
  const { undrawn } = f.solution;
  if (undrawn.includes(v.id)) return 'No source is drawn for it.';
  if (!v.positionKnown && v.position) {
    const last = v.stale
      ? `The last reading of ${tag} says ${POSITION_WORDS[v.position].toLowerCase()}, and it is too old to use.`
      : f.plant.follows(v.id)
        ? `The live feed does not know the position of ${tag}.`
        : isShaken(f.plant, v.id)
          ? `Nobody knows the position of ${tag}: the live feed does not give it, or does not agree with the model.`
          : `A controller works ${tag}. ${whatItDid(f, v.id)}`;
    const side = (['line', 'load'] as const).filter((k) => (k === 'line' ? v.lineState : v.loadState) === 'live');
    return side.length === 2 ? `${last} Both sides are live.` : side.length ? `${last} Its ${side[0]} side is live ${liveFrom(f, v.id, side[0])}.` : last;
  }
  if (v.stale) return `The last reading of ${tag} is too old to use.`;
  const facts = f.plant.electrical();
  if (facts.unknownNodes?.includes(v.id)) return 'The live feed does not know its state.';
  if (isShaken(f.plant, v.id)) return `Nobody knows what ${tag} does now: the live feed does not say it, or does not agree with the model.`;
  const on = hangsOn(f, v.id);
  if (on) return `It depends on ${on}.`;
  return undrawn.length ? 'It depends on a supply for which no source is drawn.' : 'The live feed does not give a state that can be used now.';
}

const dead = (g: GenState): string =>
  g.state === 'fail_to_start'
    ? 'failed to start'
    : GEN_FAILED.includes(g.state)
      ? 'is shut down on an alarm'
      : g.state === 'cranking' || g.state === 'start_delay' || g.state === 'rest' || g.state === 'warming'
        ? 'is starting'
        : 'is not running';
const SIDE_WORDS = { normal: 'its normal side', emergency: 'its emergency side', s1: 'source 1', s2: 'source 2' } as const;

/** Where a transfer switch stands while another of its inputs is live, or null when that is not what is in the way. */
function standsOn({ plant, solution }: Facts, id: string): string | null {
  const a = plant.state.ats[id];
  const at = a ? a.position : plant.state.sts[id];
  if (!at || !plant.positionKnown(id)) return null;
  if (at === 'neutral') return 'is between its sources';
  const other = ({ normal: 'emergency', emergency: 'normal', s1: 's2', s2: 's1' } as const)[at];
  const t = solution.nodes[id]!.terminals;
  if (t[at]!.live || !t[other]!.live) return null;
  return `is ${a?.mode === 'manual' ? 'in manual ' : ''}on ${SIDE_WORDS[at]}`;
}

/** The open devices and stopped sources met first on the way up. A fact about the model, not a lock list. Empty when there is nothing to name. */
export function whyDead(f: Facts, id: string, terminal?: 'input'): string {
  const { model, plant, solution } = f;
  const found: string[] = [];
  /** named after the normal supply, which is what people look for first */
  const standby: string[] = [];
  const seen = new Set<string>([id]);
  const s = plant.state;
  const visit = (y: string) => {
    if (seen.has(y)) return;
    seen.add(y);
    const { node, tag } = model.nodes.get(y)!;
    const pos = s.switches[y];
    if (SWITCHING.has(node.type) && pos && pos !== 'closed' && plant.positionKnown(y)) {
      const gen = model.incoming.get(y)!.find((e) => model.nodes.get(e.from)!.node.type === 'generator')?.from;
      const runs = gen !== undefined && GEN_RUNNING.includes(s.generators[gen]!.state);
      // the controller closes it as soon as the engine runs, so the engine is what is missing
      if (gen !== undefined && !runs && pos === 'open' && closesItself(model, y) && !s.held[y] && !plant.follows(y)) visit(gen);
      else (gen === undefined ? found : standby).push(`${runs ? `${tagOf(model, gen)} runs, but ` : ''}${tag} is ${POSITION_WORDS[pos].toLowerCase()}`);
    } else if (node.type === 'utility') {
      if (!s.utilities[y]) found.push(`${tag} is off`);
    } else if (node.type === 'generator') {
      if (!solution.nodes[y]!.terminals.out!.live) standby.push(`${tag} ${dead(s.generators[y]!)}`);
    } else if (node.type === 'ups') {
      if (s.ups[y]!.want === 'off') found.push(`${tag} is turned off`);
      else {
        const b = batteryOf(f, y);
        if (s.ups[y]!.mode === 'off') found.push(`${tag} has ${b.is === 'apart' ? 'no battery in circuit' : b.charge === 0 ? 'an empty battery' : 'no output'}`);
        up(y);
      }
    } else {
      const stands = standsOn(f, y);
      if (stands) found.push(`${tag} ${stands}`);
      else up(y);
    }
  };
  const up = (x: string) => {
    for (const e of model.incoming.get(x) ?? []) if (solution.edges[e.id]!.status === 'dead') visit(e.from);
  };
  if (terminal) for (const l of model.links) if (l.b === `${id}#${terminal}`) visit(l.edge.from);
  if (!terminal) up(id);
  return list([...found, ...standby]);
}
const noSource = (what: string, why: string) => `${what}${why ? `: ${why}` : ''}.`;

export interface Explained {
  /** the state in one or two words */
  word: string;
  /** one sentence with the reason */
  reason: string;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function explain(f: Facts, v: NodeView): Explained {
  const { model, plant, solution } = f;
  const id = v.id;
  const st = plant.state;
  if (v.conflict) return { word: TONES[v.tone].word, reason: v.conflict };
  if (v.tone === 'unknown') return { word: 'Unknown', reason: whyUnknown(f, v) };
  const t = solution.nodes[id]!.terminals;

  if (v.type === 'utility') {
    if (!plant.positionKnown(id)) return { word: TONES[v.tone].word, reason: `Its terminals are live ${liveFrom(f, id)}. Nobody knows whether the utility itself is on.` };
    if (st.utilities[id]) return { word: 'Live', reason: 'The utility source is on.' };
    return v.tone === 'dead'
      ? { word: 'De-energized', reason: 'The utility source is off.' }
      : { word: 'Backfed', reason: `The utility source is off, but its terminals are live ${liveFrom(f, id)}.` };
  }
  if (v.type === 'generator') {
    const g = st.generators[id]!;
    const word = v.tone === 'dead' ? 'De-energized' : 'Live';
    if (!plant.positionKnown(id))
      return { word, reason: v.tone === 'dead' ? whatItDid(f, id) : `Its terminals are live ${liveFrom(f, id)}. Nobody knows whether the engine runs.` };
    if (v.tone !== 'dead' && g.speed > 0 && !(GEN_RUNNING.includes(g.state) && g.v > 0))
      return { word, reason: `${GEN_WORDS[g.state]}. A generator that turns has voltage at its terminals, also before it can carry load.` };
    if (v.tone !== 'dead' && g.speed === 0) return { word: 'Backfed', reason: `The generator gives no voltage, but its terminals are live ${liveFrom(f, id)}.` };
    if (g.mode !== 'auto') return { word, reason: `${GEN_WORDS[g.state]}. Not in automatic.` };
    if (!v.shut.length) return { word, reason: `${GEN_WORDS[g.state]}.` };
    // in automatic, but it cannot carry the load. The finding beside it has the whole sentence
    const stops = solution.findings
      .filter((x) => x.code === 'not-in-auto' && x.ids.includes(id))
      .flatMap((x) => x.ids.filter((y) => st.switches[y] && st.switches[y] !== 'closed'));
    const way = list([...new Set(stops)].map((x) => `${tagOf(model, x)} is ${POSITION_WORDS[st.switches[x]!].toLowerCase()}`));
    const runs = g.state === 'auto_standby' ? 'Not running' : g.state === 'running_unloaded' ? 'Running without load' : GEN_WORDS[g.state];
    return { word, reason: way ? `${runs}, and ${way}.` : `${runs}.` };
  }
  if (v.type === 'battery')
    return {
      word: 'Live',
      reason: `A battery is live at its terminals at any charge.${batteryOf(f, id).charge === 0 ? ' This one is empty in the model and carries no load.' : ''}`,
    };
  if (v.type === 'ups') {
    const { mode, want, ok, walk } = st.ups[id]!;
    const ac = (k: 'input' | 'bypass') => t[k]!.live && !t[k]!.unknown;
    const weak = t.input!.sources.filter((x) => st.generators[x]);
    const input = t.input!.unknown
      ? 'Nobody knows whether its input is live.'
      : !ac('input')
        ? noSource('Input has no source', whyDead(f, id, 'input'))
        : solution.nodes[id]!.senses!.input !== false
          ? `Input is live ${liveFrom(f, id, 'input')}.`
          : weak.length
            ? `Input is live from ${list(weak.map((x) => tagOf(model, x)))}, but not at its full voltage yet.`
            : 'Input is live only from what this UPS feeds itself.';
    if (!plant.positionKnown(id)) {
      // its input is gone for certain, so all that is open is how long the battery lasts
      if (!t.input!.live && !v.stale && !isShaken(plant, id) && !plant.electrical().unknownNodes?.includes(id) && !plant.chargeKnown(id, true))
        return {
          word: TONES[v.tone].word,
          reason: `${input} Nobody knows whether its battery is empty by now${plant.batteryAssumed(id) ? ', because the one-line does not say how long it lasts' : ''}.`,
        };
      return { word: TONES[v.tone].word, reason: `Nobody knows whether it runs on its input or on its battery. ${whatItDid(f, id)}` };
    }
    if (mode === 'battery' && solution.nodes[id]!.senses!.input)
      return {
        word: TONES[v.tone].word,
        reason: `${UPS_WORDS.battery}. ${input} ${ok < UPS_HOLD_S ? `It takes the input when that has been good for ${UPS_HOLD_S} s.` : 'It takes the input when the UPS before it on the same generator has taken its load.'}`,
      };
    if (mode === 'inverter' && walk < 1)
      return { word: TONES[v.tone].word, reason: `${UPS_WORDS.inverter}. ${input} The input takes the load over from the battery step by step.` };
    if (mode !== 'off') return { word: TONES[v.tone].word, reason: `${UPS_WORDS[mode]}. ${input}` };
    if (v.loadState === 'live') return { word: TONES[v.tone].word, reason: `Inverter off, output live from the load side ${liveFrom(f, id, 'load')}. ${input}`.replace(' .', '.') };
    const dc = t.dc!.live && !t.dc!.unknown;
    const b = batteryOf(f, id);
    const empty = want === 'off' ? '' : b.is === 'apart' ? ' It has no battery in circuit.' : b.charge === 0 ? ' Its battery is empty.' : '';
    return {
      word: ac('input') || ac('bypass') ? 'One side live' : dc ? 'Battery side live' : TONES[v.tone].word,
      reason: `${UPS_WORDS.off}. ${input}${empty}${!ac('input') && !ac('bypass') && dc ? ' Its battery terminals are live.' : ''}`,
    };
  }
  if (v.tone === 'dead') return { word: 'De-energized', reason: noSource('No modelled source reaches it', whyDead(f, id)) };
  if (v.tone === 'backfeed') return { word: 'Backfed', reason: `Live from its load side only, ${liveFrom(f, id)}.` };
  if (v.tone === 'split') {
    if (v.type === 'ats' || v.type === 'sts')
      return {
        word: 'One side live',
        reason: `A source is live ${liveFrom(f, id)}, but ${
          v.loadState === 'unknown' ? 'nobody knows whether the load side is' : (standsOn(f, id)?.replace(/^is /, 'the switch is ') ?? 'the load side is not connected to it')
        }.`,
      };
    const side: Side = v.lineState === 'live' ? 'line' : 'load';
    const other = side === 'line' ? v.loadState : v.lineState;
    const behind = side === 'load' && v.loadBackfed;
    return {
      word: behind ? BACKFED : 'One side live',
      reason: `${cap(side)} side ${behind ? 'backfed' : 'live'} ${liveFrom(f, id, side)}. The device is ${POSITION_WORDS[v.position ?? 'open'].toLowerCase()}.${
        other === 'unknown' ? ` Nobody knows whether the ${side === 'line' ? 'load' : 'line'} side is live.` : ''
      }`,
    };
  }
  // an open device between two live sides
  if (v.position && v.position !== 'closed')
    return { word: 'Live', reason: `Both sides are live: line side ${liveFrom(f, id, 'line')}, ${v.loadBackfed ? 'load side backfed' : 'load side'} ${liveFrom(f, id, 'load')}.` };
  const from = liveFrom(f, id);
  if (from) return { word: 'Live', reason: `Live ${from}.` };
  // the word of the feed stands alone while nobody knows what the devices before it did
  return { word: 'Live', reason: solution.reported.includes(id) ? 'The live feed says that it is energized. Nobody knows from which source.' : 'Live.' };
}
