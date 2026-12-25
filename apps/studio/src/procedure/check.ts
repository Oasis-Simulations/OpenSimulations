import { SWITCHING, type ExpectState, type NodeType, type ProcedureStep } from '@openline3d/core';
import { expectation, type NodeView, type SessionState } from '@openline3d/session';
import { POSITION_WORDS } from '../plant/words';

type Seen = Pick<NodeView, 'position' | 'positionKnown' | 'tone' | 'lineState'>;

export const EXPECT: Record<ExpectState, string> = {
  energized: 'energized',
  dead: 'de-energized',
  open: 'open',
  closed: 'closed',
  'on-inverter': 'on inverter',
  'on-bypass': 'on bypass',
  'on-battery': 'on battery',
  'on-normal': 'on the normal source',
  'on-emergency': 'on the emergency source',
  'on-source-1': 'on source 1',
  'on-source-2': 'on source 2',
};

type Expect = NonNullable<ProcedureStep['expect']>;
/** Everything that a step expects, the first one first. */
export const expectsOf = (step: ProcedureStep): Expect[] => [...(step.expect ? [step.expect] : []), ...(step.also ?? [])];
/** Each expectation of a step by itself. */
export const partsOf = (s: Pick<SessionState, 'plant' | 'views'>, step: ProcedureStep): { x: Expect; met: boolean }[] =>
  expectsOf(step).map((x) => ({ x, met: expectation(s, { ...step, expect: x, also: undefined }) === 'met' }));

const VERB = '(?:open|close|set|switch|turn|transfer|move|put|rack|start|stop|trip|reset|isolate|operate|press)';
const DOES = '(?:opens|closes|transfers|starts|stops|trips|moves|returns|goes|comes|takes|picks up)';
/** "Transfer switch", "Rack row 1", "Trip unit" and "Switch 12 is open" are about things, and "Open is the normal position" is no order. */
const THING = '(?: (?:is|are|was|stays?|position|switch(?:es)?|scheme|row|rows|unit|units|point|points|button|[\\w-]+ (?:is|are))\\b)';
/** "Close MBB-A", "Then open MIB-A", "Check the UPS and set it to bypass": an order at the start of a part of the sentence. */
const ORDER = new RegExp(String.raw`(?:^|[.;:,] +|\band +|\bthen +)(?:slowly |now |please )?${VERB}\b(?!${THING})`, 'i');
/** Whether a text tells a person to operate something. */
export const orders = (text: string): boolean => ORDER.test(text);
const HAPPENS = new RegExp(String.raw`\b${DOES}\b`, 'i');
/**
 * `do`: a person operates something. `wait`: the plant does it by itself, in its own time. `look`: the
 * step only checks what is so. Read from the title, because the format has no field for it.
 */
export function kindOf(step: Pick<ProcedureStep, 'title'>): 'do' | 'wait' | 'look' {
  return orders(step.title) ? 'do' : HAPPENS.test(step.title) ? 'wait' : 'look';
}
/** The verdict on a step that is not met. One that asks for an operation is only waiting for it. */
export const NOT_MET = { do: 'Not done yet', wait: 'Not so yet', look: 'Differs from the model' } as const;

/** What a step can expect of an item: its own states first, then power, which every item has or has not. */
export function expectable(type: NodeType): ExpectState[] {
  const own: ExpectState[] = SWITCHING.has(type)
    ? ['closed', 'open']
    : type === 'ats'
      ? ['on-normal', 'on-emergency']
      : type === 'sts'
        ? ['on-source-1', 'on-source-2']
        : type === 'ups'
          ? ['on-inverter', 'on-battery', 'on-bypass']
          : [];
  return [...own, 'energized', 'dead'];
}

/** What the item is on, for a UPS or a transfer switch. Null for the kinds that have no such state. */
export type On = 'inverter' | 'battery' | 'bypass' | 'off' | 'normal' | 'emergency' | 'neutral' | 's1' | 's2' | null;
const ON: Record<NonNullable<On>, string> = {
  inverter: 'on inverter',
  battery: 'on battery',
  bypass: 'on bypass',
  off: 'with its inverter off',
  normal: 'on the normal source',
  emergency: 'on the emergency source',
  neutral: 'between its sources',
  s1: 'on source 1',
  s2: 'on source 2',
};

function shown(v: Seen, expected: ExpectState, on: On): string {
  if (expected === 'open' || expected === 'closed')
    return !v.position ? 'without a position' : v.positionKnown ? POSITION_WORDS[v.position].toLowerCase() : 'in a position that nobody knows now';
  if (expected !== 'energized' && expected !== 'dead') return !on ? 'without such a state' : v.positionKnown && v.tone !== 'unknown' ? ON[on] : 'in a state that nobody knows now';
  if (v.tone === 'split') return v.position ? `live on its ${v.lineState === 'live' ? 'line' : 'load'} side` : 'live on one side';
  return { live: 'energized', backfeed: 'energized from its load side', dead: 'de-energized', unknown: 'in an unknown state' }[v.tone];
}

/** Two facts side by side. The page does not say which of them is right. */
export function checkText(tag: string, v: Seen, expected: ExpectState, met: boolean, on: On = null): string {
  const shows = shown(v, expected, on);
  return met ? `The model shows ${tag} ${shows}, as the step expects.` : `The model shows ${tag} ${shows}. The step expects ${EXPECT[expected]}.`;
}
