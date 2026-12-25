/** Lug butterfly valve in an upright pipe: with a lever, or on large sizes with a gear box and hand wheel. */
import * as THREE from 'three';
import { blackPlastic, brushedSteel, darkSteel, type Batch, type V3 } from '@openline3d/scene-kit';
import { along, studs } from '../shared/piping';
import { conduit } from '../shared/steelwork';
import { RIM, WHEEL, WHEEL_REACH } from './reach';

/** The stem points to +z and the wheel to +x. `t` is the face to face length. */
export function valve(b: Batch, body: THREE.Material, [x, y, z]: V3, od: number, t: number, neck: number, geared: boolean) {
  b.cyl(body, od * 0.4, od * 0.4, t * 0.96, 30, [x, y, z]);
  // lugs round the body, one for each bolt of the flanges
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * Math.PI * 2;
    b.cyl(body, od * 0.075, od * 0.075, t * 0.9, 12, [x + Math.cos(a) * od * 0.42, y, z + Math.sin(a) * od * 0.42]);
  }
  studs(b, conduit(), [x, y, z], 'y', od * 0.42, 8, od * 0.027, t + od * 0.09);
  const zt = z + od / 2 + neck;
  b.cyl(body, od * 0.085, od * 0.1, neck + od * 0.12, 16, [x, y, zt - (neck + od * 0.12) / 2], along('z'));
  b.bevel(body, od * 0.34, od * 0.34, 0.013, 0.004, [x, y, zt - 0.004]);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.cyl(conduit(), 0.006, 0.006, 0.01, 6, [x + sx * od * 0.13, y + sy * od * 0.13, zt + 0.006], along('z'));
  if (!geared) {
    // the lever lies along the pipe while the valve is open; its catch rides on a notched plate
    const len = Math.max(0.2, od * 0.95);
    b.cyl(blackPlastic(), 0.022, 0.024, 0.024, 20, [x, y, zt + 0.014], along('z'));
    b.bevel(blackPlastic(), 0.024, len, 0.011, 0.004, [x, y + len / 2 - 0.012, zt + 0.022]);
    b.bevel(blackPlastic(), 0.03, len * 0.42, 0.02, 0.008, [x, y + len * 0.79 - 0.012, zt + 0.025]);
    return;
  }
  const g = zt + 0.045;
  const steel = darkSteel();
  b.bevel(steel, 0.115, 0.115, 0.075, 0.016, [x, y, g]);
  b.cyl(steel, 0.05, 0.053, 0.012, 28, [x, y, g + 0.042], along('z'));
  // position pointer on the cover, in line with the pipe: open
  b.box(brushedSteel(), 0.007, 0.06, 0.002, [x, y, g + 0.0492]);
  b.cyl(steel, 0.026, 0.03, 0.05, 20, [x + 0.075, y + 0.022, g], along('x'));
  const wy = y + 0.022;
  b.cyl(brushedSteel(), 0.009, 0.009, 0.09, 12, [x + 0.135, wy, g], along('x'));
  const wx = x + WHEEL_REACH - RIM - 0.002;
  b.torus(blackPlastic(), WHEEL, RIM, [wx, wy, g], [0, Math.PI / 2, 0]);
  b.cyl(blackPlastic(), 0.02, 0.02, 0.018, 18, [wx - 0.006, wy, g], along('x'));
  // dished spokes, from the hub out to the rim
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    b.box(blackPlastic(), 0.008, WHEEL - 0.014, 0.013, [wx - 0.003, wy + Math.cos(a) * (WHEEL / 2 + 0.006), g + Math.sin(a) * (WHEEL / 2 + 0.006)], [a, 0, 0]);
  }
}
