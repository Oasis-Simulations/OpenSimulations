/**
 * The plant: device states, operator commands and the automatic sequences that follow a loss of
 * power. It steps on a fixed tick and calls the solver after every change, so a run with the
 * same commands always gives the same result.
 *
 * It is a model for looking and rehearsing. It never proposes which devices to isolate and it
 * holds no locks or permits.
 *
 * What a live feed does not know, the automatic devices do not know either: what a transfer switch
 * did hangs on whether its normal supply was there. The plant goes on as if everything were as it was
 * last known, and beside it `Doubt` says which devices may have done something else. What is shown is
 * only what holds for whatever they did. How a device gets into doubt and out of it is in `doubt.ts`.
 */
import { anyOf, isEmpty, noDoubt, SETTLES, type Doubt, type MtmDoubt } from './doubt';
import { initAts, manualTransfer, setMode, stepAts, senseSources, type AtsSettings, type AtsSource, type AtsState } from './devices/transfer-switch';
import {
  generatorCommand,
  generatorGood,
  generatorTurns,
  GEN_FAILED,
  GEN_RUNNING,
  initGenerator,
  loadGenerator,
  stepGenerator,
  type GeneratorBreaker,
  type GeneratorIo,
  type GenSettings,
  type GenState,
} from './devices/standby-generator';
import { r3 } from './devices/math';
import { describesBattery, SWITCHING, type Model } from './model';
import { behindText, stuckText, waitsOf, type Waits } from './waits';
import { ratedLoadKw, survey, type ElectricalState, type Finding, type Solution, type Sure, type Survey, type SwitchPos, type UpsMode } from './solver';

export const TICK_S = 0.1;

export const ATS_DEFAULTS: AtsSettings = { tdes_s: 1, tdne_s: 0.5, tden_s: 20, tdec_s: 30, pickup_pct: 90, dropout_pct: 85 };
export const GEN_DEFAULTS: GenSettings = {
  start_delay_s: 0,
  crank_s: 3,
  rest_s: 5,
  attempts: 3,
  runup_s: 5,
  sync_s: 3,
  cooldown_s: 10,
  tank_l: 4000,
  fuel_curve_lph: [
    [0, 18],
    [0.25, 78],
    [0.5, 135],
    [0.75, 196],
    [1, 262],
  ],
};

/**
 * A UPS takes a returned input only after it has been good for a while (rectifier hold-off: 1 to 180 s
 * can be set, and units come with 1 s or 10 s) and then takes the load over from the battery step by step
 * (walk-in: 1 to 60 s, 10 s as delivered).
 */
export const UPS_HOLD_S = 10;
export const UPS_WALK_S = 10;
/** Recharge takes ten times as long as the discharge did, and a day at the most. */
const RECHARGE = 10;

export interface UpsState {
  mode: UpsMode;
  /** what the operator asked for */
  want: 'inverter' | 'bypass' | 'off';
  /** 0..1 charge of the battery inside the UPS, when no battery is drawn */
  soc: number;
  /** seconds that the input has been good without a break, up to `UPS_HOLD_S` */
  ok: number;
  /** seconds that it has waited for its turn after that: UPS that one generator can feed take their input one after the other */
  turn: number;
  /** 0..1, how much of the load the input has taken over from the battery */
  walk: number;
}
export interface MtmState {
  timer: number;
  phase: 'normal' | 'losing' | 'transferred' | 'returning';
  lost: 0 | 1 | null;
}

/** All state that changes. JSON: save it, send it, restore it. */
export interface PlantState {
  t: number;
  switches: Record<string, SwitchPos>;
  utilities: Record<string, boolean>;
  generators: Record<string, GenState>;
  ats: Record<string, AtsState>;
  sts: Record<string, 's1' | 's2'>;
  ups: Record<string, UpsState>;
  soc: Record<string, number>;
  loads: Record<string, number>;
  mtm: Record<string, MtmState>;
  /** generator breakers that a person opened. The controller leaves them alone until a person closes them or sets the generator to automatic. */
  held: Record<string, true>;
  /** switching devices that moved, the last one first */
  moved: string[];
  /** what nobody knows of all this, because a live feed left something open; not there while everything is known */
  doubt?: Doubt;
}

/** What a live feed knows and does not know, beside the positions. */
export interface FeedFacts {
  /** ids whose position is only the last one known: too old, or no longer sent */
  stale?: readonly string[];
  /** ids of which the other system says that it does not know their state */
  unknown?: readonly string[];
  /** what the other system says: `energized` makes an item a source where the model finds none */
  reported?: Readonly<Record<string, 'energized' | 'dead'>>;
  /** ids in `reported` that this message names. The words of the others are older. Missing: it names all of them. */
  fresh?: readonly string[];
  /** ms, when this message came, by the clock of the next three. Missing: the clock of the plant. */
  now?: number;
  /** ms, when the words of `fresh` were true. Missing for an item: now. */
  said?: Readonly<Record<string, number>>;
  /** ms, the newest reading of this message that says that something is open or dead now and was not known to be so before. Missing: there is none. */
  lossAt?: number;
  /** One of those is of an item of which there was no reading at all before: it may have been so for any time. */
  first?: boolean;
  /**
   * How many seconds ago a position or a state was last known to be true, where the feed did not know it since:
   * a reading that turned too old, or one that came with another value after a silence. The plant then goes back
   * to that moment and runs on from there without the reading.
   */
  silent?: Readonly<Record<string, { position?: number; state?: number }>>;
}

export type Command =
  | { cmd: 'switch.set'; id: string; to: 'open' | 'closed' }
  | { cmd: 'switch.trip'; id: string }
  | { cmd: 'switch.reset'; id: string }
  | { cmd: 'switch.rack'; id: string; to: 'in' | 'out' }
  | { cmd: 'utility.set'; id: string; on: boolean }
  | { cmd: 'gen.start' | 'gen.stop' | 'gen.auto' | 'gen.reset'; id: string }
  | { cmd: 'ats.mode'; id: string; to: 'auto' | 'manual' }
  | { cmd: 'ats.transfer'; id: string; to: 'normal' | 'emergency' }
  | { cmd: 'sts.transfer'; id: string; to: 's1' | 's2' }
  | { cmd: 'ups.set'; id: string; to: 'inverter' | 'bypass' | 'off' }
  | { cmd: 'load.set'; id: string; kw: number };

export interface CommandResult {
  ok: boolean;
  /** why the plant refused, in plain words */
  reason?: string;
}

export interface PlantEvent {
  t: number;
  id: string;
  kind: 'action' | 'state' | 'alarm' | 'clear' | 'refused';
  text: string;
}

/** What never changes for a model. */
interface Layout {
  /** generators that a transfer switch can call for */
  gensOf: Map<string, string[]>;
  /** the breakers right behind each generator */
  breakersOf: Map<string, string[]>;
  /** batteries drawn behind each UPS, connected or not */
  banksOf: Map<string, string[]>;
  /** UPS of which the document does not say how long they last on battery, and those that share one with them */
  guessed: Set<string>;
  ownBypass: Set<string>;
  /** breakers that a transfer scheme works */
  schemed: Set<string>;
  /** the place of a UPS among those that one generator can feed, 0 first */
  turnOf: Map<string, number>;
}
const layouts = new WeakMap<Model, Layout>();
function layoutOf(model: Model): Layout {
  const known = layouts.get(model);
  if (known) return known;
  const l: Layout = {
    gensOf: new Map(),
    breakersOf: new Map(),
    banksOf: new Map(),
    guessed: new Set(),
    ownBypass: new Set(),
    schemed: new Set(model.doc.automation.flatMap((a) => [...a.mains, a.tie])),
    turnOf: new Map(),
  };
  for (const { node } of model.nodes.values()) {
    if (node.type === 'ats') l.gensOf.set(node.id, behind(model, `${node.id}#emergency`, 'generator'));
    if (node.type === 'ups') l.banksOf.set(node.id, behind(model, `${node.id}#dc`, 'battery'));
    if (node.type === 'generator')
      l.breakersOf.set(
        node.id,
        model.outgoing
          .get(node.id)!
          .map((e) => e.to)
          .filter((x) => SWITCHING.has(model.nodes.get(x)!.node.type)),
      );
  }
  for (const x of model.links) if (x.b.endsWith('#bypass')) l.ownBypass.add(x.edge.to);
  for (const id of l.banksOf.keys()) if (!describesBattery(model.nodes.get(id)!.node)) l.guessed.add(id);
  // a battery behind two UPS is as little described as the lesser of them
  for (const id of l.guessed) for (const [other, banks] of l.banksOf) if (banks.some((b) => l.banksOf.get(id)!.includes(b))) l.guessed.add(other);
  const gens = new Map<string, string[]>();
  for (const id of l.banksOf.keys()) {
    const mine = behind(model, `${id}#input`, 'generator');
    const taken = new Set([...gens].filter(([, g]) => g.some((x) => mine.includes(x))).map(([x]) => l.turnOf.get(x)!));
    let turn = 0;
    while (taken.has(turn)) turn++;
    l.turnOf.set(id, turn);
    gens.set(id, mine);
  }
  layouts.set(model, l);
  return l;
}

/** Runs that ended, seen as ticks: a time in seconds is over after this many. */
const ticks = (seconds: number) => Math.ceil(seconds / TICK_S);
/**
 * How long one reading of a live feed may be behind another, in seconds. A breaker opens, and the feed still
 * calls the bus behind it energized for a moment. A word that is taken back within this time proved nothing.
 */
const FEED_LAG_S = 5;
/** After a time in which nothing was heard, how long the devices that act at once wait for the readings of now. */
const HEARS_S = 2;
/** Every so many ticks the plant remembers where it stood, for as long as a feed may be silent before it is told so. */
const MARK_EVERY = 50;
const REMEMBERS_S = 300;

/** a controller without a source goes dark within this time, whatever store it has */
const DARK_S = 240;

/** ms. `said`: when a word was true, by its sender. `counts`: up to when it is taken to be true. */
interface Told {
  said: number;
  counts: number;
}
/** Where the plant stood at a moment of a live feed, with what it goes by beside its state. */
interface Mark {
  /** ticks since the plant was made */
  n: number;
  /** what had happened by then, as a place in the journal */
  at: number;
  /** nothing before this moment counts any more */
  origin: boolean;
  state: PlantState;
  facts: { positions: Record<string, SwitchPos>; more: FeedFacts };
  fed: Set<string>;
  unknownPositions: Set<string>;
  before: Map<string, SwitchPos>;
  holds: Set<string>;
  told: Map<string, Told>;
  bare: Survey['bare'] | null;
  lostAt: Map<string, number>;
  clock: { n: number; ms: number };
  held: Map<string, Sure>;
  provisional: Map<string, { says: 'energized' | 'dead'; ids: Set<string>; left: number }>;
}
type Deed = { n: number } & ({ positions: Record<string, SwitchPos>; more: FeedFacts } | { command: Command });
/** a guard only: every loop below comes to rest by itself */
const ROUNDS = 200;

export class Plant {
  readonly model: Model;
  state: PlantState;
  /** what is known: for showing */
  solution!: Solution;
  /** what the controllers go by: the plant as last known, and what of it is certain */
  private eyes!: Survey;
  /** devices, positions and sources that may be different from what `state` says */
  private unsure: ReadonlySet<string> = new Set();
  /** devices whose position comes from a live feed; nothing here may operate them */
  private fed = new Set<string>();
  private facts: { positions: Record<string, SwitchPos>; more: FeedFacts } = { positions: {}, more: {} };
  /** Items whose word "energized" is not older than what happened here. It loses that when the plant loses the source that explained it. */
  private holds = new Set<string>();
  /** ms, when each word "energized" was true */
  private told = new Map<string, Told>();
  /** the items without a source of their own when the plant looked last. null: no feed ran then */
  private bare: Survey['bare'] | null = null;
  /** ms, when each item last lost its source, or may have. A word from before that says nothing. */
  private lostAt = new Map<string, number>();
  /** the time of the last message, and the tick at which it came */
  private clock = { n: 0, ms: 0 };
  /** what a word shook, for as long as that word may only have been behind another reading */
  private provisional: Mark['provisional'] = new Map();
  /** static switches: whether the source that they stand on was good when the plant looked last */
  private heldBefore = new Map<string, Sure>();
  /** positions from before the feed, to go back to when it ends */
  private before = new Map<string, SwitchPos>();
  private unknownPositions = new Set<string>();
  /** the battery or the fuel of something in doubt changed in the last tick, or a time runs */
  private drifting = false;
  /** no device leaves the doubt before this tick */
  private notBefore = 0;
  /** goes up with every change that only a new solution can show */
  private version = 0;
  private solvedAt = '';
  private events: PlantEvent[] = [];
  /** ticks since the plant was made */
  private n = 0;
  /** where it stood, and what was done since, while a live feed runs */
  private marks: Mark[] = [];
  private journal: Deed[] = [];
  /** deeds that were dropped from the journal */
  private dropped = 0;
  /** since when neither input of a transfer switch is live */
  private readonly dark = new Map<string, number>();
  private readonly gensOf: Layout['gensOf'];
  private readonly breakersOf: Layout['breakersOf'];
  private readonly banksOf: Layout['banksOf'];
  private readonly ownBypass: Layout['ownBypass'];
  private readonly schemed: Layout['schemed'];
  private readonly turnOf: Layout['turnOf'];

  constructor(model: Model, state?: PlantState) {
    this.model = model;
    ({ gensOf: this.gensOf, breakersOf: this.breakersOf, banksOf: this.banksOf, ownBypass: this.ownBypass, schemed: this.schemed, turnOf: this.turnOf } = layoutOf(model));
    this.state = state ? complete(state, this.turnOf) : this.initial();
    this.resolve();
  }

  private initial(): PlantState {
    const s: PlantState = { t: 0, switches: {}, utilities: {}, generators: {}, ats: {}, sts: {}, ups: {}, soc: {}, loads: {}, mtm: {}, held: {}, moved: [] };
    for (const info of this.model.nodes.values()) {
      const { node } = info;
      const id = node.id;
      if (SWITCHING.has(node.type)) s.switches[id] = node.normal ?? 'closed';
      else if (node.type === 'utility') s.utilities[id] = true;
      else if (node.type === 'generator') s.generators[id] = initGenerator(90, 0);
      else if (node.type === 'ats') s.ats[id] = initAts();
      else if (node.type === 'sts') s.sts[id] = 's1';
      else if (node.type === 'ups') s.ups[id] = { mode: 'inverter', want: 'inverter', soc: 1, ok: UPS_HOLD_S, turn: this.turnOf.get(id)! * UPS_WALK_S, walk: 1 };
      else if (node.type === 'battery') s.soc[id] = 1;
      else if (node.type === 'load') s.loads[id] = ratedLoadKw(info) ?? 0;
    }
    for (const a of this.model.doc.automation) s.mtm[a.id] = { timer: 0, phase: 'normal', lost: null };
    return s;
  }

  /** Back to the start. A live feed goes on, and what nobody knew before nobody knows now. */
  reset(): void {
    this.events = [];
    this.takeOver(this.initial());
  }

