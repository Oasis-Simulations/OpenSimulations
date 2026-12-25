/** Meters, switches and key locks on instrument doors. Drawn round their own middle, z = 0 on the door. */
import type { Model } from '@openline3d/core';
import { bezelMaterial, blackPlastic, brass, brushedSteel, darkSteel, once, type Batch } from '@openline3d/scene-kit';
import * as THREE from 'three';
import type { Display } from './live';
import { lcd, plate, print, RELAY, words } from './prints';
import { batteryRows, meterRows, tripRows } from './readings';
import type { Sheet } from './sheet';

const Z: [number, number, number] = [Math.PI / 2, 0, 0];
export const METER = { w: 0.15, h: 0.15, sw: 0.108, sh: 0.082 } as const;

/** Display of a trip unit: amps, power, and the nominal voltage while it is live. */
export function tripDisplay(id: string, model: Model): Display {
  const nominal = model.nodes.get(id)!.vLoad;
  return { key: `trip|${id}`, id, draw: (v) => lcd(tripRows(v, nominal)) };
}
/** Display of a protection relay on a station battery: tag, amps, power and voltage. */
export function relayDisplay(id: string, model: Model): Display {
  const n = model.nodes.get(id)!;
  return { key: `relay|${id}`, id, draw: (v) => lcd(batteryRows(v, n.vLoad || n.vLine), n.tag) };
}
/** A panel meter on the instrument door of a main or a bus. */
export function meterDisplay(id: string, model: Model, tag: string, battery = false): Display {
  const n = model.nodes.get(id)!;
  return { key: `meter|${id}`, id, draw: (v) => lcd(meterRows(v, n, battery), tag) };
}
export function meter(b: Batch, screens: Sheet, key: string) {
  b.bevel(bezelMaterial(), METER.w, METER.h, 0.016, 0.005, [0, 0, 0.008], undefined, true);
  b.bevel(blackPlastic(), METER.sw + 0.012, METER.sh + 0.012, 0.003, 0.0012, [0, 0.018, 0.017]);
  screens.lay(b, key, METER.sw, METER.sh, [0, 0.018, 0.0195]);
  for (let i = 0; i < 4; i++) b.bevel(blackPlastic(), 0.018, 0.012, 0.005, 0.002, [-0.0405 + i * 0.027, -0.052, 0.0175]);
}
/** The case of a numeric relay with its print and display. */
export function relay(b: Batch, screens: Sheet, key: string) {
  b.bevel(bezelMaterial(), RELAY.w + 0.016, RELAY.h + 0.016, 0.022, 0.005, [0, 0, 0.011], undefined, true);
  print(b, 'relay', [0, 0, 0.0231], RELAY.w);
  b.bevel(blackPlastic(), RELAY.sw + 0.008, RELAY.sh + 0.008, 0.002, 0.0008, [RELAY.sx, RELAY.sy, 0.0238]);
  screens.lay(b, key, RELAY.sw, RELAY.sh, [RELAY.sx, RELAY.sy, 0.026]);
}
/** Row of test switches behind their black cover, which two thumb nuts hold. */
export function testBlock(b: Batch, w = 0.15) {
  b.bevel(blackPlastic(), w + 0.012, 0.06, 0.006, 0.002, [0, 0, 0.003]);
  b.bevel(bezelMaterial(), w, 0.048, 0.036, 0.007, [0, 0, 0.024], undefined, true);
  b.box(darkSteel(), w * 0.62, 0.014, 0.0006, [0, 0, 0.0424]);
  for (const s of [-1, 1]) {
    b.cyl(brushedSteel(), 0.0052, 0.0052, 0.009, 16, [s * w * 0.41, 0, 0.0455], Z);
    b.cyl(blackPlastic(), 0.0022, 0.0022, 0.004, 8, [s * w * 0.41, 0, 0.052], Z);
  }
}
/** White line on the grip of a selector. */
export const mark = () => once('lineup-white-mark', () => new THREE.MeshStandardMaterial({ color: '#eef0f0', roughness: 0.5 }));
/** Rotary control switch. `angle` turns the grip and its white mark, 0 straight up. */
export function controlSwitch(b: Batch, angle = 0) {
  b.bevel(blackPlastic(), 0.056, 0.056, 0.008, 0.003, [0, 0, 0.004]);
  b.cyl(blackPlastic(), 0.017, 0.019, 0.018, 24, [0, 0, 0.017], Z);
  b.push([0, 0, 0.034], [0, 0, angle]);
  b.bevel(blackPlastic(), 0.018, 0.062, 0.018, 0.006, [0, 0.009, 0], undefined, true);
  b.box(mark(), 0.0035, 0.022, 0.0008, [0, 0.025, 0.0094]);
  b.pop();
}
export function keyLock(b: Batch) {
  b.bevel(brass(), 0.032, 0.046, 0.022, 0.004, [0, 0, 0.011], undefined, true);
  b.cyl(brushedSteel(), 0.0095, 0.0095, 0.004, 20, [0, 0.004, 0.024], Z);
  b.box(darkSteel(), 0.0022, 0.009, 0.001, [0, 0.004, 0.0265]);
}

/** Name plate with a thin body. `lines` empty: nothing is drawn. */
export function namePlate(
  b: Batch,
  tags: Sheet,
  lines: readonly string[],
  w: number,
  h: number,
  pos: [number, number, number],
  o: { bg?: string; fg?: string; first?: number } = {},
) {
  const rows = lines.filter(Boolean);
  if (!rows.length) return;
  b.box(plateBack(o.bg), w, h, 0.002, [pos[0], pos[1], pos[2] + 0.001]);
  tags.put(b, JSON.stringify(['plate', rows, w, h, o.bg, o.fg, o.first]), w, h, plate(rows, o), [pos[0], pos[1], pos[2] + 0.0024]);
}
const plateBack = (bg?: string) => (bg && bg !== '#f0f0ea' ? blackPlastic() : brushedSteel());
/** Small engraved plate that says what the part beside it is. It has a body, so that it has an edge. */
export function legend(b: Batch, tags: Sheet, text: string, w: number, h: number, pos: [number, number, number], bg = '#f0f0ea', fg = '#14171a') {
  b.box(plateBack(bg), w, h, 0.0014, [pos[0], pos[1], pos[2] + 0.0007]);
  tags.put(b, JSON.stringify(['legend', text, w, h, bg, fg]), w, h, words(text, bg, fg, 700), [pos[0], pos[1], pos[2] + 0.0024]);
}
