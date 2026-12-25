/** Runs parts of the scene without a browser and without a graphics card. A frame is drawn only when a test asks for it. */
import { vi } from 'vitest';
import type { ReactNode } from 'react';
import { act, createRoot, extend, type RootState } from '@react-three/fiber';
import * as THREE from 'three';
import { SessionProvider, type Session } from '@openline3d/session';
import { View, ViewContext } from '../src/view';

/** As much of a page element as the camera and the pointer ask of one. */
class Pane extends EventTarget {
  style: Record<string, string> = {};
  clientWidth = 900;
  clientHeight = 600;
  tagName = 'DIV';
  getBoundingClientRect = () => ({ left: 0, top: 0, width: 900, height: 600 });
  getRootNode = () => this;
  ownerDocument = this;
  contains = () => true;
  focus() {}
  setAttribute() {}
  removeAttribute() {}
  setPointerCapture() {}
  releasePointerCapture() {}
}
/** A canvas on which every stroke is taken and none is kept. */
const pen = new Proxy({}, { get: () => () => ({ width: 1, addColorStop() {} }), set: () => true });
export interface Mounted {
  root: HTMLElement;
  canvas: HTMLElement;
  view: View;
  camera: THREE.PerspectiveCamera;
  scene: THREE.Scene;
  show(node: ReactNode): Promise<void>;
  /** draw frames of a 60th of a second */
  frames(n: number): void;
  /** something the hand does on the picture */
  send(to: HTMLElement, type: string, fields?: object): void;
  end(): Promise<void>;
}
export async function mount(session: Session, draw: (m: Pick<Mounted, 'root' | 'view'>) => ReactNode): Promise<Mounted> {
  extend(THREE as never);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('window', Object.assign(new Pane(), { devicePixelRatio: 1 }));
  vi.stubGlobal('document', Object.assign(new Pane(), { pointerLockElement: null, activeElement: null, createElement: () => ({ getContext: () => pen }) }));
  vi.stubGlobal(
    'ImageData',
    class {
      data = [];
    },
  );
  const [canvas, pane] = [new Pane() as unknown as HTMLCanvasElement, new Pane() as unknown as HTMLElement];
  const view = new View();
  const gl = { domElement: canvas, shadowMap: {}, render() {}, setSize() {}, setPixelRatio() {} } as unknown as THREE.WebGLRenderer;
  const root = createRoot(canvas);
  await root.configure({ gl, frameloop: 'never', size: { width: 900, height: 600, top: 0, left: 0 } });
  let get!: () => RootState;
  const show = (node: ReactNode) =>
    act(async () => {
      get = root.render(
        <SessionProvider session={session}>
          <ViewContext.Provider value={view}>{node}</ViewContext.Provider>
        </SessionProvider>,
      ).getState;
    }) as unknown as Promise<void>;
  await show(draw({ root: pane, view }));
  let now = 0;
  return {
    root: pane,
    canvas,
    view,
    camera: get().camera as THREE.PerspectiveCamera,
    scene: get().scene,
    show,
    frames(n) {
      for (let i = 0; i < n; i++) get().advance((now += 1 / 60), true);
    },
    send(to, type, fields = {}) {
      const e = Object.assign(new Event(type, { cancelable: true }), fields);
      Object.defineProperty(e, 'target', { value: canvas });
      to.dispatchEvent(e);
    },
    async end() {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    },
  };
}
