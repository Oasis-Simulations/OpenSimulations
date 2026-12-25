/** Pan and zoom. The transform is written to the DOM directly, so moving the sheet renders nothing. */
import { useCallback, useEffect, useMemo, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { FAR_PX, READ } from '@openline3d/layout';

export type Rect = readonly [number, number, number, number];
export interface Eye {
  /** screen = k * sheet + (x, y) */
  k: number;
  x: number;
  y: number;
}
export interface Viewport {
  eye: RefObject<Eye>;
  /** put on the element that takes pointer events */
  bind: {
    onPointerDown(e: ReactPointerEvent): void;
    onPointerMove(e: ReactPointerEvent): void;
    onPointerUp(e: ReactPointerEvent): void;
    onPointerCancel(e: ReactPointerEvent): void;
    onLostPointerCapture(e: ReactPointerEvent): void;
  };
  /** true while the last press was a drag, so a click after it is not a click */
  dragged(): boolean;
  /** true while the view moves, and a moment after */
  moving(): boolean;
  /** the whole sheet; `animate` false when nobody asked for it */
  fit(animate?: boolean): void;
  zoomBy(f: number, at?: readonly [number, number]): void;
  panBy(dx: number, dy: number): void;
  /** see `slideTo`; and closer when the scale is below `zoom` */
  reveal(r: Rect, zoom?: number): void;
  toSheet(clientX: number, clientY: number): [number, number];
  /** called after every change of the view */
  watch(f: (e: Eye) => void): () => void;
}

const MIN = 0.08;
const MAX = 8;
export const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The view that a sheet opens with: the whole page, or on a pane where that is too small to read, the
 * smaller sheet without the legend (`alone`). All four edges of the paper are inside the pane, however
 * large the drawing is.
 */
export function firstView(w: number, h: number, page: Rect, small?: Rect, rail = 0): { eye: Eye; rail: 'side' | 'foot'; alone: boolean } {
  const pad = Math.min(w, h) < 420 ? 6 : 12;
  const into = ([x, y, rw, rh]: Rect, right = 0, foot = 0): Eye => {
    const [rw1, rh1] = [w - right, h - foot];
    const k = Math.min(2, Math.max(1e-4, Math.min((rw1 - 2 * pad) / rw, (rh1 - 2 * pad) / rh)));
    return { k, x: (rw1 - k * rw) / 2 - k * x, y: (rh1 - k * rh) / 2 - k * y };
  };
  // the buttons stand beside the sheet or below it, wherever the sheet can stay larger
  const best = (r: Rect) => {
    const [side, foot] = [into(r, rail), into(r, 0, rail)];
    return side.k >= foot.k ? { eye: side, rail: 'side' as const } : { eye: foot, rail: 'foot' as const };
  };
  const whole = best(page);
  if (whole.eye.k >= READ || !small) return { ...whole, alone: false };
  const only = best(small);
  // a wide pane has room for the legend anyway
  return only.eye.k > 1.05 * whole.eye.k ? { ...only, alone: true } : { ...whole, alone: false };
}

/** The brackets around a selected item have to be seen as well. Every item of a whole sheet is further from the edge than this. */
const SEEN = 5;
/** What of the pane is free of the buttons. */
const freeOf = (w: number, h: number, rail: number, at: string | null): readonly [number, number] => (at === 'foot' ? [w, h - rail] : [w - rail, h]);

/**
 * The view after a rectangle was selected somewhere: the same one, as long as the whole of it can be
 * seen. Otherwise the sheet slides just as far as that needs, with some air, and never changes its scale.
 */
export function slideTo(e: Eye, [x, y, rw, rh]: Rect, w: number, h: number): Eye {
  const pad = Math.min(48, w / 8, h / 8);
  const shift = (a: number, len: number, room: number) => {
    if (a >= SEEN && a + len <= room - SEEN) return 0;
    // larger than the pane: what is seen of it is enough while it fills the middle
    if (len > room - 2 * pad) return a < pad && a + len > room - pad ? 0 : (room - len) / 2 - a;
    return a < pad ? pad - a : room - pad - a - len;
  };
  const dx = shift(e.k * x + e.x, e.k * rw, w);
  const dy = shift(e.k * y + e.y, e.k * rh, h);
  return dx || dy ? { k: e.k, x: e.x + dx, y: e.y + dy } : e;
}

export function useViewport(
  host: RefObject<HTMLElement | null>,
  layer: RefObject<SVGGElement | null>,
  page: Rect,
  opt: {
    pan?: (e: ReactPointerEvent) => boolean;
    /** the sheet that the first view shows when the whole page would be too small to read */
    small?: Rect;
    /** the sheet as it is now, when it has grown beyond `page`: what a person who asks for the whole of it sees */
    grown?: Rect;
    rail?: number;
    /** the scales from which on the sheet has room for more enlarged ratings, smallest first */
    ratings?: readonly number[];
  } = {},
): Viewport {
  const eye = useRef<Eye>({ k: 1, x: 0, y: 0 });
  const watchers = useRef(new Set<(e: Eye) => void>());
  const own = useRef(false);
  const alone = useRef(false);
  /** the legend is there again, because the person moved the sheet. A selection does not count as that */
  const opened = useRef(false);
  /** a person asked for the whole sheet, so a pane of another size shows all of it as well */
  const asked = useRef(false);
  /** nobody has to zoom out further than to the whole sheet, and a very large one needs that much */
  const least = useRef(MIN);
  const drag = useRef({ moved: false, on: false });
  const pointers = useRef(new Map<number, [number, number]>());
  const anim = useRef(0);
  /** where a movement ends that is under way: what is asked for in the meantime starts from there */
  const aim = useRef<Eye | null>(null);
  const rest = useRef<ReturnType<typeof setTimeout>>(undefined);
  const live = useRef({ page, opt });
  live.current = { page, opt };

  const set = useCallback(
    (e: Eye) => {
      eye.current = e;
      layer.current?.setAttribute('transform', `translate(${e.x.toFixed(2)} ${e.y.toFixed(2)}) scale(${e.k.toFixed(4)})`);
      for (const f of watchers.current) f(e);
      // text too small to read is only grey noise, and the slowest thing to paint: the ratings go first
      const far = e.k < 0.2 ? '2' : e.k < READ ? '1' : null;
      if (far !== (host.current?.getAttribute('data-far') ?? null)) {
        if (far) host.current?.setAttribute('data-far', far);
        else host.current?.removeAttribute('data-far');
      }
      const level = far === '1' ? (live.current.opt.ratings ?? []).filter((k) => e.k >= k - 1e-6).length : 0;
      if (String(level || '') !== (host.current?.getAttribute('data-ratings') ?? '')) {
        if (level) host.current?.setAttribute('data-ratings', String(level));
        else host.current?.removeAttribute('data-ratings');
      }
      // the small sheet belongs to the first view only; the legend comes back when a person moves the sheet
      const cut = alone.current && !opened.current;
      if (cut !== (host.current?.hasAttribute('data-alone') ?? false)) host.current?.toggleAttribute('data-alone', cut);
      // the largest a tag may be, in whole sheet units, so that it changes only now and then
      const cap = far === '1' ? String(Math.min(26, Math.round(FAR_PX / e.k))) : '';
      if (far === '1' && cap !== host.current?.style.getPropertyValue('--ols-cap')) host.current?.style.setProperty('--ols-cap', cap);
      // a large sheet drops its small moving marks while the view itself moves
      if (rest.current === undefined) host.current?.setAttribute('data-moving', '');
      clearTimeout(rest.current);
      rest.current = setTimeout(() => {
        rest.current = undefined;
        host.current?.removeAttribute('data-moving');
      }, 160);
    },
    [layer, host],
  );
  const glide = useCallback(
    (to: Eye) => {
      cancelAnimationFrame(anim.current);
      aim.current = null;
      if (calm()) return set(to);
      aim.current = to;
      const from = eye.current;
      const t0 = performance.now();
      const step = (t: number) => {
        const f = Math.min(1, (t - t0) / 260);
        const s = 1 - (1 - f) ** 3;
        set({ k: from.k + (to.k - from.k) * s, x: from.x + (to.x - from.x) * s, y: from.y + (to.y - from.y) * s });
        if (f < 1) anim.current = requestAnimationFrame(step);
        else aim.current = null;
      };
      anim.current = requestAnimationFrame(step);
    },
    [set],
  );

  const api = useMemo<Viewport>(() => {
    const size = () => host.current?.getBoundingClientRect() ?? { width: 0, height: 0, left: 0, top: 0 };
    const goal = (): Eye | null => {
      const { width: w, height: h } = size();
      if (!w || !h) return null;
      const { opt: o, page: first } = live.current;
      const f = firstView(w, h, (asked.current && o.grown) || first, o.small, o.rail);
      alone.current = f.alone;
      least.current = Math.min(MIN, f.eye.k);
      if (o.rail) host.current?.setAttribute('data-rail', f.rail);
      return f.eye;
    };
    const clamp = (k: number) => Math.min(MAX, Math.max(least.current, k));
    const zoomTo = (k: number, cx: number, cy: number) => {
      const e = eye.current;
      const n = clamp(k);
      set({ k: n, x: cx - ((cx - e.x) * n) / e.k, y: cy - ((cy - e.y) * n) / e.k });
    };
    return {
      eye,
      dragged: () => drag.current.moved,
      moving: () => rest.current !== undefined,
      fit: (animate = true) => {
        asked.current ||= animate;
        const e = goal();
        own.current = opened.current = false;
        if (!e) return;
        if (animate) return glide(e);
        cancelAnimationFrame(anim.current);
        aim.current = null;
        set(e);
      },
      zoomBy: (f, at) => {
        const { width, height } = size();
        own.current = opened.current = true;
        cancelAnimationFrame(anim.current);
        aim.current = null;
        zoomTo(eye.current.k * f, at?.[0] ?? width / 2, at?.[1] ?? height / 2);
      },
      panBy: (dx, dy) => {
        own.current = opened.current = true;
        cancelAnimationFrame(anim.current);
        aim.current = null;
        const e = eye.current;
        set({ k: e.k, x: e.x + dx, y: e.y + dy });
      },
      reveal: (r, zoom = 0) => {
        const { width: w, height: h } = size();
        if (!w || !h) return;
        const e = aim.current ?? eye.current;
        if (e.k < zoom) {
          const [x, y, rw, rh] = r;
          const k = Math.min(zoom, Math.max(e.k, (w - 2 * Math.min(48, w / 8)) / rw));
          own.current = true;
          glide({ k, x: w / 2 - k * (x + rw / 2), y: h / 2 - k * (y + rh / 2) });
          return;
        }
        const to = slideTo(e, r, ...freeOf(w, h, live.current.opt.rail ?? 0, host.current?.getAttribute('data-rail') ?? null));
        if (to === e) return;
        own.current = true;
        glide(to);
      },
      toSheet: (cx, cy) => {
        const { left, top } = size();
        const e = eye.current;
        return [(cx - left - e.x) / e.k, (cy - top - e.y) / e.k];
      },
      watch: (f) => {
        watchers.current.add(f);
        f(eye.current);
        return () => watchers.current.delete(f);
      },
      bind: {
        onPointerDown: (e) => {
          drag.current.moved = false;
          if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return;
          pointers.current.set(e.pointerId, [e.clientX, e.clientY]);
          drag.current.on = pointers.current.size > 1 || (live.current.opt.pan?.(e) ?? true);
        },
        onPointerMove: (e) => {
          const last = pointers.current.get(e.pointerId);
          if (!last || !drag.current.on) return;
          const all = [...pointers.current.entries()];
          if (all.length === 1) {
            const [dx, dy] = [e.clientX - last[0], e.clientY - last[1]];
            if (!drag.current.moved && Math.hypot(dx, dy) < 4) return;
            // on the element that has the handlers: an element around it would keep the rest of the drag from them
            if (!drag.current.moved) e.currentTarget.setPointerCapture(e.pointerId);
            drag.current.moved = true;
            api.panBy(dx, dy);
          } else {
            const other = all.find(([id]) => id !== e.pointerId)![1];
            const { left, top } = size();
            const before = Math.hypot(last[0] - other[0], last[1] - other[1]);
            const after = Math.hypot(e.clientX - other[0], e.clientY - other[1]);
            drag.current.moved = true;
            if (before > 0) api.zoomBy(after / before, [(e.clientX + other[0]) / 2 - left, (e.clientY + other[1]) / 2 - top]);
            api.panBy((e.clientX - last[0]) / 2, (e.clientY - last[1]) / 2);
          }
          pointers.current.set(e.pointerId, [e.clientX, e.clientY]);
        },
        onPointerUp: (e) => void pointers.current.delete(e.pointerId),
        onPointerCancel: (e) => void pointers.current.delete(e.pointerId),
        onLostPointerCapture: (e) => {
          // a finger is held by what it touched first: that loses it when the drawing takes it over
          if (e.target === e.currentTarget) pointers.current.delete(e.pointerId);
        },
      },
    };
  }, [host, set, glide]);

  // a wheel listener that may stop the page from scrolling has to be added by hand
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const px = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? r.height : 1;
      // a mouse wheel steps in one direction; two fingers on a trackpad slide in both
      const slides = !e.ctrlKey && !e.metaKey && e.deltaMode === 0 && (e.deltaX !== 0 || (Math.abs(e.deltaY) < 40 && !Number.isInteger(e.deltaY / 10)));
      if (slides) api.panBy(-e.deltaX * px, -e.deltaY * px);
      else api.zoomBy(Math.exp(-Math.max(-160, Math.min(160, e.deltaY * px)) * (e.ctrlKey ? 0.01 : 0.0018)), [e.clientX - r.left, e.clientY - r.top]);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    const ro = new ResizeObserver(() => {
      if (!own.current) api.fit(false);
    });
    ro.observe(el);
    return () => {
      el.removeEventListener('wheel', wheel);
      ro.disconnect();
      cancelAnimationFrame(anim.current);
    };
  }, [host, api]);

  // another page: start from the whole of it
  const key = page.join();
  useEffect(() => {
    asked.current = false;
    api.fit(false);
  }, [api, key]);
  return api;
}
