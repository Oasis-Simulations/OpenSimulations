/**
 * The live session. One store holds the document, the running plant and what the user looks at.
 * The sheet and the 3D room subscribe to it, which is what keeps them in step.
 */
import { createStore, type StoreApi } from 'zustand/vanilla';
import {
  buildModel,
  Plant,
  remarksOf,
  TICK_S,
  type Command,
  type CommandResult,
  type ExternalPatch,
  type ExternalPatches,
  type ExternalStates,
  type Issue,
  type Model,
  type OneLine,
  type PlantEvent,
  type PlantState,
  type Procedure,
  type ProcedureStep,
  type Solution,
} from '@openline3d/core';
import { checkStates, factsOf, fitToModel, messageTime, newerThan, newsOf, nextStates, notOlder, sentNow, type FeedReport, type Sent } from './feed';
import { edgeView, groupView, nodeView, same, type EdgeView, type GroupView, type NodeView } from './view';

export interface ProcedureRun {
  procedure: Procedure;
  index: number;
  step: ProcedureStep;
}
export type Expectation = 'met' | 'not-met' | null;

export interface SessionState {
  doc: OneLine;
  model: Model;
  /** what is odd or assumed in the document, whatever is switched on or off */
  issues: Issue[];
  /** The running plant. Its state changes in place: select single values from it, never objects. */
  plant: Plant;
  solution: Solution;
  /** goes up on every change of the plant, also when only a timer or a meter moved */
  tick: number;
  views: Readonly<Record<string, NodeView>>;
  edges: Readonly<Record<string, EdgeView>>;
  /** one view for each lineup, by the id of the assembly */
  groups: Readonly<Record<string, GroupView>>;
  external: ExternalStates;
  /** a node, an assembly, a connection (the id of an edge) or null */
  selected: string | null;
  /** goes up on every select call, so selecting the same item again moves the camera again */
  selections: number;
  hovered: string | null;
  events: PlantEvent[];
  /** the last refused command, for a message near the control */
  refused: { id: string; reason: string; n: number } | null;
  running: boolean;
  speed: number;
  /**
   * A live feed tells positions or states, so the model runs in real time: `running` is true, `speed` is 1,
   * and `setRunning` and `setSpeed` change nothing. When the feed ends the user has both again.
   */
  paced: boolean;
  procedure: ProcedureRun | null;

  load(doc: OneLine): void;
  apply(c: Command): CommandResult;
  /** advance the plant; the clock calls this */
  advance(seconds: number): void;
  setRunning(on: boolean): void;
  setSpeed(x: number): void;
  reset(): void;
  restore(s: PlantState): void;
  /** After a gap in the feed: do not wait until every device has settled, take the plant as it is. A person decides that; it stands in the events. */
  takeAsIs(): void;
  select(id: string | null): void;
  hover(id: string | null): void;
  /**
   * Take states from another system. Without `merge` the message is a full one: a position or a state
   * that it no longer names turns to unknown. With `merge` it changes only the fields that it names,
   * and `null` takes a value back. An empty full message ends the feed. The answer names the ids and
   * fields that were not taken.
   *
   * With the first message everything automatic is in doubt until it has settled. A value with an older
   * `at` than the one that is there changes nothing. `now`: ms, the clock that the `times` of the
   * states go by, when that is not `Date.now()`.
   */
  feed(states: ExternalPatches, merge?: boolean, now?: number): FeedReport;
  /** While a feed runs, the model did not: a tab slept. The clock goes on by that time, and everything automatic is in doubt until it has settled. */
  skip(seconds: number): void;
  startProcedure(id: string): void;
  goTo(index: number): void;
  stopProcedure(): void;
}
export type Session = StoreApi<SessionState>;

const KEEP_EVENTS = 300;

