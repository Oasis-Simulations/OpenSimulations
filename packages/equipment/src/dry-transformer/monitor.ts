import type { NodeView } from '@openline3d/session';

/** What the monitor of a substation transformer shows. `null`: nobody can tell. */
export interface DryReading {
  /** percent of the self-cooled rating */
  pct: number | null;
  /** of the low-voltage side */
  amps: number | null;
  /** the fans start above the rating, so without a percent nobody knows whether they run */
  fans: boolean | null;
}

/** The percent needs the kVA and no voltage, the current needs the voltage and no kVA. */
export function readMonitor(v: Pick<NodeView, 'kwKnown' | 'loadKnown' | 'pct' | 'amps'> | undefined): DryReading {
  const pct = v?.kwKnown && v.pct !== null ? v.pct : null;
  return { pct: pct === null ? null : Math.round(pct), amps: v?.loadKnown ? Math.round(v.amps) : null, fans: pct === null ? null : pct > 100 };
}
