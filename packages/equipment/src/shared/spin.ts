import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';

/**
 * A shaft that follows the plant: it runs up in about two seconds and coasts down in about five.
 * The picture turns much slower than the machine, because a true 1800 rpm shows as a jumping
 * pattern at 60 frames per second. `apply` gets the angle and the share of full speed, and is not
 * called while the shaft stands.
 */
export function useSpin(on: boolean, turnsPerSecond: number, apply: (angle: number, share: number) => void) {
  const s = useRef<{ share: number; angle: number; drawn: boolean } | null>(null);
  if (!s.current) s.current = { share: on ? 1 : 0, angle: 0.4, drawn: false };
  const fn = useRef(apply);
  fn.current = apply;
  useFrame((state, dt) => {
    const c = s.current!;
    if (!on && c.share === 0 && c.drawn) return;
    c.drawn = true;
    const t = Math.min(dt, 0.1);
    // friction takes over at the end of a coast, so the shaft stops instead of creeping for ever
    c.share = on ? Math.min(1, c.share + (1.04 - c.share) * t * 1.9) : Math.max(0, c.share - (c.share * 0.55 + 0.035) * t);
    c.angle = (c.angle + c.share * turnsPerSecond * Math.PI * 2 * t) % (Math.PI * 2);
    fn.current(c.angle, c.share);
    if (c.share > 0) state.invalidate();
  });
}
