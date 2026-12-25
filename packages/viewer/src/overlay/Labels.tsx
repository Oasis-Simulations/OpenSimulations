/**
 * Tags over the equipment. They are page elements in one layer over the canvas: sharp at every
 * size, and free of the light in the scene. Each frame places them in order of weight and leaves
 * out the ones that would cover another. A unit has its tag over its top. The tag of a device stands on its
 * own cell or off the lineup with a line, see spot.ts, and never on the cell of its neighbour.
 */
import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { V3 } from '@openline3d/core';
import { useSessionStore, type SessionState } from '@openline3d/session';
import { hintFor } from '../camera/operate';
import { wallHit } from '../space/sight';
import { cableOf } from '../space/cable';
import { MINOR, rayBox, type Target } from '../space/targets';
import { useView, type Place } from '../view';
import { ARROWS, tagBeside } from './reach';
import { FIRST, hasNews, HOVERED, LOCKED, weightOf } from './rank';
import { busyOn } from './busy';
import { aroundOf, asides, cellAt, crownOf, facing, onFace, onPlate, outlineOf, READ, seatOf, spotFor, type Project, type Rect, type Seat } from './spot';
import { tagHtml, type Painted } from './tagText';
import { tagOf, viewOf, type Shown } from './tones';

export interface Tag {
  target: Target;
  el: HTMLDivElement | null;
  /** from the tag to its item, when it stands off */
  lead: HTMLElement | null;
  line: [number, number, number, number] | null;
  view: Shown | null;
  strong: boolean;
  selected: boolean;
  /** what is written now, so that text is only set when it changed */
  key: string;
  hint: string;
  /** the height of the hint, which is part of h */
  hintH: number;
  w: number;
  h: number;
  /** width without the words that come with the pointer */
  rest: number;
  /** middle of the lower edge */
  x: number;
  y: number;
  shown: boolean;
  behind: boolean;
  /** carries the name of its unit */
  named: boolean;
  kind: string | undefined;
  weight: number;
  /** which of the places over its unit it has */
  slot: number;
  /** where the tag of the selected item stood last, measured from the item */
  was: { dx: number; dy: number } | null;
  /** where it stood last on its own cell */
  seat: Pick<Seat, 'u' | 'v'> | null;
  /** the lineup it is in, when it is the bus of one that has the same tag */
  twin: string | null;
}

const blank = (target: Target): Omit<Tag, 'named' | 'kind' | 'twin'> => ({
  target,
  el: null,
  lead: null,
  line: null,
  view: null,
  strong: false,
  selected: false,
  key: '',
  hint: '',
  hintH: 0,
  w: 60,
  h: 20,
  rest: 60,
  x: 0,
  y: 0,
  shown: false,
  behind: false,
  weight: 0,
  slot: 0,
  was: null,
  seat: null,
});

/** One tag for each item: on the body when the item is a unit, on its largest cell when it is a device. */
export function tagged(targets: readonly Target[]): Target[] {
  const mine = new Map<string, Target>();
  for (const t of targets) {
    if (MINOR.has(t.part)) continue;
    const was = mine.get(t.id);
    const better = !was || (t.body !== was.body ? t.body : t.size[0] * t.size[1] > was.size[0] * was.size[1]);
    if (better) mine.set(t.id, t);
  }
  return [...mine.values()];
}

/** Over the unit, then a little beside and above, in tag widths and heights. A tag that is far off gets a line. */
const SLOTS: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.45, 0],
  [-0.45, 0],
  [0, -1.15],
  [0.6, -1.15],
  [-0.6, -1.15],
  [0, -2.3],
  [0, 1.3],
  [1.1, 0],
  [-1.1, 0],
  [0, -3.45],
  [0, -4.6],
];
/** units try the near places; a tag with a lock count, or of a unit that power comes through, tries all of them */
const NEARBY = 6;

