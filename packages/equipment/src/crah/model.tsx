import { useMemo } from 'react';
import { useNode, useSession } from '@openline3d/session';
import {
  blackPlastic,
  brass,
  brushedSteel,
  built,
  coatedMaterial,
  buttonRed,
  copper,
  filterMedia,
  fitText,
  Parts,
  Pick,
  rubber,
  safetyYellow,
  type Batch,
  type UnitModelProps,
  type V3,
} from '@openline3d/scene-kit';
import { loadFacts, type LoadFacts } from '../shared/facts';
import { along, foam, pipe } from '../shared/piping';
import { drawNameplate } from '../shared/screens';
import { WorkScreen } from '../pump/Panel';
import { labelSheet, tintBox, type LabelSheet } from '../shared/sheet';
import { conduit } from '../shared/steelwork';
import { operatorPanel, paint } from '../ups/hardware';
import { crahDisplay, crahLayout, crahPlate, type CrahLayout } from './spec';

const skin = () => paint('#50565b', 0.5, 0.14, 0.8);
const frame = () => paint('#2e3336', 0.55, 0.14, 0.8);

function labels(f: LoadFacts, l: CrahLayout): LabelSheet {
  const flow = (text: string, up: boolean) => ({
    w: 0.05,
    h: 0.22,
    draw(g: CanvasRenderingContext2D, W: number, H: number) {
      g.fillStyle = '#f2f1ec';
      g.fillRect(0, 0, W, H);
      g.save();
      g.translate(W / 2, H / 2);
      g.rotate(-Math.PI / 2);
      // from here the label lies flat: length H, height W; the left end is the bottom of the pipe
      g.fillStyle = '#1f5fa8';
      const tip = up ? H * 0.46 : -H * 0.46;
      const s = up ? -1 : 1;
      g.beginPath();
      g.moveTo(tip, 0);
      g.lineTo(tip + s * H * 0.06, -W * 0.34);
      g.lineTo(tip + s * H * 0.06, W * 0.34);
      g.fill();
      g.fillStyle = '#15181d';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      fitText(g, text, up ? -H * 0.04 : H * 0.04, W * 0.04, H * 0.74, W * 0.5, 800);
      g.restore();
    },
  });
  return labelSheet(`crah|${l.size.join()}|${JSON.stringify(f)}`, {
    plate: { w: 0.28, h: 0.14, draw: (g, W, H) => drawNameplate(g, W, H, f, 'Computer room air handler', false) },
    supply: flow('Chilled water supply', true),
    ret: flow('Chilled water return', false),
    main: {
      w: 0.12,
      h: 0.022,
      draw(g, W, H) {
        g.fillStyle = '#f0efe9';
        g.fillRect(0, 0, W, H);
        g.fillStyle = '#15181d';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        fitText(g, 'Main disconnect', W / 2, H * 0.55, W * 0.92, H * 0.64, 700);
      },
    },
    volt: {
      w: 0.13,
      h: 0.058,
      draw(g, W, H) {
        g.fillStyle = '#e8721c';
        g.fillRect(0, 0, W, H);
        g.fillStyle = '#111';
        g.fillRect(0, 0, W, H * 0.4);
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillStyle = '#e8721c';
        fitText(g, 'WARNING', W / 2, H * 0.21, W * 0.8, H * 0.3, 800);
        g.fillStyle = '#111';
        fitText(g, f.v ? `${Math.round(f.v)} V inside` : 'Electric shock hazard', W / 2, H * 0.7, W * 0.9, H * 0.36, 800);
      },
    },
  });
}

