import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { volts as voltText, voltsPair } from '@openline3d/core';
import {
  ansi61,
  ansi61Dark,
  bezelMaterial,
  brushedSteel,
  built,
  copper,
  darkSteel,
  fitText,
  lampMaterial,
  once,
  Parts,
  perforatedSteel,
  Pick,
  plateMaterial,
  SANS,
  Screen,
  signMaterial,
  type Batch,
  type UnitModelProps,
  type V3,
} from '@openline3d/scene-kit';
import { useNode } from '@openline3d/session';
import { NOT_KNOWN, UNKNOWN_FLAG, unknownLens } from '../shared/known';
import { LabelSheet } from '../shared/labelSheet';
import { cavity, conduit, groundPad, hexBolts } from '../shared/steelwork';
import { readMonitor } from './monitor';
import { BASE, COIL, coilHeight, conduitR, drySizeFor, frontOf, MONITOR, monitorX, monitorY, panelsOf, type DrySize } from './sizes';
import type { DryProps } from './spec';

interface Text extends DryProps {
  tag: string;
}
const kvaLine = (t: Text) => [t.kva && `${Number(t.kva.toFixed(1))} kVA`, voltsPair(t.vHigh, t.vLow)].filter(Boolean).join('   ');
/** The warning names the voltage only where the document has one. */
const inside = (t: Text) => (t.vHigh || t.vLow ? `${voltText(Math.max(t.vHigh, t.vLow))} inside` : 'Hazardous voltage inside');
const nameplate = (t: Text) => [t.tag, kvaLine(t), [t.zPct && `${t.zPct}% Z`, t.from && `FED FROM ${t.from}`].filter(Boolean).join('   ')].filter(Boolean);
/** A plate of its own in the colour of a caution: the case on the picture is not the size of the real unit. */
const notePlate = (note: string, w: number) => ({ material: plateMaterial([note], w, w * 0.12, '#e8c33a', '#17191b', 0.7), h: w * 0.12 });

// ---------------------------------------------------------------- small ventilated type

/** Rows of pressed louver slots, in a frame facing +z. */
function slots(b: Batch, w: number, y0: number, rows: number) {
  for (let i = 0; i < rows; i++) {
    const y = y0 + i * 0.028;
    b.box(cavity(), w, 0.008, 0.002, [0, y, 0.0012]);
    b.box(ansi61(), w, 0.013, 0.005, [0, y + 0.008, 0.004], [0.5, 0, 0]);
  }
}

