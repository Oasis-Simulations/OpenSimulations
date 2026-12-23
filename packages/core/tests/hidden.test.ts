import { describe, expect, it } from 'vitest';
import { GEN_RUNNING, Plant, SWITCHING, type Command, type Model } from '../src/index';
import { built, pick } from './built';
import { dice } from './dice';
import { model, sample, SAMPLES } from './helpers';
import { breathe } from '../../../tools/testing/pace';

/**
 * Two plants of one drawing. The site runs by itself. The screen hears of it only what a bad feed says:
 * readings that are missing, too old or unknown, while devices move and supplies go on site. Whatever
 * the feed left out, the screen may never show dead what is live on site, nor live what is dead there,
 * and a battery on site may never hold less or more than the screen takes for possible.
 */
interface Tally {
  wrong: string[];
  checks: number;
  unknown: number;
  terminals: number;
}

function watch(m: Model, seed: number, minutes: number, tally: Tally): void {
  const roll = dice(seed);
  const site = new Plant(m);
  const screen = new Plant(m);
  const ids = [...m.nodes.keys()];
  const type = (id: string) => m.nodes.get(id)!.node.type;
  const switches = ids.filter((id) => SWITCHING.has(type(id)));
  const share = pick(roll, [0, 0.3, 0.7, 1, 1]);
  /** devices with a position in the feed, and items of which it says whether they are live */
  const followed = switches.filter(() => roll() < share);
  const told = ids.filter((id) => !followed.includes(id) && (type(id) === 'utility' ? roll() < 0.6 : roll() < 0.1));
  const gone = new Map<string, 'stale' | 'unknown'>();
  const last: Record<string, 'open' | 'closed' | 'tripped' | 'racked-out'> = {};
  const story: string[] = [];

  /** What a relay on site would say of an item, or null where one voltage does not answer it. */
  const says = (id: string): 'energized' | 'dead' | null => {
    if (type(id) === 'utility') return site.state.utilities[id] ? 'energized' : 'dead';
    const ends = site.solution.nodes[id]!.terminals;
    if (Object.values(ends).every((t) => !t.live)) return 'dead';
    const at = ends.load ?? ends.bus ?? ends.line ?? Object.values(ends)[0]!;
    return at.live && !at.sources.some((x) => site.electrical().weak!.includes(x)) ? 'energized' : null;
  };
  let sent = '';
  const feed = () => {
    if (!followed.length && !told.length) return;
    const unknown = [...gone].filter(([, how]) => how === 'unknown').map(([id]) => id);
    const stale = [...gone].filter(([id, how]) => how === 'stale' && followed.includes(id)).map(([id]) => id);
    for (const id of followed) if (!gone.has(id)) last[id] = site.state.switches[id]!;
    const positions = Object.fromEntries(followed.flatMap((id) => (last[id] && !unknown.includes(id) ? [[id, last[id]]] : [])));
    const reported: Record<string, 'energized' | 'dead'> = {};
    for (const id of told) {
      const word = gone.has(id) ? null : says(id);
      if (word) reported[id] = word;
      else if (!unknown.includes(id)) unknown.push(id);
    }
    const all = JSON.stringify([positions, stale, unknown, reported]);
    if (all === sent) return;
    sent = all;
    screen.follow(positions, { stale, unknown, reported });
  };

  const check = () => {
    tally.checks++;
    const disputed = new Set(screen.state.doubt?.disputed ?? []);
    for (const id of ids) {
      const wrong = (what: string) => tally.wrong.push(`${m.doc.name} seed ${seed} at ${site.state.t} s: ${id} ${what}. ${story.slice(-3).join('; ')}`);
      for (const [end, shown] of Object.entries(screen.solution.nodes[id]!.terminals)) {
        const live = site.solution.nodes[id]!.terminals[end]!.live;
        tally.terminals++;
        if (shown.unknown) tally.unknown++;
        if (!shown.live && live) wrong(`#${end} is shown dead and is live`);
        // the feed says dead and the model says live: that is shown live on purpose, with a warning
        if (shown.live && !shown.unknown && !live && !disputed.has(id)) wrong(`#${end} is shown live and is dead`);
      }
      const charge = (p: Plant) => p.state.ups[id]?.soc ?? p.state.soc[id];
      const [least, most] = screen.state.doubt?.charge[id] ?? [charge(screen), charge(screen)];
      const real = charge(site);
      if (real !== undefined && (real < least! - 0.01 || real > most! + 0.01)) wrong(`holds ${real} and is said to hold ${least} to ${most}`);
      if (!screen.positionKnown(id)) continue;
      const doing = (p: Plant) => {
        const g = p.state.generators[id];
        return g ? GEN_RUNNING.includes(g.state) : (p.state.switches[id] ?? p.state.sts[id] ?? p.state.ats[id]?.position ?? p.state.ups[id]?.mode);
      };
      if (doing(site) !== doing(screen)) wrong(`is ${doing(site)} and is shown as ${doing(screen)}`);
    }
  };

  const onBoth = (c: Command) => {
    if (!screen.apply(c).ok) return;
    const r = site.apply(c);
    story.push(JSON.stringify(c));
    if (!r.ok && !/already/.test(r.reason ?? '')) tally.wrong.push(`${m.doc.name} seed ${seed}: ${JSON.stringify(c)} is taken on the screen and refused on site: ${r.reason}`);
  };
  const act = () => {
    const what = roll();
    if (what < 0.25 && followed.length) {
      // somebody on site moves a device, and the feed may or may not tell
      const id = pick(roll, followed);
      const to = pick(roll, ['open', 'closed', 'closed'] as const);
      if (site.state.switches[id] === 'tripped') site.apply({ cmd: 'switch.reset', id });
      if (site.apply({ cmd: 'switch.set', id, to }).ok) story.push(`${id} ${to} on site, ${gone.get(id) ?? 'told'}`);
    } else if (what < 0.55 && followed.length + told.length) {
      const all = [...followed, ...told];
      if (roll() < 0.55) for (const id of all) if (roll() < pick(roll, [0.05, 0.2, 1])) gone.set(id, pick(roll, ['stale', 'unknown'] as const));
      if (roll() < 0.45) gone.clear();
      story.push(`not told: ${[...gone.keys()].join()}`);
    } else if (what < 0.7) {
      const id = pick(
        roll,
        ids.filter((x) => type(x) === 'utility'),
      );
      const on = !site.state.utilities[id];
      if (!told.includes(id)) return onBoth({ cmd: 'utility.set', id, on });
      site.apply({ cmd: 'utility.set', id, on });
      story.push(`${id} ${on ? 'on' : 'off'} on site, ${gone.get(id) ?? 'told'}`);
    } else {
      const id = pick(roll, ids);
      if (switches.includes(id)) onBoth({ cmd: 'switch.set', id, to: pick(roll, ['open', 'closed', 'closed'] as const) });
      else if (type(id) === 'generator') onBoth({ cmd: pick(roll, ['gen.start', 'gen.stop', 'gen.auto', 'gen.auto'] as const), id });
      else if (type(id) === 'ats')
        onBoth(
          roll() < 0.6
            ? { cmd: 'ats.mode', id, to: pick(roll, ['auto', 'auto', 'manual'] as const) }
            : { cmd: 'ats.transfer', id, to: pick(roll, ['normal', 'emergency'] as const) },
        );
      else if (type(id) === 'sts') onBoth({ cmd: 'sts.transfer', id, to: pick(roll, ['s1', 's2'] as const) });
      else if (type(id) === 'ups') onBoth({ cmd: 'ups.set', id, to: pick(roll, ['inverter', 'inverter', 'bypass', 'off'] as const) });
      else if (type(id) === 'load') onBoth({ cmd: 'load.set', id, kw: Math.round(roll() * 150) });
    }
  };

  feed();
  check();
  for (let left = minutes * 600; left > 0; ) {
    act();
    feed();
    check();
    const span = Math.min(left, pick(roll, [1, 3, 10, 30, 100, 300, 900]));
    left -= span;
    for (let k = 0; k < span; k++) {
      const before = [site.solution, screen.solution];
      site.step();
      screen.step();
      if (site.solution !== before[0]) feed();
      if (site.solution !== before[0] || screen.solution !== before[1]) check();
    }
  }
}
const run = async (seeds: readonly number[], each: (seed: number, tally: Tally) => void): Promise<Tally> => {
  const tally: Tally = { wrong: [], checks: 0, unknown: 0, terminals: 0 };
  for (const seed of seeds) {
    each(seed, tally);
    await breathe();
  }
  return tally;
};

describe('a plant that a bad feed tells about', () => {
  it.each(SAMPLES)('never shows a part of %s dead that is live, or live that is dead', async (id) => {
    const seen = await run([1, 2, 3, 4], (seed, tally) => watch(sample(id), seed, 15, tally));
    expect(seen.wrong.slice(0, 5)).toEqual([]);
    expect(seen.checks).toBeGreaterThan(100);
    // it says something: a screen that is grey all over would pass the rest
    expect(seen.unknown / seen.terminals).toBeLessThan(0.6);
  });
  it('keeps to that in 40 plants of random size', async () => {
    const seeds = Array.from({ length: 40 }, (_, i) => 100 + i);
    const seen = await run(seeds, (seed, tally) => watch(model(built(dice(seed))), seed, 10, tally));
    expect(seen.wrong.slice(0, 5)).toEqual([]);
    expect(seen.unknown / seen.terminals).toBeLessThan(0.6);
  });
});
