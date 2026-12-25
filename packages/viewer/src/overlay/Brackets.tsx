/** Corner brackets around what is pointed at or selected, drawn like a mark on a drawing. */
import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import type { V3 } from '@openline3d/core';
import { useSessionStore } from '@openline3d/session';
import { findTarget, type Target } from '../space/targets';
import { reducedMotion, useView, type Place } from '../view';

/**
 * Segments of the brackets in the target's own frame: four corners before its front. All of them lie in one
 * plane, also around a whole unit. Marks around all eight corners of a box read as pipes in the room.
 */
export function bracketSegments(t: Pick<Target, 'size' | 'body'>, grow = 0): number[] {
  const m = (t.body ? 0.05 : 0.018) + grow;
  const [x, y, z] = [t.size[0] / 2 + m, t.size[1] / 2 + m, t.size[2] / 2 + m];
  const arm = (v: number) => Math.min(v * 0.5, t.body ? 0.34 : Math.max(0.05, v * 0.3));
  return [-1, 1].flatMap((sx) =>
    [-1, 1].flatMap((sy) => {
      const [cx, cy] = [sx * x, sy * y];
      return [cx, cy, z, cx - sx * arm(x), cy, z, cx, cy, z, cx, cy - sy * arm(y), z];
    }),
  );
}

interface Layer {
  line: LineSegments2;
  material: LineMaterial;
}
function layer(color: string, width: number, opacity: number, through: boolean, order: number): Layer {
  const material = new LineMaterial({ color, linewidth: width, transparent: true, opacity, depthTest: !through, depthWrite: false, toneMapped: false });
  const line = new LineSegments2(new LineSegmentsGeometry(), material);
  line.frustumCulled = false;
  line.renderOrder = order;
  line.visible = false;
  line.raycast = () => undefined;
  line.name = 'marks';
  return { line, material };
}

export function Brackets({ place }: { place: Place }) {
  const view = useView();
  const session = useSessionStore();
  const size = useThree((s) => s.size);
  const sets = useMemo(() => {
    const make = (strong: boolean) => ({
      layers: [
        // a dark line on a light one a pixel wider: flat like ink on paper, and clear on a white door and on a black rack
        layer('#ffffff', strong ? 4 : 2.8, strong ? 0.9 : 0.5, false, 20),
        layer('#12171a', strong ? 2 : 1.2, 1, false, 21),
        layer('#12171a', strong ? 1.4 : 1, strong ? 0.35 : 0.15, true, 19),
      ],
      target: null as Target | null,
      age: 1,
    });
    return { selected: make(true), hovered: make(false) };
  }, []);
  useEffect(
    () => () => {
      for (const s of Object.values(sets))
        for (const l of s.layers) {
          l.line.geometry.dispose();
          l.material.dispose();
        }
    },
    [sets],
  );
  useEffect(() => {
    const put = (set: (typeof sets)['selected'], id: string | null) => {
      const t = id ? (findTarget(place.targets, id) ?? null) : null;
      if (t === set.target) return;
      set.target = t;
      set.age = reducedMotion() ? 1 : 0;
      // around a whole cabinet the marks are never behind something of its own
      set.layers.forEach((l, i) => (l.line.visible = !!t && !(t.body && i === 2)));
      if (t) draw(set.layers, t, 0);
      view.wake(400);
    };
    const sync = () => {
      const s = session.getState();
      put(sets.selected, s.selected);
      put(sets.hovered, s.hovered !== s.selected ? s.hovered : null);
    };
    sync();
    return session.subscribe((s, p) => {
      if (s.selected !== p.selected || s.hovered !== p.hovered) sync();
    });
  }, [session, sets, place, view]);
  useFrame((_, dt) => {
    for (const s of Object.values(sets)) {
      for (const l of s.layers) l.material.resolution.set(size.width, size.height);
      if (!s.target || s.age >= 1) continue;
      s.age = Math.min(1, s.age + Math.min(dt, 0.1) / 0.18);
      const k = 1 - Math.pow(1 - s.age, 3);
      draw(s.layers, s.target, (1 - k) * (s.target.body ? 0.22 : 0.09));
      view.wake(60);
    }
  });
  return <>{Object.values(sets).flatMap((s) => s.layers.map((l) => <primitive key={l.line.uuid} object={l.line} dispose={null} />))}</>;
}
function draw(layers: Layer[], t: Target, grow: number) {
  const back = t.normal[0] * Math.sin(t.rotY) + t.normal[2] * Math.cos(t.rotY) < -0.5;
  const pts = bracketSegments(t, grow);
  for (const l of layers) {
    l.line.geometry.dispose();
    l.line.geometry = new LineSegmentsGeometry();
    l.line.geometry.setPositions(pts);
    l.line.position.set(...(t.center as V3));
    l.line.rotation.set(0, t.rotY + (back ? Math.PI : 0), 0);
  }
}