function hoodUnit(key: string, s: DrySize, t: Text) {
  return built(key, (b) => {
    const ls = new LabelSheet(1024, 512);
    const { W, D, H } = s;
    const big = s.kva > 300;
    const foot = big ? 0.1 : 0.062;
    const over = Math.min(0.085, D * 0.13); // how far each hood stands out
    const bd = D - 2 * over;
    const top = H - 0.004;
    const drop = Math.min(0.17, H * 0.17);
    const bodyTop = top - drop * 0.42;

    // channel feet run front to rear, with a bolt hole at each end
    for (const e of [-1, 1]) {
      const x = e * (W / 2 - 0.05);
      b.box(ansi61Dark(), 0.004, foot, bd, [x + e * 0.02, foot / 2, 0], undefined, true);
      for (const y of [0.0025, foot - 0.0025]) b.box(ansi61Dark(), 0.045, 0.005, bd + 0.02, [x, y, 0], undefined, true);
      for (const z of [-1, 1]) b.cyl(brushedSteel(), 0.009, 0.009, 0.008, 6, [x, 0.009, z * (bd / 2 - 0.05)]);
    }
    // bottom screen: air comes in under the core
    b.box(cavity(), W - 0.03, 0.004, bd - 0.03, [0, foot + 0.003, 0]);

    const bh = bodyTop - foot;
    b.bevel(ansi61(), W, bh - 0.004, bd, 0.004, [0, foot + 0.004 + bh / 2 - 0.002, 0], undefined, true);
    // top sheet with its two hoods, open underneath
    b.box(ansi61(), W + 0.004, 0.004, bd + 0.01, [0, top - 0.002, 0], undefined, true);
    for (const e of [-1, 1]) b.box(ansi61(), 0.004, top - bodyTop + 0.02, bd - 0.0005, [e * (W / 2 - 0.001), (top + bodyTop) / 2 - 0.01, 0]);
    b.box(cavity(), W - 0.012, top - bodyTop - 0.004, bd - 0.05, [0, (top + bodyTop) / 2, 0]);
    const slope = Math.atan2(drop, over);
    const run = Math.hypot(drop, over);
    for (const f of [1, -1]) {
      b.push([0, top, (f * bd) / 2], f < 0 ? [0, Math.PI, 0] : undefined);
      b.box(ansi61(), W + 0.004, 0.003, run, [0, -drop / 2, over / 2], [slope, 0, 0], true);
      b.box(ansi61(), W + 0.004, 0.012, 0.003, [0, -drop - 0.004, over - 0.002]);
      // cheeks that close the hood ends
      const cheek = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(over - 0.002, -drop), new THREE.Vector2(0, -drop)]), {
        depth: 0.002,
        bevelEnabled: false,
      });
      for (const e of [-1, 1]) b.add(cheek, ansi61(), [e * (W / 2 - 0.001) + 0.001, 0, 0], [0, -Math.PI / 2, 0]);
      cheek.dispose();
      // vent opening behind the hood
      b.box(cavity(), W - 0.05, drop * 0.6, 0.002, [0, -drop * 0.62, 0.0015]);
      b.pop();

      // cover panel and its edge screws
      b.push([0, 0, (f * bd) / 2], f < 0 ? [0, Math.PI, 0] : undefined);
      const py1 = top - drop - 0.02;
      const py0 = foot + 0.012;
      const ph = py1 - py0;
      b.bevel(ansi61(), W - 0.012, ph, 0.003, 0.001, [0, (py0 + py1) / 2, 0.0015], undefined, true);
      const n = big ? 4 : 3;
      const screws: V3[] = [];
      for (let i = 0; i < n; i++) for (const e of [-1, 1]) screws.push([e * (W / 2 - 0.022), py0 + 0.03 + ((ph - 0.05) * i) / (n - 1), 0.003]);
      for (const e of [-0.17, 0.17]) screws.push([e * W, py0 + 0.015, 0.003]);
      hexBolts(b, brushedSteel(), screws, 0.0055);
      if (big) {
        b.push([0, 0, 0.003]);
        slots(b, W * 0.72, py0 + 0.07, 8);
        b.pop();
      }
      b.pop();
    }

    // labels, in the middle of the front as shipped
    b.push([0, 0, bd / 2 + 0.003]);
    const lw = Math.min(0.36, W * 0.56);
    const lh = lw * 0.42;
    const y1 = top - drop - 0.05;
    ls.add(b, plateMaterial(nameplate(t), lw, lh, '#17191b', '#f1f1ec', 0.46), lw, lh, [0, y1 - lh / 2, 0], { d: 0.003, back: '#17191b' });
    let y2 = y1 - lh;
    if (t.note) {
      const n = notePlate(t.note, lw);
      ls.add(b, n.material, lw, n.h, [0, y2 - 0.008 - n.h / 2, 0], { d: 0.003, back: '#e8c33a' });
      y2 -= n.h + 0.008;
    }
    const sw = lw * 0.62;
    const room = y2 - (foot + (big ? 0.35 : 0.06));
    const sh = Math.min(sw * 0.5, room / 2.3);
    ls.add(b, signMaterial('WARNING', ['Hazardous voltage', 'Turn off all power before opening'], sw, sh), sw, sh, [0, y2 - 0.02 - sh / 2, 0]);
    ls.add(b, signMaterial('CAUTION', ['Hot surface. Keep vents clear', 'Nothing stored on top'], sw, sh), sw, sh, [0, y2 - 0.032 - sh * 1.5, 0]);
    b.pop();

    // conduits down each side to the cable entry area low on the side panel
    const r = conduitR(s);
    const ye = foot + Math.max(0.12, bh * 0.28);
    const z = -D * 0.12;
    for (const e of [-1, 1]) {
      const x = e * (W / 2 + 0.03 + r);
      b.cyl(conduit(), r, r, H - ye, 20, [x, (H + ye) / 2, z]);
      b.cyl(conduit(), r * 1.22, r * 1.22, 0.03, 20, [x, ye + r * 2.4, z]);
      // conduit body and the nipple through the wall
      b.bevel(ansi61Dark(), r * 2.5, r * 3.4, r * 2.5, r * 0.4, [x, ye + r * 0.5, z], undefined, true);
      b.cyl(conduit(), r, r, 0.06, 20, [e * (W / 2 + 0.02), ye, z], [0, 0, Math.PI / 2]);
      b.cyl(conduit(), r * 1.35, r * 1.35, 0.01, 8, [e * (W / 2 + 0.006), ye, z], [0, 0, Math.PI / 2]);
      if (H > 0.75) {
        const ys = ye + (H - ye) * 0.66;
        b.box(conduit(), 0.03, 0.02, 2 * r + 0.05, [e * (W / 2 + 0.013), ys, z]);
        b.torus(conduit(), r + 0.002, 0.004, [x, ys, z], [Math.PI / 2, 0, 0]);
      }
    }
    b.push([-W / 2, 0, bd / 2 - 0.09], [0, -Math.PI / 2, 0]);
    groundPad(b, [0, foot + 0.09, 0], 0);
    b.pop();
  });
}

