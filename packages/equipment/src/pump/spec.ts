import type { Model, PartBox, UnitPort, UnitSpec, V3 } from '@openline3d/core';
import { motorFor, switchFor, type MotorFrame, type SwitchBox } from '../shared/nema';
import { GEARED, valveReach, WHEEL_REACH } from './reach';
import { baseFor, compressorFor, FANS, PIPE, PUMPS, type FanRow, type PumpRow } from './sizes';

const IN = 0.0254;
/** Lifting eyes on a fan housing, and the rim of its side sheets. */
const EYES = 0.055;
const RIM = 0.022;
/** Neck between a butterfly valve and its operator. */
export const valveNeck = (dn: number) => Math.min(PIPE[dn]!.stem * IN * 0.6, 0.12);
export type Machine = 'pump' | 'compressor' | 'fan' | 'motor';

/** Which machine a motor load is. The document may say so; if not, its name and tag do. */
export function machineOf(model: Model, id: string): Machine {
  const n = model.nodes.get(id)!;
  const said = n.node.params?.machine;
  if (said === 'pump' || said === 'compressor' || said === 'fan' || said === 'motor') return said;
  const words = `${n.node.name ?? ''} ${n.tag}`.toLowerCase();
  if (/compress|\bcmp\b|cmp-/.test(words)) return 'compressor';
  if (/\bfans?\b|fan-|blower|exhaust/.test(words)) return 'fan';
  if (n.node.load !== 'motor' || /pump/.test(words)) return 'pump';
  return 'motor';
}

export interface Stand {
  x: number;
  z: number;
  box: SwitchBox;
}
interface Common {
  size: V3;
  hp: number;
  frame: MotorFrame;
}
/** Shaft along x: motor on the left, driven machine on the right. */
export interface ShaftLayout extends Common {
  machine: 'pump' | 'motor';
  row: PumpRow;
  stand: Stand;
  /** shaft height, and its place front to back */
  ys: number;
  zs: number;
  /** end of the motor shaft and of the pump shaft */
  xm: number;
  xp: number;
  base: { x0: number; x1: number; w: number; h: number };
  insulated: boolean;
}
/** Shaft along z: belt drive to the front, air inlet to the rear, outlet to the right. */
export interface FanLayout extends Common {
  machine: 'fan';
  row: FanRow;
  stand: Stand;
  /** shaft, across */
  xs: number;
  /** middle of the housing, front to back */
  zh: number;
}
export interface CompressorLayout extends Common {
  machine: 'compressor';
}
export type DriveLayout = ShaftLayout | FanLayout | CompressorLayout;

/** The stand with its foot plates, or the box itself where that is wider. */
const standWidth = (s: SwitchBox) => Math.max(Math.max(0.28, s.w * 0.78) + 0.12, s.w + 0.004);
/** The disconnect from the foot plates at the back to its handle. */
const STAND_BACK = 0.09;
const standFront = (s: SwitchBox) => s.d + 0.026;

