/**
 * What is still in doubt, and what ends it: time, or something that somebody has to do or to read.
 *
 * The times are those of `SETTLES`, one after the other: a generator waits for its transfer switches, a UPS for
 * its generator, a transfer switch for the one before it. A time is promised only where every device on the way
 * settles by itself. `packages/core/tests/waits.test.ts` holds each promise against what the plant then does.
 */
import { SETTLES, type Doubt } from './doubt';
import { SWITCHING, type Model } from './model';
import type { Senses, Sure } from './solver';

/** Why no time ends a doubt. */
export type WaitReason =
  /** a reading is missing now */
  | 'reading'
  /** the other system calls it dead, and the model finds it live */
  | 'feed-dead'
  /** the other system spoke against it, or did not know it, and nothing was heard of it since */
  | 'no-reading'
  /** a transfer switch in manual */
  | 'manual'
  /** the own breaker of a generator, which stands still */
  | 'breaker'
  /** a static switch between two good sources */
  | 'static'
  /** a scheme of mains and a tie that may stand half way */
  | 'scheme'
  /** a UPS without an input, on a battery that may be empty */
  | 'battery'
  /** the same, and the document does not say how long that battery lasts */
  | 'guess'
  /** neither of its sources is there */
  | 'no-source';

export interface Waits {
  /** Seconds after which all of `settling` has settled if every reading stays as it is, counted from when no reading is missing. null: time ends nothing here. */
  seconds: number | null;
  /** devices that time settles */
  settling: string[];
  /** items that are unknown now, and certain after `seconds` */
  items: string[];
  /** items that are unknown now, and for which no time is promised */
  open: string[];
  /** what no time ends, by reason */
  stuck: { why: WaitReason; ids: string[] }[];
  /** automatic devices that do not settle, only because what they go by hangs on something in `stuck` */
  behind: string[];
  /** batteries and generators of which the charge or the fuel stays open, because the document gives no power for a load behind them */
  unrated: string[];
}

/** What stands in the plant, as far as this needs it. */
export interface WaitsInput {
  model: Model;
  doubt: Doubt;
  sure: Senses<Sure>;
  here: Senses<boolean>;
  /** no position or state is known of these now */
  missing: ReadonlySet<string>;
  /** items that the other system calls dead, and that the model does not find dead */
  disputed: readonly string[];
  reported: Readonly<Record<string, 'energized' | 'dead'>>;
  inManual: (ats: string) => boolean;
  /** generators that a transfer switch can call for, and the other way round */
  gensOf: (ats: string) => readonly string[];
  callersOf: (gen: string) => readonly string[];
  /** the generator of which this is the own breaker */
  ownerOf: (breaker: string) => string | undefined;
  /** seconds that a UPS waits and walks in once its input is good */
  upsTakes: (ups: string) => number;
  /** what this UPS runs on for good: false where the operator wants nothing of its input */
  upsWaits: (ups: string) => boolean;
  /** a tie scheme that time settles: its breakers stand as it puts them, or are on their way there */
  schemeSettles: (id: string) => boolean;
  /** every item that can have to do with power at this one */
  wayTo: (id: string) => ReadonlySet<string>;
  /** items that show something unknown now */
  unknown: readonly string[];
  /** items for which there is no source, with everything as it was last known */
  bare: ReadonlySet<string>;
  /** seconds for which nothing settles yet, because the readings of now may still be on their way */
  soonest: number;
  /** batteries and generators of an open charge or fuel behind which a load has no power in the document */
  unrated: readonly string[];
  /** a UPS of which the document does not say how long its battery lasts */
  guessed: (ups: string) => boolean;
}

/** When something settles: seconds from now, or why it does not, and at which device that lies. */
type When = number | { why: WaitReason; at: string };
const latest = (all: readonly When[]): When => all.find((x) => typeof x === 'object') ?? Math.max(0, ...(all as number[]));
const after = (w: When, s: number): When => (typeof w === 'object' ? w : w + s);
/** Something that stands so much longer than it should needs more than time. */
const GRACE_S = 10;