// ---------------------------------------------------------------- substation type

const resin = () => once('dry-resin', () => new THREE.MeshStandardMaterial({ color: '#7a4a33', roughness: 0.42, metalness: 0.02, envMapIntensity: 0.7 }));
const coreSteel = () => once('dry-core', () => new THREE.MeshStandardMaterial({ color: '#565b5e', roughness: 0.5, metalness: 0.5 }));

function panelLayout(s: DrySize) {
  return { ...panelsOf(s), ...frontOf(s), zf: s.D / 2 - 0.022 };
}

function fansOf(s: DrySize) {
  const xs = [-1, 0, 1].map((i) => (i * s.W) / 3.25);
  return xs.flatMap((x) => [-1, 1].map((f): V3 => [x, BASE + 0.19, f * s.D * 0.27]));
}

function panelFace(b: Batch, s: DrySize, front: boolean) {
  const l = panelLayout(s);
  const { n, pw, m, y0, y1, low, high, zf } = l;
  const mesh = perforatedSteel(pw - 2 * m, low, '#666b69');
  b.push([0, 0, front ? zf : -zf], front ? undefined : [0, Math.PI, 0]);
  // lap strips close the joints between panels
  for (let i = 1; i < n; i++) b.box(ansi61Dark(), 0.05, y1 - y0, 0.003, [-s.W / 2 + 0.015 + pw * i, (y0 + y1) / 2, -0.003]);
  for (let i = 0; i < n; i++) {
    const x = -s.W / 2 + 0.015 + pw * (i + 0.5);
    const w = pw - 0.006;
    // a lift-off panel is a frame round two mesh openings
    b.bevel(ansi61(), w, y1 - y0 - low - high - 2 * m, 0.02, 0.003, [x, (y0 + m + low + y1 - m - high) / 2, 0.01], undefined, true);
    for (const e of [-1, 1])
      for (const [a, h] of [
        [y0 + m + low / 2, low],
        [y1 - m - high / 2, high],
      ] as const)
        b.box(ansi61(), m, h, 0.02, [x + e * (w / 2 - m / 2), a, 0.01], undefined, true);
    b.box(ansi61(), w, m, 0.02, [x, y0 + m / 2, 0.01], undefined, true);
    b.box(ansi61(), w, m, 0.02, [x, y1 - m / 2, 0.01], undefined, true);
    b.plane(mesh, w - 2 * m + 0.01, low + 0.006, [x, y0 + m + low / 2, 0.006]);
    b.plane(mesh, w - 2 * m + 0.01, high + 0.006, [x, y1 - m - high / 2, 0.006]);
    // quarter-turn fasteners and two lift handles
    const pts: V3[] = [];
    for (const e of [-1, 1]) for (const f of [0.03, 0.5, 0.97]) pts.push([x + e * (w / 2 - 0.02), y0 + (y1 - y0) * f, 0.02]);
    for (const p of pts) {
      b.disc(brushedSteel(), 0.012, 0.005, 16, [p[0], p[1], p[2] + 0.0025]);
      b.box(darkSteel(), 0.016, 0.0025, 0.001, [p[0], p[1], p[2] + 0.0054]);
    }
    for (const e of [-1, 1]) {
      const hx = x + e * (w / 2 - 0.075);
      const hy = Math.min(1.12, y0 + (y1 - y0) * 0.5);
      b.cyl(darkSteel(), 0.006, 0.006, 0.11, 10, [hx, hy, 0.052]);
      for (const g of [-0.052, 0.052]) b.cyl(darkSteel(), 0.006, 0.006, 0.034, 10, [hx, hy + g, 0.036], [Math.PI / 2, 0, 0]);
    }
  }
  b.pop();
}

