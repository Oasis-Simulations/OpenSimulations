/** Symbols, wires and enclosures with their live state. Each one listens for itself. */
import { memo, useMemo, type CSSProperties } from 'react';
import { SWITCHING, type Model, type SheetGroup, type SheetLayout, type SheetNode } from '@openline3d/core';
import {
  CABLE,
  farBaseline,
  farBox,
  glyphOf,
  groupTitle,
  labelBox,
  OPEN_WORD,
  textWidth,
  titleSpot,
  windingsOf,
  type CableNote,
  type FarLabels,
  type FarTag,
} from '@openline3d/layout';
import { useEdge, useNode, useSession, type NodeView } from '@openline3d/session';
import { chevrons, Doubt, OffNormal, OFF_W } from './marks';
import { groupName, nodeName } from './names';
import { SymbolArt, type ArtProps } from './symbols';

/** What the symbol needs that never changes while the plant runs. */
export function staticArt(
  model: Model,
  n: SheetNode,
): Omit<ArtProps, 'position' | 'source' | 'upsMode' | 'ins' | 'outs'> & { ins: Omit<NonNullable<ArtProps['ins']>[number], 'tone'>[]; inEdges: string[]; outs: ArtProps['outs'] } {
  const info = model.nodes.get(n.id)!;
  const { node } = info;
  const glyph = glyphOf(model, n.id);
  const flat = n.dir === 'left' || n.dir === 'right';
  const [hw, hh] = flat ? [n.box[3] / 2, n.box[2] / 2] : [n.box[2] / 2, n.box[3] / 2];
  const s = n.dir === 'up' ? -1 : 1;
  const along = (e: string) => {
    const t = n.taps[e] ?? [n.x, n.y];
    return flat ? (t[1] - n.y) * (n.dir === 'left' ? 1 : -1) : (t[0] - n.x) * s;
  };
  const port = new Map(model.links.map((l) => [l.edge.id, l.b.slice(l.b.lastIndexOf('#') + 1)]));
  const inEdges = model.incoming.get(n.id)!.map((e) => e.id);
  return {
    symbol: glyph,
    dir: n.dir,
    hw,
    hh,
    windings: n.symbol === 'transformer' ? windingsOf(node.params) : undefined,
    rack: node.load === 'rack-row',
    inEdges,
    ins: inEdges.map((e) => ({ port: port.get(e) ?? '', at: along(e) })),
    outs: model.outgoing.get(n.id)!.map((e) => ({ port: 'out', at: along(e.id), tone: 'ols-l' })),
  };
}

const isBar = (n: SheetNode) => n.symbol === 'bus';

/** What one side of a device looks like. Whatever is not known for certain reads as unknown, never as de-energized. */
export const toneOf = (v: NodeView | undefined, end: 'line' | 'load'): string => {
  if (!v) return 'unknown';
  const side = end === 'line' ? v.lineState : v.loadState;
  if (side === 'unknown' || (side === 'dead' && v.tone === 'unknown' && v.positionKnown)) return 'unknown';
  if (side === 'dead') return 'dead';
  return v.tone === 'backfeed' || (v.reverse && v.tone === 'split') || (end === 'load' && v.loadBackfed) ? 'backfeed' : 'live';
};

/** Where the words of every item stand in one view of the sheet. For a bus, `tag` is the first line alone. */
export type Words = (n: SheetNode, tag: boolean) => readonly [number, number, number, number];
export const nearWords: Words = (n, tag) => labelBox(tag ? { ...n.label, lines: n.label.lines.slice(0, 1) } : n.label);
/**
 * The same for the sheet from far: the large tag, and the whole label where that is shown enlarged.
 * `marked` is the item whose marks need a place: it keeps its tag, and its ratings make room for them.
 */
