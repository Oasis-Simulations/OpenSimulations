/** The table of the editor: the drawing with its tools above and its fields beside it. */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent as Press } from 'react';
import type { Model, NodeType, OneLine, PortName, SheetLayout } from '@openline3d/core';
import { groupTitle, junctions, titleSpot } from '@openline3d/layout';
import * as edit from '../edit';
import { Inspector } from '../Inspector';
import { typeWord } from '../names';
import { pathOf, wireBox } from '../parts';
import { Controls } from '../SheetView';
import { useViewport, type Rect } from '../viewport';
import { Doubts, Remarks } from './Checks';
import { around, union, type Frame, type Picked, type Underlay, type XY } from './frame';
import { Handles, handlesOf } from './handles';
import { EditNode, EditWire } from './items';
import { idAt, snap, usePointer, type Link } from './pointer';
import { PaletteArt, Tools } from './Tools';

/** A kind in the middle of a sentence. An abbreviation stays as it is. */
const midWord = (t: NodeType) => (/^[A-Z]{2}/.test(typeWord(t)) ? typeWord(t) : typeWord(t).toLowerCase());

interface DeskProps {
  doc: OneLine;
  model: Model;
  layout: SheetLayout;
  frame: Frame;
  underlay: Underlay | undefined;
  className: string;
  lists: boolean;
  sel: Picked;
  onPick(p: Picked): void;
  /** `nudged`: the items that an arrow key moved */
  commit(doc: OneLine, nudged?: ReadonlySet<string>): void;
  undo: (() => void) | null;
  redo: (() => void) | null;
}