function panelUnit(key: string, s: DrySize, t: Text) {
  return built(key, (b) => {
    const ls = new LabelSheet(2048, 512);
    const { W, D, H } = s;
    const l = panelLayout(s);
    // base channel with fork slots
    for (const f of [-1, 1]) {
      b.box(darkSteel(), W, BASE, 0.05, [0, BASE / 2, f * (D / 2 - 0.04)], undefined, true);
      for (const x of [-W * 0.2, W * 0.2]) b.box(cavity(), 0.2, 0.06, 0.002, [x, BASE / 2, f * (D / 2 - 0.014)]);
    }
    for (const e of [-1, 1]) b.box(darkSteel(), 0.05, BASE, D - 0.08, [e * (W / 2 - 0.025), BASE / 2, 0], undefined, true);
    b.box(darkSteel(), W - 0.1, 0.006, D - 0.1, [0, BASE - 0.004, 0]);

    // corner posts, side sheets, roof
    for (const e of [-1, 1]) {
      for (const f of [-1, 1]) b.box(ansi61Dark(), 0.05, H - BASE - 0.03, 0.05, [e * (W / 2 - 0.03), BASE + (H - BASE - 0.03) / 2, f * (D / 2 - 0.052)], undefined, true);
      b.bevel(ansi61(), 0.014, H - BASE - 0.045, D - 0.06, 0.003, [e * (W / 2 - 0.008), BASE + (H - BASE - 0.03) / 2, 0], undefined, true);
      b.push([e * (W / 2 - 0.001), 0, 0], [0, (e * Math.PI) / 2, 0]);
      const pts: V3[] = [];
      for (const f of [-1, 1]) for (const k of [0.06, 0.35, 0.65, 0.94]) pts.push([f * (D / 2 - 0.06), BASE + (H - BASE) * k, 0]);
      hexBolts(b, brushedSteel(), pts, 0.007);
      b.pop();
    }
    b.bevel(ansi61(), W, 0.03, D - 0.004, 0.004, [0, H - 0.016, 0], undefined, true);
    // gland plates for the cables from above, and lifting eyes
    for (const e of [-1, 1]) {
      b.box(ansi61Dark(), 0.36, 0.004, 0.26, [e * W * 0.3, H - 0.0005, -D * 0.25]);
      for (const z of [-1, 1]) b.torus(darkSteel(), 0.022, 0.006, [e * (W / 2 - 0.09), H + 0.02, z * (D / 2 - 0.1)]);
    }
    panelFace(b, s, true);
    panelFace(b, s, false);

    // core and three cast coils, seen through the mesh
    const r = Math.min(W / 7.4, D * 0.3);
    const cy0 = COIL.y0;
    const ch = coilHeight(s);
    const step = W / 3.25;
    for (const y of [cy0 - 0.09, cy0 + ch + 0.09]) b.box(coreSteel(), 2 * step + r * 1.1, 0.16, r * 0.8, [0, y, 0]);
    for (const i of [-1, 0, 1]) {
      b.cyl(coreSteel(), r * 0.42, r * 0.42, ch + 0.04, 20, [i * step, cy0 + ch / 2, 0]);
      b.cyl(resin(), r, r, ch * 0.94, 36, [i * step, cy0 + ch / 2, 0]);
      b.cyl(cavity(), r * 0.72, r * 0.72, ch * 0.945, 28, [i * step, cy0 + ch / 2, 0]);
      b.box(resin(), 0.12, ch * 0.7, 0.05, [i * step, cy0 + ch / 2, r + 0.01]);
      b.box(copper(), 0.05, 0.2, 0.008, [i * step + 0.09, cy0 + ch + 0.24, -r * 0.8]);
      b.cyl(copper(), 0.008, 0.008, step * 0.96, 10, [i * step * 0.5, cy0 + ch * 0.82, r + 0.045], [0, 0, i === 0 ? 0.0001 : Math.PI / 2]);
    }
    for (const f of [-1, 1]) for (const y of [cy0 - 0.12, cy0 + ch + 0.12]) b.box(darkSteel(), 2 * step + r * 1.6, 0.09, 0.05, [0, y, f * (r * 0.4 + 0.035)]);
    // low-voltage bus along the rear
    for (let i = 0; i < 4; i++) b.box(copper(), W * 0.86, COIL.busH, 0.01, [0, cy0 + ch + COIL.bus, -D * 0.32 + i * 0.045]);
    // fan rings under the coils
    for (const p of fansOf(s)) {
      b.torus(darkSteel(), 0.115, 0.012, [p[0], p[1], p[2]], [Math.PI / 2, 0, 0]);
      b.box(darkSteel(), 0.26, 0.012, 0.03, [p[0], p[1] - 0.03, p[2]]);
      b.cyl(darkSteel(), 0.04, 0.04, 0.06, 16, [p[0], p[1] - 0.02, p[2]]);
    }

    // controller plate in the right-hand panel
    const zf = l.zf + 0.02;
    const cx = monitorX(s);
    b.push([cx, monitorY(s), zf]);
    b.bevel(ansi61Dark(), MONITOR.w, MONITOR.h, 0.006, 0.002, [0, 0, 0.003], undefined, true);
    hexBolts(
      b,
      brushedSteel(),
      [-1, 1].flatMap((e) => [-1, 1].map((f): V3 => [e * 0.155, f * 0.125, 0.006])),
      0.005,
    );
    b.bevel(bezelMaterial(), 0.21, 0.17, 0.016, 0.005, [0, 0.03, 0.012], undefined, true);
    ls.add(b, plateMaterial(['TRANSFORMER MONITOR AND FAN CONTROL'], 0.28, 0.024), 0.28, 0.024, [0, -0.1, 0.006]);
    b.pop();

    // labels
    const at = (i: number) => -W / 2 + 0.015 + l.pw * (i + 0.5);
    const lw = Math.min(0.44, l.pw * 0.76);
    const lh = lw * 0.42;
    const ly = Math.min(l.y1 - l.high - 0.16, 1.72);
    const li = Math.floor((l.n - 1) / 2);
    ls.add(b, plateMaterial(nameplate(t), lw, lh, '#17191b', '#f1f1ec', 0.46), lw, lh, [at(li), ly, zf], { d: 0.003, back: '#17191b' });
    if (t.note) {
      const n = notePlate(t.note, lw);
      ls.add(b, n.material, lw, n.h, [at(li), ly - lh / 2 - 0.01 - n.h / 2, zf], { d: 0.003, back: '#e8c33a' });
    }
    ls.add(b, signMaterial('DANGER', [inside(t), 'Keep out'], 0.28, 0.16), 0.28, 0.16, [at(li), ly - 0.32, zf]);
    if (l.n > 2)
      ls.add(b, signMaterial('WARNING', ['Panels are not interlocked', 'Turn off all power before removing'], 0.28, 0.16), 0.28, 0.16, [
        at(li + 1 === l.n - 1 ? 0 : li + 1),
        ly - 0.32,
        zf,
      ]);
    b.push([0, 0, -zf], [0, Math.PI, 0]);
    ls.add(b, signMaterial('DANGER', [inside(t), 'Keep out'], 0.28, 0.16), 0.28, 0.16, [at(li), ly - 0.2, 0]);
    b.pop();
    b.push([-W / 2, 0, D / 2 - 0.2], [0, -Math.PI / 2, 0]);
    groundPad(b, [0, BASE + 0.1, 0], 0);
    b.pop();
  });
}