  snapshot(): PlantState {
    return structuredClone(this.state);
  }
  /** Take a saved state. What a live feed holds stays as the feed says. */
  restore(s: PlantState): void {
    this.takeOver(complete(structuredClone(s), this.turnOf));
  }
  /**
   * Go on from another state. Where nobody knew what a device did, that is still so: the device may be
   * where it was or where the new state puts it, so it is in doubt until it has settled.
   */
  private takeOver(next: PlantState): void {
    const was = this.state;
    const { positions, more } = this.facts;
    this.state = next;
    // Without a feed there is no site that went its own way: the model goes on from that state, with what was open in it.
    if (this.following) {
      const old = was.doubt ?? noDoubt();
      const d = (next.doubt ??= noDoubt());
      const join = (a: readonly string[], b: readonly string[]) => [...new Set([...a, ...b])].sort();
      d.shaken = join(d.shaken, old.shaken);
      d.disputed = join(d.disputed, old.disputed);
      if (old.against) d.against = join(d.against ?? [], old.against);
      Object.assign(d.breakers, old.breakers);
      for (const id of this.stores()) {
        const of = (s: PlantState, x: Doubt): [number, number] => x.charge[id] ?? [this.chargeIn(s, id), this.chargeIn(s, id)];
        const [a, b] = [of(was, old), of(next, d)];
        d.charge[id] = [Math.min(a[0], b[0]), Math.max(a[1], b[1])];
      }
      for (const id of Object.keys(next.generators)) {
        const least = Math.min(was.generators[id]!.fuelPct - (old.fuel[id] ?? 0), next.generators[id]!.fuelPct - (d.fuel[id] ?? 0));
        d.fuel[id] = Math.max(0, next.generators[id]!.fuelPct - least);
      }
      // what a device had proved when the state was saved says nothing about where it stands now
      this.doubtDevices();
    }
    this.before.clear();
    this.fed = new Set();
    this.provisional.clear();
    this.forget();
    // it is no news: what the feed said before stands as it stood
    this.bare = null;
    this.follow(positions, asBefore(more));
  }
  /** Whether a live feed tells a position or a state now. */
  private get following(): boolean {
    const { unknown, stale, reported } = this.facts.more;
    return this.fed.size > 0 || !!unknown?.length || !!stale?.length || Object.keys(reported ?? {}).length > 0;
  }
  /** Every automatic device may stand anywhere, and has proved nothing yet. */
  private doubtDevices(): void {
    const s = this.state;
    const d = (s.doubt ??= noDoubt());
    /** nothing was missing until now: only what they did before the feed is not known */
    const begun = new Set(
      this.model.doc.automation.filter((a) => (d.mtm[a.id]?.begun ?? !d.mtm[a.id]) && ![...a.mains, a.tie].some((cb) => d.shaken.includes(cb))).map((a) => a.id),
    );
    [d.ats, d.generators, d.ups, d.mtm] = [{}, {}, {}, {}];
    for (const id of Object.keys(s.ats)) this.doubtAts(id, null, false);
    for (const id of Object.keys(s.generators)) {
      this.doubtGenerator(id);
      // One that is drawn closed stands so until its set has run once, and open after that. A set that rests does not tell which.
      for (const cb of this.freeBreakers(id)) if (d.breakers[cb] !== undefined && (this.model.nodes.get(cb)!.node.normal ?? 'closed') === 'closed') d.breakers[cb] = true;
    }
    for (const id of Object.keys(s.ups)) this.doubtUps(id);
    for (const id of Object.keys(s.sts)) d.sts[id] ??= { was: this.does(id) };
    for (const a of this.model.doc.automation) {
      this.doubtMtm(a.id);
      if (begun.has(a.id)) d.mtm[a.id]!.begun = true;
      for (const cb of [...a.mains, a.tie]) if (['open', 'closed'].includes(s.switches[cb]!)) d.breakers[cb] ??= false;
    }
  }
  /**
   * Nothing is known of what the automatic devices and the batteries did until now: a live feed begins, or
   * the model did not run for a while. Each device is in doubt until it has settled. Breakers and utilities
   * that no feed tells stay as they are, and so do the modes that a person gave, the loads and the fuel.
   */
  loseTrack(text: string): void {
    this.doubtDevices();
    const d = this.state.doubt!;
    for (const id of this.stores()) d.charge[id] = [0, 1];
    this.heldBefore.clear();
    this.forget();
    // the readings that are there may be from before: give the next ones time to come
    this.notBefore = this.n + ticks(HEARS_S);
    this.log('', 'state', text);
    this.version++;
    this.resolve();
    if (this.following) this.remember(true);
  }
  /** Time went by in which the model did not run and the feed was not heard. */
  skip(seconds: number, text: string): void {
    this.state.t = r3(this.state.t + seconds);
    this.loseTrack(text);
  }

  /**
   * Take switch positions from another system, with what it does not know. Those devices then follow
   * the feed: commands and automatic closing and opening here leave them alone. A device that the
   * next call does not name goes back to the position it had before the feed. Pass an empty record to
   * end the feed: then the plant is a model again, and everything is as the model has it.
   */
  follow(positions: Record<string, SwitchPos>, more: FeedFacts = {}): void {
    this.goBack(more.silent ?? {});
    const had = this.following;
    if (!had) {
      this.told.clear();
      this.lostAt.clear();
      this.bare = null;
    }
    const isSwitch = (id: string) => this.state.switches[id] !== undefined;
    const known = Object.keys(positions).filter(isSwitch);
    const unknown = (more.unknown ?? []).filter((id) => this.model.nodes.has(id));
    const fed = new Set([...known, ...(more.stale ?? []).filter(isSwitch), ...unknown.filter(isSwitch)]);
    // a position that the feed left open and does not name any more: no reading came back for it
    const left = [...this.fed].filter((id) => !fed.has(id) && this.unknownPositions.has(id));
    for (const id of this.fed) {
      if (fed.has(id)) continue;
      const back = this.before.get(id);
      this.before.delete(id);
      if (back && this.move(id, back)) this.log(id, 'state', `Live feed ended. ${WORDS[back]} in the model, as before`);
    }
    for (const id of fed) if (!this.fed.has(id)) this.before.set(id, this.state.switches[id]!);
    this.fed = fed;
    const last = this.facts.more;
    more = { ...more, silent: undefined };
    this.facts = { positions, more };
    this.unknownPositions = new Set([...(more.stale ?? []).filter(isSwitch), ...unknown.filter((id) => isSwitch(id) && !positions[id])]);
    for (const id of known) if (this.move(id, positions[id]!)) this.log(id, positions[id] === 'tripped' ? 'alarm' : 'state', `Live feed: ${WORDS[positions[id]!].toLowerCase()}`);

    const d = (this.state.doubt ??= noDoubt());
    for (const id of fed) delete d.breakers[id];
    // a utility has no reading to come back but the word that it is there
    const missing = (last.unknown ?? []).filter((id) => this.state.utilities[id] !== undefined && !unknown.includes(id));
    d.shaken = [...new Set([...d.shaken, ...missing, ...left])]
      .filter((id) => !(fed.has(id) && !this.unknownPositions.has(id)) && !(more.reported?.[id] === 'energized' && this.state.utilities[id]))
      .sort();
    d.disputed = d.disputed.filter((id) => more.reported?.[id] === 'dead');
    if (d.against) d.against = d.against.filter((id) => more.reported?.[id] === 'energized');
    if (!d.against?.length) delete d.against;
    const said = more.reported ?? {};
    for (const [word, x] of this.provisional) {
      const now = said[word];
      if (now === x.says) continue;
      this.provisional.delete(word);
      // It says the opposite now, so it was only behind. Not when it was not known in between, or when a device
      // may have brought the power back by another way: then the word was true, and what it shook stays so.
      if ((now !== 'energized' && now !== 'dead') || (now === 'energized' && this.mayTurnTo(word, 2 * FEED_LAG_S - x.left * TICK_S))) continue;
      const others = [...this.provisional.values()];
      d.shaken = d.shaken.filter((id) => !x.ids.has(id) || others.some((o) => o.ids.has(id)));
    }
    // the feed speaks of now, but only where this message names an item, and only as far as its times say so
    const here = this.time();
    if (more.now !== undefined) {
      this.clock = { n: this.n, ms: more.now };
      // a clock that was set back: what stood in its time before goes with it
      const back = more.now - here;
      if (back < -1000) {
        for (const [id, ms] of this.lostAt) this.lostAt.set(id, ms + back);
        for (const [id, x] of this.told) this.told.set(id, { said: x.said + back, counts: x.counts + back });
      }
    }
    const words = Object.keys(said).filter((id) => said[id] === 'energized');
    const fresh = more.fresh && new Set(more.fresh);
    this.holds = new Set(words.filter((id) => this.holds.has(id)));
    for (const id of words) {
      if (fresh && !fresh.has(id)) continue;
      const now = this.time();
      const when = more.said?.[id] ?? now;
      // the same word once more is no news
      if (more.said?.[id] !== undefined && when <= (this.told.get(id)?.said ?? -Infinity)) continue;
      // Two senders may have two clocks, so a loss counts from when it came. Only in one and the same message do the times decide.
      const together = more.lossAt !== undefined && when >= more.lossAt && when >= (this.lostAt.get(id) ?? -Infinity);
      this.told.set(id, { said: when, counts: together ? now : when });
      this.holds.add(id);
    }
    this.version++;
    if (!this.following) {
      this.forget();
      // without a feed before it, what is in doubt comes from the document, and this message says nothing about that
      if (had) this.endDoubt(isEmpty(d) ? null : 'The live feed ended. The plant goes on as the model has it', [...this.unratedStores(), ...this.guessedStores()]);
      else this.resolve();
      return;
    }
    this.resolve(more.first);
    this.weigh(said);
    if (!this.marks.length) this.remember(true);
    else this.journal.push({ n: this.n, positions, more });
  }
  /** Whether the word "energized" of the feed about this item counts now. Not when the plant lost its source since the feed said so: then nobody knows. */
  wordHolds(id: string): boolean {
    return this.facts.more.reported?.[id] === 'energized' && this.holds.has(id);
  }
  /** ms, now, by the clock of the feed */
  private time(): number {
    return this.clock.ms + (this.n - this.clock.n) * TICK_S * 1000;
  }
  /**
   * Notes since when an item has no source of its own, and gives up the words that are older than that. Says
   * whether there are any. `first`: something of which nothing was known before is open or dead.
   */
  private wordsAge(first = false): boolean {
    const now = this.eyes.bare;
    for (const k of ['known', 'most'] as const) for (const id of now[k]) if (first || (this.bare && !this.bare[k].has(id))) this.lostAt.set(id, this.time());
    const old = [...this.holds].filter((id) => (this.lostAt.get(id) ?? -Infinity) > this.told.get(id)!.counts);
    for (const id of old) this.holds.delete(id);
    return old.length > 0;
  }
  private countWords(): void {
    for (const [word, x] of this.provisional) if (--x.left <= 0) this.provisional.delete(word);
  }

  // ---------------------------------------------------------------- back in time

  private forget(): void {
    this.dropped += this.journal.length;
    this.marks = [];
    this.journal = [];
  }
  private stands(origin = false): Mark {
    return {
      n: this.n,
      at: this.dropped + this.journal.length,
      origin,
      state: structuredClone(this.state),
      facts: this.facts,
      fed: new Set(this.fed),
      unknownPositions: new Set(this.unknownPositions),
      before: new Map(this.before),
      holds: new Set(this.holds),
      told: new Map(this.told),
      bare: this.bare,
      lostAt: new Map(this.lostAt),
      clock: this.clock,
      held: new Map(this.heldBefore),
      provisional: structuredClone(this.provisional),
    };
  }
  private remember(origin = false): void {
    this.marks.push(this.stands(origin));
    while (this.marks.length > 1 && this.n - this.marks[1]!.n > REMEMBERS_S / TICK_S) this.marks.shift();
    const gone = this.marks[0]!.at - this.dropped;
    this.journal.splice(0, gone);
    this.dropped += gone;
  }
  private standAt(m: Mark): void {
    this.n = m.n;
    this.state = structuredClone(m.state);
    this.facts = m.facts;
    this.fed = new Set(m.fed);
    this.unknownPositions = new Set(m.unknownPositions);
    this.before = new Map(m.before);
    this.holds = new Set(m.holds);
    this.told = new Map(m.told);
    this.bare = m.bare;
    this.lostAt = new Map(m.lostAt);
    this.clock = m.clock;
    this.heldBefore = new Map(m.held);
    this.provisional = structuredClone(m.provisional);
    this.version++;
    this.resolve();
  }
  /**
   * The feed did not know some readings for longer than it takes to say so. Go back to the moment at which
   * each was last true and run again from there without it, with everything else that came and was done since.
   * What the devices did in that time is then in doubt exactly as if the feed had said so at once.
   */
  private goBack(silent: NonNullable<FeedFacts['silent']>): void {
    const now = this.n;
    const first = this.marks[0];
    if (!first) return;
    const lost: { id: string; what: 'position' | 'state'; n: number }[] = [];
    let far = false;
    for (const [id, x] of Object.entries(silent))
      for (const what of ['position', 'state'] as const) {
        const ago = Math.ceil((x[what] ?? 0) / TICK_S);
        if (!(ago > 0) || !this.model.nodes.has(id)) continue;
        if (now - ago < first.n && !first.origin) far = true;
        lost.push({ id, what, n: Math.max(first.n, now - ago) });
      }
    if (!lost.length) return;
    if (far) return this.loseTrack('A reading is older than the model remembers. What the devices did since then is not known until they have settled');
    lost.sort((a, b) => a.n - b.n);
    const start = this.marks.findLastIndex((m) => m.n <= lost[0]!.n);
    const mark = this.marks[start]!;
    const deeds = this.journal.slice(mark.at - this.dropped);
    const { events } = this;
    // A replay reconstructs the state. Keep its events out of the pending history.
    this.events = [];
    const here = this.stands();
    this.marks.length = start + 1;
    this.journal.length = mark.at - this.dropped;
    this.standAt(mark);
    const open: typeof lost = [];
    const say = (positions: Record<string, SwitchPos>, more: FeedFacts) => this.follow(positions, without(more, open));
    let done = 0;
    let right = true;
    while (right) {
      for (; right && deeds[done] && deeds[done]!.n <= this.n; done++) {
        const x = deeds[done]!;
        if ('command' in x) right = this.apply(x.command).ok;
        else say(x.positions, x.more);
      }
      const news = lost.filter((x) => x.n === this.n);
      if (right && news.length) {
        open.push(...news);
        // no word is news by that
        say(this.facts.positions, asBefore(this.facts.more));
      }
      if (!right || this.n >= now) break;
      this.tick();
    }
    this.events = events;
    if (right) return;
    // a command that would be refused now: what it did then hangs on something that nobody knows
    this.standAt(here);
    this.loseTrack('A command was given while a reading was missing. What the devices did is not known until they have settled');
  }

