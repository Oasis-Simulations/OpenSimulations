/**
 * Draws a frame when there is something new to see, see pace.ts. Also counts the work of a whole
 * frame, all passes together.
 */
import { useEffect, useLayoutEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useSessionStore, type SessionState } from '@openline3d/session';
import { Pace } from './pace';
import type { Tier } from './quality';
import { reducedMotion, useView } from './view';

declare global {
  interface Window {
    /** the running scene, for the speed and picture checks; only there when they ask for it */
    __gl?: unknown;
    __openline3dDebug?: boolean;
  }
}

export function Loop({ tier, debug }: { tier: Tier; debug: boolean }) {
  const view = useView();
  const session = useSessionStore();
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const get = useThree((s) => s.get);
  const set = useThree((s) => s.set);
  const st = useMemo(() => ({ flowing: false }), []);
  // The models ask for frames through the same function, so a turning shaft keeps to the pace as well.
  // Before the first effects of the scene, which ask already.
  useLayoutEffect(() => {
    const { invalidate } = get();
    const pace = new Pace(view, () => invalidate());
    set({ invalidate: pace.ask });
    view.invalidate = pace.ask;
    return () => {
      pace.stop();
      set({ invalidate });
      view.invalidate = () => undefined;
    };
  }, [get, set, view]);
  useEffect(() => {
    const was = gl.info.autoReset;
    gl.info.autoReset = false;
    view.wake(3000);
    return () => {
      gl.info.autoReset = was;
    };
  }, [gl, view]);
  useEffect(() => {
    const still = reducedMotion();
    const look = (s: SessionState) => {
      st.flowing = !still && Object.values(s.edges).some((e) => e.flow !== 0);
      view.invalidate();
    };
    look(session.getState());
    return session.subscribe((s, p) => {
      if (s.edges !== p.edges || s.views !== p.views) look(s);
      else if (s.tick !== p.tick) view.invalidate();
    });
  }, [session, st, view]);
  useEffect(() => {
    if (!debug && !window.__openline3dDebug) return;
    const mine = {
      info: view.stats,
      scene,
      camera,
      THREE,
      /** keys of the units that are outlines now: a check that looks along a line has to look past them */
      get aside() {
        return [...view.away];
      },
      /** keys of all units that are not drawn now */
      get gone() {
        return [...view.gone];
      },
    };
    window.__gl = mine;
    return () => {
      if (window.__gl === mine) delete window.__gl;
    };
  }, [scene, camera, view, debug]);
  useFrame(() => gl.info.reset(), -10);
  useFrame(() => {
    // the effects draw the picture themselves; without them it is drawn here
    if (tier === 'low') gl.render(scene, camera);
  }, 1);
  useFrame(() => {
    view.stats.calls = gl.info.render.calls;
    view.stats.triangles = gl.info.render.triangles;
    view.stats.frames++;
    if (!view.frozen && (st.flowing || view.awake)) view.invalidate();
  }, 2);
  return null;
}