/** A document that did not come from `parseOneLine` lacks its defaults and may be wrong in any way. */
function mustBeParsed(d: OneLine): void {
  const lists = d && typeof d === 'object' && [d.nodes, d.edges, d.assemblies, d.interlocks, d.automation, d.procedures];
  if (!lists || !lists.every(Array.isArray)) throw new Error('This is not a checked one-line document. Call parseOneLine(json) first and pass result.doc when result.ok is true.');
}

export function createSession(doc: OneLine): Session {
  /** when the sender says that each field of each item was true */
  let sent = new Map<string, Sent>();
  /** model time of the last message */
  let heard = 0;
  /** the clocks of a settled plant when they were published last, and when they were looked at */
  let shown = { t: 0, clocks: '' };
  const store: Session = createStore<SessionState>()((set, get) => {
    const open = (d: OneLine) => {
      mustBeParsed(d);
      const model = buildModel(d);
      const plant = new Plant(model);
      shown = { t: plant.state.t, clocks: plant.clocks() };
      return {
        doc: d,
        model,
        issues: [...remarksOf(d), ...model.issues],
        plant,
        solution: plant.solution,
        ...derive(model, plant, {}, {}, {}, {}),
        external: {},
        selected: null,
        hovered: null,
        events: [],
        refused: null,
        procedure: null,
      };
    };
    /** Publish what the plant now holds. Views keep their identity when nothing in them changed. */
    const publish = (extra: Partial<SessionState> = {}) => {
      const s = get();
      const fresh = s.plant.drain();
      shown = { t: s.plant.state.t, clocks: s.plant.clocks() };
      const changed = s.solution !== s.plant.solution || extra.external !== undefined;
      set({
        ...extra,
        tick: s.tick + 1,
        solution: s.plant.solution,
        ...(changed ? derive(s.model, s.plant, extra.external ?? s.external, s.views, s.edges, s.groups) : {}),
        ...(fresh.length ? { events: [...s.events, ...fresh].slice(-KEEP_EVENTS) } : {}),
      });
    };
    return {
      ...open(doc),
      tick: 0,
      selections: 0,
      running: true,
      speed: 1,
      paced: false,

      // a host that follows `selections` hears that its item is no longer selected
      load: (d) => {
        sent = new Map();
        set((s) => ({ ...open(d), paced: false, tick: s.tick + 1, selections: s.selections + (s.selected === null ? 0 : 1) }));
      },
      apply: (c) => {
        if (get().paced) clocks.get(store)?.();
        const r = get().plant.apply(c);
        publish({ refused: r.ok ? null : { id: c.id, reason: r.reason ?? 'Not possible', n: (get().refused?.n ?? 0) + 1 } });
        return r;
      },
      advance: (seconds) => {
        const { plant } = get();
        const quiet = plant.settled;
        plant.step(seconds);
        if (!quiet || !plant.settled || plant.solution !== get().solution) return publish();
        // A settled plant moves nothing, but fuel burns and a screen without a supply goes dark. Look once a second,
        // and wake the subscribers only when there is something to see.
        const { t } = plant.state;
        if (t - shown.t < 1 - 1e-6 && t >= shown.t) return;
        if (plant.clocks() === shown.clocks) shown.t = t;
        else publish();
      },
      setRunning: (running) => {
        if (!get().paced) set({ running });
      },
      setSpeed: (speed) => {
        if (!get().paced) set({ speed });
      },
      reset: () => {
        get().plant.reset();
        publish({ events: [], refused: null });
      },
      restore: (st) => {
        get().plant.restore(st);
        publish();
      },
      takeAsIs: () => {
        get().plant.takeAsIs();
        publish();
      },
      select: (id) => {
        const s = get();
        if (id !== null && !s.model.nodes.has(id) && !s.model.assemblies.has(id) && !s.model.edges.has(id)) return;
        set({ selected: id, selections: s.selections + 1, refused: null });
      },
      hover: (id) => {
        if (get().hovered !== id) set({ hovered: id });
      },
      skip: (seconds) => {
        get().plant.skip(seconds, 'The model stood still for a while. What the devices did in that time is not known until they have settled');
        publish();
      },
      feed: (states, merge = false, now = Date.now()) => {
        // what happened before this message comes first
        clocks.get(store)?.();
        const s = get();
        const r = checkStates(states);
        if (!r.ok) return { ok: false, error: r.error, unknownIds: [], ignored: [] };
        const fit = fitToModel(s.model, r.states);
        // only a full message with nothing in it ends the feed; one with ids that we do not have is still a message
        const over = !merge && !r.count;
        const patches: ExternalPatches = {};
        if (over) sent = new Map();
        for (const [id, x] of Object.entries(over ? {} : fit.states)) {
          if (!x) {
            sent.delete(id);
            patches[id] = x;
            continue;
          }
          const old = sent.get(id) ?? {};
          // with `times` it comes from `takeReadings`, which has put the messages in order
          const { patch, late } = x.times ? { patch: x, late: false } : notOlder(old, x, now);
          // what a late full message has nothing new about stays as it is
          patches[id] = late && !merge ? { ...patchOf(s.external[id]), ...patch } : patch;
          sent.set(id, sentNow(old, patch, now));
        }
        const whole = messageTime(patches, now);
        const external = over ? {} : nextStates(s.external, patches, merge, (id) => newerThan(sent.get(id), whole));
        const { positions, more } = factsOf(external);
        const paced = tells(external);
        if (paced && !s.paced) s.plant.loseTrack('A live feed began. What the devices did before is not known until they have settled');
        const news = newsOf(s.external, external, patches, { ms: now, lastS: Math.max(0, s.plant.state.t - heard) });
        heard = s.plant.state.t;
        s.plant.follow(positions, { ...more, ...news });
        publish({ external, paced, ...(paced ? { running: true, speed: 1 } : {}) });
        return { ok: true, error: null, unknownIds: fit.unknownIds, ignored: fit.ignored };
      },
      startProcedure: (id) => {
        const procedure = get().doc.procedures.find((p) => p.id === id);
        if (!procedure) return;
        set({ procedure: { procedure, index: 0, step: procedure.steps[0]! } });
        get().select(procedure.steps[0]!.target);
      },
      goTo: (index) => {
        const run = get().procedure;
        const step = run?.procedure.steps[index];
        if (!run || !step) return;
        set({ procedure: { ...run, index, step } });
        get().select(step.target);
      },
      stopProcedure: () => set({ procedure: null }),
    };
  });
  return store;
}