export const farWords =
  (tags: ReadonlyMap<string, FarTag>, { scale, levels }: FarLabels, marked?: string): Words =>
  (n, tag) => {
    const [x, y, w, h] = farBox(tags.get(n.id)!);
    const g = scale.get(n.id);
    if (!g || n.id === marked || !levels.some((l) => l.ids.has(n.id))) return [x, y, w, h];
    const [a, b, c, d] = nearWords(n, tag);
    const [l, t] = [g.at[0] + (a - g.at[0]) * g.by, g.at[1] + (b - g.at[1]) * g.by];
    const [l0, t0] = [Math.min(x, l), Math.min(y, t)];
    return [l0, t0, Math.max(x + w, l + c * g.by) - l0, Math.max(y + h, t + d * g.by) - t0];
  };

export interface Labels {
  tags: ReadonlyMap<string, FarTag>;
  big: FarLabels;
  doubts: ReadonlyMap<string, readonly [number, number]>;
  cables: ReadonlyMap<string, CableNote>;
}

export const NodeItem = memo(function NodeItem({ n, model, layout, tab, labels }: { n: SheetNode; model: Model; layout: SheetLayout; tab: boolean; labels: Labels }) {
  const v = useNode(n.id);
  const selected = useSession((s) => s.selected === n.id);
  const hovered = useSession((s) => s.hovered === n.id);
  const art = useMemo(() => staticArt(model, n), [model, n]);
  const source = useSession((s) => (n.symbol === 'ats' ? s.plant.state.ats[n.id]?.position : n.symbol === 'sts' ? s.plant.state.sts[n.id] : undefined));
  const upsMode = useSession((s) => (n.symbol === 'ups' ? s.plant.state.ups[n.id]?.mode : undefined));
  const tones = useSession((s) => art.inEdges.map((e) => s.edges[e]?.tone ?? 'dead').join());
  const ins = useMemo(() => {
    const t = tones.split(',');
    return art.ins.map((x, i) => ({ ...x, tone: `ols-e-${t[i]}` }));
  }, [art, tones]);
  if (!v) return null;
  const line = toneOf(v, 'line');
  const load = toneOf(v, 'load');
  const { node } = model.nodes.get(n.id)!;
  // the drawing has the normal position; what stands otherwise now carries a mark
  const off =
    n.symbol === 'ats'
      ? source === 'emergency' && v.positionKnown
      : v.position !== null && v.positionKnown && SWITCHING.has(node.type) && (v.position === 'closed') !== ((node.normal ?? 'closed') === 'closed');
  const unsure = labels.doubts.get(n.id);
  const [x, y, w, h] = n.box;
  return (
    <g
      className={`ols-node ols-line-${line} ols-load-${load}`}
      data-id={n.id}
      data-hover={hovered || undefined}
      role="button"
      tabIndex={tab ? 0 : -1}
      aria-pressed={selected}
      aria-label={[nodeName(v, n.label.lines), node.normal === 'open' && 'normally open', off && 'not in its normal position', unsure && UNSURE].filter(Boolean).join(', ')}
    >
      {v.color && <rect className="ols-tint" x={x - 2} y={y - 2} width={w + 4} height={h + 4} style={{ fill: v.color, stroke: v.color }} />}
      <rect className="ols-halo" x={x - 5} y={y - 5} width={w + 10} height={h + 10} rx={2} />
      <g transform={`translate(${n.x} ${n.y})`} className={v.positionKnown ? undefined : 'ols-last'}>
        <SymbolArt {...art} ins={ins} position={v.position} source={(v.positionKnown && source) || null} upsMode={v.positionKnown ? upsMode : undefined} />
      </g>
      <rect className="ols-hit" data-part="symbol" x={x - 5} y={y - 6} width={w + 10} height={h + 12} />
      <Label n={n} big={off || v.lockCount || markWords(v) ? undefined : bigOf(labels.big, n.id)} />
      <Far t={labels.tags.get(n.id)!} />
      {unsure && <Doubt x={unsure[0]} y={unsure[1]} title={UNSURE_TITLE} />}
      <Badges n={n} v={v} layout={layout} off={off} labels={labels} />
    </g>
  );
});

