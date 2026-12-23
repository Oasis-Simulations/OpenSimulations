import { buildModel, GEN_RUNNING, Plant, SWITCHING, type Command, type ExternalPatches, type OneLine, type PlantState } from '@openline3d/core';
import { applyAge, createSession, startClock, takeReadings, type Reading } from '../src/index';
import { dice } from '../../core/tests/dice';
import { pick } from '../../core/tests/built';

/**
 * Two plants of one drawing, as in `packages/core/tests/hidden.test.ts`, but the second one is a whole session with
 * its clock, and it hears of the site as a page would: from some moment on, through messages that are late, that stop
 * for a while or that leave something out. The site has a past that the session knows nothing of.
 */
export interface Way {
  /** the site ran and was operated before the feed begins, and so was the model */
  past: boolean;
  /** the feed ends and begins again, or the model is reset or restored while it runs */
  again: boolean;
  /** timers that fire late, and a page that sleeps */
  late: boolean;
  /** old messages that come after newer ones */
  behind: boolean;
  /** the line goes silent, or a reading is left out, and only its age tells */
  silent: boolean;
  /** share of the items of which the feed says whether they are live */
  words: number;
  /** every breaker and every utility is told */
  all: boolean;
  /** share of the loads of which the drawing on the page does not give the power that they have on site */
  unrated?: number;
  /** how far the clock of the sender is from the right time, in ms: one of these */
  clocks?: readonly number[];
}
export const EVERYTHING: Way = { past: true, again: true, late: true, behind: true, silent: true, words: 0.1, all: false };

export interface Tally {
  falseDead: string[];
  falseLive: string[];
  /** a position, a charge or a command */
  other: string[];
  checks: number;
  terminals: number;
  unknown: number;
  runs: number;
  /** runs that were cut off where a change came and went between two messages: no feed tells that */
  blind: number;
  /** seconds from the last change on site until every terminal was certain, for the runs in which that came */
  settled: number[];
  /** what stayed in doubt in the others */
  left: Record<string, number>;
  hours: number;
}
export const tally = (): Tally => ({ falseDead: [], falseLive: [], other: [], checks: 0, terminals: 0, unknown: 0, runs: 0, blind: 0, settled: [], left: {}, hours: 0 });

const LIMIT_S = 30;
type Told = { position?: string; state?: string };

