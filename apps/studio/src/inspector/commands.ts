/**
 * What an item is doing now, and what a person can do with it. The state is a word, a command is a
 * verb: nobody should read the name of a button as the state of the device.
 */
import { GEN_FAILED, GEN_RUNNING, isDrawout, type Command, type Model, type NodeType, type Plant } from '@openline3d/core';
import { FEED_POSITION, type NodeView } from '@openline3d/session';
import { GEN_WORDS, list, POSITION_WORDS, UPS_WORDS } from '../plant/words';

export interface Offer {
  text: string;
  command: Command;
}
export interface Operation {
  now: string;
  /** what the present state means for the commands, when that is not plain */
  hint?: string;
  offers: Offer[];
}

/** The position as a word. One that the feed no longer knows is only the last one, and says so. */
export const positionText = (v: Pick<NodeView, 'position' | 'positionKnown'>): string =>
  !v.position ? '' : v.positionKnown ? POSITION_WORDS[v.position] : `Last known: ${POSITION_WORDS[v.position].toLowerCase()}`;

/** What a device was doing when somebody last knew it. */
const lastKnown = (words: string, known: boolean): string => (known ? words : `Last known: ${words[0]!.toLowerCase()}${words.slice(1)}`);

/** "GCB-2 is open and GCB-3 is tripped" */
const positionsOf = (model: Model, plant: Plant, ids: readonly string[]): string =>
  list(ids.map((x) => `${model.nodes.get(x)!.tag} is ${POSITION_WORDS[plant.state.switches[x]!].toLowerCase()}`));

/** Whether the emergency side of a transfer switch is fed from a generator, with no other generator between them. */
function callsFor(model: Model, ats: string, gen: string): boolean {
  const seen = new Set(model.links.filter((l) => l.b === `${ats}#emergency`).map((l) => l.edge.from));
  for (const x of seen) if (model.nodes.get(x)!.node.type !== 'generator') for (const e of model.incoming.get(x)!) seen.add(e.from);
  return seen.has(gen);
}
/** Whether something calls for a generator in automatic, or null while nobody knows. The plant refuses a start and a stop by the same rule. */
function calledFor(model: Model, plant: Plant, gen: string): boolean | null {
  const { ats, doubt, generators } = plant.state;
  const calls = Object.keys(ats)
    .filter((x) => callsFor(model, x, gen))
    .map((x) => (doubt?.ats[x] ? doubt.ats[x].calls : ats[x]!.startSignal));
  if (!calls.length) return generators[gen]!.startSignal;
  return calls.includes(true) || (calls.includes(null) ? null : false);
}

const NOUN: Partial<Record<NodeType, string>> = { breaker: 'breaker', switch: 'switch', fuse: 'fuse' };