  /**
   * Where the feed speaks against the plant, something that the plant took for granted is not so: a
   * utility, a position that no feed gives, or a device that a person took out of automatic. Nobody
   * knows which, so none of them is certain any more.
   */
  private weigh(reported: Readonly<Record<string, 'energized' | 'dead'>>): void {
    const d = this.state.doubt ?? noDoubt();
    const shaken = new Set(d.shaken);
    const unexplained = new Set(this.eyes.unexplained);
    /** what is shaken already for good stays so; the rest hangs on this word until it has stood for a while */
    const shake = (word: string, says: 'energized' | 'dead', ids: readonly string[]) => {
      const others = [...this.provisional.values()];
      const mine = ids.filter((x) => !shaken.has(x) || others.some((o) => o.ids.has(x)));
      if (mine.length) {
        const p = this.provisional.get(word) ?? { says, ids: new Set<string>(), left: ticks(FEED_LAG_S) };
        for (const x of mine) p.ids.add(x);
        this.provisional.set(word, p);
      }
      for (const x of ids) shaken.add(x);
    };
    for (const [id, says] of Object.entries(reported)) {
      const ends = this.solution.nodes[id]?.terminals;
      if (!ends) continue;
      if (says === 'energized') {
        // a word that is older than what took its source away says nothing against the plant
        if (unexplained.has(id) && this.holds.has(id)) {
          shake(id, says, this.reasonsFor(id));
          if (!d.against?.includes(id)) d.against = [...(d.against ?? []), id];
        }
        // a utility that the model has off: it may be on again, also where something else feeds back into it
        if (this.state.utilities[id] === false) shake(id, says, [id]);
        continue;
      }
      if (!Object.values(ends).some((t) => t.live)) continue;
      shake(id, says, this.reasonsFor(id));
      if (Object.values(ends).some((t) => t.live && !t.unknown) && !d.disputed.includes(id)) d.disputed.push(id);
    }
    d.shaken = [...shaken].sort();
    if (!isEmpty(d)) this.state.doubt = d;
    if (this.signature() !== this.solvedAt) this.resolve();
  }
  /** What the plant only takes for granted, of everything that can have to do with power at this item. */
  private reasonsFor(id: string): string[] {
    const { model, state: s } = this;
    const out = new Set<string>();
    for (const x of this.wayTo(id)) {
      if (s.utilities[x] !== undefined && !(this.facts.more.reported?.[x] === 'energized' && s.utilities[x])) out.add(x);
      if (s.switches[x] && !(this.fed.has(x) && !this.unknownPositions.has(x))) out.add(x);
      if (s.generators[x] && (s.generators[x].mode !== 'auto' || !this.callersOf(x).length)) out.add(x);
      if ((s.ats[x] && s.ats[x].mode !== 'auto') || (s.ups[x] && s.ups[x].want !== 'inverter')) out.add(x);
      for (const k of model.doc.interlocks) if (k.ids.includes(x)) for (const y of k.ids) if (s.switches[y] && !(this.fed.has(y) && !this.unknownPositions.has(y))) out.add(y);
    }
    return [...out];
  }
  /** The transfer switches that call for a generator. */
  private callersOf(gen: string): string[] {
    return [...this.gensOf].filter(([, gens]) => gens.includes(gen)).map(([ats]) => ats);
  }
  /** Every item that can have to do with power at this one. `onNormal`: a transfer switch that goes to its normal source, so that its other one does not matter. */
  private wayTo(id: string, onNormal?: (ats: string) => boolean): Set<string> {
    const { model } = this;
    const seen = new Set([id]);
    const type = (x: string) => model.nodes.get(x)!.node.type;
    for (const x of seen) {
      if (this.state.generators[x]) for (const ats of this.callersOf(x)) seen.add(ats);
      const only = this.state.ats[x] && onNormal?.(x) ? model.links.filter((l) => l.b === `${x}#normal`).map((l) => l.edge.from) : null;
      for (const from of only ?? model.incoming.get(x)!.map((e) => e.from)) seen.add(from);
      // power goes both ways through a tie, and backwards into an item that is fed from its load side
      const back = model.nodes.get(x)!.role === 'tie' || this.fromBehind(x);
      for (const e of model.outgoing.get(x)!) if (back || model.nodes.get(e.to)!.role === 'tie') if (type(e.to) !== 'load') seen.add(e.to);
      for (const a of model.doc.automation) if ([...a.mains, a.tie].includes(x)) for (const y of [...a.mains, a.tie]) seen.add(y);
    }
    return seen;
  }
  /** Whether a device on the way to this item may have moved to another supply within so many seconds: those since the word came, and those by which it may have been late. */
  private mayTurnTo(id: string, seconds: number): boolean {
    const { sure } = this.eyes;
    const s = this.state;
    const way = this.wayTo(id);
    for (const x of way) {
      const own = s.ats[x] ? (['normal', 'emergency'] as const) : s.sts[x] ? (['s1', 's2'] as const) : null;
      // both of its sources may be there, or may have been
      if (own && own.every((end) => sure.good(x, end) !== false)) return true;
      if (s.ups[x] && this.ownBypass.has(x) && sure.ups(x, 'bypass') !== false) return true;
      const g = s.generators[x];
      if (g && (GEN_RUNNING.includes(g.state) || !this.positionKnown(x)) && this.freeBreakers(x).some((cb) => way.has(cb) && this.mayClose(cb) !== false)) return true;
    }
    return this.model.doc.automation.some((a) => {
      const all = [...a.mains, a.tie];
      // the feed tells where all of them stand, so nothing of what the scheme did is hidden
      if (!all.some((cb) => way.has(cb)) || all.every((cb) => this.fed.has(cb) && !this.unknownPositions.has(cb))) return false;
      return Math.min(a.delayS, a.returnS) <= seconds;
    });
  }

  /** Whether power reaches this item from its load side: from a source that does not stand before it. `reverse` says so only when no other way is possible. */
  private fromBehind(id: string): boolean {
    const ends = Object.values(this.solution.nodes[id]!.terminals);
    const before = new Set([id]);
    for (const x of before) for (const e of this.model.incoming.get(x)!) before.add(e.from);
    return ends.some((t) => t.reverse || t.sources.some((x) => !before.has(x)));
  }

  /** True while the plant shows something as unknown that no reading of now leaves open: it waits until every device has settled. */
  get catchingUp(): boolean {
    const d = this.state.doubt;
    if (!d || this.missing) return false;
    // how much less fuel a set may have is kept for its own sake. Nothing that is shown hangs on it while the tank is not empty.
    const { fuel: _, charge, disputed: __, against: ___, ...rest } = d;
    return Object.values(rest).some((x: object) => Object.keys(x).length > 0) || Object.values(charge).some(isWide);
  }
  /**
   * End the doubt by hand: from now on every device stands where the plant has it, except where a
   * reading is missing now. A person decides that, because nothing here can tell that it is so.
   */
  takeAsIs(text = 'Taken as it is shown: what the devices did while a reading was missing is not looked at any more'): void {
    this.endDoubt(text);
    if (this.following) this.remember(true);
  }
  /** `keep`: batteries and generators of which the charge or the fuel stays open, feed or not */
  private endDoubt(text: string | null, keep: readonly string[] = []): void {
    const { charge = {}, fuel = {} } = this.state.doubt ?? {};
    delete this.state.doubt;
    const left = noDoubt();
    for (const id of keep) {
      if (charge[id]) left.charge[id] = charge[id];
      if (fuel[id]) left.fuel[id] = fuel[id];
    }
    if (!isEmpty(left)) this.state.doubt = left;
    this.provisional.clear();
    this.forget();
    this.version++;
    if (text) this.log('', 'action', text);
    this.resolve();
  }
  /** Batteries and generators that feed a load without a power in the document. */
  private unratedStores(): string[] {
    const open = (id: string) => !this.eyes.known[id]!.rated;
    return [...[...this.banksOf].filter(([id]) => open(id)).flatMap(([id, banks]) => (banks.length ? banks : [id])), ...Object.keys(this.state.generators).filter(open)];
  }

  /** Batteries of which the document does not say how long they last, and the generators that may fill them. */
  private guessedStores(): string[] {
    return [...this.banksOf].filter(([id]) => this.guessed(id)).flatMap(([id, banks]) => [...(banks.length ? banks : [id]), ...behind(this.model, `${id}#input`, 'generator')]);
  }

  /** What an automatic device does, in words. */
  private does(id: string): string {
    const s = this.state;
    const a = s.ats[id];
    if (a) return a.position === 'neutral' ? 'between its sources' : `on the ${a.position} source`;
    if (s.sts[id]) return `on source ${s.sts[id] === 's1' ? 1 : 2}`;
    if (s.ups[id]) return s.ups[id].mode === 'off' ? 'output off' : `on ${s.ups[id].mode}`;
    const g = s.generators[id];
    if (g) return GEN_RUNNING.includes(g.state) ? 'running' : 'not running';
    return WORDS[s.switches[id]!].toLowerCase();
  }
  private knownAgain(id: string, was: string): void {
    const now = this.does(id);
    if (now !== was) this.log(id, 'state', `Known again: ${now}`);
  }
  /** Whether another system says that it does not know this device, or the plant cannot vouch for its mode. */
  private forced(id: string): boolean {
    return !!this.facts.more.unknown?.includes(id) || !!this.state.doubt?.shaken.includes(id);
  }

  // ---------------------------------------------------------------- into doubt

  private doubtAts(id: string, calls: Sure, position: boolean): void {
    const d = (this.state.doubt ??= noDoubt());
    d.ats[id] ??= { n: 0, both: 0, sees: null, other: null, position, calls, was: this.does(id) };
    this.version++;
  }
  private doubtGenerator(id: string): void {
    const d = (this.state.doubt ??= noDoubt());
    const g = this.state.generators[id]!;
    d.generators[id] ??= { n: 0, closing: 0, sees: null, runs: false, was: this.does(id) };
    for (const cb of this.freeBreakers(id))
      if (['open', 'closed'].includes(this.state.switches[cb]!)) d.breakers[cb] ||= this.state.switches[cb] === 'closed' && g.state !== 'on_bus' && g.state !== 'running_unloaded';
    this.version++;
  }
  private doubtUps(id: string): void {
    const d = (this.state.doubt ??= noDoubt());
    d.ups[id] ??= { n: 0, sees: null, was: this.does(id) };
    this.version++;
  }
  private doubtMtm(id: string): void {
    const d = (this.state.doubt ??= noDoubt());
    const a = this.model.doc.automation.find((x) => x.id === id)!;
    d.mtm[id] ??= { n: 0, sees: '', was: '' };
    this.loosen(a);
    this.version++;
  }
  /** The breakers that a transfer scheme in doubt may have moved: the tie, and each main but one that stands closed with its own supply there. */
  private loosen(a: Model['doc']['automation'][number]): void {
    const { breakers } = this.state.doubt!;
    const stays = (cb: string) => cb !== a.tie && this.positionKnown(cb) && this.state.switches[cb] === 'closed' && this.eyes.sure.supply(cb, 'line') === true;
    for (const cb of [...a.mains, a.tie]) {
      if (this.fed.has(cb) || breakers[cb] !== undefined || !['open', 'closed'].includes(this.state.switches[cb]!) || stays(cb)) continue;
      breakers[cb] = false;
      this.version++;
    }
  }

  /** Whether the transfer switches call for a set. A set that no switch calls for is never called for. */
  private calledFor(gen: string): Sure {
    const g = this.state.generators[gen]!;
    if (g.mode === 'manual') return g.manualRun;
    const callers = this.callersOf(gen);
    if (!callers.length) return g.startSignal;
    return anyOf(
      callers.map((ats) => {
        const x = this.state.doubt?.ats[ats];
        return x ? x.calls : this.state.ats[ats]!.startSignal;
      }),
    );
  }
  /** Whether an interlock lets this breaker close. */
  private mayClose(id: string): Sure {
    let sure: Sure = true;
    for (const k of this.model.doc.interlocks) {
      if (!k.ids.includes(id)) continue;
      const others = k.ids.filter((x) => x !== id);
      const maybe = others.filter((x) => !this.positionKnown(x)).length;
      const closed = others.filter((x) => this.positionKnown(x) && this.state.switches[x] === 'closed').length;
      if (closed >= k.max) return false;
      if (closed + maybe >= k.max) sure = null;
    }
    return sure;
  }

  /** Devices that react at once, and that find something uncertain where they look. */
  private doubtAtOnce(): boolean {
    const { sure } = this.eyes;
    const s = this.state;
    const d = s.doubt;
    let more = false;
    for (const [id, u] of Object.entries(s.ups)) {
      if (d?.ups[id] || (!this.forced(id) && !this.upsWavers(id, u))) continue;
      this.doubtUps(id);
      more = true;
    }
    for (const [id, on] of Object.entries(s.sts)) {
      if (d?.sts[id]) continue;
      const over = this.eyes.changesOver(id);
      const holds = this.eyes.holds(id, on) && (this.eyes.steady(id, on) || null);
      const alone = sure.good(id, on === 's1' ? 's2' : 's1') === false;
      // With both back in one moment it went to the other one if its own had been gone, and nobody knows whether it had.
      const back = holds === true && this.heldBefore.get(id) === null;
      const stays = over === false && ((holds === true && !back) || alone);
      this.heldBefore.set(id, holds);
      if (!this.forced(id) && (over || stays)) continue;
      (s.doubt ??= noDoubt()).sts[id] = { was: this.does(id) };
      this.heldBefore.delete(id);
      this.version++;
      more = true;
    }
    return more;
  }
  /** What a UPS certainly finds at an input, without a break. */
  private finds(id: string, what: 'input' | 'bypass'): Sure {
    const end = what === 'bypass' && !this.ownBypass.has(id) ? 'input' : what;
    return this.eyes.sure.ups(id, end) && (this.eyes.steady(id, end) || null);
  }
  /** Whether a UPS goes by something that is not certain. It asks in this order, and stops at the first that gives power. */
  private upsWavers(id: string, u: UpsState): boolean {
    if (u.want === 'off') return false;
    const input = this.finds(id, 'input');
    const battery = this.eyes.sure.ups(id, 'battery');
    const bypass = this.finds(id, 'bypass');
    if (u.want === 'bypass') {
      if (bypass === null) return true;
      if (bypass) return false;
    }
    if (input === null) return true;
    if (u.mode === 'battery' || u.walk < 1) return battery === null;
    if (input) return false;
    return battery === null || (!battery && bypass === null);
  }
  /** The same for the devices that act in time. */
  private doubtInTime(): boolean {
    const s = this.state;
    const d = s.doubt;
    const { sure } = this.eyes;
    let more = false;
    for (const [id, a] of Object.entries(s.ats)) {
      if (d?.ats[id] || !(this.forced(id) || this.atsWavers(id, a))) continue;
      // a normal source that is certainly lost: a call that went out stays
      const calls = !this.forced(id) && a.startSignal && (sure.good(id, 'normal') === false || (a.mode === 'manual' && a.position === 'emergency'));
      // in manual it moves for nobody but the person at its handle
      this.doubtAts(id, calls ? true : null, a.mode === 'manual' && a.timer?.name !== 'XFER' && !this.forced(id));
      more = true;
    }
    for (const id of Object.keys(s.generators)) if (this.generatorWavers(id)) more = true;
    for (const a of this.model.doc.automation) {
      if (d?.mtm[a.id] || !this.mtmWavers(a)) continue;
      this.doubtMtm(a.id);
      more = true;
    }
    return more;
  }
  private atsWavers(id: string, a: AtsState): boolean {
    const { sure } = this.eyes;
    const normal = sure.good(id, 'normal');
    if (normal === null) return true;
    const asks = a.mode === 'auto' && a.timer?.name !== 'XFER' && (a.position === 'normal' ? !normal && a.startSignal : normal);
    return asks && sure.good(id, 'emergency') === null;
  }
  /** Puts a set in doubt when it goes by something that is not certain. Says whether it did. */
  private generatorWavers(id: string): boolean {
    const g = this.state.generators[id]!;
    const d = this.state.doubt;
    if (d?.generators[id]) return false;
    const called = this.calledFor(id);
    const low = d?.fuel[id] !== undefined && g.fuelPct - d.fuel[id] <= 0;
    let doubt = this.forced(id) || (low && (GEN_RUNNING.includes(g.state) || GEN_FAILED.includes(g.state)));
    let runs = false;
    if (!doubt && !GEN_FAILED.includes(g.state)) {
      doubt = called === null;
      const free = this.freeBreakers(id);
      if (!doubt && called && free.length) {
        runs = generatorGood(g);
        doubt = free.some((cb) => !this.positionKnown(cb));
        if (!doubt && g.mode === 'auto' && (g.state === 'running_unloaded' || g.state === 'syncing')) {
          const open = free.filter((cb) => this.state.switches[cb] === 'open');
          // On site the controller waits to be in step with the bus behind any of its breakers. Whether it still works one that the feed shows open, nobody says.
          const others = this.breakersOf
            .get(id)!
            .filter((cb) => this.fed.has(cb) && closesItself(this.model, cb) && !(this.positionKnown(cb) && this.state.switches[cb] === 'closed'));
          doubt =
            open.some((cb) => this.mayClose(cb) === null) ||
            (open.length > 0 && (anyOf(open.map((cb) => this.eyes.sure.live(cb, 'load'))) === null || others.some((cb) => this.eyes.sure.live(cb, 'load') !== false)));
        }
      }
    }
    if (!doubt) return false;
    this.doubtGenerator(id);
    this.state.doubt!.generators[id]!.runs = runs;
    return true;
  }
  private mtmWavers(a: Model['doc']['automation'][number]): boolean {
    const s = this.state;
    const all = [...a.mains, a.tie];
    const fed = all.filter((x) => this.fed.has(x));
    if (fed.length === all.length) return false;
    const [one, two] = a.mains.map((x) => this.eyes.sure.supply(x, 'line')) as [Sure, Sure];
    const standard = s.switches[a.mains[0]] === 'closed' && s.switches[a.mains[1]] === 'closed' && s.switches[a.tie] === 'open';
    // the feed gives some of its breakers: on site the scheme moves the others, and nothing here says when
    if (fed.length) return !(one && two && standard && all.every((x) => this.positionKnown(x)));
    if (all.some((x) => !this.positionKnown(x))) return true;
    const m = s.mtm[a.id]!;
    if ((m.phase === 'normal' || m.phase === 'losing') && !standard) return false;
    return one === null || two === null || all.some((x) => this.mayClose(x) === null);
  }

