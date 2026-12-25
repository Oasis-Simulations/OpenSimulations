import type { SessionState } from '@openline3d/session';
import { sideOf, type Shown } from '../ups/head';
import type { StsReading } from './screen';
import type { StsProps } from './spec';

/** What the display of a static switch shows. Its logic has a supply from each source. */
export function readSts(s: SessionState, id: string, p: Pick<StsProps, 'facts' | 's1' | 's2'>): Shown<StsReading> {
  const view = s.views[id];
  // a source that the one-line does not have is no doubt about the others: the display says "Not connected" there
  const here = (t: 's1' | 's2') => {
    const side = sideOf(s, id, t);
    return side === 'unknown' && p[t] === null ? 'dead' : side;
  };
  const sides = [here('s1'), here('s2'), sideOf(s, id, 'load')];
  if (!view || sides.includes('unknown') || view.tone === 'unknown' || !view.positionKnown) return 'unknown';
  if (!sides.includes('live')) return null;
  const t = s.solution.nodes[id]!.terminals;
  const v = (k: string) => Math.round(t[k]?.v ?? 0) || null;
  // a load without amperes: no voltage in the document to work them out with, and then no share of the rating either
  const amps = !view.loadKnown ? null : Math.round(view.amps);
  return {
    tag: p.facts.tag,
    active: s.plant.state.sts[id] ?? 's1',
    sources: [
      { from: p.s1, live: sides[0] === 'live', v: v('s1') },
      { from: p.s2, live: sides[1] === 'live', v: v('s2') },
    ],
    load: sides[2] === 'live',
    kw: view.kwKnown ? Math.round(view.kw) : null,
    amps,
    pct: view.pct === null || amps === null ? null : Math.round(view.pct),
  };
}