function Monitor({ id, s }: { id: string; s: DrySize }) {
  const n = useNode(id);
  // control power comes from the secondary side, and the current is the one that leaves there
  const side = n?.loadState ?? 'dead';
  const on = side === 'live';
  const r = readMonitor(n);
  const pct = r.pct === null ? '--' : String(r.pct);
  const amps = r.amps === null ? '--' : r.amps.toLocaleString('en-US');
  const says = r.fans === null ? '--' : r.fans ? 'ON' : 'OFF';
  const fans = on && r.fans === true;
  const at: V3 = [monitorX(s), monitorY(s) + 0.03, s.D / 2 - 0.002 + 0.0215];
  return (
    <>
      <Screen
        w={0.18}
        h={0.115}
        position={[at[0], at[1] + 0.012, at[2]]}
        k={`${side}|${pct}|${amps}|${says}`}
        pxPerM={2600}
        draw={(g, W, H) => {
          g.fillStyle = on ? '#10202a' : '#050607';
          g.fillRect(0, 0, W, H);
          g.textBaseline = 'middle';
          if (side === 'unknown') {
            g.textAlign = 'center';
            g.fillStyle = UNKNOWN_FLAG.bg;
            fitText(g, NOT_KNOWN, W / 2, H / 2, W * 0.8, H * 0.16, 700, SANS);
          }
          if (!on) return;
          const rows = [
            ['LOAD', pct, '% of self-cooled'],
            ['LV CURRENT', amps, 'A'],
            ['FANS', says, 'AUTO'],
          ] as const;
          rows.forEach(([a, v, u], i) => {
            const y = H * (0.19 + i * 0.31);
            g.textAlign = 'left';
            g.fillStyle = '#8fb0c2';
            fitText(g, a, W * 0.04, y, W * 0.33, H * 0.1, 600, SANS);
            g.textAlign = 'right';
            g.fillStyle = i === 2 && fans ? '#7be0a4' : '#eaf6ff';
            fitText(g, v, W * 0.62, y, W * 0.22, H * 0.2, 700, SANS);
            g.textAlign = 'left';
            g.fillStyle = '#8fb0c2';
            fitText(g, u, W * 0.66, y, W * 0.31, H * 0.09, 600, SANS);
          });
        }}
      />
      <mesh material={side === 'unknown' ? unknownLens() : lampMaterial('#3fae49', on)} geometry={lamp} position={[at[0], at[1] - 0.063, at[2]]} />
      <Fans s={s} on={fans} />
    </>
  );
}
const lamp = new THREE.SphereGeometry(0.005, 12, 8);

