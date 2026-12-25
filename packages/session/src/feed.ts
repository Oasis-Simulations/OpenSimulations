/**
 * The state that another system sends in: checked here, merged here, and aged here, so that a host,
 * the studio and the embedded page all follow the same rules.
 *
 * - A message with one wrong field is refused whole. A half-understood feed never colours a drawing.
 * - A merge changes the fields that it names. `null` takes a value back.
 * - A position or a state that was known and is no longer sent turns to unknown. It does not turn back
 *   into the model's own, because the model may show something as de-energized that is not.
 */
import {
  AgedPatchesSchema,
  ExternalPatchesSchema,
  ExternalPatchSchema,
  mistakesOf,
  SWITCHING,
  type ExternalPatch,
  type ExternalPatches,
  type ExternalState,
  type ExternalStates,
  type ReadingTimes,
  type FeedFacts,
  type Model,
  type SwitchPos,
} from '@openline3d/core';

/** characters in one message */
export const MAX_FEED_CHARS = 2_000_000;
export const MAX_FEED_ITEMS = 5000;

export type FeedResult = { ok: true; states: ExternalPatches; count: number } | { ok: false; error: string };

/** Read one message: JSON text or an object with one entry for each item id. */
export function parseFeed(input: unknown): FeedResult {
  let value = input;
  if (typeof input === 'string') {
    if (input.length > MAX_FEED_CHARS)
      return {
        ok: false,
        error: `The message has ${Math.round(input.length / 1000).toLocaleString('en-US')} thousand characters. The limit is ${MAX_FEED_CHARS / 1_000_000} million.`,
      };
    try {
      value = JSON.parse(input);
    } catch {
      return { ok: false, error: 'The message is not JSON.' };
    }
  }
  return check(value, ExternalPatchesSchema);
}

/** The same check for states that are already objects, with the mark of old readings allowed. */
export const checkStates = (value: unknown): FeedResult => check(value, AgedPatchesSchema);

function check(value: unknown, schema: typeof ExternalPatchesSchema | typeof AgedPatchesSchema): FeedResult {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { ok: false, error: 'The message must be an object with one entry for each item id.' };
  const ids = Object.keys(value);
  const count = ids.length;
  if (count > MAX_FEED_ITEMS) return { ok: false, error: `The message has ${count} items. The limit is ${MAX_FEED_ITEMS}.` };
  const r = schema.safeParse(value);
  if (!r.success) {
    const wrong = mistakesOf(r.error.issues, value, ([id, ...field]) =>
      id === undefined ? { name: 'The message', ids: [], field } : { name: String(id).slice(0, 64), ids: [String(id)], field, fields: Object.keys(ExternalPatchSchema.shape) },
    ).map((m) => m.text);
    return { ok: false, error: [...wrong.slice(0, 3), ...(wrong.length > 3 ? [`And ${wrong.length - 3} more.`] : [])].join(' ') };
  }
  const states = Object.assign(Object.create(null) as ExternalPatches, r.data);
  // The record parser skips this key entirely. Check it as a patch before preserving
  // it as an ordinary ID, so a nonempty message cannot turn into an end of feed.
  if (ids.includes('__proto__')) {
    const patch = schema.valueType.safeParse((value as Record<string, unknown>)['__proto__']);
    if (!patch.success) return { ok: false, error: 'The entry for __proto__ is invalid.' };
    states['__proto__'] = patch.data;
  }
  return { ok: true, states, count };
}

/** What a session did with a feed. */
export interface FeedReport {
  /** false: a field was wrong and nothing was changed */
  ok: boolean;
  error: string | null;
  /** ids that the one-line does not have */
  unknownIds: string[];
  /** fields that have no meaning for the item they were sent for */
  ignored: { id: string; field: 'state' | 'position'; reason: string }[];
}

/** Leave out what this one-line has no place for, and say what that was. */
export function fitToModel(model: Model, states: ExternalPatches): { states: ExternalPatches; unknownIds: string[]; ignored: FeedReport['ignored'] } {
  const out: ExternalPatches = {};
  const unknownIds: string[] = [];
  const ignored: FeedReport['ignored'] = [];
  for (const [id, x] of Object.entries(states)) {
    const node = model.nodes.get(id)?.node;
    if (!node && !model.assemblies.has(id)) {
      unknownIds.push(id);
      continue;
    }
    const kept = x && { ...x };
    if (kept && !node && kept.state) {
      delete kept.state;
      ignored.push({ id, field: 'state', reason: `${id} is a lineup. Send the state of its buses and devices` });
    }
    if (kept?.position && !(node && SWITCHING.has(node.type))) {
      delete kept.position;
      ignored.push({ id, field: 'position', reason: `${id} has no contacts that open and close` });
    }
    out[id] = kept;
  }
  return { states: out, unknownIds, ignored };
}