  // ---------------------------------------------------------------- out of doubt

  /** One tick more. `called`: what the sets sense in this tick. */
  private countAts(): void {
    const d = this.state.doubt;
    if (!d) return;
    const { sure } = this.eyes;
    for (const [id, x] of Object.entries(d.ats)) {
      const a = this.state.ats[id]!;
      const [sees, other] = this.forced(id) ? [null, null] : [sure.good(id, 'normal'), sure.good(id, 'emergency')];
      const same = sees !== null && sees === x.sees;
      x.o = other === true ? (x.o ?? 0) + 1 : 0;
      x.both = same && other !== null && other === x.other ? x.both + 1 : 1;
      x.n = same ? x.n + 1 : 1;
      [x.sees, x.other] = [sees, other];
      const [position, calls] = [x.position, x.calls];
      const after = (s: number) => sees !== null && x.n >= ticks(s);
      if (this.forced(id)) [x.position, x.calls] = [false, null];
      else if (a.mode === 'auto') {
        x.position = sees === true && after(SETTLES.atsNormal);
        if (sees === false) x.calls = x.calls || after(SETTLES.atsCalls) ? true : null;
        else x.calls = null;
      } else if (sees === false) x.calls = x.calls || after(SETTLES.atsCalls) ? true : null;
      // in normal, and manual: it stops calling as it does in automatic
      else if (!(x.position && a.position === 'emergency' && x.calls)) x.calls = null;
      if (a.mode !== 'manual' || this.forced(id)) delete x.moved;
      else if (x.moved && a.position === x.moved) x.position = true;
      const rests =
        a.mode === 'auto'
          ? (sees === true && after(SETTLES.atsAtRest)) || (sees === false && other === true && x.both >= ticks(SETTLES.atsEmergency))
          : x.position && a.timer?.name !== 'XFER' && ((sees === true && a.position === 'normal' && after(SETTLES.atsAtRest)) || (x.calls === true && after(SETTLES.atsCalls)));
      if (rests && !(a.timer && a.timer.name !== 'XFER') && a.position !== 'neutral') {
        delete d.ats[id];
        this.knownAgain(id, x.was);
        this.version++;
      } else {
        if (sees !== null) this.drifting = true;
        if (position !== x.position || calls !== x.calls) this.version++;
      }
    }
  }
  private countGenerators(): void {
    const d = this.state.doubt;
    if (!d) return;
    for (const [id, x] of Object.entries(d.generators)) {
      const g = this.state.generators[id]!;
      const free = this.freeBreakers(id).filter((cb) => ['open', 'closed'].includes(this.state.switches[cb]!));
      for (const cb of free) d.breakers[cb] ??= this.state.switches[cb] === 'closed' && g.state !== 'on_bus';
      const dry = this.forced(id) || g.fts || GEN_FAILED.includes(g.state) || g.fuelPct - (d.fuel[id] ?? 0) <= 0;
      const sees = dry ? null : this.calledFor(id);
      x.n = sees !== null && sees === x.sees ? x.n + 1 : 1;
      x.sees = sees;
      x.closing = sees && free.every((cb) => this.mayClose(cb) === true) ? x.closing + 1 : 0;
      const runs = x.runs;
      x.runs = sees === true && (x.runs || x.n >= ticks(SETTLES.genRuns));
      if (runs !== x.runs) this.version++;
      let rests = false;
      if (sees === false && x.n >= ticks(SETTLES.genAtRest) && !generatorTurns(g)) rests = true;
      else if (sees && x.runs) {
        const closes = free.length && g.mode === 'auto';
        rests = closes ? x.closing >= ticks(SETTLES.genOnBus) && g.state === 'on_bus' : !free.some((cb) => d.breakers[cb] !== undefined);
        // nobody knows whether the controller can work a breaker that the feed spoke against
        rests &&= !free.some((cb) => d.shaken.includes(cb));
      }
      if (rests) {
        delete d.generators[id];
        this.knownAgain(id, x.was);
        if (sees || free.every((cb) => !d.breakers[cb])) for (const cb of free) delete d.breakers[cb];
        this.version++;
      } else if (sees !== null && (!x.runs || (x.closing > 0 && x.closing <= ticks(SETTLES.genOnBus)))) this.drifting = true;
    }
  }
  private countMtm(): void {
    const d = this.state.doubt;
    if (!d) return;
    for (const a of this.model.doc.automation) {
      const x = d.mtm[a.id];
      if (!x) continue;
      const s = this.state;
      const all = [...a.mains, a.tie];
      this.loosen(a);
      const ok = a.mains.map((m) => this.eyes.sure.supply(m, 'line'));
      const sees = ok.join();
      x.n = x.sees === sees ? x.n + 1 : 1;
      x.sees = sees;
      // an interlock with a breaker from outside the scheme may have stopped it half way
      const alone = this.model.doc.interlocks.every((k) => !k.ids.some((i) => all.includes(i)) || (k.max >= 2 && k.ids.every((i) => all.includes(i))));
      if (all.some((cb) => this.fed.has(cb))) {
        if (x.begun) this.grant(a, x, ok, alone);
        // The feed gives some of them, so people on site may have stopped the scheme half way and no time tells
        // where the others stand. Only an interlock does: a breaker that it keeps from closing is open.
        if (all.some((cb) => this.unknownPositions.has(cb) || d.shaken.includes(cb))) continue;
        if (!all.every((cb) => d.breakers[cb] === undefined || (s.switches[cb] === 'open' && this.mayClose(cb) === false))) continue;
        for (const cb of all) delete d.breakers[cb];
        delete d.mtm[a.id];
        this.version++;
        continue;
      }
      if (ok.includes(null)) x.n = 1;
      const others = all.some((cb) => s.switches[cb] !== 'open' && s.switches[cb] !== 'closed') || all.some((cb) => this.unknownPositions.has(cb) || d.shaken.includes(cb));
      if (!alone || others || ok.includes(null) || sees === 'false,false') continue;
      const time = ok[0] && ok[1] ? a.returnS + 1 : a.returnS + a.delayS + 2;
      if (x.n < ticks(time)) {
        this.drifting = true;
        continue;
      }
      const lost = ok[0] ? (ok[1] ? null : 1) : 0;
      const at = (cb: string) => s.switches[cb] === (cb === a.tie ? (lost === null ? 'open' : 'closed') : cb === (lost === null ? '' : a.mains[lost]) ? 'open' : 'closed');
      if (!all.every(at)) continue;
      delete d.mtm[a.id];
      for (const cb of all) delete d.breakers[cb];
      this.version++;
    }
  }
  /**
   * A scheme of which the feed tells some breakers, and nothing is unknown but what it did before the feed began. The
   * others are then taken for granted, like every breaker that no feed tells, but only once the scheme had the time to
   * bring them there: a main closed on its own supply, and the tie open between two such mains.
   */
  private grant(a: Model['doc']['automation'][number], x: MtmDoubt, ok: readonly Sure[], alone: boolean): void {
    const d = this.state.doubt!;
    const { switches } = this.state;
    const all = [...a.mains, a.tie];
    const told = all.filter((cb) => this.fed.has(cb)).map((cb) => `${cb} ${switches[cb]}`);
    x.was ||= told.join();
    // one that moves now may have been moved by hand, and then the scheme stops where it is
    if (!alone || x.was !== told.join() || all.some((cb) => this.unknownPositions.has(cb) || d.shaken.includes(cb))) return void delete x.begun;
    if (x.n < ticks(a.delayS + a.returnS + 2)) {
      this.drifting = true;
      return;
    }
    const free = (cb: string) => {
      if (d.breakers[cb] === undefined) return;
      delete d.breakers[cb];
      this.version++;
    };
    if (!(this.fed.has(a.tie) && switches[a.tie] === 'closed')) a.mains.forEach((cb, i) => ok[i] && switches[cb] === 'closed' && free(cb));
    if (switches[a.tie] === 'open' && a.mains.every((cb, i) => ok[i] && switches[cb] === 'closed' && d.breakers[cb] === undefined)) free(a.tie);
  }
  private countUps(): void {
    const d = this.state.doubt;
    if (!d) return;
    const { sure } = this.eyes;
    for (const [id, x] of Object.entries(d.ups)) {
      const u = this.state.ups[id]!;
      const sees = this.forced(id) ? null : this.finds(id, 'input');
      x.n = sees !== null && sees === x.sees ? x.n + 1 : 1;
      x.sees = sees;
      if (this.forced(id)) continue;
      const battery = sure.ups(id, 'battery');
      const bypass = this.finds(id, 'bypass');
      const past = u.want !== 'bypass' || bypass === false;
      const rests =
        u.want === 'off'
          ? u.mode === 'off'
          : (u.want === 'bypass' && bypass === true && u.mode === 'bypass') ||
            (past && sees === true && u.mode === 'inverter' && u.walk === 1 && x.n >= ticks(UPS_HOLD_S + (this.turnOf.get(id)! + 1) * UPS_WALK_S + 1)) ||
            (past && sees === false && x.n > 2 && (battery === true ? u.mode === 'battery' : battery === false && bypass !== null));
      if (rests && this.n >= this.notBefore) {
        delete d.ups[id];
        this.knownAgain(id, x.was);
        this.version++;
      } else if (sees !== null) this.drifting = true;
    }
  }
  /** A static switch of which only one source is good stands on that one, without any delay. */
  private settleStatic(): boolean {
    const d = this.state.doubt;
    let any = false;
    if (this.n < this.notBefore) return false;
    for (const [id, x] of Object.entries(d?.sts ?? {})) {
      if (this.forced(id)) continue;
      const [one, two] = [this.eyes.sure.good(id, 's1'), this.eyes.sure.good(id, 's2')];
      if (one === null || two === null || one === two || this.state.sts[id] !== (one ? 's1' : 's2')) continue;
      delete d!.sts[id];
      this.knownAgain(id, x.was);
      this.version++;
      any = true;
    }
    return any;
  }

  /** Whether a live feed holds the position of this device. */
  follows(id: string): boolean {
    return this.fed.has(id);
  }
  /**
   * False when what `state` says of this device is only a guess: the last position that a live feed
   * knew, or what an automatic device does if things are still as they were last known. Asks for
   * switches, utilities (on or off), transfer switches (position), UPS (mode) and generators (running or not).
   */
  positionKnown(id: string): boolean {
    return !this.unknownPositions.has(id) && !this.unsure.has(id);
  }
  /** What `positionKnown` goes by, gathered anew. */
  private gather(): void {
    const d = this.state.doubt;
    const unknown = (this.facts.more.unknown ?? []).filter((id) => this.model.nodes.has(id) && this.state.switches[id] === undefined);
    this.unsure = d
      ? new Set([
          ...unknown,
          ...d.shaken,
          ...Object.keys(d.breakers),
          ...Object.keys(d.ats).filter((id) => !d.ats[id]!.position),
          ...Object.keys(d.generators).filter((id) => !d.generators[id]!.runs),
          ...Object.keys(d.ups),
          ...Object.keys(d.sts),
        ])
      : new Set(unknown);
  }

  /** The only way a position changes. Says whether it did. */
  private move(id: string, to: SwitchPos): boolean {
    const s = this.state;
    if (s.switches[id] === to) return false;
    s.switches[id] = to;
    s.moved = [id, ...s.moved.filter((x) => x !== id)].slice(0, 8);
    this.version++;
    return true;
  }
  /**
   * A controller moves a device: never against a live feed, and never against an interlock. Returns
   * why not, or null when it is done.
   */
  private automatic(id: string, to: 'open' | 'closed', text: string): string | null {
    const now = this.state.switches[id]!;
    if (now === to) return null;
    if (this.fed.has(id)) return `${this.tag(id)} follows the live feed`;
    if (now === 'tripped' || now === 'racked-out') return `${this.tag(id)} is ${WORDS[now].toLowerCase()}`;
    const why = to === 'closed' ? this.interlock(id) : null;
    if (why) return why;
    this.move(id, to);
    this.tell(id, 'state', text);
    return null;
  }

