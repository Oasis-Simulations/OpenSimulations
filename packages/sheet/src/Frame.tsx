/** The paper of the live sheet: border with zones, legend, notes and title block. */
import { memo, useMemo } from 'react';
import type { Model, SheetLayout } from '@openline3d/core';
import { HALF, paperOf, type Ink, type Paper } from '@openline3d/layout';
import { chevrons, Doubt, OffNormal } from './marks';
import { pathOf } from './parts';
import { SymbolArt, type Tap } from './symbols';
import type { Rect } from './viewport';

const BAND = 14;

export interface Page {
  /** the paper with its zone band */
  page: Rect;
  /** the same for a small pane: a sheet of its own around the drawing, without legend and title block */
  small: Rect;
  paper: Paper;
}
/** from the border to the edge of the paper */
const EDGE = BAND + 10;
/** from the drawing to the border of the small sheet */
const ROOM = 12;
const grown = ([x, y, w, h]: Rect, by: number): Rect => [x - by, y - by, w + 2 * by, h + 2 * by];

export function pageOf(model: Model, layout: SheetLayout): Page {
  const paper = paperOf(model, layout, { live: true });
  return { paper, page: grown(paper.inner, EDGE), small: grown(paper.area, ROOM + EDGE) };
}

/** Both sheets, of which the view shows one (`data-alone`). */
export const Frame = memo(function Frame({ page: p }: { page: Page }) {
  const [sx, sy, sw, sh] = p.paper.strip;
  return (
    <g className="ols-frame" aria-hidden="true">
      <g className="ols-small">
        <Sheet paper={p.small} />
      </g>
      <g className="ols-whole">
        <Sheet paper={p.page} />
        <path className="ols-border" d={p.paper.place === 'side' ? `M${sx} ${sy}v${sh}` : `M${sx} ${sy}h${sw}`} />
        <Inked ink={p.paper.ink} />
      </g>
    </g>
  );
});

/** Paper, border and zones. */
function Sheet({ paper }: { paper: Rect }) {
  const [px, py, pw, ph] = paper;
  const [ix, iy, iw, ih] = grown(paper, -EDGE);
  const b = grown(paper, BAND - EDGE);
  const cols = Math.max(2, Math.round(b[2] / 260));
  const rows = Math.max(2, Math.round(b[3] / 260));
  const zone = (n: number, len: number) => Array.from({ length: n }, (_, i) => ({ i, a: (len * i) / n, mid: (len * (i + 0.5)) / n }));
  return (
    <>
      <rect className="ols-paper" x={px} y={py} width={pw} height={ph} />
      <rect className="ols-rule" x={b[0]} y={b[1]} width={b[2]} height={b[3]} />
      <rect className="ols-border" x={ix} y={iy} width={iw} height={ih} />
      {/* columns count from the right, as on a printed sheet */}
      {zone(cols, b[2]).map((z) => (
        <g key={`c${z.i}`}>
          {z.i > 0 && <path className="ols-rule" d={`M${b[0] + z.a} ${b[1]}v${BAND}M${b[0] + z.a} ${b[1] + b[3]}v${-BAND}`} />}
          <text className="ols-zone" x={b[0] + z.mid} y={b[1] + 10}>
            {cols - z.i}
          </text>
          <text className="ols-zone" x={b[0] + z.mid} y={b[1] + b[3] - 4}>
            {cols - z.i}
          </text>
        </g>
      ))}
      {zone(rows, b[3]).map((z) => (
        <g key={`r${z.i}`}>
          {z.i > 0 && <path className="ols-rule" d={`M${b[0]} ${b[1] + z.a}h${BAND}M${b[0] + b[2]} ${b[1] + z.a}h${-BAND}`} />}
          <text className="ols-zone" x={b[0] + 7} y={b[1] + z.mid + 3}>
            {String.fromCharCode(64 + rows - z.i)}
          </text>
          <text className="ols-zone" x={b[0] + b[2] - 7} y={b[1] + z.mid + 3}>
            {String.fromCharCode(64 + rows - z.i)}
          </text>
        </g>
      ))}
    </>
  );
}

function Inked({ ink }: { ink: readonly Ink[] }) {
  return useMemo(() => ink.map((i, n) => <Item key={n} i={i} />), [ink]);
}
const TWO: Tap[] = [
  { port: 'feedA', at: -10, tone: 'ols-e-live' },
  { port: 'feedB', at: 10, tone: 'ols-e-live' },
];
const POLES: Tap[] = [
  { port: '', at: -20, tone: 'ols-e-live' },
  { port: '', at: 20, tone: 'ols-e-dead' },
];
const ports = (a: string, b: string): Tap[] => POLES.map((t, i) => ({ ...t, port: i ? b : a }));
const TAPS: Partial<Record<string, Tap[]>> = {
  'dual-load': TWO,
  ats: ports('normal', 'emergency'),
  sts: ports('s1', 's2'),
  ups: [
    { port: 'input', at: -30, tone: 'ols-e-live' },
    { port: 'bypass', at: 30, tone: 'ols-e-live' },
  ],
};

function Item({ i }: { i: Ink }) {
  switch (i.t) {
    case 'text':
      return (
        <text className="ols-word" x={i.x} y={i.y} fontSize={i.size} data-bold={i.bold || undefined} data-soft={i.soft || undefined}>
          {i.s}
        </text>
      );
    case 'rule':
      return <path className={i.heavy ? 'ols-border' : 'ols-rule'} d={pathOf(i.pts)} />;
    case 'mark':
      return i.doubt ? (
        <Doubt x={i.x} y={i.y} />
      ) : (
        <g transform={`translate(${i.x} ${i.y})`}>
          <OffNormal />
        </g>
      );
    case 'tone':
      return (
        <g transform={`translate(${i.x} ${i.y})`}>
          <path className={`ols-wire ols-t-${i.tone}`} d="M0 0H40" />
          {i.tone === 'backfeed' && <path className="ols-chevrons ols-t-backfeed" d={ARROWS} />}
        </g>
      );
    case 'glyph': {
      const [hw, hh] = HALF[i.glyph];
      return (
        <g className={`ols-key ols-line-live ols-load-${i.open ? 'dead' : 'live'}`} transform={`translate(${i.x} ${i.y}) scale(${i.k})`}>
          <SymbolArt
            symbol={i.glyph}
            dir="down"
            hw={hw}
            hh={hh}
            position={i.open ? 'open' : 'closed'}
            ins={TAPS[i.glyph]}
            source={i.glyph === 'sts' ? 's1' : 'normal'}
            upsMode="inverter"
          />
        </g>
      );
    }
  }
}
const ARROWS = chevrons(
  [
    [40, 0],
    [0, 0],
  ],
  13,
  7,
);
