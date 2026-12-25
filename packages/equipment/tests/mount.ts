import { act, createElement, type ReactNode } from 'react';
import { createRoot, extend } from '@react-three/fiber';
import * as THREE from 'three';
import { SessionProvider, type Session } from '@openline3d/session';

/** Put units in a scene that draws nothing. Call `fakeCanvas` first. */
export async function mount(session: Session, children: () => ReactNode) {
  extend(THREE as never);
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const gl = {
    xr: { addEventListener() {}, removeEventListener() {} },
    shadowMap: {},
    render() {},
    setPixelRatio() {},
    setSize() {},
    dispose() {},
    forceContextLoss() {},
    renderLists: { dispose() {} },
  };
  const root = createRoot(document.createElement('canvas'));
  await root.configure({ gl: gl as never, frameloop: 'never', size: { width: 10, height: 10, top: 0, left: 0 } });
  const draw = () => act(async () => void root.render(createElement(SessionProvider, { session, children: children() })));
  await draw();
  return { draw, change: (f: () => void) => act(async () => f()), end: () => act(async () => root.unmount()) };
}
