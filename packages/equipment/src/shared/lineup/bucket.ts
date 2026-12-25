/** Doors of motor control center units: operating handle, pilot devices, small display. */
import { bezelMaterial, blackPlastic, brushedSteel, buttonBlack, darkSteel, lampMaterial, once, type Batch, type V3 } from '@openline3d/scene-kit';
import * as THREE from 'three';
import { mark } from './instruments';
import type { Live } from './live';
import { unknownLens } from '../known';
import { print } from './prints';
import { flagOf, lampsLit } from './readings';
import type { Sheet } from './sheet';

const Z: V3 = [Math.PI / 2, 0, 0];
const grip = () => once('lineup-handle-grip', () => new THREE.MeshStandardMaterial({ color: '#2f3438', roughness: 0.42, metalness: 0.05, envMapIntensity: 0.8 }));
/** Middle of the lever's slot from the middle of its plate, and half its travel. */
const SLOT_X = -0.013;
const THROW = 0.046;

/** Operating handle: the fixed plate. The lever and the flag are drawn from the live state. */
export function handlePlate(b: Batch) {
  b.bevel(blackPlastic(), 0.082, 0.204, 0.01, 0.003, [0, 0, 0.005], undefined, true);
  print(b, 'handle-plate', [0, 0, 0.0112]);
  b.box(darkSteel(), 0.018, 0.15, 0.001, [SLOT_X, 0, 0.0118]);
}
export function handleLive(b: Batch, l: Live) {
  const y = (l.on - 0.5) * 2 * THROW;
  // the lever swings about an axle behind the door, so its tip leans with the throw
  const lean = (0.5 - l.on) * 0.7;
  b.push([SLOT_X, y, 0.012], [lean, 0, 0]);
  b.bevel(brushedSteel(), 0.012, 0.016, 0.03, 0.002, [0, 0, 0.012]);
  b.bevel(grip(), 0.024, 0.07, 0.022, 0.007, [0, 0.004, 0.034], undefined, true);
  b.pop();
  const name = flagOf(l);
  b.bevel(blackPlastic(), 0.082, 0.03, 0.01, 0.0025, [0, 0.12, 0.005]);
  print(b, name, [0, 0.12, 0.0112], 0.074);
}

/** Pilot devices of a starter in a row from the left: three lamps, reset, selector switch. */
const ROW = [0, 0.05, 0.1, 0.15] as const;
const SELECTOR = 0.212;
export const PILOT_W = SELECTOR + 0.03;
export function pilots(b: Batch) {
  const names = ['lamp-run', 'lamp-stop', 'lamp-trip', 'reset'] as const;
  ROW.forEach((x, i) => {
    b.cyl(brushedSteel(), 0.0145, 0.0155, 0.006, 24, [x, 0, 0.003], Z);
    print(b, names[i]!, [x, 0.027, 0.001]);
  });
  b.cyl(buttonBlack(), 0.0105, 0.011, 0.01, 24, [ROW[3], 0, 0.009], Z);
  b.cyl(brushedSteel(), 0.0145, 0.0155, 0.006, 24, [SELECTOR, 0, 0.003], Z);
  b.cyl(buttonBlack(), 0.012, 0.0125, 0.008, 24, [SELECTOR, 0, 0.009], Z);
  b.bevel(buttonBlack(), 0.007, 0.024, 0.012, 0.002, [SELECTOR, 0, 0.018], [0, 0, -0.75]);
  b.box(mark(), 0.0018, 0.01, 0.0008, [SELECTOR + 0.0046, 0.005, 0.0243], [0, 0, -0.75]);
  print(b, 'hoa', [SELECTOR, 0.027, 0.001]);
}
export function pilotLamps(b: Batch, l: Live) {
  const now = lampsLit(l);
  const lens = (x: number, color: string, lit: boolean) => b.cyl(now === 'unknown' ? unknownLens() : lampMaterial(color, lit, 1.05), 0.0095, 0.0108, 0.01, 20, [x, 0, 0.0095], Z);
  lens(ROW[0], '#ff1608', now === 'closed');
  lens(ROW[1], '#00d650', now === 'open');
  lens(ROW[2], '#ff9a00', now === 'tripped');
}
export const MOTOR_LCD = { w: 0.07, h: 0.04 } as const;
export function motorDisplay(b: Batch, screens: Sheet, key: string) {
  b.bevel(bezelMaterial(), 0.094, 0.066, 0.01, 0.003, [0, 0, 0.005]);
  screens.lay(b, key, MOTOR_LCD.w, MOTOR_LCD.h, [0, 0.006, 0.0115]);
  for (let i = 0; i < 4; i++) b.bevel(buttonBlack(), 0.012, 0.007, 0.003, 0.001, [-0.027 + i * 0.018, -0.0235, 0.0107]);
}