export function operationOf(model: Model, plant: Plant, id: string): Operation | null {
  const node = model.nodes.get(id)?.node;
  if (!node) return null;
  const s = plant.state;
  const noun = NOUN[node.type];
  if (noun) {
    const pos = s.switches[id]!;
    const known = plant.positionKnown(id);
    const now = positionText({ position: pos, positionKnown: known });
    if (plant.follows(id)) return { now, hint: `${FEED_POSITION}. It cannot be changed here.${known ? '' : ' The feed does not give one now.'}`, offers: [] };
    const set = (to: 'open' | 'closed'): Offer => ({ text: `${to === 'open' ? 'Open' : 'Close'} the ${noun}`, command: { cmd: 'switch.set', id, to } });
    // nobody knows where it stands: after a gap a controller may still be moving it, and else a person who works it ends the doubt
    if (!known)
      return plant.state.doubt?.breakers[id] !== undefined
        ? { now, hint: 'A controller may have moved it, so it cannot be operated until the model knows its position again.', offers: [] }
        : { now, hint: 'Nobody knows its position now.', offers: pos === 'racked-out' ? [] : [set('open'), ...(pos === 'tripped' ? [] : [set('closed')])] };
    const rack = (to: 'in' | 'out'): Offer => ({ text: `Rack it ${to}`, command: { cmd: 'switch.rack', id, to } });
    switch (pos) {
      case 'closed':
        return { now, offers: [set('open'), ...(node.type === 'breaker' ? [{ text: 'Trip it', command: { cmd: 'switch.trip', id } as const }] : [])] };
      case 'tripped':
        return { now, hint: 'Reset the trip before you close it.', offers: [{ text: 'Reset the trip', command: { cmd: 'switch.reset', id } }] };
      case 'racked-out':
        return { now, offers: [rack('in')] };
      default: {
        const why = plant.whyNotClose(id);
        return { now, ...(why ? { hint: `It cannot be closed now. ${why}.` } : {}), offers: [...(why ? [] : [set('closed')]), ...(isDrawout(model, id) ? [rack('out')] : [])] };
      }
    }
  }
  const known = plant.positionKnown(id);
  switch (node.type) {
    case 'utility': {
      const on = !!s.utilities[id];
      const set = (to: boolean): Offer => ({ text: to ? 'Switch the utility on' : 'Switch the utility off', command: { cmd: 'utility.set', id, on: to } });
      if (!known) return { now: lastKnown(on ? 'On' : 'Off', false), hint: 'Nobody knows whether it is on now.', offers: [set(true), set(false)] };
      return { now: on ? 'On' : 'Off', offers: [set(!on)] };
    }
    case 'generator': {
      const g = s.generators[id]!;
      if (!known)
        return {
          now: lastKnown(GEN_WORDS[g.state], false),
          hint: 'Nobody knows whether it runs now, so it cannot be started or stopped here.',
          offers: g.mode === 'auto' ? [] : [{ text: 'Set to automatic', command: { cmd: 'gen.auto', id } }],
        };
      if (GEN_FAILED.includes(g.state))
        return {
          now: GEN_WORDS[g.state],
          hint: 'Reset the alarm before it can start again.',
          offers: [{ text: 'Reset the alarm', command: { cmd: 'gen.reset', id } }],
        };
      const auto = g.mode === 'auto';
      const { ids: shut, none } = plant.wayOut(id);
      const closes = `${positionsOf(model, plant, shut)}, and no controller closes ${shut.length === 1 ? 'it' : 'them'}`;
      // the plant refuses to stop a set that a transfer switch calls for, and either while nobody knows whether one does
      const calls = auto && calledFor(model, plant, id);
      const hazy = calls === null;
      const called = calls === true;
      const turning = GEN_RUNNING.includes(g.state) || g.state === 'cranking' || g.state === 'start_delay' || g.state === 'rest';
      return {
        now: GEN_WORDS[g.state],
        ...(!auto
          ? { hint: 'It is not in automatic, so it does not take the load by itself when the power is lost.' }
          : hazy
            ? { hint: 'Nobody knows whether a transfer switch calls for it now, so it cannot be started or stopped here.' }
            : shut.length
              ? { hint: none ? `It is in automatic, but it cannot take the load: ${closes}.` : `It is in automatic, but it reaches only a part of its load: ${closes}.` }
              : called && turning
                ? { hint: 'A transfer switch calls for it, so it cannot be stopped now.' }
                : {}),
        offers: [
          ...(hazy
            ? []
            : !turning
              ? [{ text: 'Start the engine', command: { cmd: 'gen.start', id } as const }]
              : called
                ? []
                : [{ text: 'Stop the engine', command: { cmd: 'gen.stop', id } as const }]),
          ...(!auto ? [{ text: 'Set to automatic', command: { cmd: 'gen.auto', id } as const }] : []),
        ],
      };
    }
    case 'ats': {
      const a = s.ats[id]!;
      const now = lastKnown(a.position === 'normal' ? 'On the normal source' : a.position === 'emergency' ? 'On the emergency source' : 'Between the sources', known);
      // the feed says that it does not know this switch, so its mode is a guess as well
      if (!known && plant.electrical().unknownNodes?.includes(id)) return { now, hint: 'The live feed does not know its state.', offers: [] };
      if (a.mode === 'auto')
        return {
          now: known ? `${now}, automatic` : now,
          hint: known ? 'It moves by itself. Set it to manual to transfer by hand.' : 'It is set to automatic, and nobody knows which source it is on now.',
          offers: [{ text: 'Set to manual', command: { cmd: 'ats.mode', id, to: 'manual' } }],
        };
      const other = a.position === 'normal' ? 'emergency' : 'normal';
      const end = plant.solution.nodes[id]!.terminals[other]!;
      const there = end.unknown ? null : other === 'normal' ? a.s1Ok : a.s2Ok;
      const not = there === null ? `Nobody knows whether the ${other} source is there` : `The ${other} source is not available`;
      return {
        now: `${now}, manual`,
        hint: !known ? 'Nobody knows which source it is on now.' : `In manual it stays where it is when a source is lost.${there ? '' : ` ${not}, so it cannot transfer now.`}`,
        offers: [
          ...(known && there ? [{ text: `Transfer to ${other}`, command: { cmd: 'ats.transfer', id, to: other } as const }] : []),
          { text: 'Set to automatic', command: { cmd: 'ats.mode', id, to: 'auto' } },
        ],
      };
    }
    case 'sts': {
      const other = s.sts[id] === 's1' ? 's2' : 's1';
      const n = other === 's2' ? 2 : 1;
      const end = plant.solution.nodes[id]!.terminals[other]!;
      return {
        now: lastKnown(`On source ${other === 's2' ? 1 : 2}`, known),
        ...(end.unknown
          ? { hint: `Nobody knows whether source ${n} is live, so it cannot transfer now.` }
          : end.live
            ? {}
            : { hint: `Source ${n} is de-energized in the model, so it cannot transfer now.` }),
        offers: end.unknown || !end.live ? [] : [{ text: `Transfer to source ${other === 's2' ? 2 : 1}`, command: { cmd: 'sts.transfer', id, to: other } }],
      };
    }
    case 'ups': {
      const { mode, want } = s.ups[id]!;
      const all: { to: typeof want; text: string }[] = [
        { to: 'inverter', text: 'Set to inverter' },
        { to: 'bypass', text: 'Set to bypass' },
        { to: 'off', text: 'Switch the inverter off' },
      ];
      return {
        now: lastKnown(UPS_WORDS[mode], known),
        ...(!known
          ? { hint: `It is set to ${want === 'off' ? 'off' : want}. Nobody knows what its output runs on now.` }
          : mode === 'battery'
            ? { hint: 'It goes back to its input by itself when the power returns.' }
            : mode !== want && !(want === 'inverter' && mode === 'bypass')
              ? { hint: `It is set to ${want}.` }
              : {}),
        offers: all.filter((x) => x.to !== want).map((x) => ({ text: x.text, command: { cmd: 'ups.set', id, to: x.to } })),
      };
    }
    default:
      return null;
  }
}