export function driveLayout(model: Model, id: string): DriveLayout {
  const n = model.nodes.get(id)!;
  const machine = machineOf(model, id);
  const kw = n.node.rating?.kw ?? null;
  const v = n.node.rating?.v ?? (n.vLine > 0 ? n.vLine : null);
  const { hp, frame } = motorFor(kw);
  const common = { hp, frame };
  if (machine === 'compressor') {
    const c = compressorFor(kw ?? 11);
    return { ...common, machine, size: [c.l, c.h, c.w] };
  }
  const box = switchFor(kw, v);
  const sw = standWidth(box);
  if (machine === 'fan') {
    const row = FANS.find((r) => frame.D <= r.maxD)!;
    const left = Math.max(row.D * IN + RIM, (row.L * IN) / 2);
    const w = sw + 0.1 + left + row.C * IN;
    const h = Math.max((row.A + row.B) * IN + EYES, 1.7);
    const d = row.BB * IN;
    return { ...common, machine, row, size: [w, h, d], xs: w / 2 - row.C * IN, zh: -d / 2 + row.DD * IN, stand: { x: -w / 2 + sw / 2, z: d / 2 - standFront(box), box } };
  }
  const row = PUMPS.find((r) => frame.D <= r.maxD)!;
  const b = baseFor(frame);
  const pump = machine === 'pump';
  const gap = 1;
  // the pump size here is one of many, so its base grows to carry the feet
  const width = Math.max(b.w, (pump ? row.A : 0) + 3, frame.E * 2 + 5) * IN;
  const baseL = pump ? Math.max(b.l, frame.C + gap + row.CP - 3) : Math.max(b.l * 0.7, frame.C + 18);
  const h = pump ? 1.95 : 1.55;
  // along the shaft, from the end of the base: motor, coupling, pump, suction diffuser
  const suction = (frame.C + 1.5 + gap + row.CP) * IN + 0.02;
  const inlet = suction + row.sd.c * IN;
  const riser = PIPE[row.riser]!;
  const geared = row.riser >= GEARED;
  const long = pump ? Math.max(baseL * IN, suction + row.sd.d * IN - 0.02, inlet + (riser.flange * IN) / 2, geared ? inlet + WHEEL_REACH : 0) : baseL * IN;
  const w = sw + 0.12 + long;
  const x0 = -w / 2 + sw + 0.12;
  const insulated = /chill|hot water|heating|condens/i.test(n.node.name ?? '');
  const pipe = PIPE[row.dis]!;
  // the frame of a large motor is wider than its base
  const beside = Math.max(width / 2, (frame.P * IN) / 2 + 0.006);
  const back = pump ? Math.max(row.Z * IN + Math.max((pipe.flange * IN) / 2, (pipe.od * IN) / 2 + (insulated ? 0.027 : 0)), beside) : beside;
  const reach = pump ? valveReach(riser.flange * IN * 0.94, valveNeck(row.riser), geared) : 0;
  const front = Math.max(beside, frame.AB * IN + 0.006, reach);
  const d = Math.max(back + front, STAND_BACK + standFront(box));
  const zs = -d / 2 + back;
  const base = { x0, x1: x0 + baseL * IN, w: width, h: b.h * IN };
  const xm = x0 + (frame.C + 1.5) * IN;
  return {
    ...common,
    machine: pump ? 'pump' : 'motor',
    row,
    size: [w, h, d],
    stand: { x: -w / 2 + sw / 2, z: d / 2 - standFront(box), box },
    ys: base.h + Math.max(pump ? row.D : 0, frame.D + 0.75) * IN,
    zs,
    xm,
    xp: xm + gap * IN,
    base,
    insulated,
  };
}
/** Centre line of a disconnect on its stand, and the outside of its door. */
export const switchY = (s: SwitchBox, h: number) => Math.min(1.35, h - 0.16 - s.h / 2);

/** Shaft end of the motor of a fan. The motor lies in the base and runs back from here. */
export const fanMotorAt = (l: FanLayout): V3 => [l.xs, 0.07 + l.frame.D * IN, l.size[2] / 2 - 0.103];

