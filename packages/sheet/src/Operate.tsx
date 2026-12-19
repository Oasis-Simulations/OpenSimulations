/** The one control that opens and closes a device from the drawing. */
import { useEffect, useRef, type MouseEvent } from 'react';
import { SWITCHING, type Command, type SheetLayout, type SwitchPos } from '@openline3d/core';
import { labelBox } from '@openline3d/layout';
import { useSession, useSessionStore, type NodeView } from '@openline3d/session';
import type { Rect, Viewport } from './viewport';

type Spot = readonly [number, number];

export type Operation = 'open' | 'closed' | 'reset' | 'rack-in';
const NEXT: Readonly<Record<SwitchPos, Operation>> = { closed: 'open', open: 'closed', tripped: 'reset', 'racked-out': 'rack-in' };
const WORD: Readonly<Record<Operation, string>> = { open: 'Open', closed: 'Close', reset: 'Reset', 'rack-in': 'Rack in' };
export const commandOf = (id: string, to: Operation): Command =>
  to === 'reset' ? { cmd: 'switch.reset', id } : to === 'rack-in' ? { cmd: 'switch.rack', id, to: 'in' } : { cmd: 'switch.set', id, to };
/** A click that comes this soon after the selection was meant for the drawing. */
const SETTLE = 500;

/**
 * The next thing that a person can do with a device, or null when the model would refuse it: its position
 * comes from a feed, nobody knows it, or an interlock keeps the device open.
 */
export const nextOf = (v: NodeView | undefined): Operation | null =>
  v?.position && SWITCHING.has(v.type) && v.operate === 'here' && v.positionKnown && !(v.position === 'open' && v.closeRefused) ? NEXT[v.position] : null;

/** Whether an interlock is what keeps a person from closing this device here. */
export const isHeld = (v: NodeView | undefined): boolean => v?.position === 'open' && v.operate === 'here' && v.positionKnown && !!v.closeRefused;

interface Props {
  view: Viewport;
  layout: SheetLayout;
  onAct(id: string, to: Operation): void;
  /** say why this device stays open */
  onWhy(id: string): void;
}
export function Operate(props: Props) {
  const id = useSession((s) => {
    const v = s.selected && props.layout.nodes[s.selected] ? s.views[s.selected] : undefined;
    return nextOf(v) || isHeld(v) ? s.selected : null;
  });
  return id ? <Button key={id} id={id} {...props} /> : null;
}

function Button({ id, view, layout, onAct, onWhy }: Props & { id: string }) {
  const store = useSessionStore();
  const v = useSession((s) => s.views[id]);
  const ref = useRef<HTMLDivElement>(null);
  const since = useRef(0);
  useEffect(() => {
    since.current = performance.now();
    const n = layout.nodes[id]!;
    const all = Object.values(layout.nodes);
    const text = labelBox(n.label);
    return view.watch((e) => {
      const el = ref.current;
      const room = el?.offsetParent;
      if (!el || !room) return;
      const [w, h] = [el.offsetWidth, el.offsetHeight];
      const at = ([x, y, bw, bh]: Rect): Rect => [e.k * x + e.x, e.k * y + e.y, e.k * bw, e.k * bh];
      const box = at(n.box);
      const own = at(text);
      const mid = box[1] + (box[3] - h) / 2;
      const foot = Math.max(box[1] + box[3], own[1] + own[3]) + 8;
      const left: Spot = [box[0] - w - 10, mid];
      // the mark OFF NORMAL of a tie stands under its symbol, 22 units high with its air
      const below: Spot = [box[0] + (box[2] - w) / 2, foot + 22 * e.k];
      const places: Spot[] = n.dir === 'left' || n.dir === 'right' ? [below] : [left, [own[0] + own[2] + 8, mid], [left[0], box[1] - h - 6], [left[0], foot]];
      // it stands over the drawing, so take the place where it hides the least of what others need to read
      const hides = ([x, y]: Spot) => {
        const over = (r: Rect) => x < r[0] + r[2] && r[0] < x + w && y < r[1] + r[3] && r[1] < y + h;
        const out = x < 4 || y < 4 || x + w > room.clientWidth - 4 || y + h > room.clientHeight - 4;
        return (out ? 100 : 0) + all.reduce((c, o) => c + (over(at(o.box)) ? 1 : 0) + (over(at(labelBox(o.label))) ? 2 : 0), 0);
      };
      const [x, y] = places.map((q) => [hides(q), q] as const).reduce((a, b) => (b[0] < a[0] ? b : a))[1];
      const keep = (v: number, size: number, most: number) => Math.round(Math.max(4, Math.min(v, most - size - 4)));
      el.style.transform = `translate(${keep(x, w, room.clientWidth)}px, ${keep(y, h, room.clientHeight)}px)`;
    });
  }, [view, layout, id]);
  const to = nextOf(v);
  const onClick = (e: MouseEvent) => {
    // the second click of a double click, or one that was on its way when the button appeared; a key has no count
    if (e.detail > 1 || (e.detail === 1 && performance.now() - since.current < SETTLE)) return;
    if (store.getState().selected !== id) return;
    if (to) onAct(id, to);
    else onWhy(id);
  };
  if (!v || (!to && !isHeld(v))) return null;
  // no operation, so it does not look like one: the reason is long, and it would hide the drawing around the device
  if (!to)
    return (
      <div className="ols-pinned ols-operate ols-held" ref={ref}>
        <button type="button" onClick={onClick} aria-label={`Why ${v.tag} cannot be closed`} title={v.closeRefused!}>
          Interlocked
        </button>
      </div>
    );
  return (
    <div className="ols-pinned ols-operate" ref={ref}>
      <button type="button" onClick={onClick} aria-label={`${WORD[to]} ${v.tag}`} title={`${WORD[to]} ${v.tag} (O)`}>
        {WORD[to]}
      </button>
    </div>
  );
}