/** What an item shows now, as a message would say it. */
const patchOf = (x: ExternalStates[string] | undefined): ExternalPatch => ({ ...x });

/** A feed that gives only locks, labels and colours tells nothing about the plant. */
const tells = (x: ExternalStates): boolean => Object.values(x).some((v) => v.position || v.state);

function derive(
  model: Model,
  plant: Plant,
  external: ExternalStates,
  oldViews: Record<string, NodeView>,
  oldEdges: Record<string, EdgeView>,
  oldGroups: Record<string, GroupView>,
): Pick<SessionState, 'views' | 'edges' | 'groups'> {
  const sol = plant.solution;
  const alert = new Map<string, 'critical' | 'warning'>();
  for (const f of sol.findings) if (f.severity !== 'info') for (const id of f.ids) if (alert.get(id) !== 'critical') alert.set(id, f.severity);
  const conflicts = new Map(sol.findings.filter((f) => f.code === 'feed-conflict').map((f) => [f.ids[0]!, f.text]));
  const views: Record<string, NodeView> = {};
  for (const id of model.nodes.keys()) {
    const v = nodeView(model, plant, sol, id, external[id], alert.get(id) ?? null, conflicts.get(id) ?? null);
    views[id] = oldViews[id] && same(oldViews[id], v) ? oldViews[id] : v;
  }
  const edges: Record<string, EdgeView> = {};
  for (const e of Object.values(sol.edges)) {
    const v = edgeView(e);
    edges[e.id] = oldEdges[e.id] && same(oldEdges[e.id]!, v) ? oldEdges[e.id]! : v;
  }
  const groups: Record<string, GroupView> = {};
  for (const [id, asm] of model.assemblies) {
    const v = groupView(asm, views, external[id]);
    groups[id] = oldGroups[id] && same(oldGroups[id], v) ? oldGroups[id] : v;
  }
  return { views, edges, groups };
}