export function buildCrah(b: Batch, l: CrahLayout, sheet: LabelSheet) {
  const [, h, d] = l.size;
  const { x0, x1, base } = l;
  const s = skin();
  const w = x1 - x0;
  const mid = (x0 + x1) / 2;
  const door = 0.024;
  const zb = d / 2 - door - 0.012;
  const zr = -d / 2 + 0.012;
  const bodyD = zb - zr;
  const mz = (zb + zr) / 2;

  // base frame, set back under the doors, on levelling feet
  b.box(frame(), w - 0.03, base - 0.03, bodyD - 0.03, [mid, (base + 0.03) / 2, mz], undefined, true);
  for (const x of [x0 + 0.06, ...(w > 2 ? [mid] : []), x1 - 0.06])
    for (const z of [zr + 0.06, zb - 0.06]) {
      b.cyl(brushedSteel(), 0.03, 0.034, 0.012, 20, [x, 0.006, z]);
      b.cyl(brushedSteel(), 0.01, 0.01, 0.024, 10, [x, 0.02, z]);
    }
  // carcass
  for (const x of [x0 + 0.01, x1 - 0.01]) b.box(s, 0.02, h - base, bodyD, [x, (h + base) / 2, mz], undefined, true);
  b.box(s, w, h - base, 0.02, [mid, (h + base) / 2, zr + 0.01], undefined, true);
  b.box(s, w - 0.04, 0.02, bodyD - 0.02, [mid, base + 0.01, mz]);
  tintBox(b, '#0b0c0d', w - 0.05, h - base - 0.05, 0.004, [mid, (h + base) / 2, zb + 0.002]);
  // end panels, set on the carcass with a visible joint and screws
  const zs = [mz - (bodyD / 2 - 0.05), mz + (bodyD / 2 - 0.05)];
  b.bevel(s, bodyD - 0.05, h - base - 0.05, 0.004, 0.0015, [x1 + 0.0004, (h + base) / 2, mz], [0, Math.PI / 2, 0]);
  for (const z of zs) for (const f of [0.03, 0.35, 0.65, 0.97]) b.cyl(brushedSteel(), 0.006, 0.0065, 0.003, 8, [x1 + 0.0035, base + (h - base) * f, z], along('x'));
  // rear panels
  const rp = Math.max(2, Math.round(w / 0.9));
  const pw = w / rp - 0.012;
  for (let i = 0; i < rp; i++) {
    const x = x0 + (w / rp) * (i + 0.5);
    b.bevel(s, pw, h - base - 0.03, 0.009, 0.003, [x, (h + base) / 2, zr - 0.0045]);
    for (const e of [-1, 1])
      for (const f of [0.03, 0.35, 0.65, 0.97]) b.cyl(brushedSteel(), 0.0065, 0.006, 0.003, 8, [x + e * (pw / 2 - 0.025), base + (h - base) * f, zr - 0.0104], along('z'));
  }

  // front: doors of full height, held by flush latches at two heights
  const zd = zb + 0.012 + door / 2;
  const face = zb + 0.012 + door;
  const dw = w / l.doors;
  const latch = (x: number, y: number) => {
    b.cyl(blackPlastic(), 0.0135, 0.015, 0.004, 22, [x, y, face + 0.002], along('z'));
    b.cyl(brushedSteel(), 0.0095, 0.0095, 0.002, 20, [x, y, face + 0.0046], along('z'));
    b.box(rubber(), 0.0024, 0.013, 0.0008, [x, y, face + 0.0061]);
  };
  for (let i = 0; i < l.doors; i++) {
    const x = x0 + dw * (i + 0.5);
    b.bevel(s, dw - 0.006, h - base - 0.012, door, 0.004, [x, (h + base) / 2, zd], undefined, true);
    // hinges sit on the side away from the latches, inside the joint
    const free = i === l.doors - 1 ? -1 : 1;
    for (const f of [0.14, 0.5, 0.86]) latch(x + free * (dw / 2 - 0.045), base + (h - base) * f);
  }
  const sc = crahDisplay(l);
  const at = crahPlate(l);
  sheet.put(b, 'plate', [at.x, at.y, face + 0.0014]);
  operatorPanel(b, sc.x, sc.y, sc.w, sc.h, face);
  // main disconnect: a red knob on a yellow plate, without a pointer, because the document has no switch here
  const dy = 1.27;
  b.bevel(safetyYellow(), 0.084, 0.084, 0.006, 0.002, [sc.x, dy, face + 0.003]);
  b.cyl(blackPlastic(), 0.03, 0.033, 0.012, 28, [sc.x, dy, face + 0.012], along('z'));
  b.cyl(buttonRed(), 0.026, 0.028, 0.02, 28, [sc.x, dy, face + 0.028], along('z'));
  sheet.put(b, 'main', [sc.x, dy - 0.062, face + 0.0014]);
  sheet.put(b, 'volt', [sc.x, dy - 0.16, face + 0.0014]);

  // top: return air grille over the filters
  const gx0 = x0 + 0.06;
  const gx1 = x1 - l.electrical;
  const gz = zb - 0.05;
  const gz0 = zr + 0.06;
  const gw = gx1 - gx0;
  const gd = gz - gz0;
  const cx = (gx0 + gx1) / 2;
  const cz = (gz + gz0) / 2;
  b.box(s, l.electrical + 0.0, 0.016, bodyD, [x1 - l.electrical / 2, h - 0.009, mz]);
  b.box(s, 0.06, 0.016, bodyD, [x0 + 0.03, h - 0.009, mz]);
  b.box(s, gw, 0.016, 0.062, [cx, h - 0.009, zb - 0.02]);
  b.box(s, gw, 0.016, 0.06, [cx, h - 0.009, zr + 0.03]);
  b.box(filterMedia(), gw, 0.02, gd, [cx, h - 0.075, cz]);
  const cells = Math.round(gw / 0.6);
  for (let i = 0; i <= cells; i++) tintBox(b, '#c9ccca', 0.022, 0.05, gd, [gx0 + (gw * i) / cells, h - 0.045, cz]);
  const slats = Math.round(gw / 0.05);
  for (let i = 1; i < slats; i++) tintBox(b, '#9aa0a3', 0.003, 0.014, gd, [gx0 + (gw * i) / slats, h - 0.012, cz]);
  for (let i = 1; i < 5; i++) tintBox(b, '#9aa0a3', gw, 0.012, 0.004, [cx, h - 0.012, gz0 + (gd * i) / 5]);
  // supply conduit hub
  b.cyl(conduit(), 0.03, 0.03, 0.012, 8, [x1 - l.electrical / 2, h - 0.006, -d * 0.2]);

  water(b, l, sheet);
}