/** How the whole label is drawn between far and near, and at which of the levels. */
interface Big {
  by: number;
  at: readonly [number, number];
  on: string;
}
const bigOf = ({ levels, scale }: FarLabels, id: string): Big | undefined => {
  const on = levels.flatMap((l, i) => (l.ids.has(id) ? [`ols-big-${i + 1}`] : [])).join(' ');
  return on ? { ...scale.get(id)!, on } : undefined;
};
export function Label({ n, big }: { n: SheetNode; big?: Big }) {
  const { x, y, anchor, lines } = n.label;
  return (
    <text
      className={big ? `ols-label ${big.on}` : 'ols-label'}
      textAnchor={anchor}
      x={x}
      y={y}
      style={big && ({ '--by': big.by.toFixed(2), transformOrigin: `${big.at[0]}px ${big.at[1]}px` } as CSSProperties)}
    >
      {lines.map((l, i) => (
        <tspan key={i} className={!i ? 'ols-tag' : l.includes(OPEN_WORD) ? 'ols-rating ols-no' : 'ols-rating'} x={x} dy={i ? 12 : 0}>
          {l}
        </tspan>
      ))}
    </text>
  );
}

/** The tag as it stands on a sheet seen from far. The style sheet keeps it from growing past what is easy to read. */
export function Far({ t, className = 'ols-far' }: { t: FarTag; className?: string }) {
  const at = { textAnchor: t.anchor, x: t.x, y: t.y, style: { '--s': t.size } as CSSProperties };
  return (
    <>
      <text className={className} {...at} dy={`${farBaseline(t).toFixed(2)}em`}>
        {t.text}
      </text>
      {t.open && (
        <text className="ols-far ols-far-no" {...at} dy={`${(farBaseline(t) + 1).toFixed(2)}em`}>
          {OPEN_WORD}
        </text>
      )}
    </>
  );
}

const UNSURE = 'read from a file, not checked';
const UNSURE_TITLE = UNSURE[0]!.toUpperCase() + UNSURE.slice(1);

/** Free width to the right of a point, over the height of one badge. */
export function roomAt(layout: SheetLayout, id: string, x: number, y: number, words: Words = nearWords): number {
  let end = layout.w;
  const block = (l: number, t: number, r: number, b: number) => {
    if (r > x + 2 && l < end && l >= x - 40 && t < y + 14 && b > y) end = Math.max(l, x);
  };
  for (const n of Object.values(layout.nodes)) {
    if (n.id !== id) {
      block(n.box[0], n.box[1], n.box[0] + n.box[2], n.box[1] + n.box[3]);
      const l = words(n, false);
      block(l[0], l[1], l[0] + l[2], l[1] + l[3]);
    }
  }
  for (const w of layout.wires)
    for (let i = 1; i < w.pts.length; i++) {
      const [p, q] = [w.pts[i - 1]!, w.pts[i]!];
      if (p[0] === q[0] && p[0] > x + 2) block(p[0], Math.min(p[1], q[1]), p[0], Math.max(p[1], q[1]));
    }
  return end - x;
}

/** Symbols, bars, words and level wires that a rectangle of the sheet would hide. */
export function hidden(layout: SheetLayout, [x, y, w, h]: readonly [number, number, number, number], words: Words = nearWords): string[] {
  const on = (b: readonly [number, number, number, number]) => x < b[0] + b[2] && b[0] < x + w && y < b[1] + b[3] && b[1] < y + h;
  return [
    ...Object.values(layout.nodes).flatMap((n) => [...(on(n.box) ? [n.id] : []), ...(on(words(n, false)) ? [`label of ${n.id}`] : [])]),
    ...layout.wires
      .filter((r) => r.pts.some((p, i) => i > 0 && p[1] === r.pts[i - 1]![1] && on([Math.min(p[0], r.pts[i - 1]![0]), p[1], Math.abs(p[0] - r.pts[i - 1]![0]), 0])))
      .map((r) => r.edge),
  ];
}