export const pumpSpec: UnitSpec = {
  kind: 'pump',
  title: 'Pump or motor driven machine',
  siting: 'floor',
  clearance: { front: 0.9, rear: 0.6, side: 0.6, top: 0.5 },
  rearAccess: false,
  resolve(ctx) {
    const id = ctx.ids[0]!;
    const l = driveLayout(ctx.model, id);
    const { size } = l;
    const [w, h, d] = size;
    const parts: PartBox[] = [{ id, part: 'body', center: [0, h / 2, 0], size }];
    let at: V3;
    if (l.machine === 'compressor') {
      at = [-w / 2 + Math.min(0.3, w * 0.2), h, -d * 0.1];
      const door = (w - 0.03) / (w > 1.5 ? 3 : 2);
      parts.push({ id, part: 'controller', center: [-(w - 0.03 - door) / 2, h * 0.76, d / 2 - 0.01], size: [0.24, 0.2, 0.02] });
      parts.push({ id, part: 'nameplate', center: [(w - 0.03 - door) / 2, h * 0.79, d / 2 - 0.003], size: [0.24, 0.12, 0.006] });
    } else {
      const { x, z, box } = l.stand;
      const y = switchY(box, h);
      // the conduit goes up from the middle of the box
      at = [x - 0.025, h, z + box.d / 2];
      parts.push({ id, part: 'disconnect', center: [x, y, z + 0.02], size: [box.w, box.h, box.d] });
      parts.push({ id, part: 'nameplate', center: [x - 0.025, y + box.h * 0.2, z + 0.02 + box.d / 2], size: [box.w * 0.7, box.w * 0.35, 0.006] });
      const [long, wide] = [l.frame.C * IN, l.frame.P * IN];
      if (l.machine === 'fan') {
        const [mx, my, mz] = fanMotorAt(l);
        parts.push({ id, part: 'motor', center: [mx, my, mz - long / 2], size: [wide, wide, long] });
      } else parts.push({ id, part: 'motor', center: [l.xm - long / 2, l.ys, l.zs], size: [long, wide, wide] });
    }
    const ports: UnitPort[] = (['line', 'load'] as const).map((end) => ({ id, end, at, entry: 'top' }));
    return { size, parts, ports, props: { machine: l.machine, hp: l.hp, frame: l.frame.frame } };
  },
  sources: [
    {
      doc: 'NEMA quick reference chart, motor frame dimensions, ABB wall poster PR2675',
      where: 'Dimensions D, E, 2F, N, P, U, BA, AB',
      url: 'https://library.e.abb.com/public/cf3a80c5c7fd40aab5af7a89fbabbc33/NEMA%20Wall%20Poster_24x36.pdf',
      fact: 'Shaft height, feet, shaft, frame width and terminal box for T-frame motors from 143T to 449T, after NEMA MG 1',
      basis: 'verified',
    },
    {
      doc: 'Power Transmission Engineering, February 2017, motor frame size tables',
      where: 'Table 2',
      url: 'https://ik.imagekit.io/agmamedia/issues/0217/motor-frame-size.pdf',
      fact: 'Frame for each horsepower, totally enclosed fan cooled, 1800 rpm, up to 150 hp. 200 and 250 hp are common practice',
      basis: 'verified',
    },
    {
      doc: 'Pentair Fairbanks Nijhuis 1600 series end suction pumps, December 2018',
      where: 'Pages 8 to 20',
      url: 'https://www.pentair.com/content/dam/extranet/web/nam/fairbanks-nijhuis/commercial/data-sheets/1600-series-end-suction-pumps-technical-data.pdf',
      fact: 'Pump dimensions D, X, Y, Z, A and CP and motor lengths C for 3 to 6 inch discharge',
      basis: 'verified',
    },
    {
      doc: 'Pentair 1500 and 2500 end suction pumps, technical data',
      where: 'Page 13',
      url: 'https://www.pentair.com/content/dam/extranet/web/nam/fairbanks-nijhuis/commercial/data-sheets/Technical%20Data%20-%202500%201500%20End%20Suction%20Pumps.pdf',
      fact: 'Steel base width, length and height by motor frame',
      basis: 'verified',
    },
    {
      doc: 'Armstrong SG suction guide submittal 35.52, October 9, 2025',
      where: 'Pages 1 and 3',
      url: 'https://armstrongfluidtechnology.com/~/media/documents/specifications/submittal-data/suction-guides/35_52_sg_sg_submittal.pdf',
      fact: 'Suction diffuser body, inlet up, end cover and support foot, 4 to 8 inch outlet',
      basis: 'verified',
    },
    {
      doc: 'Bray series 20 and 21 butterfly valves, weights and dimensions',
      where: 'Pages 1 and 2',
      url: 'https://www.bray.com/docs/default-source/specifications/weights-dimensions/series-20-21-weights_dimensions.pdf',
      fact: 'Face to face length and stem height, 3 to 10 inch',
      basis: 'verified',
    },
    {
      doc: 'Siemens Canada enclosed safety switch catalogue',
      url: 'https://assets.new.siemens.com/siemens/assets/api/uuid:6eed9aee-552e-4373-a12c-fa9d2d81d7ec/s03-safety-switches-.pdf',
      where: 'Page 3-13',
      fact: 'Heavy duty 600 V switch enclosures, 60 to 600 A',
      basis: 'verified',
    },
    {
      doc: 'Gardner Denver L07RS to L290RS data sheet',
      where: 'Page 1',
      url: 'https://azure-na-assets.contentstack.com/v3/assets/blt87a221679f131e8d/blt012aa8d3e05362d6/67f90de7db5981093f91075e/GDP-En-Product-specs-oil-lubricated-compressor-LRS-Series.pdf',
      fact: 'Length, width and height of rotary screw compressor packages, 7 to 290 kW',
      basis: 'verified',
    },
    {
      doc: 'Hartzell Bulletin A-147-P, series 03 centrifugal fans',
      url: 'https://www.hartzellairmovement.com/wp-content/uploads/2023/04/Backward-Curved-Centrifugal-Fans-A-147.pdf',
      where: 'Pages 5, 7, 10 and 11',
      fact: 'Housing, shaft height, inlet, base and overall length by wheel size, largest motor frame, belt drive arrangement 10',
      basis: 'verified',
    },
    { doc: 'Common practice', fact: 'Which pump a motor size drives depends on flow and head. The model pairs one common pump size with each motor frame', basis: 'typical' },
  ],
};