export function watch(doc: OneLine, name: string, seed: number, minutes: number, way: Way, t: Tally, trace?: (text: string) => void): void {
  const roll = dice(seed);
  const m = buildModel(doc);
  const site = new Plant(m);
  const session = createSession(
    way.unrated
      ? {
          ...doc,
          nodes: doc.nodes.map(({ rating, ...n }) => (n.type === 'load' && roll() < way.unrated! ? (n as (typeof doc.nodes)[number]) : { ...n, ...(rating ? { rating } : {}) })),
        }
      : doc,
  );
  const skew = way.clocks ? pick(roll, way.clocks) : 0;
  const g = () => session.getState();
  const ids = [...m.nodes.keys()];
  const type = (id: string) => m.nodes.get(id)!.node.type;
  const switches = ids.filter((id) => SWITCHING.has(type(id)));
  const share = way.all ? 1 : pick(roll, [0, 0.3, 0.7, 1, 1]);
  const followed = new Set(switches.filter(() => roll() < share));
  const told = new Set(ids.filter((id) => (type(id) === 'utility' ? way.all || roll() < 0.7 : type(id) !== 'battery' && roll() < way.words)));
  const every = [...new Set([...followed, ...told])];
  if (!every.length) return;
  t.runs++;
  /** through the readings of a page, with their age, or straight into the session */
  const page = way.silent ? roll() < 0.8 : roll() < 0.5;
  const mode = roll() < 0.5 ? 'replace' : 'merge';
  const story: string[] = [];
  const tell = (x: string) => {
    story.push(`${site.state.t} s ${x}`);
    trace?.(story.at(-1)!);
  };

  // ---------------------------------------------------------------- time
  let ms = 1_700_000_000_000 + seed * 1000;
  const real = { now: performance.now, date: Date.now, set: globalThis.setInterval, clear: globalThis.clearInterval };
  let timer: () => void = () => undefined;
  performance.now = () => ms;
  Date.now = () => ms;
  globalThis.setInterval = ((f: () => void) => {
    timer = f;
    return 0;
  }) as unknown as typeof setInterval;
  globalThis.clearInterval = (() => undefined) as unknown as typeof clearInterval;
  const stop = startClock(session);
  /** ticks between two timers of the page */
  let ticksEach = 1;
  let pumped = 0;
  let aged = 0;

  // ---------------------------------------------------------------- the feed
  const readings = new Map<string, Reading>();
  /** items of which the feed does not know something now: left out, null, or `unknown` */
  const gone = new Map<string, 'out' | 'null' | 'unknown'>();
  let on = false;
  let line = true;
  /** for each item: what was sent last, when, and since when the site has another value without having told */
  const last = new Map<string, { x: Told; ms: number; moved: boolean; slept: boolean }>();
  let beat = 0;
  const olds: { at: number; x: ExternalPatches; due: number }[] = [];

  const says = (id: string): 'energized' | 'dead' | 'unknown' => {
    if (type(id) === 'utility') return site.state.utilities[id] ? 'energized' : 'dead';
    const ends = Object.entries(site.solution.nodes[id]!.terminals).filter(([k]) => k !== 'dc');
    if (ends.every(([, e]) => !e.live)) return 'dead';
    const at = site.solution.nodes[id]!.terminals.load && ['ats', 'sts', 'ups'].includes(type(id)) ? [site.solution.nodes[id]!.terminals.load!] : ends.map(([, e]) => e);
    return at.some((e) => e.live && e.sources.some((x) => !site.electrical().weak!.includes(x))) ? 'energized' : 'unknown';
  };
  const now = (id: string): Told => ({ ...(followed.has(id) ? { position: site.state.switches[id]! } : {}), ...(told.has(id) ? { state: says(id) } : {}) });
  const differs = (x: Told, y: Told) => (!!x.position && x.position !== y.position) || (!!x.state && x.state !== 'unknown' && x.state !== y.state);
  /** what the session was told and what is so, where the two differ although no age has shown it yet */
  const behind = () =>
    every.some((id) => {
      const x = g().external[id];
      const y = now(id);
      // it may also have gone and come back since it was told
      if (x && last.get(id)?.moved && ((x.position && !x.stale) || (!x.position && x.state && x.state !== 'unknown'))) return true;
      return !!x && ((!!x.position && !x.stale && x.position !== y.position) || (!!x.state && x.state !== 'unknown' && x.state !== y.state));
    });
  let blind = false;
  const pump = () => {
    if (!on) return;
    if (page) g().feed(applyAge(readings, ms, LIMIT_S).states, false, ms);
  };
  const hand = (x: ExternalPatches, how: 'replace' | 'merge') => {
    if (page) {
      takeReadings(readings, x, how, ms);
      pump();
    } else {
      const r = g().feed(x, how === 'merge', ms);
      if (!r.ok) throw new Error(r.error!);
    }
  };
  const send = (first = false) => {
    if (!on || !line) return;
    const x: ExternalPatches = {};
    const full = mode === 'replace' || first || ms - beat >= 2000;
    const at = new Date(ms + skew).toISOString();
    let news = first;
    for (const id of every) {
      const y = now(id);
      const how = gone.get(id);
      const z =
        how === 'null'
          ? { ...(y.position ? { position: null } : {}), ...(y.state ? { state: null } : {}) }
          : how === 'unknown'
            ? { ...(y.position ? { position: null } : {}), state: 'unknown' }
            : y;
      const old = last.get(id);
      const same = old && JSON.stringify(old.x) === JSON.stringify(z);
      if (how === 'out') {
        // straight into the session a full message that leaves an item out says so at once
        if (!page && mode === 'replace' && old && Object.keys(old.x).length) {
          last.set(id, { x: {}, ms, moved: false, slept: false });
          news = true;
        }
        continue;
      }
      if (!same) news = true;
      if (!same || full) x[id] = { ...z, at } as ExternalPatches[string];
    }
    if (!news && ms - beat < 2000) return;
    for (const id of Object.keys(x)) {
      const old = last.get(id);
      const { at: _, ...z } = x[id] as Told & { at: string };
      if (old?.moved && !old.slept) {
        const known = (r: Told) => JSON.stringify([r.position ?? null, r.state ?? null]);
        const age = (ms - old.ms) / 1000;
        // it went and came back, or it went within a few seconds: nothing here can tell when
        if (page && age <= LIMIT_S && (mode === 'merge' || age <= 5 || known(old.x) === known(z))) blind = true;
        if (!page && Object.keys(old.x).length && (followed.has(id) ? old.x.position : old.x.state !== 'unknown' && old.x.state)) blind = true;
      }
      last.set(id, { x: z, ms, moved: false, slept: false });
    }
    if (full) beat = ms;
    if (!Object.keys(x).length) {
      if (mode === 'merge') return;
      x.NOBODY = { label: 'x' };
    }
    if (way.behind && roll() < 0.05) olds.push({ at: ms, x: structuredClone(x), due: ms + pick(roll, [200, 1500, 8000, 40_000]) });
    hand(x, first ? 'replace' : mode);
  };

  // ---------------------------------------------------------------- what is shown
  const wrong = (list: string[], what: string) => {
    if (list.length < 40) list.push(`${name}/${seed} @${site.state.t} s ${what} :: ${story.slice(-5).join(' | ')}`);
  };
  const check = () => {
    if (!on || blind || behind()) return;
    t.checks++;
    const s = g();
    const p = s.plant;
    const disputed = new Set(p.state.doubt?.disputed ?? []);
    for (const id of ids) {
      let any = false;
      for (const [end, shown] of Object.entries(s.solution.nodes[id]!.terminals)) {
        const { live } = site.solution.nodes[id]!.terminals[end]!;
        any ||= live;
        t.terminals++;
        if (shown.unknown) t.unknown++;
        if (!shown.live && live) wrong(t.falseDead, `${id}#${end}`);
        if (shown.live && !shown.unknown && !live && !disputed.has(id)) wrong(t.falseLive, `${id}#${end}`);
      }
      const { tone } = s.views[id]!;
      if (tone === 'dead' && any) wrong(t.falseDead, `view of ${id}`);
      if ((tone === 'live' || tone === 'backfeed') && !any && !disputed.has(id)) wrong(t.falseLive, `view of ${id}`);
      const charge = (x: PlantState) => x.ups[id]?.soc ?? x.soc[id];
      const holds = charge(site.state);
      if (holds !== undefined) {
        const [least, most] = p.state.doubt?.charge[id] ?? [charge(p.state)!, charge(p.state)!];
        if (holds < least - 0.01 || holds > most + 0.01) wrong(t.other, `${id} holds ${holds}, said ${least} to ${most}`);
      }
      if (!p.positionKnown(id)) continue;
      const does = (x: PlantState) => {
        const set = x.generators[id];
        return set ? GEN_RUNNING.includes(set.state) : (x.switches[id] ?? x.sts[id] ?? x.ats[id]?.position ?? x.ups[id]?.mode ?? x.utilities[id]);
      };
      if (does(site.state) !== does(p.state)) wrong(t.other, `${id} is ${does(site.state)}, shown ${does(p.state)}`);
    }
  };

  /** one tick on site, and what the page hears of it */
  const tick = (quiet = false) => {
    ms += 100;
    site.step();
    for (const [id, x] of last) if (!x.moved && (gone.has(id) || !line) && differs(x.x, now(id))) x.moved = true;
    const fires = site.state.t * 10 - pumped >= ticksEach - 1e-6;
    if (fires) {
      pumped = site.state.t * 10;
      timer();
    }
    const beatBefore = beat;
    const was = g().tick;
    send();
    for (const o of olds.splice(0)) {
      if (o.due > ms) olds.push(o);
      else if (on && line) hand(o.x, mode);
    }
    if (fires && page && ms - aged >= 1000) {
      aged = ms;
      pump();
    }
    if (!quiet && (fires || beat !== beatBefore || g().tick !== was) && (g().tick !== was || Math.round(site.state.t * 10) % 50 === 0) && session.getState().paced) {
      // the clock of the page is behind between two of its timers
      if (fires || beat === ms || g().tick !== was) if (Math.abs(clockLag()) < 0.05) check();
    }
  };
  const lag = { at: 0 };
  const clockLag = () => site.state.t - g().plant.state.t - lag.at;
  const tune = () => (lag.at = site.state.t - g().plant.state.t);

  // ---------------------------------------------------------------- what happens
  let commands = 0;
  const saved: { n: number; state: PlantState }[] = [{ n: 0, state: g().plant.snapshot() }];
  let split = false;
  const both = (c: Command) => {
    if (behind()) return;
    if (!g().apply(c).ok) return;
    commands++;
    tell(JSON.stringify(c));
    const r = site.apply(c);
    if (!r.ok && !/already/i.test(r.reason ?? '')) wrong(t.other, `${JSON.stringify(c)} taken, refused on site: ${r.reason}`);
  };
  const onSite = () => {
    const id = pick(roll, every);
    if (type(id) === 'utility') {
      const to = !site.state.utilities[id];
      if (last.get(id)?.moved && !gone.has(id)) return;
      site.apply({ cmd: 'utility.set', id, on: to });
      tell(`SITE ${id} ${to ? 'on' : 'off'}, ${gone.get(id) ?? 'told'}`);
    } else if (followed.has(id)) {
      const at = site.state.switches[id];
      const c: Command =
        at === 'tripped'
          ? { cmd: 'switch.reset', id }
          : roll() < 0.1
            ? { cmd: 'switch.trip', id }
            : { cmd: 'switch.set', id, to: pick(roll, ['open', 'closed', 'closed'] as const) };
      if (site.apply(c).ok) tell(`SITE ${JSON.stringify(c)}, ${gone.get(id) ?? 'told'}`);
    }
  };
  const byUser = () => {
    const id = pick(roll, ids);
    const k = type(id);
    if (switches.includes(id)) both({ cmd: 'switch.set', id, to: pick(roll, ['open', 'closed', 'closed'] as const) });
    else if (k === 'utility' && !told.has(id)) both({ cmd: 'utility.set', id, on: !site.state.utilities[id] });
    else if (k === 'generator') both({ cmd: pick(roll, ['gen.start', 'gen.stop', 'gen.auto', 'gen.auto'] as const), id });
    else if (k === 'ats')
      both(
        roll() < 0.6 ? { cmd: 'ats.mode', id, to: pick(roll, ['auto', 'auto', 'manual'] as const) } : { cmd: 'ats.transfer', id, to: pick(roll, ['normal', 'emergency'] as const) },
      );
    else if (k === 'sts') both({ cmd: 'sts.transfer', id, to: pick(roll, ['s1', 's2'] as const) });
    else if (k === 'ups') both({ cmd: 'ups.set', id, to: pick(roll, ['inverter', 'inverter', 'bypass', 'off'] as const) });
    else if (k === 'load') both({ cmd: 'load.set', id, kw: Math.round(roll() * 150) });
  };
  /** Before the feed: what the feed will tell differs, and what it will not tell is the same in both. */
  const past = () => {
    for (let n = 1 + Math.floor(roll() * 6); n > 0; n--) {
      const id = pick(roll, ids);
      const k = type(id);
      const alike: Command | null =
        k === 'ups'
          ? { cmd: 'ups.set', id, to: pick(roll, ['inverter', 'inverter', 'bypass'] as const) }
          : k === 'load'
            ? { cmd: 'load.set', id, kw: Math.round(roll() * 150) }
            : k === 'ats'
              ? { cmd: 'ats.mode', id, to: pick(roll, ['auto', 'auto', 'manual'] as const) }
              : k === 'utility' && !told.has(id)
                ? { cmd: 'utility.set', id, on: !site.state.utilities[id] }
                : null;
      if (alike) {
        const [a, b] = [g().apply(alike), site.apply(alike)];
        if (a.ok !== b.ok) split = true;
        if (a.ok) commands++;
      } else onSite();
      // the user of the model tries something with what the feed will tell later
      if (roll() < 0.3) {
        const y = pick(roll, every);
        if (
          (type(y) === 'utility' || followed.has(y)) &&
          g().apply(
            type(y) === 'utility' ? { cmd: 'utility.set', id: y, on: !g().plant.state.utilities[y] } : { cmd: 'switch.set', id: y, to: pick(roll, ['open', 'closed'] as const) },
          ).ok
        )
          commands++;
      }
      const span = pick(roll, [3, 20, 80, 300, 900]);
      site.step(span / 10);
      g().advance(span / 10);
      ms += span * 100;
    }
  };
  const begin = () => {
    // breakers that no feed tells are taken as the model has them: not so where a hand on site stopped a tie scheme half way
    for (const a of doc.automation ?? []) {
      const all = [...a.mains, a.tie];
      if (
        all.some((id) => followed.has(id)) &&
        site.state.mtm[a.id]!.phase === 'normal' &&
        all.some((id) => !followed.has(id) && site.state.switches[id] !== (id === a.tie ? 'open' : 'closed'))
      )
        blind = true;
    }
    timer();
    on = true;
    line = true;
    gone.clear();
    last.clear();
    readings.clear();
    olds.length = 0;
    tell('the feed begins');
    send(true);
    tune();
    check();
  };
  const sleep = () => {
    const s = pick(roll, [15, 60, 130, 400]);
    tell(`the page sleeps for ${s} s`);
    for (let k = 0; k < s * 10; k++) {
      site.step();
      for (const [id, x] of last) {
        if (differs(x.x, now(id))) x.moved = true;
      }
      if (roll() < 0.002) onSite();
    }
    ms += s * 1000;
    if (s > 121) for (const x of last.values()) x.slept = true;
    if (roll() < 0.5) timer();
    else send();
    pumped = site.state.t * 10;
    if (s > 121) {
      timer();
      tune();
    }
  };
  const act = () => {
    const x = roll();
    if (x < 0.25) return onSite();
    if (x < 0.42) {
      const p = pick(roll, [0.05, 0.3, 1]);
      for (const id of every) if (roll() < p) gone.set(id, way.silent || !page ? pick(roll, ['out', 'null', 'unknown'] as const) : pick(roll, ['null', 'unknown'] as const));
      return tell(`not told: ${[...gone.keys()].join()}`);
    }
    if (x < 0.55) {
      const p = pick(roll, [0.2, 1]);
      for (const id of [...gone.keys()]) if (roll() < p) gone.delete(id);
      return tell(`told again, but not ${[...gone.keys()].join() || 'nothing'}`);
    }
    if (x < 0.62 && way.silent && page) {
      line = !line;
      return tell(`line ${line ? 'back' : 'silent'}`);
    }
    if (x < 0.66 && way.late) {
      ticksEach = pick(roll, [1, 1, 5, 10, 600]);
      return tell(`a timer each ${ticksEach / 10} s`);
    }
    if (x < 0.68 && way.late) return sleep();
    if (x < 0.72 && way.again) {
      if (roll() < 0.5) {
        if (behind()) return;
        on = false;
        g().feed({}, false, ms);
        tell('the feed ends');
        for (let n = Math.floor(roll() * 4); n >= 0; n--) {
          onSite();
          const s = pick(roll, [2, 10, 40, 200]);
          site.step(s);
          ms += s * 1000;
          g().advance(s);
        }
        timer();
        pumped = site.state.t * 10;
        return begin();
      }
      const old = pick(roll, saved);
      if (old.n !== commands) return;
      timer();
      tell(`back to ${old.state.t} s`);
      if (commands === 0 && roll() < 0.5) g().reset();
      else g().restore(structuredClone(old.state));
      tune();
      return;
    }
    if (x < 0.75) saved.push({ n: commands, state: g().plant.snapshot() });
    if (line) byUser();
  };

  try {
    if (way.past) {
      past();
      if (split) return;
    }
    begin();
    for (let left = minutes * 600; left > 0 && !blind; ) {
      act();
      send();
      const span = Math.min(left, pick(roll, [1, 3, 10, 30, 100, 300, 700]));
      left -= span;
      for (let k = 0; k < span && !blind; k++) tick();
    }
    // everything is told again, and nobody touches anything
    gone.clear();
    line = true;
    ticksEach = 1;
    for (const id of ids)
      if (site.state.utilities[id] === false) {
        if (told.has(id)) site.apply({ cmd: 'utility.set', id, on: true });
        else both({ cmd: 'utility.set', id, on: true });
      }
    tell('all told, nothing moves');
    send();
    t.hours += site.state.t / 3600;
    if (blind) {
      t.blind++;
      return;
    }
    const grey = () => Object.values(g().solution.nodes).some((n) => Object.values(n.terminals).some((e) => e.unknown));
    let end = 0;
    for (let k = 1; k <= 4000; k++) {
      tick(k % 10 !== 0);
      if (grey()) end = k / 10;
    }
    if (end < 400) t.settled.push(end);
    else {
      const d = g().plant.state.doubt;
      const why = !d
        ? 'no doubt'
        : d.shaken.length
          ? 'shaken'
          : Object.entries(d)
              .filter(([k, v]) => k !== 'fuel' && k !== 'charge' && Object.keys(v as object).length)
              .map(([k]) => k)
              .join('+') || 'charge';
      t.left[why] = (t.left[why] ?? 0) + 1;
      trace?.(JSON.stringify(d));
    }
  } catch (e) {
    throw new Error(`${name}/${seed}: ${(e as Error).stack}`);
  } finally {
    stop();
    performance.now = real.now;
    Date.now = real.date;
    globalThis.setInterval = real.set;
    globalThis.clearInterval = real.clear;
  }
}
