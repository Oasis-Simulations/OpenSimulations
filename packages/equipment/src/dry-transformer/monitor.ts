import type { NodeView } from '@openline3d/session';
import type { TransformerProps } from '../transformer';

/** What the monitor of a substation transformer shows. `null`: nobody can tell. */
export interface DryReading {
  /** percent of the self-cooled rating */
  pct: number | null;
  /** of the side of the loads, which is the high-voltage side of a step-up unit */
  amps: number | null;
  /** the fans start above the rating, so without a percent nobody knows whether they run */
  fans: boolean | null;
}

/** The name of the current on the screen. The voltages are in the order of the plate: the side that is fed comes first. */
export const currentName = (p: Pick<TransformerProps, 'vHigh' | 'vLow'>) => (p.vHigh > 0 && p.vLow > p.vHigh ? 'HV CURRENT' : 'LV CURRENT');

/** The percent needs the kVA and no voltage, the current needs the voltage and no kVA. */
export function readMonitor(v: Pick<NodeView, 'kwKnown' | 'loadKnown' | 'pct' | 'amps'> | undefined): DryReading {
  const pct = v?.kwKnown && v.pct !== null ? v.pct : null;
  return { pct: pct === null ? null : Math.round(pct), amps: v?.loadKnown ? Math.round(v.amps) : null, fans: pct === null ? null : pct > 100 };
}
