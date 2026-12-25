/** Mounts parts of the kit without a browser. A frame is drawn only when a test asks for it. */
import type { ReactNode } from 'react';
import { act, createRoot, extend, type RootState } from '@react-three/fiber';
import * as THREE from 'three';
import { fakeCanvas } from '../../equipment/tests/canvas';

export async function stage(first: ReactNode) {
  fakeCanvas();
  extend(THREE as never);
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const canvas = { style: {}, addEventListener() {}, removeEventListener() {} } as unknown as HTMLCanvasElement;
  const gl = { domElement: canvas, shadowMap: {}, render() {}, setSize() {}, setPixelRatio() {} } as unknown as THREE.WebGLRenderer;
  const root = createRoot(canvas);
  await root.configure({ gl, frameloop: 'never', size: { width: 900, height: 600, top: 0, left: 0 } });
  let get!: () => RootState;
  const show = async (node: ReactNode) => void (await act(async () => void (get = root.render(node).getState)));
  await show(first);
  return {
    show,
    meshes(): THREE.Mesh[] {
      const all: THREE.Mesh[] = [];
      get().scene.traverse((o) => void (o instanceof THREE.Mesh && all.push(o)));
      return all;
    },
    frame: () => get().advance(1 / 60, true),
    end: async () => void (await act(async () => root.unmount())),
  };
}
/** How often each of these was disposed. */
export function disposals(...of: { addEventListener(type: 'dispose', f: () => void): void }[]): number[] {
  const n = of.map(() => 0);
  of.forEach((x, i) => x.addEventListener('dispose', () => n[i]!++));
  return n;
}