export function Labels({ place, on, tags, operable }: { place: Place; on: boolean; tags: { current: Tag[] }; operable: boolean }) {
  const view = useView();
  const session = useSessionStore();
  const size = useThree((s) => s.size);
  const st = useMemo(() => {
    const { model } = session.getState();
    const twin = (id: string) => {
      const n = model.nodes.get(id);
      const a = n?.node.type === 'bus' && n.assembly ? model.assemblies.get(n.assembly) : undefined;
      return a && a.tag === n!.tag ? a.id : null;
    };
    const kinds = new Map(place.plan.units.map((u) => [u.key, u.kind]));
    const list: Tag[] = tagged(place.targets).map((target, i, all) => ({
      ...blank(target),
      named: target.body && all.findIndex((q) => q.body && q.host === target.host) === i,
      kind: kinds.get(target.host),
      twin: twin(target.id),
    }));
    const plates = new Map<string, Target[]>();
    const own = new Map<string, Target[]>();
    for (const t of place.targets) {
      if (t.body || !READ.has(t.part)) continue;
      plates.set(t.host, [...(plates.get(t.host) ?? []), t]);
      own.set(t.id, [...(own.get(t.id) ?? []), t]);
    }
    // one more for the connection that is selected; it goes where that one runs
    const cable: Target = { id: '', host: '', part: 'cable', body: false, center: [0, 0, 0], size: [0, 0, 0], rotY: 0, normal: [0, 1, 0], room: null };
    list.push({ ...blank(cable), named: false, kind: undefined, twin: null });
    return {
      list,
      cable,
      /** what is on the door of a device, read once a camera stands there */
      doors: new Map<Target, ReturnType<typeof busyOn>>(),
      bodies: place.targets.filter((t) => t.body),
      units: new Map(place.targets.filter((t) => t.body).map((t) => [t.host, t])),
      /** the faces of the devices */
      cells: place.targets.filter((t) => t.part === 'cell' && !t.body),
      /** what a person reads on each unit, and of each item */
      plates,
      own,
      outdoor: new Set<string | null>(place.plan.rooms.filter((r) => r.outdoor).map((r) => r.id)),
      order: [...list],
      rects: new Float32Array((list.length + 1) * 4),
      /** the round pad of a touch screen, for as long as a person walks in a pane of this size */
      pad: { key: '', at: null as Rect | null },
      v: new THREE.Vector3(),
      n: 0,
      flying: false,
      /** the one tag that the Tab key goes to; the arrow keys go on from there */
      stop: null as Tag | null,
      o: [0, 0, 0] as V3,
      d: [0, 0, 0] as V3,
    };
  }, [place, session]);
  useEffect(() => {
    tags.current = st.list;
    return () => {
      for (const t of st.list) {
        t.el?.remove();
        t.lead?.remove();
        t.el = t.lead = null;
      }
    };
  }, [st, tags]);

  useEffect(() => {
    const sync = (s: SessionState) => {
      const way = s.selected && s.model.edges.has(s.selected) ? cableOf(place.plan, s.selected) : null;
      if (st.cable.id !== (way ? s.selected : '')) st.list[st.list.length - 1]!.key = '';
      st.cable.id = way ? s.selected! : '';
      if (way) st.cable.center = way.mid;
      const speaks = (t: Tag) => s.selected === t.target.id || s.hovered === t.target.id || hasNews(viewOf(s, t.target.id));
      // a lineup and its bus often have one tag: it stands there once
      const buses = new Map(st.list.flatMap((t) => (t.twin ? [[t.twin, speaks(t)] as const] : [])));
      for (const t of st.list) {
        const v = viewOf(s, t.target.id);
        t.view = v;
        t.selected = s.selected === t.target.id;
        t.strong = t.selected || s.hovered === t.target.id;
        t.weight = weightOf(v, { selected: t.selected, hovered: s.hovered === t.target.id, named: t.named && on, kind: t.kind, size: t.target.size[0] });
        if (t.twin ? !speaks(t) : buses.get(t.target.id) && !speaks(t)) t.weight = -1;
        if (!t.selected) t.was = null;
        if (t.weight < 0) continue;
        t.hint = operable && t.selected ? hintFor(v) : '';
        const key = `${t.strong}|${t.selected}|${t.hint}|${v ? [v.tone, v.lineState, v.loadBackfed, v.position, v.lockCount, v.label, v.color, v.conflict, v.from, v.said, v.stale, v.positionKnown, v.fed?.state, v.fed?.position].join('|') : ''}`;
        if (key === t.key && t.el) continue;
        t.key = key;
        if (!t.el) {
          t.el = document.createElement('div');
          t.el.className = 'ol3d-tag';
          t.el.style.opacity = '0';
          t.el.toggleAttribute('data-off', true);
          t.el.setAttribute('role', 'button');
          t.el.tabIndex = -1;
          view.layer?.append(t.el);
        }
        t.el.innerHTML = tagHtml(tagOf(s.model, t.target.id), v, t.strong, t.hint);
        t.el.dataset.id = t.target.id;
        t.el.setAttribute('aria-pressed', String(t.selected));
        t.el.toggleAttribute('data-strong', t.strong);
        t.w = t.el.offsetWidth;
        if (!t.strong) t.rest = t.w;
        t.h = t.el.offsetHeight;
        // the reason of an interlock takes two lines, and a picture leaves the hint out
        t.hintH = t.hint ? (t.el.querySelector<HTMLElement>('.hint')?.offsetHeight ?? 0) : 0;
      }
      view.wake(300);
    };
    sync(session.getState());
    return session.subscribe((s, p) => {
      if (s.views !== p.views || s.groups !== p.groups || s.edges !== p.edges || s.selected !== p.selected || s.hovered !== p.hovered) sync(s);
    });
  }, [session, st, on, view, operable, place]);

  // the keyboard: one stop for the Tab key, the arrow keys go from tag to tag
  useEffect(() => {
    const { layer } = view;
    if (!layer) return;
    const mine = (e: Event) => st.list.find((t) => t.el === e.target);
    const enter = (e: FocusEvent) => {
      const t = mine(e);
      if (!t) return;
      if (st.stop?.el) st.stop.el.tabIndex = -1;
      t.el!.tabIndex = 0;
      st.stop = t;
      session.getState().hover(t.target.id);
    };
    const leave = (e: FocusEvent) => {
      const t = mine(e);
      if (t && session.getState().hovered === t.target.id) session.getState().hover(null);
    };
    const key = (e: KeyboardEvent) => {
      const t = mine(e);
      if (!t || e.ctrlKey || e.metaKey || e.altKey) return;
      const way = ARROWS[e.key];
      if (way) tagBeside(st.list, t, way)?.el?.focus({ preventScroll: true });
      else if (e.key === 'Enter' || e.key === ' ') session.getState().select(t.target.id);
      else if (e.key === 'Escape') layer.parentElement?.focus({ preventScroll: true });
      else return;
      // the same keys turn the camera when the pane itself has the focus
      e.preventDefault();
      e.stopPropagation();
    };
    layer.addEventListener('focusin', enter);
    layer.addEventListener('focusout', leave);
    layer.addEventListener('keydown', key);
    return () => {
      layer.removeEventListener('focusin', enter);
      layer.removeEventListener('focusout', leave);
      layer.removeEventListener('keydown', key);
    };
  }, [session, st, view]);

  useFrame(({ camera, scene }) => {
    const { order, rects, v } = st;
    if (view.frozen) return;
    st.n++;
    camera.updateMatrixWorld();
    const { rig } = view;
    const inside = !rig.high;
    // the place that was right half way there is seldom the best one on arrival, and the same view
    // shows the same tags whichever way the camera came
    if (st.flying && !rig.moving)
      for (const t of st.list) {
        t.was = t.seat = null;
        t.slot = 0;
        t.shown = false;
      }
    st.flying = rig.moving;
    // a shown tag weighs a little more, so two that compete do not take turns
    order.sort((a, b) => b.weight + (b.shown ? 6 : 0) - a.weight - (a.shown ? 6 : 0));
    const project: Project = (p) => {
      v.set(...p).project(camera);
      return v.z < 1 ? [(v.x * 0.5 + 0.5) * size.width, (0.5 - v.y * 0.5) * size.height] : null;
    };
    // a person in a room reads the tags of that room; the ones behind its walls would lie on its gear
    const here = inside && !place.building ? (rig.walking ? rig.room : (place.space.roomAt(rig.target.x, rig.target.z)?.id ?? null)) : undefined;
    const near = (room: string | null) => here === undefined || room === null || room === here || (st.outdoor.has(room) && (here === null || st.outdoor.has(here)));
    // reading a door takes a moment, so it is one door a frame, and none on the way
    let reads = rig.moving ? 0 : 1;
    const doorOf = (t: Target) => {
      const had = st.doors.get(t);
      if (had || t.body || reads < 1) return had;
      const unit = scene.getObjectByName('units')?.children[place.plan.units.findIndex((u) => u.key === t.host)];
      if (!unit?.visible) return undefined;
      reads--;
      const on = busyOn(unit, t);
      st.doors.set(t, on);
      view.wake(100);
      return on;
    };
    const eye: V3 = [camera.position.x, camera.position.y, camera.position.z];
    const outlines = (of: ReturnType<typeof busyOn>) => of.map((q) => outlineOf(q, false, project)).filter((r) => r !== null);
    let used = 0;
    // a tag under the pad cannot be read, and a finger on the pad would not reach it
    const pad = `${rig.walking} ${size.width} ${size.height}`;
    if (st.pad.key !== pad) {
      const el = rig.walking ? view.layer?.parentElement?.querySelector<HTMLElement>('.ol3d-stick') : null;
      // on the way into the walk the pad may not stand there yet
      if (!rig.walking || el) st.pad = { key: pad, at: el?.offsetWidth ? [el.offsetLeft, el.offsetTop, el.offsetLeft + el.offsetWidth, el.offsetTop + el.offsetHeight] : null };
    }
    if (st.pad.at) rects.set(st.pad.at, used++ * 4);
    const free = (r: readonly [number, number, number, number]) => {
      for (let k = 0; k < used * 4; k += 4) if (r[0] < rects[k + 2]! && r[2] > rects[k]! && r[1] < rects[k + 3]! && r[3] > rects[k + 1]!) return false;
      return true;
    };
    const chipAt = (t: Tag, x: number, y: number): Rect => [x - t.w / 2 - 3, y - t.h - 3, x + t.w / 2 + 3, y + 3];
    /** A device off its cell: over, beside or under its lineup, with a line. */
    const standOff = (t: Tag): boolean => {
      const own = outlineOf(t.target, false, project);
      const body = st.units.get(t.target.host);
      const all = body && outlineOf(body, true, project);
      if (!own || !all) return false;
      const spots = asides(t.w, t.h, own, all);
      for (let k = 0; k < spots.length; k++) {
        const slot = k === 0 ? Math.min(t.slot, spots.length - 1) : k <= t.slot ? k - 1 : k;
        const [x, y] = spots[slot]!;
        const r = chipAt(t, x, y);
        if (r[0] < 3 || r[1] < 3 || r[2] > size.width - 3 || r[3] > size.height - 3 || !free(r)) continue;
        t.slot = slot;
        t.x = x;
        t.y = y;
        return true;
      }
      return false;
    };
    /** The best place that is left near the camera, for the tags that must not be missing. */
    const squeeze = (t: Tag, busy?: Rect[]) => {
      const around = aroundOf(t.target, place.targets, eye, project, size);
      if (!around) return null;
      if (!t.target.body) around.busy = busy;
      for (let k = 0; k < (t.selected ? (st.pad.at ? 1 : 0) : used) * 4; k += 4) around.read.push([rects[k]!, rects[k + 1]!, rects[k + 2]!, rects[k + 3]!]);
      const s = spotFor(t.w, t.h, around, t.was);
      t.was = { dx: s.x - around.own[0], dy: s.y - around.own[1] };
      t.x = s.x + t.w / 2;
      t.y = s.y + t.h;
      return { lead: s.lead, own: around.own };
    };
    for (let i = 0; i < order.length; i++) {
      const t = order[i]!;
      if (!t.el) continue;
      let alpha = 0;
      let line: Tag['line'] = null;
      const { target } = t;
      const [cx, cy, cz] = target.center;
      const dx = cx - camera.position.x;
      const dy = cy - camera.position.y;
      const dz = cz - camera.position.z;
      const seen = t.selected || (!view.gone.has(target.host) && (!view.sight || target.room === null || view.sight.has(target.room)) && near(target.room));
      if (t.weight >= 0 && seen) {
        const top = crownOf(target, project, inside ? 0 : t.h + 8);
        const ahead = top && top[0] > -20 && top[0] < size.width + 20 && top[1] < size.height + 20 && top[1] > -size.height;
        // near the camera the tag of the selection takes care of what it lies on
        const device = !target.body && target !== st.cable;
        const face = device && ahead ? outlineOf(target, false, project) : null;
        const door = face && ((t.selected && inside) || (face[2] - face[0] > t.w && face[3] - face[1] > t.h)) ? doorOf(target) : undefined;
        const put = t.selected && inside && ahead && target !== st.cable ? squeeze(t, door && outlines(door)) : null;
        if (put) {
          alpha = 1;
          if (put.lead) line = leader(t, put.own);
        } else if (ahead) {
          // the middle of the cell, or the spot on it where the tag stands
          const at = device ? onFace(target, t.seat?.u ?? 0, t.seat?.v ?? 0) : ([cx, cy + target.size[1] / 2 - 0.1, cz] as const);
          alpha = t.weight >= 1500 || !inside ? 1 : 1 - THREE.MathUtils.smoothstep(Math.hypot(dx, dy, dz), 13, 21);
          if (inside && !place.building && (st.n + i) % 5 === 0) {
            st.o[0] = camera.position.x;
            st.o[1] = camera.position.y;
            st.o[2] = camera.position.z;
            st.d[0] = at[0] - camera.position.x;
            st.d[1] = at[1] - camera.position.y;
            st.d[2] = at[2] - camera.position.z;
            t.behind =
              !t.selected &&
              (wallHit(place.space.walls, view.cut, view.doors, st.o, st.d) < 0.98 || st.bodies.some((b) => b.host !== target.host && (rayBox(b, st.o, st.d) ?? 9) < 0.97));
          }
          if (inside && t.behind) alpha = 0;
          if (inside && !t.selected && target.body && alpha > 0) {
            const chip = [top[0] - t.w / 2, top[1] - t.h, top[0] + t.w / 2, top[1]] as const;
            if (
              onPlate(chip, st.plates.get(target.host) ?? [], eye, project) ||
              cellAt(
                top[0],
                top[1] - t.h / 2,
                st.cells.filter((c) => c.room === target.room && !view.gone.has(c.host)),
                eye,
                project,
              )
            )
              alpha = 0;
          }
          // over the edge of the pane there is only its own gear to lie on
          if (inside && !device && !t.strong && t.weight < LOCKED && top[1] < t.h + 8) alpha = 0;
          if (device && alpha > 0) {
            const seat = door && facing(target, eye) ? seatOf(t.w, t.h, target, [...(st.own.get(target.id) ?? []), ...door], project, size, t.seat) : null;
            if (seat && free(chipAt(t, seat.x, seat.y + t.h / 2))) {
              t.seat = seat;
              t.x = seat.x;
              t.y = seat.y + t.h / 2;
            } else {
              t.seat = null;
              // what only repeats the model can be left out: the panel, the lineup and the marks on the door say it too
              const must = t.strong || hasNews(t.view);
              const off = must && standOff(t);
              const left = must && !off && inside ? squeeze(t, door && outlines(door)) : null;
              if (!off && !left) alpha = 0;
              else line = leader(t, left?.own ?? face!);
            }
          } else if (alpha > 0) {
            const locked = !!t.view && t.view.lockCount > 0;
            const tries = locked || (!inside && t.weight >= FIRST) ? SLOTS.length : inside ? 1 : NEARBY;
            let found = false;
            for (let k = 0; k < tries && !found; k++) {
              // first where it is now, so that it does not jump while the camera turns
              const slot = k === 0 ? Math.min(t.slot, tries - 1) : k <= t.slot ? k - 1 : k;
              const [sx, sy] = SLOTS[slot]!;
              const x = Math.max(t.w / 2 + 6, Math.min(size.width - t.w / 2 - 6, top[0] + sx * t.rest));
              const y = Math.max(t.h + 8, top[1] + sy * t.h);
              if (!free([x - t.w / 2 - 3, y - t.h - 3, x + t.w / 2 + 3, y + 3])) continue;
              found = true;
              t.slot = slot;
              t.x = x;
              t.y = y;
              if (slot && (t.weight >= LOCKED || slot >= NEARBY)) line = [x, y - t.h / 2, top[0], top[1] + 4];
            }
            if (!found) alpha = 0;
          }
        }
      }
      if (alpha > 0.02) {
        rects.set([t.x - t.w / 2 - 3, t.y - t.h - 3, t.x + t.w / 2 + 3, t.y + 3], used * 4);
        used++;
      }
      t.shown = alpha > 0.02;
      t.line = t.shown ? line : null;
      const s = t.el.style;
      if (t.shown) s.transform = `translate(${t.x.toFixed(1)}px,${t.y.toFixed(1)}px) translate(-50%,-100%)`;
      const a = alpha.toFixed(2);
      if (s.opacity !== a) {
        s.opacity = a;
        // a tag that nobody sees is nothing for the keyboard either
        if (!t.shown && t.el === document.activeElement) view.layer?.parentElement?.focus({ preventScroll: true });
        t.el.toggleAttribute('data-off', !t.shown);
      }
      const z = t.weight >= 3000 ? '3' : '1';
      if (s.zIndex !== z) s.zIndex = z;
      drawLead(t, view.layer);
    }
    const stop = (st.stop?.shown && st.stop) || st.list.find((t) => t.shown && t.selected) || order.find((t) => t.shown) || null;
    if (stop?.el?.tabIndex !== 0) {
      if (st.stop?.el) st.stop.el.tabIndex = -1;
      if (stop?.el) stop.el.tabIndex = 0;
    }
    st.stop = stop;
  }, -2);
  return null;
}