  /** Events since the last call. */
  drain(): PlantEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  /** The solver's input for the present state, with what nobody knows named in it. */
  electrical(): ElectricalState {
    const s = this.state;
    const sources: Record<string, boolean> = { ...s.utilities };
    const weak: string[] = [];
    for (const [id, g] of Object.entries(s.generators)) {
      sources[id] = generatorTurns(g);
      if (sources[id] && !generatorGood(g)) weak.push(id);
    }
    const transfer: Record<string, string | null> = { ...s.sts };
    for (const [id, a] of Object.entries(s.ats)) transfer[id] = a.position === 'neutral' ? null : a.position;
    const ups: Record<string, UpsMode> = {};
    const batteries: Record<string, boolean> = {};
    const chargeKw: Record<string, number> = {};
    const walkIn: Record<string, number> = {};
    for (const [id, u] of Object.entries(s.ups)) {
      ups[id] = u.mode;
      batteries[id] = u.soc > 0;
      if (this.recharging(id)) chargeKw[id] = this.upsKw(id) * (this.fullLoadMinutes(id) / this.rechargeMinutes(id));
      if (u.mode === 'inverter' && u.walk < 1) walkIn[id] = stepped(u.walk);
    }
    for (const [id, soc] of Object.entries(s.soc)) batteries[id] = soc > 0;
    const { reported, unknown } = this.facts.more;
    const charge = Object.entries(s.doubt?.charge ?? {});
    return {
      switches: s.switches,
      sources,
      weak,
      transfer,
      ups,
      loads: s.loads,
      batteries,
      chargeKw,
      walkIn,
      moved: s.moved,
      unknownPositions: [...this.unknownPositions],
      unknownNodes: (unknown ?? []).filter((id) => this.model.nodes.has(id)),
      reported,
      oldWords: Object.keys(reported ?? {}).filter((id) => reported![id] === 'energized' && !this.holds.has(id)),
      unsure: [...this.unsure],
      chargeUnsure: charge.filter(([, [least, most]]) => least <= 0 && most > 0).map(([id]) => id),
      drawUnsure: Object.keys(s.ups).filter((id) => !this.drawKnown(id)),
      onBypass: Object.keys(s.ups).filter((id) => s.ups[id]!.want === 'bypass'),
      disputed: s.doubt?.disputed ?? [],
      against: (s.doubt?.against ?? []).filter((id) => this.holds.has(id)),
    };
  }
  /** Whether it is certain what a UPS takes from its input for its load and for its battery. */
  private drawKnown(id: string): boolean {
    const s = this.state;
    const u = s.ups[id]!;
    const d = s.doubt;
    // how much a battery takes that the document does not describe, and for how long, is a guess
    if (this.guessed(id) && this.recharging(id)) return false;
    if ((!d && !this.missing) || !this.eyes) return true;
    if (d?.ups[id]) return false;
    const { sure } = this.eyes;
    const fills = this.supplyFirm(id);
    // with something in doubt before it, however far, nobody knows whether its rectifier charges
    const maybe = !fills && (u.mode === 'inverter' || u.mode === 'bypass') && u.walk === 1 && sure.ups(id, 'input') !== false;
    if (!this.canFill(id) && !maybe) return true;
    const all = this.banksOf.get(id)!;
    const cells = (all.length ? all : [id]).flatMap((b) => {
      const link: Sure = all.length ? sure.from(id, 'dc', b) : true;
      const [least, most] = d?.charge[b] ?? [this.chargeIn(s, b), this.chargeIn(s, b)];
      return link === false || least >= 1 ? [] : [link === true && most < 1];
    });
    return u.walk === 1 && (!cells.length || (fills && cells.includes(true)));
  }
  /**
   * Whether it is certain that a UPS has more than batteries before it, or that it has not: `canFill` is then no guess.
   * Where its supply comes through other UPS it charges only while those are not on theirs, so nothing at all may be in
   * doubt but charges and fuel, and no reading may be missing: the way past one of those UPS may lead through it.
   */
  private supplyFirm(id: string): boolean {
    const root = this.eyes.sure.root(id, 'input');
    return root === true || (root === false && !this.missing && isEmpty({ ...noDoubt(), ...this.state.doubt, charge: {}, fuel: {} }));
  }
  /** A reading is missing now. The doubt holds only what the devices may have done meanwhile. */
  private get missing(): boolean {
    return this.unknownPositions.size > 0 || !!this.facts.more.unknown?.length;
  }
  private tag(id: string) {
    return this.model.nodes.get(id)?.tag ?? id;
  }
  private log(id: string, kind: PlantEvent['kind'], text: string) {
    this.events.push({ t: this.state.t, id, kind, text });
  }
  /** What a device did by itself. Not of one that may have done something else. */
  private tell(id: string, kind: PlantEvent['kind'], text: string) {
    if (!this.inDoubt(id)) this.log(id, kind, text);
  }
  private inDoubt(id: string): boolean {
    const d = this.state.doubt;
    return this.unsure.has(id) || !!d?.ats[id] || !!d?.generators[id];
  }

  /** Settle the parts that react at once (UPS mode, static switches), find what is in doubt now, then publish. */
  private resolve(first?: boolean): void {
    const s = this.state;
    const ups = Object.fromEntries(Object.entries(s.ups).map(([id, u]) => [id, u.mode]));
    const sts = { ...s.sts };
    /** the UPS that charge: that shows only once the network is solved, and then it is a load of its own */
    const charge = (st: ElectricalState) => Object.keys(st.chargeKw ?? {}).join();
    let counted = '';
    const look = (): void => {
      this.gather();
      const st = this.electrical();
      counted = charge(st);
      this.eyes = survey(this.model, st);
      // a word that lost its source counts no more, and another word may have lived on it
      if (this.following && this.wordsAge(first)) return look();
      // a UPS acts at once, so it also counts what comes and goes between two ticks
      for (const [id, x] of Object.entries(s.doubt?.ups ?? {})) {
        const sees = this.forced(id) ? null : this.finds(id, 'input');
        if (sees !== x.sees) [x.n, x.sees] = [0, sees];
      }
    };
    look();
    for (let i = ROUNDS; i > 0 && (this.doubtAtOnce() || this.reactAtOnce() || this.doubtInTime() || this.settleStatic()); i--) look();
    if (charge(this.electrical()) !== counted) look();
    if (s.doubt && isEmpty(s.doubt)) delete s.doubt;
    this.bare = this.following ? this.eyes.bare : null;
    for (const [id, to] of Object.entries(s.sts)) if (to !== sts[id]) this.tell(id, 'state', `Transferred to source ${to === 's1' ? 1 : 2}`);
    for (const [id, u] of Object.entries(s.ups)) {
      if (u.mode === ups[id]) continue;
      const text: Record<UpsMode, string> = {
        inverter: 'On inverter',
        battery: 'Input lost, on battery',
        bypass: 'On bypass',
        off: u.want === 'off' ? 'Inverter off' : 'No input and no battery, output lost',
      };
      this.tell(id, u.mode === 'inverter' ? 'state' : 'alarm', text[u.mode]);
    }
    this.solvedAt = this.signature();
    this.heavy.clear();
    const sol = this.eyes.show(this.electrical());
    for (const id in s.ats) {
      const { normal, emergency } = sol.nodes[id]!.terminals;
      if (normal!.live || emergency!.live) this.dark.delete(id);
      else if (!this.dark.has(id)) this.dark.set(id, s.t);
    }
    this.solution = sol;
    this.solution = { ...sol, findings: [...sol.findings, ...this.ownFindings()].sort((a, b) => RANK[a.severity] - RANK[b.severity]) };
  }

  /** What the plant knows and the network does not show: automatic functions that will not work. */
  private ownFindings(): Finding[] {
    const out: Finding[] = [];
    const s = this.state;
    if (this.catchingUp) out.push(this.waiting());
    const standby = new Set([...this.gensOf.values()].flat());
    for (const k of this.model.doc.interlocks) {
      const closed = k.ids.filter((id) => s.switches[id] === 'closed' && this.positionKnown(id));
      if (closed.length > k.max)
        out.push({
          code: 'interlock-broken',
          severity: 'warning',
          ids: closed,
          text: `${listed(closed.map((id) => this.tag(id)))} ${closed.length === 1 ? 'is' : 'are'} closed${closed.some((id) => this.fed.has(id)) ? ' in the live feed' : ''}. The key interlock allows ${k.max === 0 ? 'none' : `only ${k.max}`} of them.`,
        });
    }
    for (const [id, g] of Object.entries(s.generators)) {
      const tag = this.tag(id);
      if (GEN_FAILED.includes(g.state) && !this.inDoubt(id))
        out.push({
          code: 'generator-failed',
          severity: 'critical',
          ids: [id],
          text: g.state === 'fail_to_start' ? `${tag} failed to start.` : `${tag} is shut down on an alarm${g.shutdownCause ? `: ${g.shutdownCause.toLowerCase()}` : ''}.`,
        });
      if (!standby.has(id)) continue;
      if (g.mode !== 'auto')
        out.push({ code: 'not-in-auto', severity: 'warning', ids: [id], text: `${tag} is not in automatic. It does not start by itself when the normal supply is lost.` });
      for (const cb of this.inTheWay(id)) {
        const pos = s.switches[cb]!;
        const how =
          pos !== 'open'
            ? `is ${WORDS[pos].toLowerCase()}`
            : this.lockedOut(cb)
              ? 'is open, and the interlock keeps it open'
              : this.fed.has(cb)
                ? 'is open in the live feed'
                : s.held[cb]
                  ? 'was opened by hand and stays open'
                  : 'is open, and it closes only by hand';
        out.push({ code: 'not-in-auto', severity: 'warning', ids: [cb, id], text: `${this.tag(cb)} ${how}. ${tag} cannot take the load through it.` });
      }
      if (g.closeRefused && !this.inDoubt(id))
        out.push({ code: 'not-in-auto', severity: 'warning', ids: [id, ...this.breakersOf.get(id)!], text: `${tag} runs, but its breaker may not close. ${g.closeRefused}.` });
    }
    for (const [id, a] of Object.entries(s.ats))
      if (a.mode !== 'auto') out.push({ code: 'not-in-auto', severity: 'warning', ids: [id], text: `${this.tag(id)} is in manual. It does not transfer by itself.` });
    return out;
  }

  /**
   * What is in doubt now, and what ends it: the seconds after which everything has settled that settles by itself,
   * and the devices that no time settles, each with the reason. null when nothing is in doubt.
   */
  waits(): Waits | null {
    const d = this.state.doubt;
    const { unknownPositions } = this;
    const missing = new Set([...unknownPositions, ...(this.facts.more.unknown ?? []).filter((id) => this.model.nodes.has(id))]);
    if (!d || (!this.catchingUp && !missing.size)) return null;
    const { switches } = this.state;
    const { here, sure } = this.eyes;
    const ways = new Map<string, ReadonlySet<string>>();
    const wayTo = (id: string) =>
      ways.get(id) ??
      ways
        .set(
          id,
          this.wayTo(id, (x) => here.good(x, 'normal') && this.state.ats[x]!.mode === 'auto'),
        )
        .get(id)!;
    const shown = Object.entries(this.solution.nodes).filter(([, x]) => Object.values(x.terminals).some((t) => t.unknown));
    return waitsOf({
      model: this.model,
      doubt: d,
      sure,
      here,
      missing,
      disputed: d.disputed.filter((id) => Object.values(this.solution.nodes[id]!.terminals).some((t) => t.live)),
      reported: this.facts.more.reported ?? {},
      inManual: (id) => this.state.ats[id]!.mode !== 'auto',
      gensOf: (id) => this.gensOf.get(id)!,
      callersOf: (id) => this.callersOf(id),
      ownerOf: (cb) => [...this.breakersOf].find(([, cbs]) => cbs.includes(cb))?.[0],
      upsTakes: (id) => UPS_HOLD_S + (this.turnOf.get(id)! + 1) * UPS_WALK_S + 1,
      upsWaits: (id) => this.state.ups[id]!.want === 'inverter',
      schemeSettles: (id) => {
        const a = this.model.doc.automation.find((x) => x.id === id)!;
        const all = [...a.mains, a.tie];
        if (all.some((cb) => d.shaken.includes(cb) || missing.has(cb))) return false;
        if (this.model.doc.interlocks.some((k) => k.ids.some((x) => all.includes(x)) && !(k.max >= 2 && k.ids.every((x) => all.includes(x))))) return false;
        const good = a.mains.map((m) => sure.supply(m, 'line'));
        if (good[0] === false && good[1] === false) return false;
        if (!all.some((cb) => this.fed.has(cb)) || all.every((cb) => this.fed.has(cb))) return true;
        return !!d.mtm[id]!.begun && good[0] !== false && good[1] !== false && a.mains.every((m) => switches[m] === 'closed') && switches[a.tie] === 'open';
      },
      wayTo,
      unknown: shown.map(([id]) => id),
      bare: this.eyes.bare.known,
      soonest: Math.max(0, (this.notBefore - this.n) * TICK_S),
      unrated: this.unratedStores().filter((id) => d.charge[id] && isWide(d.charge[id]!)),
      guessed: (id) => this.guessed(id),
    });
  }

  /** Something is unknown, and no reading is missing now. */
  private waiting(): Finding {
    const w = this.waits()!;
    const tags = (ids: readonly string[]) =>
      ids.length > 4
        ? `${ids
            .slice(0, 3)
            .map((id) => this.tag(id))
            .join(', ')} and ${ids.length - 3} more`
        : listed(ids.map((id) => this.tag(id)));
    const parts: string[] = [];
    const one = w.settling.length === 1;
    if (w.settling.length)
      parts.push(
        `${tags(w.settling)} may have acted while something was not known, or before the feed began. What ${one ? 'it' : 'they'} did shows when what ${one ? 'it goes' : 'they go'} by has stayed the same for a while.`,
      );
    for (const { why, ids } of w.stuck) parts.push(stuckText(why, tags(ids), ids.length === 1));
    if (w.behind.length) parts.push(behindText(tags(w.behind), w.behind.length === 1));
    if (!parts.length)
      parts.push(
        w.unrated.length
          ? `The one-line gives no power for a load behind ${tags(w.unrated)}, so nobody knows how fast the charge goes down.`
          : 'Nobody knows how full the batteries are: a UPS may have run on them while something was not known or before the feed began, or the one-line does not say how long they last. That is over when they are full again, or empty where the one-line gives their time.',
      );
    const ids = [...new Set([...w.stuck.flatMap((x) => x.ids), ...w.behind, ...w.settling])];
    const idle = !w.settling.length && w.stuck.every((x) => x.why === 'static' || x.why === 'breaker');
    return { code: 'state-unknown', severity: idle ? 'info' : 'warning', ids, text: parts.join(' ') };
  }