/** One item after a message. `null` when it goes back to the model. */
const FIELDS = ['position', 'state', 'lockCount', 'label', 'color'] as const;
/** When each field was true, ms: the time of the sender, but never later than the message came. */
export type Sent = Partial<Record<(typeof FIELDS)[number], number>>;
/**
 * The one reading of the time in a message. A clock that runs ahead cannot make a reading newer than its arrival:
 * otherwise one wrong time would make every message after it look late.
 */
const sentAt = (patch: Pick<ExternalPatch, 'at'>, received: number): number => (patch.at ? Math.min(Date.parse(patch.at), received) : NaN);
/** The fields of a message that are not older than what is there already. A message without a time counts as new. */
export function notOlder(sent: Sent, patch: ExternalPatch, received: number): { patch: ExternalPatch; late: boolean } {
  const at = sentAt(patch, received);
  const late = FIELDS.filter((k) => patch[k] !== undefined && at < (sent[k] ?? -Infinity));
  if (!late.length) return { patch, late: false };
  const kept = { ...patch };
  for (const k of late) delete kept[k];
  if (!FIELDS.some((k) => kept[k] !== undefined)) delete kept.at;
  return { patch: kept, late: true };
}
/** The times of the fields after a message. A field that came without a time has none to compare with. */
export function sentNow(sent: Sent, patch: ExternalPatch, received: number): Sent {
  const at = sentAt(patch, received);
  const out = { ...sent };
  for (const k of FIELDS) {
    if (patch[k] === undefined) continue;
    if (Number.isFinite(at)) out[k] = at;
    else delete out[k];
  }
  return out;
}
/** The time of a whole message, when each of its items has one: the newest of them. What it leaves out was gone by then. */
export function messageTime(patches: ExternalPatches, received: number): number {
  const all = Object.values(patches).map((x) => (x ? sentAt(x, received) : NaN));
  return all.length ? Math.max(...all) : NaN;
}
/** Whether a message says nothing about an item that it leaves out, because the item has a newer reading. */
export const newerThan = (sent: Sent | undefined, time: number): boolean => !!sent && time < Math.max(sent.position ?? -Infinity, sent.state ?? -Infinity);

export function mergeState(old: ExternalState | undefined, patch: ExternalPatch | null): ExternalState | null {
  if (patch === null) return null;
  const x: ExternalState = { ...old };
  const had = { state: !!old?.state, position: !!old?.position };
  if (patch.state) x.state = patch.state;
  else if (patch.state === null && had.state) x.state = 'unknown';
  if (patch.position) {
    x.position = patch.position;
    delete x.stale;
  } else if (patch.position === null && had.position) x.stale = true;
  if (patch.stale !== undefined) x.stale = patch.stale;
  if (!x.stale) delete x.stale;
  for (const k of ['lockCount', 'label', 'color'] as const) {
    const v = patch[k];
    if (v === null) delete x[k];
    else if (v !== undefined) Object.assign(x, { [k]: v });
  }
  if (patch.times) x.times = patch.times;
  else if (patch.position !== undefined || patch.state !== undefined) delete x.times;
  // the time belongs to the state and the position: a new lock count does not make them any newer
  const names = !!patch.state || !!patch.position;
  if (names || !(had.state || had.position)) {
    const whole = (!had.state || !!patch.state) && (!had.position || !!patch.position);
    const at = whole || !old?.at || (patch.at && Date.parse(patch.at) < Date.parse(old.at)) ? (patch.at ?? undefined) : old.at;
    if (at) x.at = at;
    else delete x.at;
  }
  return x;
}

/** What is left of an item that a full message no longer names: the last position and state, as unknown. */
export function dropped(old: ExternalState): ExternalState | null {
  if (!old.position && !old.state) return null;
  return {
    ...(old.position ? { position: old.position, stale: true } : {}),
    ...(old.state ? { state: 'unknown' as const } : {}),
    ...(old.at ? { at: old.at } : {}),
    ...(old.times ? { times: old.times } : {}),
  };
}

/** All items after a message. */
export function nextStates(old: ExternalStates, patches: ExternalPatches, merge: boolean, keep: (id: string) => boolean = () => false): ExternalStates {
  const out: ExternalStates = merge ? { ...old } : {};
  if (!merge)
    for (const [id, x] of Object.entries(old)) {
      const left = keep(id) ? x : dropped(x);
      if (left) out[id] = left;
    }
  for (const [id, patch] of Object.entries(patches)) {
    const x = mergeState(out[id], patch);
    if (x) out[id] = x;
    else delete out[id];
  }
  return out;
}

