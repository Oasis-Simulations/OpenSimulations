import type { SessionState } from '@openline3d/session';
import { shortTag, sideOf, stateHead, type Shown } from './head';
import { figure, Hmi, thyristors, UI } from './hmi';

export interface StsReading {
  tag: string;
  active: 's1' | 's2' | null;
  /** `from`: tag of the supply, or null when the document connects nothing here */
  sources: readonly [Source, Source];
  load: boolean;
  /** null when nobody can tell the load */
  kw: number | null;
  amps: number | null;
  pct: number | null;
}
interface Source {
  from: string | null;
  live: boolean;
  /** null when the document gives no voltage */
  v: number | null;
}
/** The source that carries the load through its switch, 0 or 1. */
export const through = (r: StsReading): 0 | 1 | null => {
  const i = r.active === 's2' ? 1 : 0;
  return r.active && r.load && r.sources[i].live ? i : null;
};

/** Header of the display. A source that the document does not have cannot be lost. */
export function stsState(r: StsReading): { state: string; note: string | null; normal: boolean } {
  const on = through(r);
  const lost = [0, 1].filter((i) => r.sources[i]!.from !== null && !r.sources[i]!.live);
  const notes = lost.map((i) => `Source ${i + 1} lost`);
  if (r.load && on === null) notes.unshift('Output live from the load side');
  if (r.pct !== null && r.pct > 100) notes.unshift(`Overload, ${figure(r.pct)} %`);
  return {
    state: on === null ? (r.load ? 'Switch off' : 'Output off') : `Load on source ${on + 1}`,
    note: notes.slice(0, 2).join(', ') || null,
    normal: on !== null && !notes.length,
  };
}

/** Both sources at the left, a thyristor switch for each, the load at the right. */
export function drawSts(g: CanvasRenderingContext2D, W: number, H: number, r: StsReading) {
  const s = new Hmi(g, W, H);
  const head = stsState(r);
  stateHead(s, r.tag, head.state, head.note, head.normal);
  r.sources.forEach(({ from, live, v }, i) => {
    const y = i ? 37.5 : 19.5;
    const on = through(r) === i;
    s.wire(
      [
        [31, y],
        [48, y],
      ],
      live,
    );
    s.wire(
      [
        [48, y],
        [68, y],
        [68, 28.5],
      ],
      on,
    );
    s.block(48, y, 13, 9, on, thyristors);
    s.text(`Source ${i + 1}`, 4, y - 5.2, 3.3, { c: UI.dim });
    if (from) s.text(shortTag(from), 4, y - 1.2, 4, { c: live ? UI.ink : UI.dim, max: 26 });
    s.text(live ? `${v === null ? '--' : figure(v)} V` : from ? 'No voltage' : 'Not connected', 4, y + 3.6, live ? 5 : 4, { bold: 700, c: live ? UI.ink : UI.dim, max: 26 });
    if (from) s.text(on ? 'On load' : live ? 'Ready' : 'Lost', 48, y + 6.9, 2.9, { align: 'center', c: on ? UI.live : live ? UI.dim : UI.warn });
  });
  s.wire(
    [
      [68, 28.5],
      [84, 28.5],
    ],
    r.load,
  );
  s.text('Load', 97, 28.5, 4.2, { align: 'right', c: r.load ? UI.ink : UI.dim });
  s.rule(47.5);
  s.cell('Load', r.kw === null ? null : `${figure(r.kw)} kW`, 4, 51.5, 32, 6.2);
  s.cell('Current', r.amps === null ? null : `${figure(r.amps)} A`, 40, 51.5, 28, 6.2);
  s.cell('Of rating', r.pct === null ? null : `${figure(r.pct)} %`, 72, 51.5, 25, 6.2);
}

/** What the display of a static switch shows. Its logic has a supply from each source. */
export function readSts(s: SessionState, id: string, p: { tag: string; s1: string | null; s2: string | null }): Shown<StsReading> {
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
    tag: p.tag,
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