  /**
   * What keeps a generator from the transfer switches that call for it: open devices that no controller
   * will close. `ids` has the devices of every path that is shut; `none` is true when no transfer
   * switch can be reached at all, so that the start of the engine is in vain.
   */
  wayOut(gen: string): { ids: string[]; none: boolean } {
    const s = this.state;
    const own = this.breakersOf.get(gen)!;
    const passes = (id: string) => {
      const pos = s.switches[id];
      if (pos === undefined || pos === 'closed' || !this.positionKnown(id)) return true;
      if (pos !== 'open' || this.fed.has(id)) return false;
      if (this.schemed.has(id)) return true;
      return own.includes(id) && closesItself(this.model, id) && !s.held[id] && !this.lockedOut(id);
    };
    const out = new Set<string>();
    let callers = 0;
    let reached = 0;
    for (const [ats, gens] of this.gensOf) {
      if (!gens.includes(gen)) continue;
      callers++;
      const upstream = this.upstreamOf(ats);
      const seen = new Set([gen]);
      const queue = [gen];
      const stops = new Set<string>();
      let through = false;
      while (queue.length && !through)
        for (const e of this.model.outgoing.get(queue.pop()!)!) {
          if (e.to === ats) through ||= upstream.last.has(e.from);
          if (seen.has(e.to) || !upstream.all.has(e.to)) continue;
          seen.add(e.to);
          if (passes(e.to)) queue.push(e.to);
          else stops.add(e.to);
        }
      if (through) reached++;
      else for (const id of stops) out.add(id);
    }
    return { ids: [...out].sort(), none: callers > 0 && !reached };
  }
  /** The devices of `wayOut`. */
  inTheWay(gen: string): string[] {
    return this.wayOut(gen).ids;
  }
  /** An interlock keeps this breaker open, and no controller will open one of the others. */
  private lockedOut(id: string): boolean {
    return this.model.doc.interlocks.some((k) => {
      if (!k.ids.includes(id)) return false;
      const stay = k.ids.filter((x) => x !== id && this.state.switches[x] === 'closed' && this.positionKnown(x) && !this.schemed.has(x));
      return stay.length >= k.max;
    });
  }
  /** Everything before the emergency input of a transfer switch, and the items right at it. */
  private upstreamOf(ats: string): { all: Set<string>; last: Set<string> } {
    const last = new Set(this.model.links.filter((l) => l.b === `${ats}#emergency`).map((l) => l.edge.from));
    const all = new Set(last);
    for (const x of all) for (const e of this.model.incoming.get(x)!) all.add(e.from);
    return { all, last };
  }

  /** false: a generator, a UPS or a transfer switch will not do its part by itself, because a person took it out of automatic or a device that only a person closes is open. null: it has no such mode. */
  inAutomatic(id: string): boolean | null {
    const g = this.state.generators[id];
    if (g) return g.mode === 'auto' && !this.inTheWay(id).length;
    const a = this.state.ats[id];
    return a ? a.mode === 'auto' : null;
  }

  private reactAtOnce(): boolean {
    let changed = false;
    // A UPS goes to battery without a break, and the survey knows that, so a static switch behind it sees no loss.
    // It moves first: a UPS that sees it still on its old source would act on a supply that is on its way out.
    for (const [id, active] of Object.entries(this.state.sts)) {
      if (!this.eyes.changesHere(id)) continue;
      this.state.sts[id] = active === 's1' ? 's2' : 's1';
      changed = true;
    }
    if (changed) return true;
    for (const [id, u] of Object.entries(this.state.ups)) {
      const { here } = this.eyes;
      const input = here.ups(id, 'input');
      const battery = here.ups(id, 'battery');
      const byp = here.ups(id, this.ownBypass.has(id) ? 'bypass' : 'input');
      // on battery it waits until the input has proved itself, and then for its turn
      const takes = input && (u.mode !== 'battery' || !battery || (u.ok >= UPS_HOLD_S && u.turn >= this.turnTime(id)));
      const order: [UpsMode, boolean][] =
        u.want === 'off'
          ? []
          : u.want === 'bypass'
            ? [
                ['bypass', byp],
                ['inverter', takes],
                ['battery', battery],
              ]
            : [
                ['inverter', takes],
                ['battery', battery],
                ['bypass', byp],
              ];
      const next = order.find(([, ok]) => ok)?.[0] ?? 'off';
      if (next === u.mode) continue;
      // without a battery there is nothing to walk in from: the load is better off with the whole step than without a supply
      const gave = u.mode === 'battery';
      u.walk = gave && next === 'inverter' && battery ? 0 : 1;
      // an input that was not good for a moment has to prove itself again: two UPS that feed each other would swap for ever
      if (next === 'battery') [u.ok, u.turn] = [0, 0];
      u.mode = next;
      changed = true;
      // its battery may have been what another UPS runs on: look again before that one lets go of its own
      if (gave) return true;
    }
    return changed;
  }
  /** How long a UPS waits after the hold-off: the ones that share a generator with it and come before it walk in first. */
  private turnTime(id: string): number {
    return this.turnOf.get(id)! * UPS_WALK_S;
  }

  // ---------------------------------------------------------------- commands

  apply(c: Command): CommandResult {
    const r = this.run(c);
    if (!r.ok) this.log(c.id, 'refused', r.reason ?? 'Not possible');
    else {
      this.known(c.id);
      this.version++;
      this.resolve();
      if (this.marks.length) this.journal.push({ n: this.n, command: c });
    }
    return r;
  }

  /** A person at this item saw what it did. What hangs on the time since its last command starts anew. */
  private known(id: string): void {
    const d = this.state.doubt;
    if (!d) return;
    d.shaken = d.shaken.filter((x) => x !== id);
    if (d.generators[id]) Object.assign(d.generators[id], { n: 0, closing: 0, runs: false });
    if (d.ups[id]) {
      d.ups[id].n = 0;
      if (this.state.ups[id]!.want === 'off' && !this.forced(id)) delete d.ups[id];
    }
    if (d.ats[id]) Object.assign(d.ats[id], { n: 0, both: 0 });
  }

  private run(c: Command): CommandResult {
    const s = this.state;
    const no = (reason: string): CommandResult => ({ ok: false, reason });
    const info = this.model.nodes.get(c.id);
    if (!info) return no(`${c.id} is not in this one-line`);
    // the answer would only be a guess, and so would be what the command does
    const hazy = () => `The position of ${info.tag} is not known. A controller may have moved it`;
    const shut = () => (this.positionKnown(c.id) ? null : hazy());
    if (typeof c.cmd === 'string' && c.cmd.startsWith('switch.') && this.fed.has(c.id)) return no(`${info.tag} follows the live feed. Its position cannot be changed here`);
    switch (c.cmd) {
      case 'switch.set': {
        const now = s.switches[c.id];
        if (!now) return no(`${info.tag} is not a switching device`);
        if (this.state.doubt?.breakers[c.id] !== undefined) return no(hazy());
        const guess = !this.positionKnown(c.id);
        if (now === 'racked-out') return no(`${info.tag} is racked out`);
        if (now === c.to && !guess) {
          // The breaker of a resting set is open and closes by itself later. Told to be open, it stays open, as after an
          // opening: otherwise a command given while nobody knew its position would do one thing here and another on site.
          if (now === 'closed' || s.held[c.id] || !this.ownBreaker(c.id) || !closesItself(this.model, c.id)) return no(`${info.tag} is already ${c.to}`);
          s.held[c.id] = true;
          this.log(c.id, 'action', 'Held open');
          return { ok: true };
        }
        if (c.to === 'closed') {
          if (now === 'tripped') return no(`${info.tag} is tripped. Reset it first`);
          const why = this.interlock(c.id, true);
          if (why) return no(why);
        }
        this.byHand(c.id, c.to);
        this.log(c.id, 'action', c.to === 'closed' ? 'Closed' : 'Opened');
        return { ok: true };
      }
      case 'switch.trip':
        if (info.node.type !== 'breaker') return no(`${info.tag} has no trip. Only a breaker trips`);
        if (shut()) return no(shut()!);
        if (s.switches[c.id] !== 'closed') return no(`${info.tag} is not closed`);
        this.byHand(c.id, 'tripped');
        this.log(c.id, 'alarm', 'Tripped');
        return { ok: true };
      case 'switch.reset':
        if (s.switches[c.id] && shut()) return no(shut()!);
        if (s.switches[c.id] !== 'tripped') return no(`${info.tag} is not tripped`);
        this.byHand(c.id, 'open');
        this.log(c.id, 'action', 'Trip reset, open');
        return { ok: true };
      case 'switch.rack': {
        const now = s.switches[c.id];
        if (!now) return no(`${info.tag} is not a switching device`);
        if (!isDrawout(this.model, c.id)) return no(`${info.tag} is fixed. It cannot be racked`);
        if (shut()) return no(shut()!);
        if (c.to === 'out') {
          if (now === 'closed') return no(`Open ${info.tag} before racking it out`);
          if (now === 'racked-out') return no(`${info.tag} is already racked out`);
          this.byHand(c.id, 'racked-out');
        } else {
          if (now !== 'racked-out') return no(`${info.tag} is already racked in`);
          this.byHand(c.id, 'open');
        }
        this.log(c.id, 'action', c.to === 'out' ? 'Racked out' : 'Racked in, open');
        return { ok: true };
      }
      case 'utility.set':
        if (s.utilities[c.id] === undefined) return no(`${info.tag} is not a utility source`);
        if (s.utilities[c.id] === c.on && this.positionKnown(c.id)) return no(`${info.tag} is already ${c.on ? 'on' : 'off'}`);
        s.utilities[c.id] = c.on;
        this.log(c.id, c.on ? 'state' : 'alarm', c.on ? 'Utility restored' : 'Utility lost');
        return { ok: true };
      case 'gen.start':
      case 'gen.stop':
      case 'gen.auto':
      case 'gen.reset': {
        const g = s.generators[c.id];
        if (!g) return no(`${info.tag} is not a generator`);
        const send = (key: 'auto' | 'start' | 'stop' | 'reset') => generatorCommand(this.genIo(c.id), key, (t) => this.log(c.id, 'action', t));
        const d = s.doubt?.generators[c.id];
        const runs = this.positionKnown(c.id);
        if (c.cmd === 'gen.reset') return d && !d.runs ? no(`Nobody knows whether ${info.tag} runs, so nobody knows whether it has an alarm to reset`) : send('reset');
        if (c.cmd === 'gen.auto') {
          for (const cb of this.breakersOf.get(c.id)!) if (closesItself(this.model, cb)) delete s.held[cb];
          return send('auto');
        }
        if (!runs) return no(`Nobody knows whether ${info.tag} runs now`);
        if (g.mode === 'auto' && this.calledFor(c.id) === null) return no(`Nobody knows whether a transfer switch calls for ${info.tag} now`);
        if (c.cmd === 'gen.start') return GEN_RUNNING.includes(g.state) && g.state !== 'cooldown' ? no(`${info.tag} is already running`) : send('start');
        if (!GEN_RUNNING.includes(g.state) && g.state !== 'cranking' && g.state !== 'start_delay' && g.state !== 'rest') return no(`${info.tag} is not running`);
        if (g.mode === 'auto' && g.startSignal) return no(`${info.tag} has a start signal from its transfer switch`);
        return send('stop');
      }
      case 'ats.mode':
        if (!s.ats[c.id]) return no(`${info.tag} is not a transfer switch`);
        return setMode(s.ats[c.id]!, c.to === 'manual', (t) => this.log(c.id, 'action', t));
      case 'ats.transfer':
        if (!s.ats[c.id]) return no(`${info.tag} is not a transfer switch`);
        if (s.ats[c.id]!.mode === 'manual') {
          if (this.forced(c.id)) return no(`Nobody knows which source ${info.tag} is on`);
          // A command can arrive between controller ticks, after a source has dropped out.
          const available = this.eyes.sure.good(c.id, c.to);
          if (available === null) return no(`Nobody knows whether the ${c.to} source of ${info.tag} is there`);
          const unavailable = () => no(`Interlock: ${c.to === 'normal' ? 'utility' : 'generator'} source not available`);
          if (!available) return unavailable();
          const d = s.doubt?.ats[c.id];
          if (d && !d.position) {
            // wherever it stands, it stands on this source afterwards
            const a = s.ats[c.id]!;
            const there = a.position === c.to;
            // on site the controller has to see that source before it lets the switch go there
            if (!(c.to === 'normal' ? a.s1Ok && d.sees && d.n > 1 : a.s2Ok && (d.o ?? 0) > 1)) return unavailable();
            const r = there ? { ok: true } : manualTransfer(a, c.to, () => undefined);
            if (!r.ok) return r;
            this.log(c.id, 'action', `Manual transfer to ${c.to === 'normal' ? 'utility' : 'generator'}`);
            d.moved = c.to;
            return r;
          }
        }
        return manualTransfer(s.ats[c.id]!, c.to, (t) => this.log(c.id, 'action', t));
      case 'sts.transfer': {
        if (!s.sts[c.id]) return no(`${info.tag} is not a static transfer switch`);
        if (s.sts[c.id] === c.to && this.positionKnown(c.id)) return no(`${info.tag} is already on source ${c.to === 's1' ? 1 : 2}`);
        const live = this.eyes.sure.live(c.id, c.to);
        if (!live) {
          const there = `source ${c.to === 's1' ? 1 : 2} of ${info.tag}`;
          return no(live === null ? `Nobody knows whether ${there} is live` : `${there[0]!.toUpperCase()}${there.slice(1)} is dead`);
        }
        s.sts[c.id] = c.to;
        if (!this.forced(c.id)) delete s.doubt?.sts[c.id];
        this.log(c.id, 'action', `Transferred to source ${c.to === 's1' ? 1 : 2}`);
        return { ok: true };
      }
      case 'ups.set': {
        const u = s.ups[c.id];
        if (!u) return no(`${info.tag} is not a UPS`);
        if (u.want === c.to) return no(`${info.tag} is already set to ${c.to}`);
        u.want = c.to;
        this.log(c.id, 'action', c.to === 'inverter' ? 'Set to inverter' : c.to === 'bypass' ? 'Set to bypass' : 'Turned off');
        return { ok: true };
      }
      case 'load.set':
        if (s.loads[c.id] === undefined) return no(`${info.tag} is not a load`);
        if (!Number.isFinite(c.kw)) return no(`A load needs a number in kW`);
        s.loads[c.id] = Math.max(0, r3(c.kw));
        this.log(c.id, 'action', `Load set to ${s.loads[c.id]} kW`);
        return { ok: true };
      // types forbid it, a host that sends plain JSON does not know them
      default:
        return no(`There is no command called ${String((c as { cmd: unknown }).cmd).slice(0, 40)}`);
    }
  }

  /** A person moves a device. A generator breaker that a person opened stays open. */
  private byHand(id: string, to: SwitchPos): void {
    this.move(id, to);
    if (to === 'closed') delete this.state.held[id];
    else if (this.ownBreaker(id)) this.state.held[id] = true;
  }
  /** Whether this is the breaker of a generator. */
  private ownBreaker(id: string): boolean {
    return [...this.breakersOf.values()].some((cbs) => cbs.includes(id));
  }

  /** Why an open device cannot be closed now, in words: a key interlock forbids it. null: nothing here does, or the device is not open. */
  whyNotClose(id: string): string | null {
    return this.state.switches[id] === 'open' && this.positionKnown(id) ? this.interlock(id, true) : null;
  }

  /**
   * What a pane shows and what changes while nothing moves, as one text: the readings of a set, and how long a
   * transfer switch has been without a source. The same text means that there is nothing new to draw.
   */
  clocks(): string {
    const { t, generators } = this.state;
    let k = '';
    for (const g of Object.values(generators))
      k += GEN_RUNNING.includes(g.state) ? `|${t}` : `|${Math.round(g.coolantC * 10)},${Math.round(g.fuelPct * 10)},${Math.round(g.battV * 10)},${Math.round(g.oilPsi)}`;
    for (const since of this.dark.values()) k += `|${Math.min(DARK_S, Math.floor(t - since))}`;
    return k;
  }