function Fans({ s, on }: { s: DrySize; on: boolean }) {
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  const speed = useRef(0);
  useFrame((_, dt) => {
    speed.current += ((on ? 26 : 0) - speed.current) * Math.min(1, dt * 1.2);
    if (speed.current < 0.02) return;
    for (const m of refs.current) if (m) m.rotation.y += speed.current * dt;
  });
  const [blade] = built('dry-fan', (b) => {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      b.push([0, 0, 0], [0, a, 0]);
      b.box(darkSteel(), 0.075, 0.003, 0.045, [0.065, 0, 0], [0.5, 0, 0]);
      b.pop();
    }
  });
  return (
    <>
      {fansOf(s).map((p, i) => (
        <mesh key={i} ref={(m) => void (refs.current[i] = m)} geometry={blade!.geometry} material={blade!.material} position={[p[0], p[1] + 0.012, p[2]]} />
      ))}
    </>
  );
}

/** Everything that stands still. */
export function dryParts(p: DryProps, tag: string) {
  const s = drySizeFor(p.kva, Math.max(p.vHigh, p.vLow));
  const key = `dry|${s.form}|${s.kva}|${s.W}|${tag}|${JSON.stringify(p)}`;
  return s.form === 'hood' ? hoodUnit(key, s, { ...p, tag }) : panelUnit(key, s, { ...p, tag });
}

export function DryTransformer({ unit }: UnitModelProps) {
  const id = unit.ids[0]!;
  const p = unit.props as unknown as DryProps;
  const s = drySizeFor(p.kva, Math.max(p.vHigh, p.vLow));
  return (
    <Pick id={id}>
      <Parts parts={dryParts(p, unit.tag)} />
      {s.form === 'panel' && <Monitor id={id} s={s} />}
    </Pick>
  );
}