/** Chilled water supply and return with their valves, and the condensate drain, on the left side. */
function water(b: Batch, l: CrahLayout, sheet: LabelSheet) {
  const [w, h] = l.size;
  const xl = l.x0;
  const r = l.pipe;
  const ri = r + 0.022;
  const xp = -w / 2 + 0.125;
  const zs = 0.26;
  const zc = 0.02;
  const steel = conduit();
  const iron = coatedMaterial('#4d5357', 0.5, 0.3, 0.7);
  const line = (z: number, top: number, gaps: readonly [number, number][]) => {
    // foam over the whole run except where a fitting sits
    let y = 0.02;
    for (const [a, c] of [...gaps, [top, top]] as [number, number][]) {
      if (a - y > 0.02) b.cyl(foam(), ri, ri, a - y, 24, [xp, (a + y) / 2, z]);
      y = c;
    }
    b.cyl(steel, r, r, top - 0.03, 20, [xp, (top - 0.03) / 2, z]);
    // floor sleeve
    b.cyl(brushedSteel(), ri + 0.022, ri + 0.022, 0.006, 28, [xp, 0.003, z]);
  };
  const into = (z: number, y: number) => {
    pipe(
      b,
      foam(),
      [
        [xp, y - 0.14, z],
        [xp, y, z],
        [xl - 0.004, y, z],
      ],
      ri,
      Math.min(0.1, xl - xp - 0.02),
      22,
      7,
    );
    b.cyl(brushedSteel(), ri + 0.02, ri + 0.02, 0.006, 28, [xl - 0.003, y, z], along('x'));
  };
  const ball = (z: number, y: number) => {
    b.bevel(brass(), r * 2.7, 0.09, r * 2.7, r * 0.5, [xp, y, z]);
    for (const e of [-1, 1]) b.cyl(brass(), r * 1.35, r * 1.35, 0.026, 8, [xp, y + e * 0.055, z]);
    b.cyl(brass(), 0.01, 0.01, 0.04, 10, [xp - r * 1.35 - 0.018, y, z], along('x'));
    // the handle lies along the pipe while the valve is open
    b.bevel(blackPlastic(), 0.01, 0.15, 0.024, 0.003, [xp - r * 1.35 - 0.036, y + 0.05, z]);
  };
  const topS = Math.min(1.42, h * 0.66);
  const topR = topS + 0.22;
  line(zs, topS - 0.13, [
    [0.36, 0.5],
    [0.62, 0.76],
  ]);
  line(zc, topR - 0.13, [
    [0.36, 0.5],
    [0.74, 0.94],
  ]);
  into(zs, topS);
  into(zc, topR);
  ball(zs, 0.43);
  ball(zc, 0.43);
  // strainer on the supply
  b.cyl(brass(), r * 1.5, r * 1.5, 0.11, 20, [xp, 0.69, zs]);
  b.cyl(brass(), r * 1.1, r * 1.1, 0.12, 18, [xp - 0.03, 0.66, zs + 0.04], [-0.85, 0, 0]);
  b.cyl(brass(), r * 1.25, r * 1.25, 0.016, 6, [xp - 0.03, 0.612, zs + 0.0945], [-0.85, 0, 0]);
  // control valve with its actuator on the return
  b.bevel(iron, r * 2.9, 0.12, r * 2.9, r * 0.6, [xp, 0.84, zc]);
  for (const e of [-1, 1]) b.cyl(iron, r * 1.9, r * 1.9, 0.02, 22, [xp, 0.84 + e * 0.07, zc]);
  b.cyl(brushedSteel(), 0.014, 0.014, 0.07, 12, [xp, 0.84, zc - r * 1.45 - 0.03], along('z'));
  b.bevel(blackPlastic(), 0.1, 0.15, 0.09, 0.014, [xp, 0.85, zc - r * 1.45 - 0.105]);
  b.box(brushedSteel(), 0.05, 0.004, 0.012, [xp, 0.9262, zc - r * 1.45 - 0.105]);
  pipe(
    b,
    blackPlastic(),
    [
      [xp + 0.03, 0.8, zc - r * 1.45 - 0.105],
      [xl - 0.004, 0.8, zc - r * 1.45 - 0.105],
    ],
    0.007,
    0.02,
    8,
  );
  sheet.put(b, 'supply', [xp - ri - 0.0015, 1.0, zs], [0, -Math.PI / 2, 0]);
  sheet.put(b, 'ret', [xp - ri - 0.0015, 1.082, zc], [0, -Math.PI / 2, 0]);
  // strut that carries both pipes
  const zm = (zs + zc) / 2;
  for (const y of [0.56, 1.22]) {
    b.box(steel, 0.041, 0.041, 0.44, [xl - 0.022, y, zm]);
    for (const z of [zs, zc]) {
      b.box(steel, xl - 0.04 - xp - ri + 0.01, 0.006, 0.03, [(xl - 0.04 + xp + ri) / 2, y, z]);
      b.cyl(steel, ri + 0.004, ri + 0.004, 0.03, 24, [xp, y, z]);
    }
  }
  // condensate: copper with a trap, to the floor
  const zq = -0.3;
  const c = 0.0175;
  pipe(
    b,
    copper(),
    [
      [xl, 0.32, zq],
      [xp + 0.05, 0.32, zq],
      [xp + 0.05, 0.16, zq],
      [xp - 0.03, 0.16, zq],
      [xp - 0.03, 0.25, zq],
      [xp - 0.085, 0.25, zq],
      [xp - 0.085, 0.004, zq],
    ],
    c,
    0.035,
    14,
    6,
  );
  b.cyl(brushedSteel(), 0.04, 0.04, 0.005, 22, [xp - 0.085, 0.0025, zq]);
  b.cyl(brass(), 0.027, 0.027, 0.014, 6, [xl - 0.008, 0.32, zq], along('x'));
}

export const crahParts = (l: CrahLayout, f: LoadFacts) => built(`crah|${JSON.stringify([l, f])}`, (b) => buildCrah(b, l, labels(f, l)));

export function Crah({ unit }: UnitModelProps) {
  const id = unit.ids[0]!;
  const view = useNode(id);
  const model = useSession((s) => s.model);
  const l = useMemo(() => crahLayout(model, id), [model, id]);
  const f = useMemo(() => loadFacts(model, id), [model, id]);
  const fixed = useMemo(() => crahParts(l, f), [l, f]);
  const d = l.size[2];
  const s = crahDisplay(l);
  const at: V3 = [s.x, s.y, d / 2 + 0.0075];
  return (
    <Pick id={id}>
      <Parts parts={fixed} />
      <WorkScreen view={view} f={f} w={s.w} h={s.h} at={at} />
    </Pick>
  );
}