const PILL = 9.5;
const pillWidth = (lines: readonly string[]) => Math.ceil(Math.max(0, ...lines.map((l) => textWidth(l, PILL)))) + 9;
const cut = (t: string, width: number) => {
  if (pillWidth([t]) <= width) return t;
  let n = t.length;
  while (n > 1 && pillWidth([`${t.slice(0, n)}…`]) > width) n--;
  return `${t.slice(0, n)}…`;
};
/** The text in two parts, broken at the space that leaves the shorter lines. */
const twoLines = (t: string): string[] => {
  const all = [...t.matchAll(/\s+/g)].map((m) => [t.slice(0, m.index), t.slice(m.index + m[0].length)]);
  return all.length ? all.reduce((a, b) => (pillWidth(b) < pillWidth(a) ? b : a)) : [t];
};

export interface Marks {
  /** left edge of the mark of the position */
  x: number;
  y: number;
  narrow: boolean;
  lock: { x: number; y: number; w: number } | null;
  pill: { x: number; y: number; w: number; h: number; lines: string[] } | null;
}

/**
 * Where the marks of an item stand: below its label, or else where they hide less. The label of a
 * tie stands over its symbol, and a mark must never cover the symbol, so there it goes under it.
 * Above the tag comes last: the mark of the main breaker beside a tie stands at that height.
 */
export function marksOf(layout: SheetLayout, n: SheetNode, off: boolean, locks: number, words: string | null, at: Words = nearWords): Marks {
  const { label: l } = n;
  const bar = isBar(n);
  const [bx, top, bw, bh] = at(n, bar);
  const centred = l.anchor === 'middle' && !bar;
  const lockW = locks > 0 ? 14 + 5.4 * String(locks).length : 0;
  const place = (edge: number, up = false): Marks & { hides: number } => {
    const from = bar ? bx + bw + 6 : centred ? l.x - 30 : bx;
    // the bar itself is below the label of a bus, so there the marks stand after the tag
    const base = bar ? l.y - 10 : up ? edge - 1 : edge + 1;
    const room = roomAt(layout, n.id, from, up ? base - 13 : base, at) - 6;
    const narrow = off && room < OFF_W[0];
    // the mark of the position has a line of its own: a lock and a label must never push it out
    const drop = off ? (narrow ? 25 : 16) : 0;
    // A label from a feed is a number of a job or a permit. Cut short it could be another one, so it
    // rather takes a line of its own, or two.
    const beside = lockW ? lockW + 3 : 0;
    const ways = words ? [[words], twoLines(words)].flatMap((lines) => [{ lines, below: false }, ...(lockW ? [{ lines, below: true }] : [])]) : [];
    const way = ways.find((w) => pillWidth(w.lines) + (w.below ? 0 : beside) <= room);
    const lines = way?.lines ?? (words ? twoLines(words).map((t) => cut(t, 90)) : []);
    const below = way ? way.below : lockW > 0;
    const pillW = lines.length ? pillWidth(lines) : 0;
    const pillH = lines.length ? 3 + 10 * lines.length : 0;
    const second = below ? Math.max(lockW, pillW) : pillW ? beside + pillW : lockW;
    const offW = off ? OFF_W[narrow ? 1 : 0] : 0;
    const height = second ? drop + (below ? 16 + pillH : Math.max(13, pillH)) : drop - 3;
    const y = up ? base - height : base;
    const [x, start] = centred ? [l.x - offW / 2, l.x - second / 2] : [from, from];
    const lock = lockW ? { x: start, y: y + drop, w: lockW } : null;
    const pill = lines.length ? { x: below ? start : start + beside, y: y + drop + (below ? 16 : 0), w: pillW, h: pillH, lines } : null;
    const hides =
      (off ? hidden(layout, [x, y, offW, narrow ? 22 : 13], at).length : 0) +
      (lock ? hidden(layout, [lock.x, lock.y, lock.w, 13], at).length : 0) +
      (pill ? hidden(layout, [pill.x, pill.y, pill.w, pill.h], at).length : 0);
    return { x, y, narrow, lock, pill, hides };
  };
  const below = place(top + bh);
  if (bar || !below.hides) return below;
  // clear of the brackets around a selected symbol
  const under = n.box[1] + n.box[3] + 6;
  return [...(under > top + bh ? [place(under)] : []), place(top, true)].reduce((best, p) => (p.hides < best.hides ? p : best), below);
}

