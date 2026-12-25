/**
 * How much the pane draws. The first tier comes from the name of the graphics card; one look at
 * the settled frame time steps down a card that cannot hold about 45 frames a second.
 */
import { useSyncExternalStore } from 'react';
import type { Quality } from './index';

export type Tier = 'high' | 'medium' | 'low';
const SOFTWARE = /swiftshader|llvmpipe|softpipe|basic render/i;
const INTEGRATED = /intel|iris|uhd graphics|hd graphics|mali|adreno|powervr|radeon\(tm\) graphics|radeon graphics|vega \d+ graphics/i;

export function tierOf(renderer: string): Tier {
  return SOFTWARE.test(renderer) ? 'low' : INTEGRATED.test(renderer) ? 'medium' : 'high';
}
export function lower(t: Tier): Tier {
  return t === 'high' ? 'medium' : 'low';
}
export const DPR: Record<Tier, [number, number]> = { high: [1, 1.5], medium: [1, 1], low: [0.75, 0.85] };

export class Tiers {
  tier: Tier = 'high';
  private asked: Quality = 'auto';
  private probed: Tier | null = null;
  private listeners = new Set<() => void>();

  ask(q: Quality): void {
    if (q === this.asked) return;
    this.asked = q;
    this.set(q === 'auto' ? (this.probed ?? 'high') : q);
  }
  probe(renderer: string): void {
    this.probed = tierOf(renderer);
    if (this.asked === 'auto') this.set(this.probed);
  }
  /** a measured frame time in milliseconds; true when the tier changed */
  measured(ms: number): boolean {
    if (this.asked !== 'auto' || ms <= 22 || this.tier === 'low') return false;
    this.probed = lower(this.tier);
    this.set(this.probed);
    return true;
  }
  get automatic(): boolean {
    return this.asked === 'auto';
  }
  private set(t: Tier) {
    if (t === this.tier) return;
    this.tier = t;
    this.listeners.forEach((l) => l());
  }
  readonly subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  };
}
export function useTier(t: Tiers): Tier {
  return useSyncExternalStore(t.subscribe, () => t.tier);
}
