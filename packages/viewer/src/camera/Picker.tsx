/** Pointer to equipment. The same boxes carry the marks and the cameras, so what lights up is what gets selected. */
import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { BuildingElement } from '@openline3d/bim';
import { useSessionStore } from '@openline3d/session';
import { elementUnder } from '../building/under';
import { pick, type Target } from '../space/targets';
import { wallHit } from '../space/sight';
import { useView, type Place } from '../view';
import { viewOf } from '../overlay/tones';
import type { Tag } from '../overlay/Labels';
import { tagAt } from '../overlay/reach';
import { canOperate, onHandle } from './operate';

/** more than this between down and up is a drag; a finger rolls more than a mouse */
const DRAG = { mouse: 5, touch: 12 };
/** a device just selected takes no command for this long, in milliseconds */
const SETTLED = 600;

interface PickerProps {
  place: Place;
  root: HTMLElement;
  /** the tags as they stand in the picture now */
  tags: { readonly current: readonly Tag[] };
  onElement: (e: BuildingElement | null) => boolean;
  onOperate: ((id: string) => void) | null;
}
export function Picker({ place, root, tags, onElement, onOperate }: PickerProps) {
  const view = useView();
  const session = useSessionStore();
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const st = useMemo(
    () => ({
      x: 0,
      y: 0,
      dirty: false,
      down: null as null | { x: number; y: number; moving: boolean; tag: Target | null },
      picked: 0,
      ray: new THREE.Raycaster(),
      ndc: new THREE.Vector2(),
    }),
    [],
  );

  /** The box whose tag is under the pointer. A tag names one item, so a click on it can mean no other. */
  const named = useMemo(
    () =>
      (px: number, py: number): Target | null => {
        const b = gl.domElement.getBoundingClientRect();
        return tagAt(tags.current, px - b.left, py - b.top)?.target ?? null;
      },
    [gl, tags],
  );
  const find = useMemo(
    () =>
      (px: number, py: number): string | null => {
        const b = gl.domElement.getBoundingClientRect();
        st.ndc.set(((px - b.left) / b.width) * 2 - 1, 1 - ((py - b.top) / b.height) * 2);
        camera.updateMatrixWorld();
        st.ray.setFromCamera(st.ndc, camera);
        const o = st.ray.ray.origin.toArray();
        const d = st.ray.ray.direction.toArray();
        const seen =
          view.sight || view.gone.size ? place.targets.filter((t) => (!view.sight || t.room === null || view.sight.has(t.room)) && !view.gone.has(t.host)) : place.targets;
        return pick(seen, o, d, place.building ? Infinity : wallHit(place.space.walls, view.cut, view.doors, o, d))?.target.id ?? null;
      },
    [camera, gl, place, st, view],
  );

  /** Is the pointer, as `find` just left it, on the handle of the selected device? */
  const handle = useMemo(
    () =>
      (id: string | null): boolean => {
        const s = session.getState();
        if (!onOperate || !id || id !== s.selected || view.rig.high || !canOperate(viewOf(s, id))) return false;
        return onHandle(place.targets, id, st.ray.ray.origin.toArray(), st.ray.ray.direction.toArray());
      },
    [onOperate, place, session, st, view],
  );

  useEffect(() => {
    const el = gl.domElement;
    const locked = () => document.pointerLockElement === root;
    const middle = (): [number, number] => {
      const b = el.getBoundingClientRect();
      return [b.left + b.width / 2, b.top + b.height / 2];
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      [st.x, st.y] = locked() ? middle() : [e.clientX, e.clientY];
      st.dirty = true;
      view.invalidate();
    };
    const leave = () => {
      st.dirty = false;
      el.style.cursor = '';
      session.getState().hover(null);
    };
    const down = (e: PointerEvent) => {
      if (e.button === 0 && e.isPrimary) st.down = { x: e.clientX, y: e.clientY, moving: view.rig.moving, tag: named(e.clientX, e.clientY) };
      else st.down = null;
    };
    const up = (e: PointerEvent) => {
      const d = st.down;
      st.down = null;
      if (!d || (!locked() && Math.hypot(e.clientX - d.x, e.clientY - d.y) > (e.pointerType === 'touch' ? DRAG.touch : DRAG.mouse))) return;
      const s = session.getState();
      if (d.tag && !locked()) {
        const { id, host } = d.tag;
        // in a building model the tag speaks for the element it belongs to
        if (place.building && onElement(place.building.elements.find((q) => q.id === host) ?? null)) return;
        if (id !== s.selected) st.picked = performance.now();
        return s.select(id);
      }
      const id = locked() ? find(...middle()) : find(e.clientX, e.clientY);
      // the ray still points where the click went
      if (place.building && onElement(elementUnder(place.building, st.ray))) return;
      // the second half of a double click means the item, not its handle
      if (!d.moving && performance.now() - st.picked > SETTLED && handle(id)) return onOperate!(id!);
      if (id !== s.selected) st.picked = performance.now();
      if (id) s.select(id);
      else if (s.selected && !view.rig.walking) s.select(null);
    };
    el.addEventListener('pointermove', move);
    // with the pointer locked, everything arrives on the pane itself
    const onPane = (f: (e: PointerEvent) => void) => (e: PointerEvent) => {
      if (locked() && e.target === root) f(e);
    };
    const [lockedMove, lockedDown, lockedUp] = [onPane(move), onPane(down), onPane(up)];
    root.addEventListener('pointermove', lockedMove);
    root.addEventListener('pointerdown', lockedDown);
    root.addEventListener('pointerup', lockedUp);
    el.addEventListener('pointerleave', leave);
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    return () => {
      el.removeEventListener('pointermove', move);
      root.removeEventListener('pointermove', lockedMove);
      root.removeEventListener('pointerdown', lockedDown);
      root.removeEventListener('pointerup', lockedUp);
      el.removeEventListener('pointerleave', leave);
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointerup', up);
      if (session.getState().hovered) session.getState().hover(null);
    };
  }, [find, named, handle, onOperate, gl, root, session, st, view, place, onElement]);

  useFrame(() => {
    if (!st.dirty || st.down || view.rig.moving || view.frozen) return;
    st.dirty = false;
    const id = (document.pointerLockElement === root ? null : named(st.x, st.y)?.id) ?? find(st.x, st.y);
    gl.domElement.style.cursor = id ? 'pointer' : '';
    session.getState().hover(id);
  });
  return null;
}
