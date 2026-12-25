/** Where a procedure starts. Most are written for the plant as it is drawn, and somebody may have opened a breaker a minute ago. */
import { type Model, type PlantState, type Procedure } from '@openline3d/core';
import { createSession, expectation, type SessionState } from '@openline3d/session';
import { GEN_WORDS, POSITION_WORDS, tagOf, UPS_WORDS } from '../plant/words';
import { expectsOf, kindOf } from './check';

const drawn = new WeakMap<Model, SessionState>();
function normal(model: Model): SessionState {
  let s = drawn.get(model);
  if (!s) drawn.set(model, (s = createSession(model.doc).getState()));
  return s;
}
const asDrawn = (model: Model): PlantState => normal(model).plant.state;

const small = (text: string) => text[0]!.toLowerCase() + text.slice(1);

/**
 * What is not as drawn now, in words, or nothing. A device whose position comes from a feed is left
 * out: nothing on this page can put it back.
 */
export function strays({ model, plant, views }: Pick<SessionState, 'model' | 'plant' | 'views'>): string[] {
  const was = asDrawn(model);
  const now = plant.state;
  const out: string[] = [];
  const differ = <T>(a: Record<string, T>, b: Record<string, T>, key: (x: T) => unknown, say: (x: T) => string) => {
    for (const [id, x] of Object.entries(a)) if (views[id]?.operate !== 'feed' && b[id] !== undefined && key(x) !== key(b[id])) out.push(`${tagOf(model, id)} is ${say(x)}`);
  };
  differ(
    now.utilities,
    was.utilities,
    (x) => x,
    (x) => (x ? 'on' : 'off'),
  );
  differ(
    now.switches,
    was.switches,
    (x) => x,
    (x) => small(POSITION_WORDS[x]),
  );
  differ(
    now.ats,
    was.ats,
    (x) => x.position,
    (x) => ({ normal: 'on the normal source', emergency: 'on the emergency source', neutral: 'between its sources' })[x.position],
  );
  differ(
    now.ats,
    was.ats,
    (x) => x.mode,
    (x) => (x.mode === 'manual' ? 'in manual' : 'in automatic'),
  );
  differ(
    now.sts,
    was.sts,
    (x) => x,
    (x) => (x === 's1' ? 'on source 1' : 'on source 2'),
  );
  differ(
    now.ups,
    was.ups,
    (x) => x.mode,
    (x) => (x.mode === 'off' ? 'switched off' : small(UPS_WORDS[x.mode])),
  );
  differ(
    now.generators,
    was.generators,
    (x) => x.state,
    (x) => `not standing by (${small(GEN_WORDS[x.state])})`,
  );
  return out;
}

/**
 * What would bring the plant to where a step expects it. A step before this one that asks for an
 * operation and is not so now comes first (`step`, its index). The plant as drawn helps only before any
 * operation of the procedure, and only when something was switched since and the plant as drawn has what is missing here.
 */
export function wayOn(s: Pick<SessionState, 'model' | 'plant' | 'views' | 'solution'>, p: Procedure, index: number): { step: number } | 'normal' | null {
  const work = p.steps.slice(0, index).flatMap((x, i) => (kindOf(x) === 'do' && expectsOf(x).length ? [i] : []));
  const step = work.find((i) => expectation(s, p.steps[i]!) !== 'met');
  if (step !== undefined) return { step };
  if (work.length || !strays(s).length) return null;
  const was = normal(s.model);
  const critical = (x: Pick<SessionState, 'solution'>) => x.solution.findings.some((f) => f.severity === 'critical');
  const here = p.steps[index]!;
  // nothing on this page puts back a device that a feed moves
  const fed = expectsOf(here).some((x) => s.views[x.id]?.operate === 'feed');
  const helps = critical(s) ? !critical(was) : expectation(s, here) !== 'met' && expectation(was, here) === 'met' && !fed;
  return helps ? 'normal' : null;
}