  /** Model seconds since a transfer switch lost both inputs. Zero while either input is live. */
  atsUnpoweredSeconds(id: string): number {
    const since = this.dark.get(id);
    return since === undefined ? 0 : r3(this.state.t - since);
  }

  /** The key interlock that refuses this close, in words, or null. For a person, a position that nobody knows counts as closed. */
  private interlock(id: string, person = false): string | null {
    for (const k of this.model.doc.interlocks) {
      if (!k.ids.includes(id)) continue;
      const others = k.ids.filter((x) => x !== id);
      const hidden = (x: string) => person && !this.positionKnown(x);
      const closed = others.filter((x) => this.state.switches[x] === 'closed' || hidden(x));
      if (closed.length < k.max) continue;
      const names = (ids: string[]) => ids.map((x) => this.tag(x));
      const hazy = closed.filter(hidden);
      return `Interlock: only ${k.max} of ${names(k.ids).join(', ')} may be closed. ${
        hazy.length ? `The position of ${names(hazy).join(' and ')} is not known` : k.max === 0 ? 'None of them may close' : `Open ${names(closed).join(' or ')} first`
      }`;
    }
    return null;
  }

  // ---------------------------------------------------------------- time

  /** Advance by a whole number of ticks. */
  step(seconds: number = TICK_S): void {
    const ticks = Math.max(1, Math.round(seconds / TICK_S));
    for (let i = 0; i < ticks; i++) this.tick();
  }

  /** True when nothing is timing, starting, running down or on battery, and nothing that is in doubt is on its way out of it. */
  get settled(): boolean {
    const s = this.state;
    return (
      !this.drifting &&
      Object.values(s.ats).every((a) => !a.timer) &&
      Object.values(s.generators).every(
        (g) => ((g.state === 'auto_standby' || g.state === 'off') && !generatorTurns(g)) || g.state === 'on_bus' || g.state === 'running_unloaded' || GEN_FAILED.includes(g.state),
      ) &&
      Object.entries(s.ups).every(([id, u]) => u.mode !== 'battery' && u.walk === 1 && !this.recharging(id)) &&
      Object.values(s.mtm).every((m) => m.phase === 'normal' || m.phase === 'transferred')
    );
  }

  private tick(): void {
    const s = this.state;
    const dt = TICK_S;
    s.t = r3(s.t + dt);
    this.n++;
    this.drifting = false;
    if (this.n === this.notBefore) this.version++;
    // a timer that ran out since the last look may make a device go by something that is not certain
    if (s.doubt || this.fed.size || this.facts.more.unknown?.length) this.doubtInTime();
    this.countWords();

    // transfer switches sense, time and call for their generators
    const called = new Map<string, boolean>();
    for (const [id, a] of Object.entries(s.ats)) {
      const real = [this.measured(id, 'normal'), this.measured(id, 'emergency')] as const;
      senseSources(a, this.sensed(id, 'normal'), this.sensed(id, 'emergency'), 480, this.model.doc.hz, ATS_DEFAULTS);
      // the meters show what is there, also while it is not good enough to transfer to
      [a.s1V, a.s2V] = real;
      stepAts(a, ATS_DEFAULTS, dt, { log: (_k, text) => this.tell(id, 'state', text) });
      for (const g of this.gensOf.get(id)!) called.set(g, (called.get(g) ?? false) || a.startSignal);
    }
    for (const [g, on] of called) s.generators[g]!.startSignal = on;
    this.countAts();

    for (const [id, g] of Object.entries(s.generators)) {
      if (s.doubt) this.generatorWavers(id);
      const { kw, kva } = this.eyes.known[id]!;
      loadGenerator(g, kw, kva, this.genKw(id));
      stepGenerator(this.genIo(id), dt);
      this.burn(id, dt);
    }
    this.countGenerators();
    this.stepMtm(dt);
    this.countMtm();
    this.stepUps(dt);
    this.countUps();

    if (this.signature() !== this.solvedAt) this.resolve();
    if (this.marks.length && this.n - this.marks.at(-1)!.n >= MARK_EVERY) this.remember();
  }
  /** While something is in doubt, a set may run at any load. The plant's own fuel is then only one of many answers. */
  private burn(id: string, dt: number): void {
    const g = this.state.generators[id]!;
    const d = this.state.doubt;
    if (!d?.generators[id] && !GEN_RUNNING.includes(g.state)) return;
    // A position that nobody knows is enough for a load that nobody knows. So is a load without a power, and a battery that charges for nobody knows how long.
    const open = (!!d && !isEmpty({ ...d, charge: {}, fuel: {} })) || this.missing;
    const { rated, loadKnown } = this.solution.nodes[id]!;
    if (!open && rated && loadKnown && this.eyes.known[id]!.rated) return;
    const doubt = (this.state.doubt ??= noDoubt());
    const curve = GEN_DEFAULTS.fuel_curve_lph;
    const more = curve[curve.length - 1]![1] - g.fuelLph;
    if (more <= 0 || g.fuelPct - (doubt.fuel[id] ?? 0) <= 0) return;
    doubt.fuel[id] = (doubt.fuel[id] ?? 0) + ((more * dt) / 3600 / GEN_DEFAULTS.tank_l) * 100;
  }

  /** The discrete part of the state: the solver only needs to run again when it changes. */
  private signature(): string {
    const s = this.state;
    let k = `${this.version}`;
    for (const id in s.generators) {
      const g = s.generators[id]!;
      const at = !generatorTurns(g) ? 0 : generatorGood(g) ? 2 : 1;
      k += `|${at}${GEN_FAILED.includes(g.state) ? 'f' : ''}${g.mode === 'auto' ? '' : 'm'}${g.closeRefused ?? ''}`;
    }
    for (const id in s.ats) k += `|${s.ats[id]!.position}`;
    for (const id in s.ups) {
      const u = s.ups[id]!;
      k += `${u.soc > 0 ? '+' : '-'}${u.ok >= UPS_HOLD_S && u.turn >= this.turnTime(id) ? 'q' : ''}${u.walk < 1 ? stepped(u.walk) : ''}${this.recharging(id) ? 'c' : ''}`;
    }
    for (const id in s.soc) k += s.soc[id]! > 0 ? '+' : '-';
    const d = s.doubt;
    if (!d) return k;
    // Everything in the doubt that the answer hangs on stands here, so nothing gets into it or out of it without a new solution.
    k += `|${Object.keys(d.breakers)}|${d.shaken}|${d.disputed}|${d.against ?? ''}|${Object.keys(d.ups)}|${Object.keys(d.sts)}|`;
    for (const id in d.ats) k += d.ats[id]!.position ? '' : `${id},`;
    for (const id in d.generators) k += d.generators[id]!.runs ? '' : `${id},`;
    for (const [least, most] of Object.values(d.charge))
      k += `${least > 0 ? '+' : most > 0 ? '?' : '-'}${least >= 1 ? 'f' : most >= 1 ? '~' : ''}${isWide([least, most]) ? 'w' : ''}`;
    return k;
  }

  /** What a transfer switch goes by at one of its inputs. It rides through the dip of a load step, and does not take a set that still runs up. */
  private sensed(id: string, end: 'normal' | 'emergency'): AtsSource {
    return this.eyes.here.good(id, end) ? { live: true, v: 480, hz: this.model.doc.hz } : { live: false, v: 0, hz: 0 };
  }
  /** What its meter shows there. */
  private measured(id: string, end: 'normal' | 'emergency'): number {
    const t = this.eyes.known[id]!.terminals[end]!;
    if (!t.live) return 0;
    const gens = t.sources.map((x) => this.state.generators[x]);
    return !gens.length || gens.some((g) => !g || !generatorTurns(g)) ? 480 : Math.max(...gens.map((g) => g!.v));
  }

  private stepMtm(dt: number): void {
    for (const a of this.model.doc.automation) {
      if ([...a.mains, a.tie].some((x) => this.fed.has(x))) continue;
      const m = this.state.mtm[a.id]!;
      const sw = this.state.switches;
      /** the main's own supply, not power coming back from the bus */
      const supply = (id: string) => this.eyes.here.supply(id, 'line');
      const ok = [supply(a.mains[0]), supply(a.mains[1])] as const;
      const move = (id: string, to: 'open' | 'closed') => {
        const why = this.automatic(id, to, `${WORDS[to]} by the transfer scheme`);
        if (why) this.tell(id, 'refused', `The transfer scheme may not ${to === 'open' ? 'open' : 'close'} it. ${why}`);
      };
      if (m.phase === 'normal' || m.phase === 'losing') {
        const lost = !ok[0] && ok[1] ? 0 : !ok[1] && ok[0] ? 1 : null;
        if (lost === null || sw[a.mains[lost]] !== 'closed' || sw[a.mains[1 - lost]!] !== 'closed' || sw[a.tie] !== 'open') {
          m.phase = 'normal';
          m.lost = null;
          m.timer = 0;
          continue;
        }
        if (m.phase === 'normal' || m.lost !== lost) {
          m.phase = 'losing';
          m.lost = lost;
          m.timer = a.delayS;
          this.tell(a.mains[lost], 'alarm', 'Source lost, transfer timing');
          continue;
        }
        m.timer = r3(m.timer - dt);
        if (m.timer <= 0) {
          move(a.mains[lost], 'open');
          move(a.tie, 'closed');
          m.phase = 'transferred';
        }
      } else {
        const main = a.mains[m.lost!];
        if (sw[main] !== 'open' || sw[a.tie] !== 'closed') {
          m.phase = 'normal'; // someone has operated the breakers by hand
          m.lost = null;
          continue;
        }
        if (!ok[m.lost!]) {
          m.phase = 'transferred';
          continue;
        }
        if (m.phase === 'transferred') {
          m.phase = 'returning';
          m.timer = a.returnS;
          this.tell(main, 'state', 'Source back, return timing');
          continue;
        }
        m.timer = r3(m.timer - dt);
        if (m.timer <= 0) {
          move(a.tie, 'open');
          move(main, 'closed');
          m.phase = 'normal';
          m.lost = null;
        }
      }
    }
  }

  /** The input proves itself, the load walks in, and the batteries give or take. */
  private stepUps(dt: number): void {
    const s = this.state;
    const { here } = this.eyes;
    for (const [id, u] of Object.entries(s.ups)) {
      const all = this.banksOf.get(id)!;
      const input = here.ups(id, 'input');
      const proven = u.ok >= UPS_HOLD_S;
      u.ok = input ? Math.min(UPS_HOLD_S, r3(u.ok + dt)) : 0;
      u.turn = !input ? 0 : proven ? Math.min(this.turnTime(id), r3(u.turn + dt)) : u.turn;
      const gives = u.mode === 'battery' ? 1 : u.mode === 'inverter' ? 1 - u.walk : 0;
      const charging = this.recharging(id);
      // the rated minutes are for all banks together, so with one bank out the others empty sooner
      const banks = this.connected(id).filter((b) => charging || s.soc[b]! > 0);
      const share = banks.length ? all.length / banks.length : 1;
      const rate = gives ? -share * this.drain1(id, this.eyes.known[id]!.kw * gives) : charging ? 1 / (this.rechargeMinutes(id) * 60) : 0;
      const move = (soc: number, by: number) => Math.min(1, Math.max(0, soc + by * dt));
      const cells = all.length ? all : [id];
      if (s.doubt || this.unsure.size || this.unknownPositions.size || (gives && (!this.eyes.known[id]!.rated || this.guessed(id))))
        this.boundCharge(id, cells, { gives, charging: this.canFill(id), share }, (soc, by) => move(soc, by));
      for (const b of all.length ? banks : cells) this.setCharge(b, move(this.chargeIn(s, b), rate));
      if (u.mode !== 'inverter' || u.walk >= 1) continue;
      // an empty battery cannot hand anything over any more
      u.walk = here.ups(id, 'battery') ? Math.min(1, r3(u.walk + dt / UPS_WALK_S)) : 1;
    }
    for (const [b, [least, most]] of Object.entries(s.doubt?.charge ?? {}))
      if (least === most) {
        delete s.doubt!.charge[b];
        this.setCharge(b, least);
      }
  }
  /** Everything that holds a charge: the batteries that are drawn, and those inside a UPS behind which none is drawn. */
  private stores(): string[] {
    return [...[...this.banksOf].filter(([, banks]) => !banks.length).map(([id]) => id), ...Object.keys(this.state.soc)];
  }
  private chargeIn(s: PlantState, id: string): number {
    return s.ups[id]?.soc ?? s.soc[id]!;
  }
  private setCharge(id: string, soc: number): void {
    if (this.state.ups[id]) this.state.ups[id].soc = soc;
    else this.state.soc[id] = soc;
  }
  /** Share of a full battery that a UPS takes out in a second at this load. */
  private drain1(id: string, kw: number): number {
    return 1 / (batteryMinutes(1, kw, this.upsKw(id), this.fullLoadMinutes(id)) * 60);
  }

