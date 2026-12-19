import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import type { Model, SheetLayout } from '@openline3d/core';
import { cableNotes, doubtSpots, farLabels, farTags, junctions, labelBox, layoutSheet } from '@openline3d/layout';
import { FEED_POSITION, TONES, useSession, useSessionStore } from '@openline3d/session';
import { Frame, pageOf } from './Frame';
import { Operate, commandOf, isHeld, nextOf, type Operation } from './Operate';
import { Brackets, Dot, Group, NodeItem, Wire, wireBox, type Labels } from './parts';
import { useViewport, type Rect, type Viewport } from './viewport';

export interface SheetViewProps {
  className?: string;
  style?: CSSProperties;
  /** put a button beside a selected breaker, switch or fuse that opens, closes or resets it. A click on the drawing only selects. */
  operate?: boolean;
  /** called instead of the command to the model, for a page that has its own way to operate */
  onOperate?(id: string, to: Operation): void;
  /** zoom buttons, on by default */
  controls?: boolean;
  /** small marks that run along live wires, on by default and always off when the system asks for less motion */
  motion?: boolean;
}

export const toneVars = {
  '--ols-live': TONES.live.hex,
  '--ols-dead': TONES.dead.hex,
  '--ols-backfeed': TONES.backfeed.hex,
  '--ols-unknown': TONES.unknown.hex,
} as CSSProperties;

