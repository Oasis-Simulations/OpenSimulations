/** What the hands do: drag, wheel and keys, for the view from above and for the walk. */
import { useEffect, type ComponentRef, type RefObject } from 'react';
import { useThree } from '@react-three/fiber';
import type { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { walkable, type Space } from '../space/space';
import { useView, type CameraCommands } from '../view';
import { EYE, moveWithin } from './walk';

const clamp = THREE.MathUtils.clamp;
export const MOVES: Readonly<Record<string, [number, number]>> = { KeyW: [1, 0], ArrowUp: [1, 0], KeyS: [-1, 0], ArrowDown: [-1, 0], KeyA: [0, -1], KeyD: [0, 1] };
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

export interface InputProps {
  root: HTMLElement;
  camera: THREE.PerspectiveCamera;
  controls: RefObject<ComponentRef<typeof OrbitControls> | null>;
  me: { yaw: number; keys: Set<string>; zoomed: boolean };
  api: { commands: CameraCommands };
  space(): Space;
  walking(): boolean;
  leaveWalk(): void;
}

export function useInput(props: InputProps): void {
  const view = useView();
  const gl = useThree((s) => s.gl);
  const { root } = props;
  useEffect(() => {
    // the functions look up what is true at the time of the event, so the first ones do for good
    const { camera, controls, me, api, space, walking, leaveWalk } = props;
    let drag: { id: number; x: number; y: number } | null = null;
    const down = (e: PointerEvent) => {
      if (e.target !== gl.domElement) return;
      api.commands.stop();
      view.framed = null;
      view.wake();
      quietFocus(root);
      if (walking() && !drag) {
        drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
        gl.domElement.setPointerCapture(e.pointerId);
      }
    };
    const move = (e: PointerEvent) => {
      if (document.pointerLockElement === root) return void (walking() && api.commands.look(-e.movementX * 0.0022, -e.movementY * 0.0022));
      if (!drag || drag.id !== e.pointerId) return;
      // the picture follows the hand, one to one at the middle of the view
      const k = (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, gl.domElement.clientHeight);
      if (walking()) api.commands.look((e.clientX - drag.x) * k, (e.clientY - drag.y) * k);
      drag.x = e.clientX;
      drag.y = e.clientY;
    };
    const up = (e: PointerEvent) => {
      if (drag?.id === e.pointerId) drag = null;
      view.wake(1500);
    };
    const wheel = (e: WheelEvent) => {
      if (e.target !== gl.domElement) return;
      api.commands.stop();
      view.framed = null;
      view.wake();
      if (!walking()) return void (me.zoomed = true);
      e.preventDefault();
      const { x, y, z } = camera.position;
      const { bounds, blockers } = walkable(space(), x, z, y - EYE);
      const k = clamp(-e.deltaY * (e.deltaMode === 1 ? 16 : 1), -120, 120) * 0.004;
      const s = moveWithin(x, z, -Math.sin(me.yaw) * k, -Math.cos(me.yaw) * k, bounds, blockers);
      camera.position.x = s.x;
      camera.position.z = s.z;
    };
    const key = (e: KeyboardEvent) => {
      // walking also works before the first click, as long as the keys belong to nothing else
      const mine = e.target instanceof Node && (root.contains(e.target) || (walking() && e.target === document.body));
      if (!mine || typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (walking()) {
        const known = e.code in MOVES || e.code === 'ArrowLeft' || e.code === 'ArrowRight' || e.code === 'KeyQ' || e.code === 'KeyE' || e.key === 'Shift';
        if (known) {
          api.commands.stop();
          me.keys.add(e.key === 'Shift' ? 'Shift' : e.code);
        } else if (e.key === 'Escape' && document.pointerLockElement !== root) leaveWalk();
        else if (e.code === 'KeyL') void root.requestPointerLock?.();
        else return;
      } else {
        const c = controls.current;
        if (!c) return;
        const turn: Record<string, () => void> = {
          ArrowLeft: () => c.setAzimuthalAngle(c.getAzimuthalAngle() - 0.16),
          ArrowRight: () => c.setAzimuthalAngle(c.getAzimuthalAngle() + 0.16),
          ArrowUp: () => c.setPolarAngle(c.getPolarAngle() - 0.1),
          ArrowDown: () => c.setPolarAngle(c.getPolarAngle() + 0.1),
          '+': () => zoom(0.84),
          '=': () => zoom(0.84),
          '-': () => zoom(1.19),
        };
        const run = turn[e.key];
        if (!run) return;
        api.commands.stop();
        view.framed = null;
        run();
      }
      e.preventDefault();
      view.wake();
    };
    const zoom = (k: number) => {
      const c = controls.current!;
      me.zoomed = true;
      camera.position.sub(c.target).multiplyScalar(k).add(c.target);
    };
    const keyUp = (e: KeyboardEvent) => me.keys.delete(e.key === 'Shift' ? 'Shift' : e.code);
    const clear = () => me.keys.clear();
    const tab = (e: KeyboardEvent) => e.key === 'Tab' && root.removeAttribute('data-pointer');
    // before the orbit controls see them, so that a drag that ends a flight already turns the view
    root.addEventListener('pointerdown', down, true);
    root.addEventListener('pointermove', move);
    root.addEventListener('pointerup', up);
    root.addEventListener('pointercancel', up);
    root.addEventListener('wheel', wheel, { capture: true, passive: false });
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', keyUp);
    window.addEventListener('keydown', tab, true);
    window.addEventListener('blur', clear);
    root.addEventListener('blur', clear);
    return () => {
      root.removeEventListener('pointerdown', down, true);
      root.removeEventListener('pointermove', move);
      root.removeEventListener('pointerup', up);
      root.removeEventListener('pointercancel', up);
      root.removeEventListener('wheel', wheel, { capture: true });
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', keyUp);
      window.removeEventListener('keydown', tab, true);
      window.removeEventListener('blur', clear);
      root.removeEventListener('blur', clear);
    };
  }, [gl, root, view]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** The keys go to the pane. The focus ring is for people who came here with the keyboard. */
export function quietFocus(root: HTMLElement) {
  if (!root.contains(document.activeElement)) root.setAttribute('data-pointer', '');
  root.focus({ preventScroll: true });
}
export const grow = (b: { x0: number; z0: number; x1: number; z1: number }, m: number) => ({ x0: b.x0 - m, z0: b.z0 - m, x1: b.x1 + m, z1: b.z1 + m });