  /**
   * The least and the most that a battery holds, whatever happened. The least falls with the largest
   * load that may be on it, for as long as the UPS may be on battery, and rises only while it certainly
   * charges. The most does the opposite: it falls only with the load that is certainly on it. `charging` does not ask for the charge that the plant itself
   * counts: that one may be full while the least is not.
   */
  private boundCharge(id: string, cells: readonly string[], now: { gives: number; charging: boolean; share: number }, move: (soc: number, by: number) => number): void {
    const s = this.state;
    const { sure } = this.eyes;
    const waits = s.doubt?.ups[id];
    // without an input a UPS in doubt runs on its battery for as long as that has charge, so it can only go down
    const spent = !!waits && waits.n > 2 && this.state.ups[id]!.want === 'inverter' && !this.forced(id) && sure.ups(id, 'input') === false;
    const gives = waits ? 1 : now.gives;
    const own = cells[0] === id;
    const joined = (b: string): Sure => (own ? true : sure.from(id, 'dc', b));
    const firm = own || cells.every((b) => joined(b) !== null && (joined(b) === false || !this.maybeEmpty(b)));
    const known = !waits && firm;
    // with everything about it known, both go the way of the plant's own battery
    const loadKnown = known && this.loadFirm(id);
    const fills = 1 / (this.rechargeMinutes(id) * 60);
    // whatever the other banks hold, a bank that is joined fills at its own rate, and gives at least its own share
    const certainlyFills = !waits && now.charging && this.supplyFirm(id);
    const never = spent || (this.state.ups[id]!.want === 'off' && !this.forced(id)) || (!waits && !now.charging && (gives > 0 || sure.ups(id, 'input') === false));
    const largest = loadKnown ? this.eyes.known[id]!.kw : gives ? this.mostKw(id) : 0;
    const smallest = loadKnown ? this.eyes.known[id]!.kw : spent || (!waits && gives) ? this.eyes.leastLoad(id) : 0;
    const down = gives ? -(known ? now.share : cells.length) * this.drain1(id, largest * gives) : certainlyFills ? fills : 0;
    const up = spent ? -this.drain1(id, smallest) : !waits && gives ? -(known ? now.share : 1) * this.drain1(id, smallest * gives) : never ? 0 : fills;
    const guessed = this.guessed(id);
    for (const b of cells) {
      const link = joined(b);
      if (link === false) continue;
      const soc = this.chargeIn(s, b);
      const at = s.doubt?.charge[b] ?? [soc, soc];
      const least = move(at[0], link ? down : Math.min(0, down));
      const top = move(at[1], link ? up : Math.max(0, up));
      // how long a battery lasts that the document does not describe is a guess, so it is never certainly empty
      const most = guessed && up < 0 ? Math.max(top, Math.min(at[1], GUESS_LEFT)) : top;
      if (least === at[0] && most === at[1]) continue;
      if (least !== most || s.doubt?.charge[b]) {
        (s.doubt ??= noDoubt()).charge[b] = [least, most];
        this.drifting = true;
      }
    }
  }
  /** Whether this battery may be empty for all that is known. */
  private maybeEmpty(id: string): boolean {
    const x = this.state.doubt?.charge[id];
    return !!x && x[0] <= 0 && x[1] > 0;
  }
  /** The largest load that a UPS may have to carry, with the losses of every other UPS behind it. */
  private mostKw(id: string, seen: ReadonlySet<string> = new Set()): number {
    const known = this.heavy.get(id);
    if (known !== undefined) return known;
    let sum = 0;
    // a load without a power may be as large as the UPS can carry, each of them, beside what is known
    const open = this.upsKw(id);
    for (const x of this.eyes.reachOf(id)) {
      const info = this.model.nodes.get(x)!;
      const { node } = info;
      if (node.type === 'load') {
        sum += !this.state.loads[x] && ratedLoadKw(info) === null ? open : this.state.loads[x]!;
      } else if (node.type === 'panel' || node.type === 'pdu') {
        sum += node.rating?.kw ?? (this.model.outgoing.get(x)!.length ? 0 : open);
      } else if (node.type === 'ups' && !seen.has(x)) sum += this.mostKw(x, new Set([...seen, id])) / 0.95 + this.upsKw(x) * (this.fullLoadMinutes(x) / this.rechargeMinutes(x));
    }
    if (!seen.size) this.heavy.set(id, sum);
    return sum;
  }
  /** `mostKw` of the present solution */
  private readonly heavy = new Map<string, number>();
  /** Whether the load of a UPS is certain: nothing that it feeds, forwards or back through a closed bypass, and nothing beside that, is in doubt. */
  private loadFirm(id: string): boolean {
    const { loadKnown, rated } = this.solution.nodes[id]!;
    if (!loadKnown || !rated || !this.eyes.known[id]!.rated) return false;
    const { nodes } = this.solution;
    const firm = (x: string) =>
      this.positionKnown(x) &&
      !Object.values(nodes[x]!.terminals).some((t) => t.unknown) &&
      // what comes in beside it takes a part of the load
      this.model.incoming.get(x)!.every((e) => this.positionKnown(e.from));
    const fed = this.eyes.reachOf(id);
    if (!fed.every(firm)) return false;
    const seen = new Set<string>([id, ...fed]);
    for (const x of seen)
      for (const e of this.model.outgoing.get(x)!) {
        if (seen.has(e.to)) continue;
        if (!firm(e.to)) return false;
        seen.add(e.to);
      }
    return true;
  }

  /** The rectifier fills the battery: after the walk-in, and only with power that does not come out of another battery. */
  private recharging(id: string): boolean {
    const all = this.banksOf.get(id)!;
    if (all.length ? all.every((b) => this.state.soc[b] === 1) : this.state.ups[id]!.soc === 1) return false;
    return this.canFill(id) && (!all.length || this.connected(id).some((b) => this.state.soc[b]! < 1));
  }
  /** The rectifier would fill a battery that is not full. */
  private canFill(id: string): boolean {
    const u = this.state.ups[id]!;
    if (u.mode === 'off' || u.mode === 'battery' || u.walk < 1 || !this.eyes?.here.ups(id, 'input')) return false;
    return this.eyes.here.root(id, 'input') || this.fromMains(id, new Set([id]));
  }
  /** Whether power at the input comes from more than batteries, by way of other UPS. */
  private fromMains(id: string, seen: Set<string>): boolean {
    for (const x of this.eyes.known[id]!.terminals.input!.sources) {
      if (!this.state.ups[x]) return true;
      if (seen.has(x) || this.state.ups[x].mode === 'battery') continue;
      if (this.fromMains(x, seen.add(x))) return true;
    }
    return false;
  }
  private rechargeMinutes(id: string): number {
    return Math.min(24 * 60, RECHARGE * this.fullLoadMinutes(id));
  }

  /** Charge of the battery behind a UPS, 0..1, or null when it has none in circuit. */
  upsCharge(id: string): number | null {
    if (!this.banksOf.get(id)?.length) return this.state.ups[id]?.soc ?? null;
    const banks = this.connected(id);
    return banks.length ? Math.min(...banks.map((b) => this.state.soc[b]!)) : null;
  }

  /**
   * false: nobody knows how full a battery is, or all of those behind a UPS, because nobody knows for how long it gave
   * power, or because the document does not describe it and it is not full. `typical`: take the second for the typical
   * battery that the model assumes, for a text that says so.
   */
  chargeKnown(id: string, typical = false): boolean {
    const all = this.banksOf.get(id) ?? [];
    const guess = !typical && this.batteryAssumed(id);
    // one that is certainly not joined gives nothing
    return (all.length ? all.filter((b) => this.eyes.sure.from(id, 'dc', b) !== false) : [id]).every((b) => {
      const x = this.state.doubt?.charge[b];
      return !(x && isWide(x)) && !(guess && this.chargeIn(this.state, b) < 1);
    });
  }

  /** false: nobody knows how much fuel a generator has left, because nobody knows for how long it ran or with what load */
  fuelKnown(id: string): boolean {
    const g = this.state.generators[id];
    if (g && GEN_RUNNING.includes(g.state) && !this.solution.nodes[id]!.rated) return false;
    return (this.state.doubt?.fuel[id] ?? 0) < FUEL_WIDE_PCT;
  }

  /** The UPS that this item is, or behind which this battery is drawn. */
  private upsOf(id: string): string | undefined {
    const type = this.model.nodes.get(id)?.node.type;
    return type === 'ups' ? id : type === 'battery' ? [...this.banksOf].find(([, banks]) => banks.includes(id))?.[0] : undefined;
  }
  /** Nobody told how long this UPS lasts on its battery, or how long another one takes from the same battery. */
  private guessed(ups: string): boolean {
    return layoutOf(this.model).guessed.has(ups);
  }
  /**
   * true: the document does not say how long this UPS, or the UPS of this battery, lasts at a load. It gives no battery
   * time (`params.runtimeMin`) or no power in kW that the time is for. Every time on battery then rests on a typical one.
   */
  batteryAssumed(id: string): boolean {
    const ups = this.upsOf(id);
    return !!ups && this.guessed(ups);
  }

  /**
   * Minutes that the battery lasts at the load of this moment, for a UPS or for a battery drawn
   * behind one. The plant discharges by this same rule. On inverter it is the time that a loss of
   * supply would leave. null: no battery in circuit, the document gives no rating (kW or kVA) of the UPS,
   * or nobody knows the load, the charge, the battery itself or a breaker on the way to it.
   */
  batteryMinutes(id: string): number | null {
    const ups = this.upsOf(id);
    const rating = ups && this.model.nodes.get(ups)!.node.rating;
    if (!ups || !rating || !(rating.kw || rating.kva)) return null;
    const all = this.banksOf.get(ups)!;
    const banks = this.connected(ups);
    const lost = (x: string) => !!this.facts.more.unknown?.includes(x);
    if (lost(id) || lost(ups) || all.some((b) => this.eyes.sure.from(ups, 'dc', b) === null || (lost(b) && banks.includes(b)))) return null;
    const sol = this.solution.nodes[ups]!;
    if ((all.length && !banks.length) || !sol.loadKnown || !sol.rated || !this.chargeKnown(ups, true)) return null;
    const charge = all.length ? banks.reduce((sum, b) => sum + this.state.soc[b]!, 0) / all.length : this.state.ups[ups]!.soc;
    return batteryMinutes(charge, sol.kw, this.upsKw(ups), this.fullLoadMinutes(ups));
  }

  /** Batteries behind a UPS that are connected to it now. */
  private connected(ups: string): string[] {
    return this.banksOf.get(ups)!.filter((b) => this.eyes.here.from(ups, 'dc', b));
  }
  private upsKw(id: string): number {
    const r = this.model.nodes.get(id)!.node.rating;
    return r?.kw ?? (r?.kva ?? 500) * (r?.pf ?? 0.95);
  }
  private fullLoadMinutes(id: string): number {
    return givenMinutes(this.model, id) ?? 5;
  }

  private genKw(id: string) {
    const r = this.model.nodes.get(id)!.node.rating;
    return r?.kw ?? (r?.kva ? r.kva * (r.pf ?? 0.8) : 1000);
  }

  /** The breakers that the controller of a set works: its own, but not one that a person holds open or a live feed holds. */
  private freeBreakers(id: string): string[] {
    return this.breakersOf.get(id)!.filter((cb) => closesItself(this.model, cb) && !this.state.held[cb] && !this.fed.has(cb));
  }

  private genIo(id: string): GeneratorIo {
    const s = this.state;
    const all = this.breakersOf.get(id)!;
    const free = this.freeBreakers(id);
    const watched = free.length ? free : all;
    const pos = (): SwitchPos => {
      if (!watched.length) return 'closed';
      const p = watched.map((cb) => s.switches[cb]!);
      return free.length ? (p.find((x) => x === 'open') ?? p.find((x) => x === 'closed') ?? p[0]!) : (p.find((x) => x === 'closed') ?? p[0]!);
    };
    const cb: GeneratorBreaker = {
      get pos() {
        return pos();
      },
      automatic: free.length > 0,
      close: (how) => {
        const text = how === 'in-sync' ? 'Closed by the generator controller, in step with the bus' : 'Closed by the generator controller onto the dead bus';
        let why: string | null = null;
        for (const x of free) why = this.automatic(x, 'closed', text) ?? why;
        return why;
      },
      open: () => free.forEach((x) => this.automatic(x, 'open', 'Opened by the generator controller')),
    };
    return {
      g: s.generators[id]!,
      cb,
      settings: GEN_DEFAULTS,
      ratedKw: this.genKw(id),
      ratedHz: this.model.doc.hz,
      tankL: GEN_DEFAULTS.tank_l,
      busLiveExcept: () => free.some((x) => s.switches[x] !== 'closed' && this.eyes.here.live(x, 'load')),
      log: (kind, text) => this.tell(id, kind, text),
      refused: (why) => this.tell(free[0] ?? id, 'refused', `The generator controller may not close it. ${why}`),
    };
  }
}

/** What a feed said before, with nothing new in it. */
const asBefore = (more: FeedFacts): FeedFacts => ({ reported: more.reported, stale: more.stale, unknown: more.unknown, fresh: [] });
/** What a feed says, without the readings that were lost by then. */
function without(more: FeedFacts, lost: readonly { id: string; what: 'position' | 'state' }[]): FeedFacts {
  if (!lost.length) return more;
  const reported = { ...more.reported };
  const stale = new Set(more.stale);
  const unknown = new Set(more.unknown);
  for (const { id, what } of lost) {
    if (what === 'position') stale.add(id);
    else {
      delete reported[id];
      unknown.add(id);
    }
  }
  return { ...more, reported, stale: [...stale], unknown: [...unknown] };
}

/** Every node of a type that can feed this terminal, by way of any device. */
function behind(model: Model, terminal: string, wanted: 'generator' | 'battery'): string[] {
  const out = new Set<string>();
  const seen = new Set<string>();
  const queue = model.links.filter((l) => l.b === terminal).map((l) => l.edge.from);
  while (queue.length) {
    const x = queue.pop()!;
    if (seen.has(x)) continue;
    seen.add(x);
    const t = model.nodes.get(x)!.node.type;
    if (t === wanted) out.add(x);
    else if (wanted === 'generator' || t === 'bus' || SWITCHING.has(t)) queue.push(...model.incoming.get(x)!.map((e) => e.from));
  }
  return [...out].sort();
}

/** Bounds of a charge that are too far apart to show one number for it. */
/** What a battery may still hold of which nobody told how long it lasts: more than `isWide` lets pass, so that it is said. */
const GUESS_LEFT = 0.02;
const isWide = ([least, most]: readonly [number, number]): boolean => most - least >= 0.01;

/** A doubt about the fuel from which on no number is shown, in percent of the tank. */
const FUEL_WIDE_PCT = 1;
/** The time that a battery lasts at full load, as the document gives it. */
const givenMinutes = (model: Model, ups: string): number | null => {
  const m = Number(model.nodes.get(ups)!.node.params?.runtimeMin);
  return m > 0 ? m : null;
};

const RANK = { critical: 0, warning: 1, info: 2 };
const WORDS: Record<SwitchPos, string> = { open: 'Open', closed: 'Closed', tripped: 'Tripped', 'racked-out': 'Racked out' };

/** A state saved by an older version may lack a field. */
const complete = (s: PlantState, turnOf: ReadonlyMap<string, number>): PlantState => ({
  ...s,
  held: s.held ?? {},
  moved: s.moved ?? [],
  ups: Object.fromEntries(Object.entries(s.ups).map(([id, u]) => [id, { ...u, ok: u.ok ?? UPS_HOLD_S, turn: u.turn ?? (turnOf.get(id) ?? 0) * UPS_WALK_S, walk: u.walk ?? 1 }])),
  generators: Object.fromEntries(
    Object.entries(s.generators).map(([id, g]) => [id, { ...g, speed: g.speed ?? (GEN_RUNNING.includes(g.state) && g.state !== 'warming' ? 1 : Math.min(1, g.rpm / 1800)) }]),
  ),
});
const listed = (xs: readonly string[]) => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
/** The walk-in in twenty steps: enough for the eye, and few enough to solve for. */
const stepped = (walk: number) => Math.round(walk * 20) / 20;

/**
 * Minutes on battery: the full-load minutes, shortened or stretched by the load to the power 1.15, a
 * typical value for lead-acid batteries. `charge` runs from 0 to 1.
 */
export function batteryMinutes(charge: number, kw: number, ratedKw: number, fullLoadMinutes: number): number {
  return (charge * fullLoadMinutes) / Math.pow(Math.max(kw / ratedKw, 0.02), 1.15);
}

/** Power breakers in metal-clad and metal-enclosed switchgear draw out; molded-case breakers do not. */
export function isDrawout(model: Model, id: string): boolean {
  const info = model.nodes.get(id);
  if (!info || info.node.type !== 'breaker') return false;
  const p = info.node.params?.drawout;
  if (typeof p === 'boolean') return p;
  const kind = info.assembly ? model.assemblies.get(info.assembly)?.kind : undefined;
  return kind === 'mv-switchgear' || kind === 'lv-switchgear' || kind === 'paralleling-switchgear';
}

/** A generator breaker in a lineup has a motor and a controller. One that stands by itself is a molded-case breaker with a hand toggle. */
export function closesItself(model: Model, id: string): boolean {
  const info = model.nodes.get(id);
  return info?.node.type === 'breaker' && info.assembly !== null;
}