const safeLayout = (model: Model): SheetLayout | string => {
  try {
    return layoutSheet(model);
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
};

/** The live one-line. Reads the session from context. */
export function SheetView(props: SheetViewProps) {
  const model = useSession((s) => s.model);
  const layout = useMemo(() => safeLayout(model), [model]);
  if (typeof layout === 'string')
    return (
      <div className={`ols ols-empty ${props.className ?? ''}`} style={props.style} role="alert">
        <p>This one-line cannot be drawn.</p>
        <p>{layout}. Check the connections in the editor.</p>
      </div>
    );
  return <Sheet {...props} model={model} layout={layout} />;
}

function Sheet({ className = '', style, operate = false, onOperate, controls = true, motion = true, model, layout }: SheetViewProps & { model: Model; layout: SheetLayout }) {
  const store = useSessionStore();
  const doc = useSession((s) => s.doc);
  const running = useSession((s) => s.running);
  const host = useRef<HTMLDivElement>(null);
  const layer = useRef<SVGGElement>(null);
  const page = useMemo(() => pageOf(model, layout), [model, layout]);
  const [labels, ratings] = useMemo((): [Labels, number[]] => {
    const list = farTags(model, layout);
    const tags = new Map(list.map((t) => [t.id, t]));
    const big = farLabels(layout, list);
    const doubts = new Map(doubtSpots(model, layout).map((d) => [d.id, [d.x, d.y] as const]));
    const cables = new Map(cableNotes(model, layout).notes.map((n) => [n.edge, n]));
    return [{ tags, big, doubts, cables }, big.levels.map((l) => l.from)];
  }, [model, layout]);
  const view = useViewport(host, layer, page.page, { small: page.small, rail: controls ? 48 : 0, ratings });
  const edgeOf = useMemo(() => new Map(model.links.map((l) => [l.edge.id, l.edge])), [model]);
  const dots = useMemo(() => junctions(layout), [layout]);
  // reading order: top to bottom, then left to right
  const order = useMemo(() => Object.values(layout.nodes).sort((a, b) => a.y - b.y || a.x - b.x), [layout]);
  const [cursor, setCursor] = useState<string | null>(null);
  const tab = cursor && layout.nodes[cursor] ? cursor : order[0]!.id;

  const boxOf = useCallback(
    (id: string): Rect | null => {
      const n = layout.nodes[id];
      if (n) return n.box;
      const g = layout.groups.find((x) => x.id === id);
      if (g) return g.rect;
      const w = layout.wires.find((x) => x.edge === id);
      if (w) return wireBox(w.pts);
      const mine = Object.values(layout.nodes).filter((x) => model.nodes.get(x.id)?.assembly === id);
      if (!mine.length) return null;
      const all = mine.map((x) => x.box);
      const [x, y] = [Math.min(...all.map((b) => b[0])), Math.min(...all.map((b) => b[1]))];
      return [x, y, Math.max(...all.map((b) => b[0] + b[2])) - x, Math.max(...all.map((b) => b[1] + b[3])) - y];
    },
    [layout, model],
  );

  /** the device of which somebody asked why it stays open */
  const [why, setWhy] = useState<string | null>(null);
  // whoever selects, in either pane or in a procedure: bring it into view
  useEffect(() => {
    let seen = store.getState().selections;
    return store.subscribe((s) => {
      if (s.selections === seen) return;
      seen = s.selections;
      setWhy(null);
      const b = s.selected ? boxOf(s.selected) : null;
      if (b) view.reveal(b);
      if (s.selected && layout.nodes[s.selected]) setCursor(s.selected);
    });
  }, [store, boxOf, view, layout]);

  const act = useCallback(
    (id: string, to: Operation) => {
      if (onOperate) onOperate(id, to);
      else store.getState().apply(commandOf(id, to));
    },
    [store, onOperate],
  );
  const idAt = (t: EventTarget) => (t instanceof Element ? t.closest('[data-id]')?.getAttribute('data-id') : null) ?? null;
  const onClick = (e: MouseEvent) => {
    if (view.dragged()) return;
    const id = idAt(e.target);
    if (!id) {
      if (store.getState().selected) store.getState().select(null);
      return;
    }
    if (layout.nodes[id]) setCursor(id);
    // only selects: a second click, or a double click on a main breaker, must not take a side down
    if (store.getState().selected !== id) store.getState().select(id);
  };
  const onOver = (e: PointerEvent) => {
    // items that slide under a pointer at rest are not pointed at, and each would make the 3D room draw again
    if (e.pointerType !== 'touch' && !view.moving()) store.getState().hover(idAt(e.target));
  };

  const focus = (id: string) => {
    setCursor(id);
    host.current?.querySelector<SVGGElement>(`[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
    const b = boxOf(id);
    if (b) view.reveal(b);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const id = idAt(e.target);
    const arrow = ({ ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as Record<string, [number, number]>)[e.key];
    if (arrow) {
      if (id && layout.nodes[id]) {
        const next = step(model, layout, id, arrow);
        if (next) focus(next);
      } else if (id) focus(order.find((n) => model.nodes.get(n.id)?.assembly === id)?.id ?? tab);
      else view.panBy(-60 * arrow[0], -60 * arrow[1]);
    } else if (id && (e.key === 'Enter' || e.key === ' ')) store.getState().select(id);
    else if (operate && id && id === store.getState().selected && !e.repeat && (e.key === 'o' || e.key === 'O')) {
      // what is only shown, or kept open by an interlock, stays so whatever the key
      const v = store.getState().views[id];
      const to = nextOf(v);
      if (to) act(id, to);
      else if (isHeld(v)) setWhy(id);
    } else if (e.key === 'Escape') store.getState().select(null);
    else if (e.key === '+' || e.key === '=') view.zoomBy(1.25);
    else if (e.key === '-') view.zoomBy(0.8);
    else if (e.key === '0') view.fit();
    else return;
    e.preventDefault();
  };

  const moving = motion && running;
  return (
    <div className={`ols ${moving ? 'ols-moving' : ''} ${layout.wires.length > 220 ? 'ols-dense' : ''} ${className}`} style={{ ...toneVars, ...style }} ref={host}>
      <svg
        className="ols-svg"
        role="group"
        aria-label={`One-line diagram, ${doc.name}. Arrow keys move along the wires, Enter selects${operate ? ', O opens or closes the selected breaker' : ''}.`}
        {...view.bind}
        onPointerOver={onOver}
        onPointerLeave={() => store.getState().hover(null)}
        onClick={onClick}
        onKeyDown={onKey}
      >
        <g ref={layer}>
          <Frame page={page} />
          {layout.groups.map((g) => (
            <Group key={g.id} g={g} model={model} layout={layout} far={labels.tags.get(g.id)} />
          ))}
          <g aria-hidden="true">
            {layout.wires.map((w) => {
              const e = edgeOf.get(w.edge)!;
              return <Wire key={w.edge} id={w.edge} from={e.from} pts={w.pts} labels={labels} />;
            })}
            {dots.map((d) => (
              <Dot key={`${d.x},${d.y}`} {...d} />
            ))}
          </g>
          {order.map((n) => (
            <NodeItem key={n.id} n={n} model={model} layout={layout} tab={n.id === tab} labels={labels} />
          ))}
          <Selection boxOf={boxOf} />
        </g>
      </svg>
      {operate && <Operate view={view} layout={layout} onAct={act} onWhy={setWhy} />}
      <Says view={view} layout={layout} why={why} />
      {controls && <Controls view={view} />}
    </div>
  );
}

function Selection({ boxOf }: { boxOf: (id: string) => Rect | null }) {
  const id = useSession((s) => s.selected);
  const box = id ? boxOf(id) : null;
  return box ? <Brackets box={box} /> : null;
}

export function Controls({ view, children }: { view: Viewport; children?: ReactNode }) {
  return (
    <div className="ols-controls" role="toolbar" aria-label="Drawing view">
      {children}
      <button type="button" onClick={() => view.zoomBy(1.3)} aria-label="Zoom in" title="Zoom in (+)">
        <Icon d="M8 3v10M3 8h10" />
      </button>
      <button type="button" onClick={() => view.zoomBy(1 / 1.3)} aria-label="Zoom out" title="Zoom out (-)">
        <Icon d="M3 8h10" />
      </button>
      <button type="button" onClick={() => view.fit()} aria-label="Show the whole sheet" title="Show the whole sheet (0)">
        <Icon d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10" />
      </button>
    </div>
  );
}
export const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
    <path d={d} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** A short text next to an item: why a command was refused, or how the feed and the model differ. */
function Says({ view, layout, why }: { view: Viewport; layout: SheetLayout; why: string | null }) {
  const refused = useSession((s) => s.refused);
  const selected = useSession((s) => s.selected);
  const conflict = useSession((s) => (s.selected ? (s.views[s.selected]?.conflict ?? null) : null));
  const locks = useSession((s) => (s.selected ? (s.views[s.selected]?.lockCount ?? 0) : 0));
  const label = useSession((s) => (s.selected ? (s.views[s.selected]?.label ?? null) : null));
  const kept = useSession((s) => (s.selected && s.selected === why && isHeld(s.views[why]) ? s.views[why]!.closeRefused : null));
  const followed = useSession((s) => !!s.selected && s.views[s.selected]?.operate === 'feed');
  const [hidden, setHidden] = useState(-1);
  const n = refused?.n ?? -1;
  useEffect(() => {
    if (n < 0) return;
    const t = setTimeout(() => setHidden(n), 7000);
    return () => clearTimeout(t);
  }, [n]);
  const shown = refused && refused.n !== hidden && layout.nodes[refused.id] ? { id: refused.id, text: refused.reason, kind: 'refused' } : null;
  const feed = [
    conflict?.replace(/\.$/, ''),
    followed && FEED_POSITION,
    // only when somebody asked
    kept?.replace(/\.$/, ''),
    label && `Label from the live feed: ${label}`,
    locks > 0 && `${locks} ${locks === 1 ? 'lock' : 'locks'} reported by another system`,
  ]
    .filter(Boolean)
    .join('. ');
  const says = shown ?? (selected && feed && layout.nodes[selected] ? { id: selected, text: feed, kind: conflict ? 'conflict' : 'feed' } : null);
  return (
    <div className="ols-says" aria-live="assertive">
      {says && (
        <Pinned key={`${says.id}${says.kind}`} view={view} layout={layout} id={says.id}>
          <p className={`ols-say ols-say-${says.kind}`}>
            <span>{says.text.replace(/\.$/, '')}.</span>
            {says.kind === 'refused' && (
              <button type="button" aria-label="Close this message" onClick={() => setHidden(n)}>
                <Icon d="M4 4l8 8M12 4l-8 8" />
              </button>
            )}
          </p>
        </Pinned>
      )}
    </div>
  );
}

function Pinned({ view, layout, id, children }: { view: Viewport; layout: SheetLayout; id: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const n = layout.nodes[id];
    if (!n) return;
    return view.watch((e) => {
      const el = ref.current;
      const room = el?.offsetParent;
      if (!el || !room) return;
      const lb = labelBox(n.label);
      const foot = Math.max(n.box[1] + n.box[3], lb[1] + lb[3]) + 8;
      const x = Math.max(8, Math.min(room.clientWidth - el.offsetWidth - 8, e.k * n.x + e.x - 24));
      let y = e.k * foot + e.y;
      if (y + el.offsetHeight > room.clientHeight - 8) y = e.k * (Math.min(n.box[1], lb[1]) - 8) + e.y - el.offsetHeight;
      el.style.transform = `translate(${Math.round(x)}px, ${Math.round(Math.max(8, y))}px)`;
    });
  }, [view, layout, id, children]);
  return (
    <div className="ols-pinned" ref={ref}>
      {children}
    </div>
  );
}

/** The item an arrow key leads to: along a wire first, then a neighbour on the same bus. */
export function step(model: Model, layout: SheetLayout, id: string, [ux, uy]: readonly [number, number]): string | null {
  const me = layout.nodes[id]!;
  const near = (x: string) => [...model.incoming.get(x)!.map((e) => e.from), ...model.outgoing.get(x)!.map((e) => e.to)];
  const from = (n: typeof me, o: typeof me): [number, number] => {
    // on a bar, start from the point nearest to the other item
    const h = n.bar?.dir === 'h' ? n.bar.half : 0;
    const v = n.bar?.dir === 'v' ? n.bar.half : 0;
    return [Math.max(n.x - h, Math.min(n.x + h, o.x)), Math.max(n.y - v, Math.min(n.y + v, o.y))];
  };
  const pick = (ids: string[], cone: number) => {
    let best: string | null = null;
    let least = Infinity;
    for (const x of new Set(ids)) {
      const o = layout.nodes[x];
      if (!o || x === id) continue;
      const a = from(me, o);
      const b = from(o, me);
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const ahead = dx * ux + dy * uy;
      const aside = Math.abs(dx * uy) + Math.abs(dy * ux);
      if (ahead <= 1 || aside > ahead * cone) continue;
      const c = ahead + 2 * aside + Math.abs((o.x - me.x) * uy) * 0.01;
      if (c < least) {
        least = c;
        best = x;
      }
    }
    return best;
  };
  const wired = near(id);
  return pick(wired, 1.2) ?? (uy ? pick(wired, 1e6) : null) ?? pick(wired.flatMap(near), 3);
}
