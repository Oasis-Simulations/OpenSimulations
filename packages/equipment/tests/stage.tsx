/** Puts one unit on a stage without a browser, with a session behind it. A frame is drawn only when a test asks for it. */
import { act, createRoot, extend, type RootState } from '@react-three/fiber';
import * as THREE from 'three';
import type { OneLine, PlacedUnit } from '@openline3d/core';
import type { EquipmentUnit } from '@openline3d/scene-kit';
import { createSession, SessionProvider, type Session } from '@openline3d/session';
import { fakeCanvas } from './canvas';

export interface Stage {
  session: Session;
  scene: THREE.Scene;
  /** what React reported instead of a picture */
  errors: unknown[];
  /** change the plant, a feed or the document, and let the model follow */
  change(what: (s: ReturnType<Session['getState']>) => void): Promise<void>;
  /** frames of a 60th of a second */
  frames(n: number): void;
  end(): Promise<void>;
}
export async function stage({ spec, Model }: EquipmentUnit, doc: OneLine, ids: string[]): Promise<Stage> {
  fakeCanvas();
  extend(THREE as never);
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const session = createSession(doc);
  const canvas = { style: {}, addEventListener() {}, removeEventListener() {} } as unknown as HTMLCanvasElement;
  const gl = { domElement: canvas, shadowMap: {}, render() {}, setSize() {}, setPixelRatio() {} } as unknown as THREE.WebGLRenderer;
  const root = createRoot(canvas);
  await root.configure({ gl, frameloop: 'never', size: { width: 900, height: 600, top: 0, left: 0 } });
  const errors: unknown[] = [];
  let get!: () => RootState;
  const show = () => {
    const { model } = session.getState();
    const unit = { ...spec.resolve({ model, ids }), key: 'u', kind: spec.kind, ids, tag: model.nodes.get(ids[0]!)!.tag, pos: [0, 0, 0], rotY: 0, room: 'r' } as PlacedUnit;
    get = root.render(
      <SessionProvider session={session}>
        <Model unit={unit} />
      </SessionProvider>,
    ).getState;
  };
  const follow = async (what: () => void) => {
    const { reportError } = globalThis;
    globalThis.reportError = (e) => void errors.push(e);
    try {
      await act(async () => what());
    } catch (e) {
      errors.push(e);
    } finally {
      globalThis.reportError = reportError;
    }
  };
  await follow(show);
  let now = 0;
  return {
    session,
    scene: get().scene,
    errors,
    change: (what) =>
      follow(() => {
        what(session.getState());
        show();
      }),
    frames(n) {
      for (let i = 0; i < n; i++) get().advance((now += 1 / 60), true);
    },
    end: () => follow(() => root.unmount()),
  };
}
