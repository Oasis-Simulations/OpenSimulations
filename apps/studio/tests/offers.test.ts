/** No pane offers what the plant refuses. A button that only answers with a refusal looks broken, and hides what is possible. */
import { describe, expect, it } from 'vitest';
import { SWITCHING, type Model } from '@openline3d/core';
import { createSession, type Session } from '@openline3d/session';
import { commandOf, isHeld, nextOf } from '../../../packages/sheet/src/Operate';
import { SAMPLES, sampleById } from '../src/doc/samples';
import { operationOf } from '../src/inspector/commands';

/** The same numbers in every run. */
const dice = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};
const panel = (s: Session, id: string) => operationOf(s.getState().model, s.getState().plant, id)!;
const operated = (model: Model) => [...model.nodes.keys()].filter((id) => operationOf(model, createSession(model.doc).getState().plant, id));

describe('what the panel and the drawing offer', () => {
  it.each(SAMPLES.map((d) => [d.id, d] as const))('%s: works, in every state that a person and a feed can bring about', (_, d) => {
    const refused: string[] = [];
    const ids = operated(createSession(d).getState().model);
    let done = 0;
    for (let run = 0; run < 12; run++) {
      const next = dice(run + 1);
      const pick = <T>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)]!;
      const s = createSession(d);
      for (let i = 0; i < 60; i++) {
        const { model, views } = s.getState();
        const roll = next();
        if (run % 3 === 2 && roll < 0.15) {
          const id = pick(ids);
          const contacts = SWITCHING.has(model.nodes.get(id)!.node.type);
          s.getState().feed({ [id]: contacts ? { position: pick(['open', 'closed', null] as const) } : { state: pick(['unknown', 'energized', null] as const) } }, true);
        } else if (roll < 0.35) s.getState().advance(pick([0.5, 5, 40]));
        else {
          const id = pick(ids);
          const to = nextOf(views[id]);
          const { offers, now } = panel(s, id);
          const offer = roll < 0.55 && to ? { text: `${to}, on the drawing`, command: commandOf(id, to) } : pick(offers);
          if (!offer) continue;
          const r = s.getState().apply(offer.command);
          done++;
          if (!r.ok) refused.push(`${id}, ${now}: ${offer.text}: ${r.reason}`);
        }
      }
    }
    expect(done).toBeGreaterThan(200);
    expect([...new Set(refused)]).toEqual([]);
  });
  it('a racked-out breaker: only to rack it in, in both', () => {
    const s = createSession(sampleById('industrial-mv')!);
    s.getState().apply({ cmd: 'switch.set', id: 'LF11', to: 'open' });
    s.getState().apply({ cmd: 'switch.rack', id: 'LF11', to: 'out' });
    expect(panel(s, 'LF11').offers.map((o) => o.text)).toEqual(['Rack it in']);
    expect(nextOf(s.getState().views['LF11'])).toBe('rack-in');
  });
  it('a tie that an interlock keeps open: no close, the reason, and what frees it', () => {
    const s = createSession(sampleById('industrial-mv')!);
    expect(panel(s, 'LT').offers.map((o) => o.text)).not.toContain('Close the breaker');
    expect(panel(s, 'LT').hint).toMatch(/^It cannot be closed now\. Interlock: .* Open LM1 or LM2 first\.$/);
    expect(nextOf(s.getState().views['LT'])).toBeNull();
    expect(isHeld(s.getState().views['LT'])).toBe(true);
    expect(isHeld(s.getState().views['LM1'])).toBe(false);
    s.getState().apply({ cmd: 'switch.set', id: 'LM1', to: 'open' });
    expect(panel(s, 'LT').offers.map((o) => o.text)).toContain('Close the breaker');
    expect(nextOf(s.getState().views['LT'])).toBe('closed');
  });
});