export function Desk({ doc, model, layout, frame, underlay, className, lists, sel, onPick, commit, undo, redo }: DeskProps) {
  const { k } = frame;
  const root = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const layer = useRef<SVGGElement>(null);
  const [opacity, setOpacity] = useState(45);
  const [area, setArea] = useState(false);
  const [adding, setAdding] = useState<NodeType | null>(null);
  /** a symbol on its way from the row to the drawing, in pixels of the editor */
  const [carry, setCarry] = useState<{ type: NodeType; x: number; y: number; over: boolean } | null>(null);
  const [palette, setPalette] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [begun, setLink] = useState<(Link & { to: XY; target: string | null }) | null>(null);
  // a wire whose first item was removed, or belongs to another drawing, is not finished
  const link = begun && model.nodes.has(begun.id) ? begun : null;
  if (begun && !link) setLink(null);
  useEffect(() => setLink(null), [frame]);
  const paper = useMemo(() => union(frame.page, around(layout, 30)), [frame.page, layout]);
  const view = useViewport(host, layer, frame.page, {
    grown: paper,
    rail: 48,
    pan: (e) => {
      if (adding || link || (e.target instanceof Element && e.target.closest('[data-handle]'))) return false;
      if (e.shiftKey || area) return false;
      const id = idAt(e.target, 'data-id');
      // a finger pans over items too, unless the item is selected already
      return !id || (e.pointerType === 'touch' && !sel.ids.has(id));
    },
  });
  const order = useMemo(() => Object.values(layout.nodes).sort((a, b) => a.y - b.y || a.x - b.x), [layout]);
  const doubtful = useMemo(() => edit.doubts(doc), [doc]);
  const unsure = useMemo(() => new Map(doubtful.map((d) => [`${d.kind}${d.id}`, d])), [doubtful]);
  const issues = useMemo(() => (lists ? edit.issuesOf(doc) : []), [doc, lists]);
  const dots = useMemo(() => junctions(layout), [layout]);
  const barHalf = 60 / k;
  const tagOf = (id: string) => model.nodes.get(id)?.tag ?? id;

  useEffect(() => {
    if (!said) return;
    const t = setTimeout(() => setSaid(null), 6000);
    return () => clearTimeout(t);
  }, [said]);

  const pick = useCallback((ids: Iterable<string>, edge: string | null = null) => onPick({ ids: new Set(ids), edge }), [onPick]);
  const boxOf = (ids: Iterable<string>, edge?: string | null): Rect | null => {
    let r: Rect | null = null;
    for (const id of ids) {
      const n = layout.nodes[id];
      if (n) r = r ? union(r, n.box) : n.box;
    }
    const w = edge ? layout.wires.find((x) => x.edge === edge) : null;
    if (w) {
      const b = wireBox(w.pts);
      r = r ? union(r, b) : b;
    }
    return r;
  };
  const goTo = (ids: string[], edge: string | null = null, zoom = 0) => {
    pick(ids, edge);
    const b = boxOf(ids, edge);
    if (b) view.reveal(b, zoom);
  };
  const focusNode = (id: string) => {
    pick([id]);
    host.current?.querySelector<SVGGElement>(`[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
    const b = boxOf([id]);
    if (b) view.reveal(b);
  };

  const place = (type: NodeType, at: XY | null) => {
    const from = sel.ids.size === 1 ? layout.nodes[[...sel.ids][0]!] : undefined;
    let [x, y] = at ?? [0, 0];
    if (!at) {
      // without a pointer: under the selected item, else in the middle of the view
      const r = host.current!.getBoundingClientRect();
      [x, y] = from ? [from.x, from.box[1] + from.box[3] + 60] : view.toSheet(r.left + r.width / 2, r.top + r.height / 2);
      while (order.some((n) => Math.abs(n.x - x) < 50 && Math.abs(n.y - y) < 45)) x += 80;
    }
    const added = edit.addNode(doc, type, { x: snap(x) / k, y: snap(y) / k }, barHalf);
    const joined = !at && from ? edit.connect(added.doc, from.id, added.id) : null;
    commit(joined?.ok ? joined.doc : added.doc);
    pick([added.id]);
    setAdding(null);
    setPalette(false);
  };
  /** From the row of symbols onto the drawing. A finger scrolls that row, so for a finger a tap and a tap it is. */
  const grab = (type: NodeType, e: Press) => {
    if (e.button !== 0 || e.pointerType === 'touch') return;
    const from: XY = [e.clientX, e.clientY];
    let far = false;
    const over = (x: number, y: number) => {
      const at = document.elementFromPoint(x, y);
      return !!at && !!host.current?.contains(at) && !at.closest('.ols-controls');
    };
    const move = (m: PointerEvent) => {
      far ||= Math.hypot(m.clientX - from[0], m.clientY - from[1]) > 6;
      if (!far) return;
      const r = root.current!.getBoundingClientRect();
      setCarry({ type, x: m.clientX - r.left, y: m.clientY - r.top, over: over(m.clientX, m.clientY) });
    };
    const end = (m: PointerEvent) => {
      stop();
      if (far && over(m.clientX, m.clientY)) latest.current(type, view.toSheet(m.clientX, m.clientY));
    };
    const key = (k: globalThis.KeyboardEvent) => k.key === 'Escape' && stop();
    const stop = () => {
      setCarry(null);
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', stop);
      removeEventListener('keydown', key, true);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', stop);
    addEventListener('keydown', key, true);
    // no text is selected on the way
    e.preventDefault();
    (e.currentTarget as HTMLElement).focus();
  };
  const latest = useRef(place);
  latest.current = place;
  const removeSel = () => {
    if (!sel.ids.size && !sel.edge) return;
    if (sel.ids.size >= doc.nodes.length) return setSaid('A one-line needs at least one item');
    commit(edit.removeItems(doc, sel.ids, sel.edge));
    pick([]);
    host.current?.querySelector('svg')?.focus();
  };
  const finishLink = (l: Link, target: string, at: XY | null) => {
    setLink(null);
    if (target === l.id) return;
    const n = layout.nodes[target]!;
    let port: PortName | undefined;
    if (l.side === 'out' && at) {
      const free = handlesOf(n, model, doc).filter((h) => h.side === 'in' && h.port);
      free.sort((a, b) => Math.hypot(a.at[0] - at[0], a.at[1] - at[1]) - Math.hypot(b.at[0] - at[0], b.at[1] - at[1]));
      // over the middle of the symbol nobody aimed at a port
      if (free[0] && Math.hypot(free[0].at[0] - at[0], free[0].at[1] - at[1]) < 22) port = free[0].port;
    }
    const r = l.side === 'out' ? edit.connect(doc, l.id, target, port) : edit.connect(doc, target, l.id, l.port);
    if (!r.ok) return setSaid(r.reason);
    commit(r.doc);
    pick([], r.id);
  };

  const pointer = usePointer({ doc, model, layout, k, view, sel: sel.ids, busy: !!adding, area, setArea, link, setLink, pick, commit, finishLink });
  const { drag, box } = pointer;
  const onClick = (e: MouseEvent) => {
    // the click that ends a drag. One that the page sends by itself, to lead to a wire, follows no drag
    if (e.nativeEvent.isTrusted && (pointer.moved() || view.dragged())) return;
    const at = view.toSheet(e.clientX, e.clientY);
    const id = idAt(e.target, 'data-id');
    if (adding) return place(adding, at);
    if (link) return id ? finishLink(link, id, at) : setLink(null);
    if (id) {
      if (!e.shiftKey) return pick([id]);
      const next = new Set(sel.ids);
      if (!next.delete(id)) next.add(id);
      return pick(next);
    }
    const edge = idAt(e.target, 'data-edge');
    pick([], edge);
  };

  const onCanvasKey = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const arrow = ({ ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as Record<string, XY>)[e.key];
    const at = idAt(e.target, 'data-id');
    if (arrow && sel.ids.size) {
      const step = (e.shiftKey ? 50 : 5) / k;
      commit(edit.moveNodes(doc, sel.ids, arrow[0] * step, arrow[1] * step), sel.ids);
    } else if (arrow) view.panBy(-60 * arrow[0], -60 * arrow[1]);
    else if (e.key === 'n' || e.key === 'p') {
      const i = order.findIndex((n) => n.id === (at ?? [...sel.ids][0]));
      focusNode(order[(i + (e.key === 'n' ? 1 : -1) + order.length) % order.length]!.id);
    } else if ((e.key === 'Enter' || e.key === ' ') && at) {
      if (link) finishLink(link, at, null);
      else if (sel.ids.has(at) && sel.ids.size === 1) root.current?.querySelector<HTMLInputElement>('.ols-panel input')?.focus();
      else pick([at]);
    } else if (e.key === 'Enter' && adding) place(adding, null);
    else if (e.key === '+' || e.key === '=') view.zoomBy(1.25);
    else if (e.key === '-') view.zoomBy(0.8);
    else if (e.key === '0') view.fit();
    else return;
    e.preventDefault();
  };
  const onKey = (e: KeyboardEvent) => {
    const typing = e.target instanceof HTMLInputElement && e.target.type !== 'range';
    if (typing || e.target instanceof HTMLSelectElement) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (mod && key === 'z') (e.shiftKey ? redo : undo)?.();
    else if (mod && key === 'y') redo?.();
    else if (mod && key === 'a') pick(order.map((n) => n.id));
    else if (!mod && (e.key === 'Delete' || e.key === 'Backspace')) removeSel();
    else if (e.key === 'Escape') {
      if (link || adding || palette) {
        setLink(null);
        setAdding(null);
        setPalette(false);
      } else pick([]);
    } else return;
    e.preventDefault();
  };

  const one = sel.ids.size === 1 && !drag ? layout.nodes[[...sel.ids][0]!] : undefined;
  const shown = link ? null : one;
  const target = link?.target && link.target !== link.id ? layout.nodes[link.target] : undefined;
  const tab = one?.id ?? order[0]!.id;
  const hint =
    said ??
    (carry
      ? `Let go where the ${midWord(carry.type)} goes.`
      : adding
        ? `Click where the ${midWord(adding)} goes. Escape stops.`
        : link
          ? `Choose the item to connect to ${tagOf(link.id)}. Escape stops.`
          : area
            ? 'Drag over the items to select.'
            : null);

  return (
    <div className={`ols ols-editor ${className}`} ref={root} onKeyDown={onKey}>
      <div className="ols-bench">
        <Tools
          undo={undo}
          redo={redo}
          remove={sel.ids.size || sel.edge ? removeSel : null}
          area={area}
          setArea={setArea}
          opacity={underlay ? opacity : null}
          setOpacity={setOpacity}
          palette={palette}
          setPalette={setPalette}
          adding={adding}
          choose={(t) => {
            setAdding(t);
            setPalette(false);
            setLink(null);
          }}
          place={(t) => place(t, null)}
          grab={grab}
        />
        <div className={`ols-canvas ${adding ? 'ols-placing' : ''} ${link ? 'ols-linking' : ''}`} ref={host}>
          <svg
            className="ols-svg"
            role="group"
            tabIndex={-1}
            aria-label="Drawing to edit. N and P go to the next and the previous item, arrow keys move the selected items, Enter goes to the fields, Delete removes."
            {...pointer.bind}
            onClick={onClick}
            onKeyDown={onCanvasKey}
          >
            <g ref={layer}>
              <rect className="ols-paper" x={paper[0]} y={paper[1]} width={paper[2]} height={paper[3]} />
              {underlay && opacity > 0 && <image href={underlay.url} width={k * underlay.w} height={k * underlay.h} opacity={opacity / 100} preserveAspectRatio="none" />}
              <g aria-hidden="true">
                {layout.groups.map((g) => {
                  const title = groupTitle(model, g.id);
                  const at = titleSpot(layout, g, title);
                  return (
                    <g key={g.id}>
                      <rect className="ols-lineup" x={g.rect[0]} y={g.rect[1]} width={g.rect[2]} height={g.rect[3]} />
                      <text className="ols-lineup-name" x={at.x} y={at.y}>
                        {title}
                      </text>
                    </g>
                  );
                })}
                {layout.wires.map((w) => {
                  const e = model.edges.get(w.edge)!;
                  const loose = drag && drag.ids.has(e.from) !== drag.ids.has(e.to);
                  const both = drag && drag.ids.has(e.from) && drag.ids.has(e.to);
                  const shift = (id: string, q: XY): XY => (drag?.ids.has(id) ? [q[0] + drag.dx, q[1] + drag.dy] : q);
                  const pts = loose || both ? (both ? w.pts.map((q) => shift(e.from, q)) : [shift(e.from, w.pts[0]!), shift(e.to, w.pts.at(-1)!)]) : w.pts;
                  return <EditWire key={w.edge} id={w.edge} d={pathOf(pts)} loose={!!loose} picked={sel.edge === w.edge} doubt={unsure.has(`edge${w.edge}`)} />;
                })}
                {!drag && dots.map((d) => <circle key={`${d.x},${d.y}`} className="ols-joint ols-t-live" cx={d.x} cy={d.y} r={3} />)}
              </g>
              {order.map((n) => (
                <EditNode
                  key={n.id}
                  n={n}
                  model={model}
                  picked={sel.ids.has(n.id)}
                  aim={target === n}
                  tab={n.id === tab}
                  doubt={unsure.get(`node${n.id}`)?.confidence}
                  shift={drag?.ids.has(n.id) ? `translate(${drag.dx} ${drag.dy})` : undefined}
                />
              ))}
              {link && <path className="ols-rubber" d={pathOf([link.at, link.to])} />}
              {[shown, target].map((n) => n && <Handles key={n.id} n={n} model={model} doc={doc} small={n === target} />)}
              {box && <rect className="ols-area" x={box[0]} y={box[1]} width={box[2]} height={box[3]} />}
            </g>
          </svg>
          <p className="ols-hint" role="status" data-shown={!!hint || undefined}>
            {hint}
          </p>
          <Controls view={view} />
        </div>
        <div
          className="ols-panel"
          role="region"
          aria-label="Fields and checks"
          tabIndex={-1}
          // an error keeps its place, because nothing can be built before it is gone
          data-idle={(!sel.ids.size && !sel.edge && !issues.some((i) => i.severity === 'error')) || undefined}
        >
          {lists && <Doubts doc={doc} list={doubtful} sel={sel} tagOf={tagOf} onGo={(ids, e) => goTo(ids, e, 1.3)} onChange={commit} />}
          <Inspector doc={doc} model={model} ids={sel.ids} edgeId={sel.edge} barHalf={barHalf} onChange={commit} onSay={setSaid} onSelect={(ids, e) => goTo(ids, e ?? null)} />
          {lists && <Remarks issues={issues} model={model} onGo={goTo} />}
        </div>
      </div>
      {carry && (
        <div className="ols-carry" data-over={carry.over || undefined} style={{ left: carry.x, top: carry.y }} aria-hidden="true">
          <PaletteArt type={carry.type} />
        </div>
      )}
    </div>
  );
}