/** From the middle of the tag to the nearest point of its item, a little inside it. */
function leader(t: Pick<Tag, 'x' | 'y' | 'h'>, own: readonly [number, number, number, number]): [number, number, number, number] {
  const [mx, my] = [t.x, t.y - t.h / 2];
  const inset = (a: number, b: number) => Math.min(10, (b - a) / 2);
  const [ix, iy] = [inset(own[0], own[2]), inset(own[1], own[3])];
  return [mx, my, Math.max(own[0] + ix, Math.min(own[2] - ix, mx)), Math.max(own[1] + iy, Math.min(own[3] - iy, my))];
}
function drawLead(t: Tag, layer: HTMLElement | null) {
  if (!t.line) {
    if (t.lead && t.lead.style.opacity !== '0') t.lead.style.opacity = '0';
    return;
  }
  if (!t.lead) {
    t.lead = document.createElement('i');
    t.lead.className = 'ol3d-lead';
    layer?.append(t.lead);
  }
  const [x0, y0, x1, y1] = t.line;
  const s = t.lead.style;
  s.opacity = '1';
  // the line of a unit runs under the other tags, the one of the selection or a lock count over them
  t.lead.toggleAttribute('data-over', t.weight >= HOVERED);
  s.width = `${Math.hypot(x1 - x0, y1 - y0).toFixed(1)}px`;
  s.transform = `translate(${x0.toFixed(1)}px,${y0.toFixed(1)}px) rotate(${Math.atan2(y1 - y0, x1 - x0).toFixed(4)}rad)`;
}

/** The tags as they stand now, for a picture. */
export const paintedOf = (tags: readonly Tag[], text: (id: string) => string): Painted[] =>
  tags.map((t) => ({ text: text(t.target.id), view: t.view, strong: t.strong, shown: t.shown, x: t.x, y: t.y, w: t.w, h: t.h - t.hintH, line: t.line }));