/**
 * Compare a procedure step with the model. The answer is about the model, not about the site. What
 * the model does not know never meets an expectation, and neither does a device with one live side.
 */
export function expectation(s: Pick<SessionState, 'plant' | 'views'>, step: ProcedureStep): Expectation {
  const all = [...(step.expect ? [step.expect] : []), ...(step.also ?? [])];
  if (!all.length) return null;
  return all.every((x) => shows(s, x)) ? 'met' : 'not-met';
}
function shows(s: Pick<SessionState, 'plant' | 'views'>, x: NonNullable<ProcedureStep['expect']>): boolean {
  const v = s.views[x.id];
  if (!v) return false;
  const st = s.plant.state;
  const met = (): boolean => {
    if (v.tone === 'unknown') return (x.state === 'closed' || x.state === 'open') && v.positionKnown && (v.position === 'closed') === (x.state === 'closed') && v.position !== null;
    // what a device did that hangs on something unknown is not known either
    if (!v.positionKnown && x.state !== 'energized' && x.state !== 'dead') return false;
    switch (x.state) {
      case 'energized':
        return v.tone === 'live' || v.tone === 'backfeed';
      case 'dead':
        return v.tone === 'dead';
      case 'closed':
        return v.position === 'closed';
      case 'open':
        return v.position !== null && v.position !== 'closed';
      case 'on-inverter':
      case 'on-bypass':
      case 'on-battery':
        return st.ups[x.id]?.mode === x.state.slice(3);
      case 'on-normal':
      case 'on-emergency':
        return st.ats[x.id]?.position === x.state.slice(3);
      case 'on-source-1':
      case 'on-source-2':
        return st.sts[x.id] === (x.state === 'on-source-1' ? 's1' : 's2');
    }
  };
  return met();
}

/** The clock of a session, to bring its plant to this moment. */
const clocks = new WeakMap<Session, () => void>();
/**
 * What the clock makes up for while a live feed runs. A hidden tab gets a timer once a minute. After more than
 * this a tab was asleep, and nothing can be said about the time between.
 */
export const CATCH_UP_S = 120;

/**
 * Run the plant in real time. Returns a stop function. One clock per session. While a live feed runs, no time
 * is lost: the devices on site did not wait for this page.
 */
export function startClock(session: Session): () => void {
  let last = performance.now();
  // the other clock goes on while a computer sleeps
  let wall = Date.now();
  let owed = 0;
  let busy = false;
  const turn = () => {
    if (busy) return;
    const now = performance.now();
    const today = Date.now();
    const [ran, passed] = [(now - last) / 1000, Math.max(now - last, today - wall) / 1000];
    [last, wall] = [now, today];
    const s = session.getState();
    busy = true;
    try {
      if (s.paced && passed > CATCH_UP_S) {
        owed = 0;
        s.skip(passed);
        return;
      }
      // without a feed, do not try to catch up more than half a second after a hidden tab or a stall
      owed += s.paced ? passed : s.running ? Math.min(ran, 0.5) * s.speed : 0;
      const ticks = Math.floor(owed / TICK_S + 1e-6);
      if (ticks < 1) return;
      owed -= ticks * TICK_S;
      s.advance(ticks * TICK_S);
    } finally {
      busy = false;
    }
  };
  clocks.set(session, turn);
  const timer = setInterval(turn, TICK_S * 1000);
  return () => {
    clearInterval(timer);
    if (clocks.get(session) === turn) clocks.delete(session);
  };
}
