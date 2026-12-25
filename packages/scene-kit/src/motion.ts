// Damped motion for moving parts (breaker flags and handles, doors, keys, covers). Presentation
// only: every pose follows live state or a local view choice, and nothing here writes to the plant.
//
// Heavy parts travel for a second or two and never overshoot; small mechanisms (flags, buttons,
// latches) are fast. The critically damped channel is integrated in closed form, so the motion is
// the same at 30 and 144 fps, and a long frame (a tab that comes back) eases instead of jumping.
//
// Never pass the animated value as a JSX prop (rotation={[target, 0, 0]}).
// A re-render would write the new target straight into the object and the part would snap.
// Set the pose only through `apply`.

import { useLayoutEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';

/** omega of a critically damped channel that is within 1.5 % of a unit move after `seconds`. */
export function settleOmega(seconds: number): number {
  return 7.2 / Math.max(0.03, seconds);
}

/** One critically damped scalar: e(t) = (e0 + (v0 + w e0) t) e^(-w t). */
export class Damped {
  value: number;
  target: number;
  velocity = 0;
  constructor(initial: number) {
    this.value = initial;
    this.target = initial;
  }
  get resting(): boolean {
    return this.value === this.target && this.velocity === 0;
  }
  /** Advance; returns true while the value moves. */
  step(dt: number, omega: number): boolean {
    const e0 = this.value - this.target;
    if (e0 === 0 && this.velocity === 0) return false;
    const t = Math.min(dt, 0.1);
    const c = this.velocity + omega * e0;
    const decay = Math.exp(-omega * t);
    this.value = this.target + (e0 + c * t) * decay;
    this.velocity = (this.velocity - omega * c * t) * decay;
    if (Math.abs(this.value - this.target) < 1e-5 && Math.abs(this.velocity) < 1e-4) {
      this.value = this.target;
      this.velocity = 0;
    }
    return true;
  }
  /** Jump to a value with no motion, as when a unit first appears. */
  snap(v: number) {
    this.value = v;
    this.target = v;
    this.velocity = 0;
  }
  /** A press-and-return bump: with target unchanged, the value leaves by about v/(w e) and comes back. */
  kick(v: number) {
    this.velocity += v;
  }
}

/**
 * An underdamped spring (a tag swinging on its tie, a lever that settles with a little bounce).
 * `hz` natural frequency, `zeta` damping ratio (< 1 overshoots).
 */
export class Spring {
  value: number;
  target: number;
  velocity = 0;
  constructor(initial: number) {
    this.value = initial;
    this.target = initial;
  }
  step(dt: number, hz: number, zeta: number): boolean {
    if (this.value === this.target && this.velocity === 0) return false;
    const w = 2 * Math.PI * hz;
    let t = Math.min(dt, 0.1);
    // semi-implicit Euler in small steps (stable for these stiffnesses)
    while (t > 0) {
      const h = Math.min(t, 1 / 240);
      const a = -w * w * (this.value - this.target) - 2 * zeta * w * this.velocity;
      this.velocity += a * h;
      this.value += this.velocity * h;
      t -= h;
    }
    if (Math.abs(this.value - this.target) < 1e-5 && Math.abs(this.velocity) < 1e-4) {
      this.value = this.target;
      this.velocity = 0;
    }
    return true;
  }
  snap(v: number) {
    this.value = v;
    this.target = v;
    this.velocity = 0;
  }
}

/** One channel for the life of a component: the pose is set at mount and then in every frame in which `step` moves it. */
function useChannel<C extends { value: number; target: number }>(target: number, create: (at: number) => C, step: (c: C, dt: number) => boolean, apply: (v: number) => void): C {
  const channel = useRef<C | null>(null);
  const c = (channel.current ??= create(target));
  c.target = target;
  const fn = useRef(apply);
  fn.current = apply;
  useLayoutEffect(() => {
    fn.current(c.value);
  }, []);
  useFrame((_, dt) => {
    if (step(c, dt)) fn.current(c.value);
  });
  return c;
}

/**
 * Eases one value toward `target` over about `settleSeconds`. `apply(value)` runs once at mount
 * (no animation of history) and then every frame while the value moves.
 */
export function useDamped(target: number, settleSeconds: number, apply: (v: number) => void): Damped {
  return useChannel(
    target,
    (at) => new Damped(at),
    (c, dt) => c.step(dt, settleOmega(settleSeconds)),
    apply,
  );
}

/** As useDamped, for an underdamped spring (`hz`, `zeta`). */
export function useSpring(target: number, hz: number, zeta: number, apply: (v: number) => void): Spring {
  return useChannel(
    target,
    (at) => new Spring(at),
    (c, dt) => c.step(dt, hz, zeta),
    apply,
  );
}
