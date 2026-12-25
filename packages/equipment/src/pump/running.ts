import type { NodeView, Side } from '@openline3d/session';
import type { LoadFacts } from '../shared/facts';
import { powerText } from '../shared/screens';
import { shortTag } from '../ups/head';

/**
 * What a machine does, as far as the plant knows.
 * running: supplied and drawing power
 * no-load: supplied, and the plant says that it draws nothing
 * supplied: supplied, but nobody can say what it draws
 * unknown: nobody can say whether it has a supply
 * stopped: no supply
 */
export type Work = 'running' | 'no-load' | 'supplied' | 'unknown' | 'stopped';
type Seen = Pick<NodeView, 'tone' | 'kwKnown' | 'kw'>;

/** Supply of a load. It follows the tone that every pane shows, so the word of a live feed counts here too. */
export const supplyOfLoad = (view: Pick<NodeView, 'tone'> | undefined): Side => (!view || view.tone === 'dead' ? 'dead' : view.tone === 'unknown' ? 'unknown' : 'live');

export function workOf(view: Seen | undefined): Work {
  const supply = supplyOfLoad(view);
  if (!view || supply === 'dead') return 'stopped';
  if (supply === 'unknown') return 'unknown';
  // a power that is known without a voltage is still a power
  if (!view.kwKnown) return 'supplied';
  return view.kw > 0 ? 'running' : 'no-load';
}
/** A machine that may be running turns: standing still would look like a dead one. */
export const turns = (w: Work) => w !== 'stopped' && w !== 'no-load';

const WORDS: Readonly<Record<Work, string>> = { running: 'Running', 'no-load': 'No load', supplied: 'Supply on', unknown: 'Not known', stopped: 'Stopped' };
/** State word and rows of the panel display. */
export function workPanel(view: Seen | undefined, f: LoadFacts): { state: string; rows: [string, string][] } {
  const work = workOf(view);
  // the voltage is no power
  const rated = f.ratings.length > (f.v ? 1 : 0);
  const rows: [string, string][] = [['Power', work === 'supplied' ? (rated ? 'Not known' : 'Not in the document') : powerText(view?.kw ?? 0)]];
  if (f.v) rows.push(['Supply', `${Math.round(f.v)} V`]);
  if (f.fedFrom.length) rows.push(['Fed from', f.fedFrom.map((x) => shortTag(x.text, 28)).join(', ')]);
  return { state: WORDS[work], rows };
}
