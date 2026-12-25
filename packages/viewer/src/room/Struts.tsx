/**
 * Two struts behind each unit that hangs on a wall. They come into the picture when that wall is cut
 * away, so that a panel stands on something and never hangs in the air.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { hungOn, type Hung } from '../space/holds';
import { useView, type Place } from '../view';
import { RoomBatch } from './batch';
import { Gone, goesWith } from './gone';
import * as M from './materials';
import { sameLook } from './patch';

const W = 0.041;
function draw(b: RoomBatch, h: Hung, floor: number, steel: ReturnType<typeof M.post>) {
  const { rotY } = h.unit;
  const [c, s] = [Math.cos(rotY), Math.sin(rotY)];
  const at = (x: number, y: number, back: number): [number, number, number] => [h.back[0] + x * c - back * s, y, h.back[1] - x * s - back * c];
  const half = Math.max(0.09, h.width / 2 - 0.07);
  for (const x of [-half, half]) {
    b.box(steel, at(x, (floor + h.hi) / 2, W / 2 + 0.002), [W, h.hi - floor, W], [0, rotY, 0]);
    b.box(steel, at(x, floor + 0.004, W / 2), [0.13, 0.008, 0.13], [0, rotY, 0]);
  }
}
/** Units whose struts are not drawn: the wall behind them stands, or they are not there themselves. */
export function restOnWall(hung: readonly Hung[], cut: readonly number[], gone: ReadonlySet<string>): Set<string> {
  return new Set(hung.filter((h) => (cut[h.wall] ?? Infinity) > h.hi || gone.has(h.unit.key)).map((h) => h.unit.key));
}

export function Struts({ place, cut }: { place: Place; cut: { value: number[] } }) {
  const view = useView();
  const { parts, steel, hidden, hung } = useMemo(() => {
    const hung = hungOn(place.space);
    const hidden = new Gone(place.plan.units);
    const steel = goesWith(sameLook(M.post()), hidden);
    const b = new RoomBatch(hidden);
    for (const h of hung) b.of([h.unit.key, null], () => draw(b, h, place.space.floorAt(h.back[0], h.back[1], h.lo), steel));
    return { parts: b.build(), steel, hidden, hung };
  }, [place]);
  useEffect(
    () => () => {
      parts.forEach((p) => p.geometry.dispose());
      steel.dispose();
      hidden.dispose();
    },
    [parts, steel, hidden],
  );
  const last = useRef<string | null>(null);
  useEffect(() => void (last.current = null), [hidden]);
  useFrame(() => {
    if (!hung.length) return;
    const rest = restOnWall(hung, cut.value, view.gone);
    const key = [...rest].join();
    if (key === last.current) return;
    last.current = key;
    hidden.write(rest);
    view.wake(100);
  });
  return (
    <group name="struts">
      {parts.map((p, i) => (
        <mesh key={i} geometry={p.geometry} material={p.material} receiveShadow />
      ))}
    </group>
  );
}
