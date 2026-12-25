/**
 * Where the pipes of a unit end and the pipes of the building go on, in the unit's own frame. The
 * room draws its pipes from here, so they meet the flanges of the model.
 */
import type { Model, PlacedUnit, V3 } from '@openline3d/core';
import { chillerLayout } from '../chiller/spec';
import { driveLayout } from '../pump/spec';
import { PIPE } from '../pump/sizes';

export interface OpenEnd {
  at: V3;
  /** the way the water would leave the unit */
  dir: V3;
  /** bare pipe */
  r: number;
  /** what the pipe is seen in: enamel, black foam, or a white jacket over foam */
  skin: 'bare' | 'foam' | 'jacket';
}
const IN = 0.0254;
const FOAM = 0.019;
const same = (a: V3, b: V3) => a.every((v, i) => Math.abs(v - b[i]!) < 0.002);

/** Empty for a unit without water, and for a model of another make: its flanges are somewhere else. */
export function openEnds(model: Model, unit: Pick<PlacedUnit, 'kind' | 'ids' | 'size'>): OpenEnd[] {
  const id = unit.ids[0]!;
  if (!model.nodes.has(id)) return [];
  if (unit.kind === 'pump') {
    const l = driveLayout(model, id);
    if (l.machine !== 'pump' || !same(l.size, unit.size)) return [];
    const { row, insulated } = l;
    const xs = l.xp + row.CP * IN;
    const skin = insulated ? 'jacket' : 'bare';
    const up = (x: number, z: number, dn: number): OpenEnd => ({ at: [x, l.size[1] - PIPE[dn]!.flange * IN * 0.036, z], dir: [0, 1, 0], r: (PIPE[dn]!.od * IN) / 2, skin });
    return [up(xs - row.Y * IN, l.zs - row.Z * IN, row.dis), up(xs + 0.02 + row.sd.c * IN, l.zs, row.riser)];
  }
  if (unit.kind === 'chiller') {
    const l = chillerLayout(model, id);
    if (!same(l.size, unit.size)) return [];
    const end = -l.size[0] / 2;
    const out: OpenEnd[] = [];
    let y = 0.045;
    for (const cold of [false, true])
      for (const side of [-1, 1]) {
        const skin = cold ? 'foam' : 'bare';
        const over = cold ? FOAM : 0;
        if (l.twin) {
          const r = cold ? l.headE : l.headC;
          y += r + over;
          out.push({ at: [end, y, 0], dir: [-1, 0, 0], r, skin });
          y += r + over + 0.045;
          continue;
        }
        const [r, ys, rs] = cold ? [l.pipeE, l.ye, l.re] : [l.pipeC, l.yc, l.rc];
        const ins = r + over;
        out.push({ at: [l.mouth, ys + side * Math.max(Math.min(rs * 0.965 * 0.86 - ins, rs * 0.5), ins + 0.012), l.zs], dir: [-1, 0, 0], r, skin });
      }
    return out;
  }
  return [];
}