export function waitsOf(x: WaitsInput): Waits {
  const { model, doubt: d, sure, here } = x;
  const memo = new Map<string, When>();
  const once = (key: string, make: () => When): When => {
    const known = memo.get(key);
    if (known !== undefined) return known;
    // two that wait for each other: nothing here can tell when they are through
    memo.set(key, { why: 'no-reading', at: key.split(/[ #]/).find((k) => model.nodes.has(k)) ?? '' });
    const w = make();
    memo.set(key, w);
    return w;
  };
  /** what is left of a time that runs since `n` ticks */
  const left = (whole: number, n: number, at: string, why: WaitReason = 'no-reading'): When => {
    const s = whole - n / 10;
    return s > 0 ? s : s > -GRACE_S ? 1 : { why, at };
  };
  const schemeOf = (cb: string) => model.doc.automation.find((a) => a.id in d.mtm && [...a.mains, a.tie].includes(cb));

  /** when everything on the way to this end of a device is certain */
  const end = (id: string, port: string): When =>
    once(`${id}#${port}`, () => {
      const from = model.links.filter((l) => l.b === `${id}#${port}`).map((l) => l.edge.from);
      return latest(from.flatMap((f) => [...x.wayTo(f)].filter((y) => y !== id).map((y) => passes(y))));
    });
  const flat = (ups: string): WaitReason => (x.guessed(ups) ? 'guess' : 'battery');
  const spokenAgainst = (id: string) => (d.shaken.includes(id) || x.disputed.includes(id)) && !x.missing.has(id);
  /** the same for an end that is not certain now. Where nothing on the way says why, nothing says for how long either. */
  const unsureEnd = (id: string, port: string, now: Sure): When => {
    const w = end(id, port);
    return w === 0 && now === null && !x.missing.size ? { why: 'no-reading', at: id } : w;
  };
  /** when it is certain what passes through this item */
  const passes = (id: string): When => {
    if (d.shaken.includes(id) && !x.missing.has(id)) return { why: x.reported[id] === 'dead' ? 'feed-dead' : 'no-reading', at: id };
    if (x.disputed.includes(id)) return { why: 'feed-dead', at: id };
    if (d.ats[id]) return ats(id);
    if (d.generators[id]) return gen(id);
    // on its battery it gives power for as long as that lasts
    if (model.nodes.get(id)!.node.type === 'ups' && sure.ups(id, 'input') === false && sure.ups(id, 'battery') !== false) return { why: flat(id), at: id };
    if (d.ups[id]) return ups(id);
    // between two good sources it gives power from either
    if (d.sts[id]) return latest([end(id, 's1'), end(id, 's2')]);
    if (d.breakers[id] === undefined) return 0;
    const scheme = schemeOf(id);
    if (scheme) return tie(scheme.id);
    const owner = x.ownerOf(id);
    return owner && d.generators[owner] ? gen(owner) : 0;
  };
  /** whether a transfer switch calls for its generators */
  const calls = (id: string): When =>
    once(`calls ${id}`, () => {
      const a = d.ats[id];
      if (!a) return 0;
      if (spokenAgainst(id)) return passes(id);
      if (x.inManual(id)) return { why: 'manual', at: id };
      if (a.sees === null) return after(unsureEnd(id, 'normal', sure.good(id, 'normal')), SETTLES.atsAtRest);
      return a.sees ? left(SETTLES.atsAtRest, a.n, id) : left(SETTLES.atsCalls, a.n, id);
    });
  /** where a transfer switch stands */
  const ats = (id: string): When =>
    once(`ats ${id}`, () => {
      const a = d.ats[id]!;
      if (a.position) return 0;
      if (x.inManual(id)) return { why: 'manual', at: id };
      if (a.sees) return left(SETTLES.atsNormal, a.n, id);
      if (a.sees === false && a.other) return left(SETTLES.atsEmergency, a.both, id);
      const other = latest([end(id, 'emergency'), ...x.gensOf(id).map((g) => (d.generators[g] ? gen(g) : 0))]);
      if (a.sees === false) return other === 0 && !here.good(id, 'emergency') ? { why: 'no-source', at: id } : after(other, SETTLES.atsEmergency);
      const normal = unsureEnd(id, 'normal', sure.good(id, 'normal'));
      return here.good(id, 'normal') ? after(normal, SETTLES.atsNormal) : after(latest([normal, other]), SETTLES.atsEmergency);
    });
  const gen = (id: string): When =>
    once(`gen ${id}`, () => {
      const g = d.generators[id]!;
      const shut = Object.keys(d.breakers).find((cb) => x.ownerOf(cb) === id && spokenAgainst(cb));
      if (g.sees && shut) return passes(shut);
      if (g.sees !== null) return g.sees ? left(SETTLES.genOnBus, g.closing || g.n, id) : left(SETTLES.genAtRest, g.n, id);
      // one that is certainly called for goes on the bus, and any other one stands still in less time than the switch takes to stop calling
      const callers = x.callersOf(id);
      return callers.length ? latest(callers.map((c) => after(calls(c), d.ats[c]?.sees === false ? SETTLES.genOnBus : SETTLES.genAtRest))) : { why: 'no-reading', at: id };
    });
  const ups = (id: string): When =>
    once(`ups ${id}`, () => {
      const u = d.ups[id]!;
      if (!x.upsWaits(id)) return after(end(id, 'bypass'), 1);
      if (u.sees) return left(x.upsTakes(id), u.n, id);
      const battery = sure.ups(id, 'battery');
      if (u.sees === false && battery === null) return { why: flat(id), at: id };
      if (u.sees === false) return battery || sure.ups(id, 'bypass') !== null ? 1 : after(unsureEnd(id, 'bypass', null), 1);
      return after(unsureEnd(id, 'input', sure.ups(id, 'input')), x.upsTakes(id));
    });
  const tie = (id: string): When =>
    once(`tie ${id}`, () => {
      const a = model.doc.automation.find((y) => y.id === id)!;
      if (!x.schemeSettles(id)) return { why: 'scheme', at: a.tie };
      const supplies = a.mains.map((m) => sure.supply(m, 'line'));
      const whole = a.delayS + a.returnS + 2;
      return supplies.includes(null) ? after(latest(a.mains.map((m) => end(m, 'line'))), whole) : left(whole, d.mtm[id]!.n, a.tie, 'scheme');
    });

  const all = new Map<string, When>();
  for (const id of x.missing) all.set(id, { why: 'reading', at: id });
  for (const id of [...d.shaken, ...x.disputed]) if (!x.missing.has(id)) all.set(id, passes(id));
  for (const id of Object.keys(d.ats)) if (!all.has(id)) all.set(id, latest([ats(id), calls(id)]));
  for (const id of Object.keys(d.generators)) if (!all.has(id)) all.set(id, gen(id));
  for (const id of Object.keys(d.ups)) if (!all.has(id)) all.set(id, ups(id));
  for (const id of Object.keys(d.sts)) {
    if (all.has(id)) continue;
    const both = here.good(id, 's1') && here.good(id, 's2');
    all.set(id, both ? { why: 'static', at: id } : after(latest([end(id, 's1'), end(id, 's2')]), 1));
  }
  for (const cb of Object.keys(d.breakers)) {
    if (all.has(cb)) continue;
    const scheme = schemeOf(cb);
    const owner = x.ownerOf(cb);
    // one that is drawn closed may stand open since its set ran, and time does not show that
    all.set(cb, scheme ? tie(scheme.id) : d.breakers[cb] || !owner || !d.generators[owner] ? { why: 'breaker', at: cb } : gen(owner));
  }

  // a scheme of which all breakers are told, or that has only its own phase open
  for (const a of model.doc.automation) if (a.id in d.mtm && ![...a.mains, a.tie].some((cb) => all.has(cb))) all.set(a.tie, tie(a.id));

  /** the seconds after which this item is certain, or why nobody can say */
  const certain = (id: string): When => {
    const own = all.get(id);
    if (typeof own === 'object' && own.why !== 'static') return own;
    // it shows all of its ends: also the source that it does not stand on, and what is behind it while it is open
    const { type } = model.nodes.get(id)!.node;
    const sides = [id, ...model.incoming.get(id)!.map((e) => e.from), ...(SWITCHING.has(type) ? model.outgoing.get(id)!.map((e) => e.to) : [])];
    const near = [...new Set(sides.flatMap((side) => [...x.wayTo(side)]))];
    // live only by the word of the other system: what is beside it hangs on that word
    const ways = latest(near.map((y) => (x.reported[y] === 'energized' && x.bare.has(y) ? { why: 'no-reading', at: y } : passes(y))));
    const beside = model.outgoing.get(id)!.map((e) => all.get(e.to));
    const shut = beside.find((w) => typeof w === 'object' && w.why === 'breaker');
    if (shut) return shut;
    // something that is not before it leaves it open, such as power that may come from behind
    return ways === 0 && own === undefined && !x.missing.size ? latest([...all.values()]) : latest([ways, typeof own === 'object' ? 0 : (own ?? 0)]);
  };
  const times = new Map(x.unknown.map((id) => [id, certain(id)]));
  const items = [...times].filter(([, w]) => typeof w === 'number').map(([id]) => id);
  const settling = [...all].filter(([, w]) => typeof w === 'number').map(([id]) => id);
  const seconds = [...[...all.values()].filter((w) => typeof w === 'number'), ...items.map((id) => times.get(id) as number)];
  const stuck = new Map<WaitReason, Set<string>>();
  for (const w of all.values()) if (typeof w === 'object') stuck.set(w.why, (stuck.get(w.why) ?? new Set()).add(w.at));
  const behind = [...all].filter(([id, w]) => typeof w === 'object' && w.at !== id && !stuck.get(w.why)!.has(id)).map(([id]) => id);
  return {
    seconds: seconds.length ? Math.ceil(Math.max(x.soonest, ...seconds)) : null,
    settling,
    items,
    open: [...times.keys()].filter((id) => !items.includes(id)),
    stuck: [...stuck].map(([why, ids]) => ({ why, ids: [...ids].sort() })),
    behind: behind.sort(),
    unrated: [...x.unrated],
  };
}

/** What a person needs to know about a doubt that time does not end. `tags`: the items, as text. */
export function stuckText(why: WaitReason, tags: string, one: boolean): string {
  switch (why) {
    case 'reading':
      return `Nobody knows the state of ${tags} now.`;
    case 'feed-dead':
      return `The live feed calls ${tags} de-energized, and the model finds ${one ? 'it' : 'them'} live. No time settles that: what hangs on ${one ? 'it' : 'them'} stays unknown until the two agree.`;
    case 'no-reading':
      return `${tags}: unknown until a reading or a command says where ${one ? 'it stands' : 'they stand'}.`;
    case 'manual':
      return `${tags} ${one ? 'is' : 'are'} in manual, so no time tells which source ${one ? 'it is' : 'they are'} on. A manual transfer or the mode automatic does.`;
    case 'breaker':
      return `${tags}: nobody knows whether ${one ? 'it stands' : 'they stand'} open or closed. That shows when the generator runs next, or when a reading comes.`;
    case 'static':
      return `${tags} may stand on either source. That shows when ${one ? 'it moves' : 'they move'} next, or when a reading comes.`;
    case 'scheme':
      return `${tags}, tie scheme: time alone does not settle it. It needs a reading of its breakers.`;
    case 'battery':
      return `${tags} without an input: not known until a full battery would be empty, which can take hours.`;
    case 'guess':
      return `${tags} without an input: the one-line does not say how long ${one ? 'its battery lasts' : 'their batteries last'}, so nobody knows when ${one ? 'it is' : 'they are'} empty. A reading settles it.`;
    case 'no-source':
      return `${tags} ${one ? 'has' : 'have'} no good source now. Where ${one ? 'it stands' : 'they stand'} shows when one is back.`;
  }
}

/** The same for the devices that wait for it. */
export const behindText = (tags: string, one: boolean): string => `${tags} ${one ? 'goes' : 'go'} by what that leaves open, and ${one ? 'settles' : 'settle'} only after it.`;