/** What another system reported, and findings. On white, over whatever is behind. */
const markWords = (v: NodeView) => v.label ?? (v.automatic === false ? 'NOT IN AUTO' : null);
function Badges({ n, v, layout, off, labels }: { n: SheetNode; v: NodeView; layout: SheetLayout; off: boolean; labels: Labels }) {
  const [x, y, , h] = n.box;
  const words = markWords(v);
  const any = v.lockCount > 0 || !!words || off;
  // near and far have words of different size, and the marks stand beside the words
  const places = useMemo(() => {
    if (!any) return [];
    const [a, b] = [nearWords, farWords(labels.tags, labels.big, n.id)].map((w) => marksOf(layout, n, off, v.lockCount, words, w)) as [Marks, Marks];
    const same = JSON.stringify(a) === JSON.stringify(b);
    return same
      ? [{ at: a, view: 'ols-both' }]
      : [
          { at: a, view: 'ols-near' },
          { at: b, view: 'ols-away' },
        ];
  }, [any, layout, n, off, v.lockCount, words, labels]);
  const bad = v.conflict ? 'conflict' : v.alert;
  const ask = v.tone === 'unknown' || !v.positionKnown;
  if (!bad && !any && !ask) return null;
  return (
    <g className="ols-badges" aria-hidden="true">
      {bad && (
        <g transform={`translate(${x - 8} ${y - 1})`} className={`ols-flag ols-flag-${bad}`}>
          {v.conflict ? (
            <>
              <path d="M0 -7L7 0L0 7L-7 0Z" />
              <path className="ols-mark" d="M-3 -1.5H3M-3 1.5H3M2 -4L-2 4" />
            </>
          ) : (
            <>
              <path d="M0 -6.5L6.5 5H-6.5Z" />
              <path className="ols-mark" d="M0 -2.5V1.2M0 2.9V3.1" />
            </>
          )}
        </g>
      )}
      {ask && (
        <text className="ols-ask" x={x - 9} y={y + h / 2 + 4}>
          ?
        </text>
      )}
      {places.map(({ at, view }) => (
        <g key={view} className={view}>
          {off && (
            <g transform={`translate(${at.x} ${at.y})`}>
              <OffNormal narrow={at.narrow} />
            </g>
          )}
          {at.lock && (
            <g transform={`translate(${at.lock.x} ${at.lock.y})`} className="ols-lock">
              <rect className="ols-lock-bg" width={at.lock.w} height={13} rx={2} />
              <path className="ols-shackle" d="M4 6V4.5a2.2 2.2 0 0 1 4.4 0V6" />
              <rect className="ols-lock-body" x={2.6} y={5.8} width={7.2} height={5.2} rx={0.8} />
              <text x={11.6} y={10}>
                {v.lockCount}
              </text>
            </g>
          )}
          {at.pill && (
            <g className="ols-pill" transform={`translate(${at.pill.x} ${at.pill.y})`}>
              <rect width={at.pill.w} height={at.pill.h} rx={2} style={v.color ? { stroke: v.color } : undefined} />
              {at.pill.lines.map((t, i) => (
                <text key={i} x={4.5} y={9.7 + 10 * i}>
                  {t}
                </text>
              ))}
            </g>
          )}
        </g>
      ))}
    </g>
  );
}

