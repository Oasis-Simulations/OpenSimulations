import { glass, Screen, type V3 } from '@openline3d/scene-kit';
import type { NodeView } from '@openline3d/session';
import type { LoadFacts } from '../shared/facts';
import { drawPanel } from '../shared/screens';
import { drawNotKnown } from '../ups/head';
import { workOf, workPanel } from './running';

/** Display of a machine: its state while supplied, dark without a supply, NOT KNOWN when nobody can tell. */
export function WorkScreen({ view, f, w, h, at }: { view: NodeView | undefined; f: LoadFacts; w: number; h: number; at: V3 }) {
  const work = workOf(view);
  if (work === 'stopped')
    return (
      <mesh position={at} scale={[w, h, 1]} material={glass()}>
        <planeGeometry />
      </mesh>
    );
  const panel = workPanel(view, f);
  return (
    <Screen
      w={w}
      h={h}
      position={at}
      pxPerM={3000}
      k={JSON.stringify([f, panel])}
      draw={(g, W, H) => (work === 'unknown' ? drawNotKnown(g, W, H, f.tag) : drawPanel(g, W, H, f, panel))}
    />
  );
}
