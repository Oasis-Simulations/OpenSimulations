/** What the plant still waits for after a feed began or a reading was missing, for how long at most, and what no time ends. */
import { behindText, stuckText } from '@openline3d/core';
import type { SessionState } from '@openline3d/session';
import { tagOf } from '../plant/words';

/** Rounded up to a time that a person would say. `Plant.waits` gives the delay for each device. */
const spoken = (seconds: number) => Math.max(10, Math.ceil(seconds / 10) * 10);

const listed = (tags: string[]) => (tags.length > 3 ? `${tags.slice(0, 2).join(', ')} and ${tags.length - 2} more` : tags.join(', ').replace(/, ([^,]*)$/, ' and $1'));

/** The sentences for it, or nothing when there is nothing to wait for. */
export function waitText(s: Pick<SessionState, 'plant' | 'model' | 'views'>): string[] | null {
  const w = s.plant.waits();
  if (!w) return null;
  const tags = (ids: readonly string[]) => listed(ids.map((id) => tagOf(s.model, id)));
  const missing = w.stuck.some((x) => x.why === 'reading');
  const out: string[] = [];
  if (w.seconds !== null) {
    out.push('What the devices did before the feed began, or while a reading was missing, is not known.');
    const n = Object.values(s.views).filter((v) => v.tone === 'unknown').length;
    const open = new Set(w.open);
    const stay = Object.values(s.views).filter((v) => v.tone === 'unknown' && open.has(v.id)).length;
    const wait = `${spoken(w.seconds)} seconds at most, ${missing ? 'counted from when no reading is missing any more' : 'when the readings stay the same'}`;
    if (!n) out.push(`They have settled in ${wait}.`);
    else if (!stay || missing) out.push(`${n} ${n === 1 ? 'item shows' : 'items show'} as unknown until they have settled: ${wait}.`);
    else if (stay < n)
      out.push(
        `${n} items show as unknown. ${n - stay} of them ${n - stay === 1 ? 'is' : 'are'} known again in ${wait}. No time is promised for the other ${stay === 1 ? 'one' : stay}.`,
      );
    else
      out.push(
        `${n} ${n === 1 ? 'item shows' : 'items show'} as unknown, and no time is promised for ${n === 1 ? 'it' : 'them'}. ${tags(w.settling)} ${w.settling.length === 1 ? 'has' : 'have'} settled in ${wait}.`,
      );
  }
  for (const { why, ids } of w.stuck) out.push(stuckText(why, tags(ids), ids.length === 1));
  if (w.behind.length) out.push(behindText(tags(w.behind), w.behind.length === 1));
  if (w.unrated.length) out.push(`The one-line gives no power for a load behind ${tags(w.unrated)}, so nobody knows how long the charge or the fuel lasts.`);
  // a battery that the one-line does not describe has its own sentence above, and no time makes it certainly empty
  else if (w.seconds === null && !w.stuck.some((x) => x.why === 'guess') && Object.values(s.plant.state.doubt!.charge).some(([a, b]) => b - a > 0.01))
    out.push('Nobody knows how full the batteries are, so no time left is shown until they must be full or empty.');
  return out.length ? out : null;
}