/** A change that comes after a silence longer than this may have happened anywhere in it. Seconds. */
export const SILENCE_S = 5;
/**
 * What this message adds to the states that the plant had before it: which words it speaks itself and when they were
 * true, when something was open or dead that was not known to be so before, and how long ago each reading that is gone
 * now, or that came back different, was last known to be true.
 */
export function newsOf(
  was: ExternalStates,
  now: ExternalStates,
  patches: ExternalPatches,
  clock: { ms: number; lastS: number },
): Pick<FeedFacts, 'fresh' | 'silent' | 'now' | 'said' | 'lossAt' | 'first'> {
  const fresh: string[] = [];
  const said: Record<string, number> = {};
  const losses: number[] = [];
  let first = false;
  // what a message no longer names, and what goes back to the model, may have been gone at any moment until now
  if (Object.entries(was).some(([id, x]) => (x.position && !now[id]?.position) || (x.state && !now[id]?.state))) losses.push(clock.ms);
  const silent: Record<string, { position?: number; state?: number }> = {};
  for (const [id, x] of Object.entries(now)) {
    const old = was[id];
    const named = patches[id];
    const sent = sentAt(named ?? {}, clock.ms);
    const time = (k: 'position' | 'state'): number => named?.times?.[k] ?? (Number.isFinite(sent) ? sent : clock.ms);
    if (named?.state) {
      fresh.push(id);
      said[id] = time('state');
    }
    const known = { position: !!old?.position && !old.stale, state: !!old?.state && old.state !== 'unknown' };
    if (x.position && !x.stale && x.position !== 'closed' && !(known.position && old!.position === x.position)) {
      losses.push(time('position'));
      first ||= !old?.position;
    }
    if (x.state && x.state !== 'energized' && old?.state !== x.state) {
      // a word that only grew too old was not taken back at the time from which it is
      losses.push(x.state === 'unknown' && (!named || named.times?.state === old?.times?.state) ? clock.ms : time('state'));
      first ||= !old?.state && x.state === 'dead';
    }
    const ago = (time: number | undefined, at: string | undefined): number => {
      const good = time ?? (at ? Date.parse(at) : NaN);
      return Number.isFinite(good) ? Math.max(0, (clock.ms - good) / 1000) : 0;
    };
    const lost = {
      position: !!x.position && !!x.stale && !(old?.position && old.stale),
      state: x.state === 'unknown' && !!old?.state && old.state !== 'unknown',
    };
    for (const k of ['position', 'state'] as const) {
      const before = x.times?.before?.[k];
      const last = old?.[k] ? old.times?.[k] : k === 'position' ? x.times?.position : undefined;
      const s = lost[k]
        ? Math.max(ago(last, last === undefined ? (old?.at ?? x.at) : undefined), old?.[k] && last === undefined ? clock.lastS : 0)
        : before !== undefined && !(k === 'position' ? old?.stale : old?.state === 'unknown') && before !== old?.times?.before?.[k] && !!old?.[k]
          ? ago(before, undefined)
          : 0;
      if (s > 0) silent[id] = { ...silent[id], [k]: s };
    }
  }
  return { fresh, silent, now: clock.ms, said, first, ...(losses.length ? { lossAt: Math.max(...losses) } : {}) };
}

/** What the plant needs to know of a feed. */
export function factsOf(states: ExternalStates): { positions: Record<string, SwitchPos>; more: FeedFacts } {
  const positions: Record<string, SwitchPos> = {};
  const stale: string[] = [];
  const unknown: string[] = [];
  const reported: Record<string, 'energized' | 'dead'> = {};
  for (const [id, x] of Object.entries(states)) {
    if (x.position) positions[id] = x.position;
    if (x.position && x.stale) stale.push(id);
    if (x.state === 'unknown') unknown.push(id);
    else if (x.state) reported[id] = x.state;
  }
  return { positions, more: { stale, unknown, reported } };
}

// ------------------------------------------------------------------ age

export interface Reading {
  value: ExternalState;
  /** ms, clock of this computer, when the message came in */
  received: number;
  /** ms, when the position and the state were true, where they came in at different times */
  times?: ReadingTimes;
  /** the times that the sender gave: an older message that comes late changes nothing */
  sent?: Sent;
  /** ms, the times between which nothing came for the position or the state, before the reading that is there now */
  gap?: { position?: readonly [number, number]; state?: readonly [number, number] };
  /** the last full message did not name it */
  left?: boolean;
}

