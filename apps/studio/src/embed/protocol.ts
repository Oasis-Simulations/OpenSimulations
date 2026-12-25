/**
 * Messages between a page and the studio in an iframe. Every message is a plain object with
 * `openline3d: 1`. Copy the types if you use TypeScript.
 */
import { z } from 'zod';
import type { ExternalPatch, OneLine } from '@openline3d/core';
import type { GroupView, NodeView, SessionState } from '@openline3d/session';

export const PROTOCOL = 1;
/** a document sent by message; larger ones belong behind `src` */
const MAX_DOC_CHARS = 10_000_000;

/** States by the id of an item. `null` takes back one field, or everything that was said of an item. */
export type FeedStates = Record<string, Omit<ExternalPatch, 'stale' | 'times'> | null>;
/** What the page may send. */
export type InMessage =
  | { openline3d: 1; type: 'load'; doc: OneLine }
  | { openline3d: 1; type: 'feed'; states: FeedStates; merge?: boolean }
  | { openline3d: 1; type: 'select'; id: string | null }
  | { openline3d: 1; type: 'startProcedure'; id: string };

/** One side of an item. */
export type SideState = NodeView['lineState'];
/** What the studio sends back. */
export interface ItemState {
  tag: string;
  tone: NodeView['tone'];
  /** `unknown`: the feed does not know it now. Null: an item without a position */
  position: NonNullable<NodeView['position']> | 'unknown' | null;
  lineState: SideState;
  loadState: SideState;
  /** false only when that side is certainly de-energized: a side that nobody knows says true */
  line: boolean;
  load: boolean;
  from: NodeView['from'];
  /** locks that the feed reports on this item or this lineup */
  lockCount: number;
}
export type OutMessage =
  | { openline3d: 1; type: 'ready'; document: { id: string; name: string }; items: string[]; procedures: { id: string; title: string }[] }
  | { openline3d: 1; type: 'selected'; id: string | null; tag: string | null }
  | { openline3d: 1; type: 'stateChanged'; items: Record<string, ItemState> }
  | { openline3d: 1; type: 'error'; text: string };

const head = { openline3d: z.literal(PROTOCOL) };
const id = z.string().min(1).max(64);
/** `doc` and `states` are checked by their own parsers, so they stay unknown here. */
const InSchema = z.discriminatedUnion('type', [
  z.strictObject({ ...head, type: z.literal('load'), doc: z.unknown() }),
  z.strictObject({ ...head, type: z.literal('feed'), states: z.unknown(), merge: z.boolean().optional() }),
  z.strictObject({ ...head, type: z.literal('select'), id: id.nullable() }),
  z.strictObject({ ...head, type: z.literal('startProcedure'), id }),
]);
/** What each field takes, for a message that has it wrong. */
const TAKES: Record<string, string> = {
  openline3d: `must be ${PROTOCOL}`,
  type: 'must be "load", "feed", "select" or "startProcedure"',
  id: 'must be the id of an item, as text of 1 to 64 characters',
  merge: 'must be true or false',
};
export type RawMessage = z.infer<typeof InSchema>;

export type ReadResult = { kind: 'message'; message: RawMessage } | { kind: 'other' } | { kind: 'bad'; error: string };

/** Sort a `message` event's data: ours, somebody else's (ignored without a word), or ours and wrong. */
export function readMessage(data: unknown): ReadResult {
  if (typeof data !== 'object' || data === null || !('openline3d' in data)) return { kind: 'other' };
  const r = InSchema.safeParse(data);
  if (!r.success) {
    const i = r.error.issues[0]!;
    if (i.code === 'unrecognized_keys') return { kind: 'bad', error: `${i.keys.join(', ')}: not a field of this message.` };
    const field = String(i.path[0] ?? 'type');
    return { kind: 'bad', error: `${field}: ${TAKES[field] ?? i.message}.` };
  }
  if (r.data.type === 'load') {
    let size: number;
    try {
      size = JSON.stringify(r.data.doc ?? null).length;
    } catch {
      return { kind: 'bad', error: 'doc: must hold only what JSON can hold.' };
    }
    if (size > MAX_DOC_CHARS) return { kind: 'bad', error: 'doc: larger than 10 MB. Use the src parameter.' };
  }
  return { kind: 'message', message: r.data };
}

