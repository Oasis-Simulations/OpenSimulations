/** Puts the merged copies of the equipment in place for each frame. See batch.ts. */
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useView } from '../view';
import { Merged } from './batch';
import { whenReady } from './programs';

/** wait until the equipment has settled in, in milliseconds */
const CALM = 900;

export function MergedUnits({ root }: { root: RefObject<THREE.Group | null> }) {
  const view = useView();
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const state = useRef<{ merged: Merged | null; ready: boolean; due: number; stop: () => void }>({ merged: null, ready: false, due: 0, stop: () => undefined });
  /** the programs are made for the kind of picture that the effects draw into */
  const target = useMemo(() => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }), []);

  useEffect(() => {
    const s = state.current;
    s.due = performance.now() + CALM;
    view.wake(CALM + 400);
    return () => {
      s.stop();
      s.merged?.dispose();
      s.merged = null;
      s.ready = false;
      target.dispose();
    };
  }, [view, target]);

  useFrame(() => {
    const s = state.current;
    if (!root.current || view.frozen) return;
    const now = performance.now();
    if (s.ready && s.merged!.stale && !view.rig.moving) {
      s.ready = false;
      s.due = now + CALM;
      view.wake(CALM + 400);
    }
    if (!s.ready && s.due && now > s.due) {
      s.due = 0;
      const merged = (s.merged ??= new Merged(root.current));
      merged.build();
      if (!merged.group.children.length) return;
      // make the programs beside the frame, and go on drawing the parts one by one until they are there
      const was = gl.getRenderTarget();
      gl.setRenderTarget(target);
      const materials = gl.compile(merged.group, camera, scene);
      gl.setRenderTarget(was);
      s.stop();
      s.stop = whenReady(
        materials,
        (m) => (gl.properties.get(m) as { currentProgram?: { isReady(): boolean } }).currentProgram,
        () => {
          s.ready = true;
          view.wake(300);
        },
      );
    }
    if (!s.ready) return;
    camera.updateMatrixWorld();
    const px = (2 * Math.tan(THREE.MathUtils.degToRad((camera as THREE.PerspectiveCamera).fov) / 2)) / Math.max(1, size.height * gl.getPixelRatio());
    // a light map needs every part, however small it is from here
    // a turning shaft asks for its own pictures, at their pace; to wake the room for it would draw every frame
    if (s.merged!.swapIn(scene, gl.shadowMap.needsUpdate ? null : camera, px, now / 1000)) view.invalidate();
  }, 0.5);
  useFrame(() => {
    state.current.merged?.swapOut();
  }, 1.5);
  return null;
}