/** The rectangle around a wire. */
export function wireBox(pts: SheetLayout['wires'][number]['pts']): readonly [number, number, number, number] {
  const [xs, ys] = [pts.map((p) => p[0]), pts.map((p) => p[1])];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return [x, y, Math.max(...xs) - x, Math.max(...ys) - y];
}
export const pathOf = (pts: readonly (readonly [number, number])[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${p[0]} ${p[1]}`).join('');

export const Wire = memo(function Wire({ id, from, pts, labels }: { id: string; from: string; pts: SheetLayout['wires'][number]['pts']; labels: Labels }) {
  const unsure = labels.doubts.get(id);
  const cable = labels.cables.get(id);
  const v = useEdge(id);
  // an open breaker that is live from below: its wire is the same conductor, so it reads the same
  const fromBelow = useSession((s) => toneOf(s.views[from], 'load') === 'backfeed');
  const d = useMemo(() => pathOf(pts), [pts]);
  const back = useMemo(() => chevrons([...pts].reverse(), 26, 10), [pts]);
  const tone = v?.tone === 'live' && fromBelow ? 'backfeed' : (v?.tone ?? 'dead');
  const selected = useSession((s) => s.selected === id);
  const hovered = useSession((s) => s.hovered === id);
  return (
    <g data-id={id} className="ols-run" data-on={selected || undefined} data-hover={hovered || undefined}>
      <path className="ols-wide" d={d} />
      <path className={`ols-wire ols-t-${tone}`} d={d} />
      {tone === 'backfeed' && <path className="ols-chevrons ols-t-backfeed" d={back} />}
      {v && v.kw > 0 && v.flow !== 0 && <path className={`ols-flow ols-t-${tone}${v.flow < 0 ? ' ols-rev' : ''}`} d={d} />}
      {cable && (
        <text className="ols-cable" textAnchor={cable.anchor} x={cable.x} y={cable.y}>
          {cable.lines.map((l, i) => (
            <tspan key={i} x={cable.x} dy={i ? CABLE.line : 0}>
              {l}
            </tspan>
          ))}
        </text>
      )}
      {unsure && <Doubt x={unsure[0]} y={unsure[1]} title={UNSURE_TITLE} />}
    </g>
  );
});

export const Dot = memo(function Dot({ x, y, edge }: { x: number; y: number; edge: string }) {
  const v = useEdge(edge);
  return <circle className={`ols-joint ols-t-${v?.tone ?? 'dead'}`} cx={x} cy={y} r={3} />;
});

export const Group = memo(function Group({ g, model, layout, far }: { g: SheetGroup; model: Model; layout: SheetLayout; far?: FarTag }) {
  const v = useSession((s) => s.groups[g.id]);
  const selected = useSession((s) => s.selected === g.id);
  const hovered = useSession((s) => s.hovered === g.id);
  const tone = v?.tone ?? 'unknown';
  const title = `${groupTitle(model, g.id)}${tone === 'unknown' ? ' ?' : ''}`;
  const at = useMemo(() => titleSpot(layout, g, title), [layout, g, title]);
  const [x, y, w, h] = g.rect;
  return (
    <g
      className={`ols-group ols-g-${tone}`}
      data-id={g.id}
      data-hover={hovered || undefined}
      role="button"
      tabIndex={-1}
      aria-pressed={selected}
      aria-label={groupName(model, g.id, v)}
    >
      <rect className="ols-lineup" x={x} y={y} width={w} height={h} />
      <rect className="ols-edge" x={x} y={y} width={w} height={h} />
      <text className="ols-lineup-name" x={at.x} y={at.y}>
        {title}
      </text>
      {far && <Far t={far} className="ols-far ols-far-lineup" />}
    </g>
  );
});

/** Corner brackets around what is selected in either pane. */
export function Brackets({ box: [x, y, w, h], pad = 5 }: { box: readonly [number, number, number, number]; pad?: number }) {
  const [a, b, c, d] = [x - pad, y - pad, x + w + pad, y + h + pad];
  const l = Math.min(9, (c - a) / 3, (d - b) / 3);
  return <path className="ols-brackets" d={`M${a} ${b + l}V${b}H${a + l}M${c - l} ${b}H${c}V${b + l}M${c} ${d - l}V${d}H${c - l}M${a + l} ${d}H${a}V${d - l}`} />;
}