/** Origins from the `origin` parameter. An empty list means the parameter was not given. */
export function parseOrigins(values: readonly string[]): string[] {
  const out: string[] = [];
  for (const v of values.flatMap((x) => x.split(','))) {
    try {
      const u = new URL(v.trim());
      if (u.protocol === 'https:' || u.protocol === 'http:') out.push(u.origin);
    } catch {
      // not an origin: leaving it out can only make the check stricter
    }
  }
  return out;
}

/** `any`: whoever has the frame, because what is in it is public or came from there. */
export type Audience = readonly string[] | 'any';

/**
 * Who may exchange messages with this frame. A one-line from `src` is read by the studio with the
 * studio's own rights, so any page could use the studio to read a drawing that it cannot read itself.
 * Such a one-line belongs to the studio's own origin and to the origins that its host lists. `origin`
 * in the address is written by whoever makes the frame: it can only make the circle smaller.
 */
export function audienceOf(p: { src: string | null; origins: readonly string[]; originGiven: boolean }, own: string, listed: readonly string[]): Audience {
  if (!p.src) return p.originGiven ? p.origins : 'any';
  const inside = [...new Set([own, ...listed])];
  return p.originGiven ? inside.filter((x) => p.origins.includes(x)) : inside;
}
export const hears = (a: Audience, origin: string): boolean => a === 'any' || a.includes(origin);

type Shown = Pick<SessionState, 'views' | 'groups'>;

/** An item that nobody knows never has a side that is called de-energized. */
function sides(tone: NodeView['tone'], line: SideState, load: SideState): Pick<ItemState, 'lineState' | 'loadState' | 'line' | 'load'> {
  const of = (x: SideState): SideState => (tone === 'unknown' && x === 'dead' ? 'unknown' : x);
  return { lineState: of(line), loadState: of(load), line: of(line) !== 'dead', load: of(load) !== 'dead' };
}
const itemState = (v: NodeView): ItemState => ({
  tag: v.tag,
  tone: v.tone,
  // the last known position is not the position
  position: v.position && !v.positionKnown ? 'unknown' : v.position,
  ...sides(v.tone, v.lineState, v.loadState),
  from: v.from,
  lockCount: v.lockCount,
});
/** A lineup has no position and no sides of its own: both say whether anything in it is live. */
function lineupState(g: GroupView): ItemState {
  const any: SideState = g.live > 0 ? 'live' : g.unknown > 0 ? 'unknown' : 'dead';
  return { tag: g.tag, tone: g.tone, position: null, ...sides(g.tone, any, any), from: g.from, lockCount: g.lockCount };
}

/** Every item and every lineup, by id. */
export function allItems({ views, groups }: Shown): Record<string, ItemState> {
  const out: Record<string, ItemState> = {};
  for (const [k, v] of Object.entries(views)) out[k] = itemState(v);
  for (const [k, g] of Object.entries(groups)) out[k] = lineupState(g);
  return out;
}

/** Only the items whose published state differs. Meter values move all the time and are left out. */
export function changedItems(before: Shown, after: Shown): Record<string, ItemState> {
  const out: Record<string, ItemState> = {};
  const put = (k: string, was: ItemState | null, is: ItemState) => {
    if (!was || (Object.keys(is) as (keyof ItemState)[]).some((f) => is[f] !== was[f])) out[k] = is;
  };
  for (const [k, v] of Object.entries(after.views)) if (before.views[k] !== v) put(k, before.views[k] ? itemState(before.views[k]) : null, itemState(v));
  for (const [k, g] of Object.entries(after.groups)) if (before.groups[k] !== g) put(k, before.groups[k] ? lineupState(before.groups[k]) : null, lineupState(g));
  return out;
}