/** When a reading was true: the sender's own time, but never later than we got it. */
export function readingTime(r: Reading, field?: 'position' | 'state'): number {
  const own = field && r.times?.[field];
  if (own !== undefined) return own;
  const at = sentAt(r.value, r.received);
  return Number.isFinite(at) ? at : r.received;
}

// Replacement clears labels, locks and colours. Only a new position can clear a withdrawal.
const retained = ({ position, state, at, stale }: ExternalState): ExternalState => ({
  ...(position ? { position } : {}),
  ...(state ? { state } : {}),
  ...(at ? { at } : {}),
  ...(stale ? { stale } : {}),
});

/** Put one message into the readings. In `replace` mode, what it does not name stays, and ages. */
export function takeReadings(readings: Map<string, Reading>, patches: ExternalPatches, mode: 'replace' | 'merge', received: number): void {
  const whole = messageTime(patches, received);
  if (mode === 'replace')
    for (const [id, r] of readings) {
      if (Object.hasOwn(patches, id) || newerThan(r.sent, whole)) continue;
      if (r.value.position || r.value.state) readings.set(id, { ...r, left: true, value: retained(r.value) });
      else readings.delete(id);
    }
  for (const [id, raw] of Object.entries(patches)) {
    const old = readings.get(id);
    if (!raw) {
      readings.delete(id);
      continue;
    }
    const { patch, late } = notOlder(old?.sent ?? {}, raw, received);
    if (late && !FIELDS.some((k) => patch[k] !== undefined)) continue;
    const base = old && mode === 'replace' && !late ? retained(old.value) : old?.value;
    const value = mergeState(base, patch);
    if (!value) {
      readings.delete(id);
      continue;
    }
    const time = readingTime({ value: { at: patch.at ?? undefined }, received });
    const times: ReadingTimes = {
      ...(value.position ? { position: patch.position || !old ? time : readingTime(old, 'position') } : {}),
      ...(value.state ? { state: patch.state !== undefined || !old ? time : readingTime(old, 'state') } : {}),
    };
    // Full messages come one after the other, so another value after a silence says that it changed somewhere in it.
    // A feed that sends only changes is silent because nothing changed.
    const before: ReadingTimes['before'] = {};
    const gap: { position?: readonly [number, number]; state?: readonly [number, number] } = {};
    for (const k of ['position', 'state'] as const) {
      if (!old?.value[k] || times[k] === undefined || patch[k] === undefined) continue;
      const was = readingTime(old, k);
      gap[k] = [was, time];
      if (mode === 'replace' && value[k] !== old.value[k] && time - was > SILENCE_S * 1000) before[k] = was;
    }
    if (before.position !== undefined || before.state !== undefined) times.before = before;
    readings.set(id, { value, received, times, gap, sent: sentNow(old?.sent ?? {}, patch, received) });
  }
}

const timesOf = (r: Reading): ReadingTimes => ({
  ...(r.value.position ? { position: readingTime(r, 'position') } : {}),
  ...(r.value.state ? { state: readingTime(r, 'state') } : {}),
});

/**
 * Old readings must not look like news. A position older than the limit is only the last one known, and
 * an old state is unknown. How far that reaches in the network is for the solver to say.
 */
export function applyAge(readings: ReadonlyMap<string, Reading>, now: number, limitS: number): { states: ExternalStates; stale: string[] } {
  const states: ExternalStates = Object.create(null);
  const stale: string[] = [];
  for (const [id, r] of readings) {
    const old = (field?: 'position' | 'state') => (now - readingTime(r, field)) / 1000 > limitS;
    // It was too old for a while, and nobody looked: the timers of a page do not run while it sleeps. That counts as well.
    const before = { ...r.times?.before };
    for (const k of ['position', 'state'] as const) {
      const [from, to] = r.gap?.[k] ?? [0, 0];
      if (to - from > limitS * 1000) before[k] = from;
    }
    const x: ExternalState = {
      ...r.value,
      ...(r.value.position || r.value.state ? { times: { ...timesOf(r), ...(before.position !== undefined || before.state !== undefined ? { before } : {}) } } : {}),
    };
    const position = !!x.position && old('position');
    const state = !!x.state && old('state');
    const rest = !x.position && !x.state && old();
    if (position || rest) x.stale = true;
    if (state) x.state = 'unknown';
    if (position || state || rest) stale.push(id);
    states[id] = x;
  }
  return { states, stale };
}
