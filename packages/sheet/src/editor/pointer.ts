/** What a pointer does on the drawing: move items, draw a frame around some, or pull a wire from a dot. */
import { useRef, useState, type PointerEvent } from 'react';
import type { Model, OneLine, SheetLayout } from '@openline3d/core';
import * as edit from '../edit';
import type { Rect, Viewport } from '../viewport';
import type { XY } from './frame';
import { handlesOf, type Handle } from './handles';

/** A wire that has one end so far. */
export type Link = Handle;
type Gesture = { kind: 'move'; at: XY; ids: ReadonlySet<string>; click: string } | { kind: 'area'; at: XY; keep: ReadonlySet<string> } | { kind: 'link'; at: XY; link: Link };

export interface PointerOptions {
  doc: OneLine;
  model: Model;
  layout: SheetLayout;
  /** sheet units per unit of `pos` */
  k: number;
  view: Viewport;
  sel: ReadonlySet<string>;
  /** a kind of item waits for its place: the drawing takes no other gesture */
  busy: boolean;
  /** a drag over free paper selects instead of moving the view */
  area: boolean;
  setArea(on: boolean): void;
  link: (Link & { to: XY; target: string | null }) | null;
  setLink(l: (Link & { to: XY; target: string | null }) | null): void;
  pick(ids: Iterable<string>): void;
  commit(doc: OneLine): void;
  finishLink(l: Link, target: string, at: XY): void;
}

export function usePointer({ doc, model, layout, k, view, sel, busy, area, setArea, link, setLink, pick, commit, finishLink }: PointerOptions) {
  const [drag, setDrag] = useState<{ ids: ReadonlySet<string>; dx: number; dy: number } | null>(null);
  const [box, setBox] = useState<Rect | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const moved = useRef(false);

  /** Nothing comes of the gesture. A wire that waits for its other end after a tap is none, and stays. */
  const drop = () => {
    if (gesture.current?.kind === 'link') setLink(null);
    gesture.current = null;
    setDrag(null);
    setBox(null);
  };
  const onDown = (e: PointerEvent) => {
    view.bind.onPointerDown(e);
    moved.current = false;
    // a second finger: this was the start of a pinch
    if (e.button !== 0 || !e.isPrimary) return drop();
    const at = view.toSheet(e.clientX, e.clientY);
    if (busy || link) return;
    const handle = e.target instanceof Element ? e.target.closest('[data-handle]') : null;
    if (handle) {
      const all = handlesOf(layout.nodes[handle.getAttribute('data-node')!]!, model, doc);
      gesture.current = { kind: 'link', at, link: all[Number(handle.getAttribute('data-handle'))]! };
      return;
    }
    const id = idAt(e.target, 'data-id');
    if (id && !e.shiftKey && (e.pointerType !== 'touch' || sel.has(id))) {
      gesture.current = { kind: 'move', at, ids: sel.has(id) ? sel : new Set([id]), click: id };
      return;
    }
    if (!id && (e.shiftKey || area)) gesture.current = { kind: 'area', at, keep: e.shiftKey ? sel : new Set() };
  };
  /** The gesture under way, unless a key took its item off the drawing in the meantime. */
  const current = () => {
    const g = gesture.current;
    const id = g?.kind === 'move' ? g.click : g?.kind === 'link' ? g.link.id : null;
    if (id !== null && !layout.nodes[id]) drop();
    return gesture.current;
  };
  const onMove = (e: PointerEvent) => {
    view.bind.onPointerMove(e);
    const at = view.toSheet(e.clientX, e.clientY);
    const g = current();
    if (!g) {
      if (link) setLink({ ...link, to: at, target: idUnder(e) });
      return;
    }
    const far = Math.hypot(at[0] - g.at[0], at[1] - g.at[1]) * view.eye.current.k;
    if (!moved.current) {
      if (far < 4) return;
      moved.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      if (g.kind === 'move' && g.ids !== sel) pick(g.ids);
    }
    if (g.kind === 'move') setDrag({ ids: g.ids, ...snapped(layout, model, g, at) });
    else if (g.kind === 'area') setBox([Math.min(at[0], g.at[0]), Math.min(at[1], g.at[1]), Math.abs(at[0] - g.at[0]), Math.abs(at[1] - g.at[1])]);
    else setLink({ ...g.link, to: at, target: idUnder(e) });
  };
  const onUp = (e: PointerEvent) => {
    view.bind.onPointerUp(e);
    const g = current();
    gesture.current = null;
    if (!g) return;
    const at = view.toSheet(e.clientX, e.clientY);
    if (!moved.current) {
      // a tap on a dot: the next tap says where to
      if (g.kind === 'link') {
        setLink({ ...g.link, to: at, target: null });
        moved.current = true;
      }
      return;
    }
    if (g.kind === 'move') {
      const d = snapped(layout, model, g, at);
      setDrag(null);
      commit(edit.moveNodes(doc, g.ids, d.dx / k, d.dy / k));
    } else if (g.kind === 'area') {
      const [x0, y0, x1, y1] = [Math.min(at[0], g.at[0]), Math.min(at[1], g.at[1]), Math.max(at[0], g.at[0]), Math.max(at[1], g.at[1])];
      setBox(null);
      setArea(false);
      pick([
        ...g.keep,
        ...Object.values(layout.nodes)
          .filter((n) => n.x >= x0 && n.x <= x1 && n.y >= y0 && n.y <= y1)
          .map((n) => n.id),
      ]);
    } else {
      const target = idUnder(e);
      if (target) finishLink(g.link, target, at);
      else setLink(null);
    }
  };
  const onCancel = (e: PointerEvent) => {
    view.bind.onPointerCancel(e);
    drop();
  };
  const onLost = (e: PointerEvent) => {
    view.bind.onLostPointerCapture(e);
    // after a release this comes as well, and the gesture is over by then
    if (gesture.current && e.target === e.currentTarget) drop();
  };
  return {
    drag,
    box,
    /** true when the last press was one of these gestures, so a click after it is not a click */
    moved: () => moved.current,
    bind: { onPointerDown: onDown, onPointerMove: onMove, onPointerUp: onUp, onPointerCancel: onCancel, onLostPointerCapture: onLost },
  };
}

export const snap = (v: number) => Math.round(v / 5) * 5;
export const idAt = (t: EventTarget, name: string) => (t instanceof Element ? t.closest(`[${name}]`)?.getAttribute(name) : null) ?? null;
const idUnder = (e: PointerEvent) => {
  const el = document.elementFromPoint(e.clientX, e.clientY);
  return el ? idAt(el, 'data-id') : null;
};

/** How far to move: in line with a connected item when that is close, else on the grid. */
function snapped(layout: SheetLayout, model: Model, g: { at: XY; ids: ReadonlySet<string>; click: string }, at: XY): { dx: number; dy: number } {
  const n = layout.nodes[g.click]!;
  const want: XY = [n.x + at[0] - g.at[0], n.y + at[1] - g.at[1]];
  const near = [...model.incoming.get(n.id)!.map((e) => e.from), ...model.outgoing.get(n.id)!.map((e) => e.to)].filter((x) => !g.ids.has(x)).map((x) => layout.nodes[x]!);
  const to = (i: 0 | 1) => {
    const hit = near.map((o) => (i ? o.y : o.x)).find((v) => Math.abs(v - want[i]) < 6);
    return hit ?? snap(want[i]);
  };
  return { dx: to(0) - n.x, dy: to(1) - n.y };
}
