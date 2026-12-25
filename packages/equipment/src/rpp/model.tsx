import * as THREE from 'three';
import { blackPlastic, brushedSteel, built, once, Parts, Pick, Screen, seamFrame, type Batch, type UnitModelProps, type V3 } from '@openline3d/scene-kit';
import { useNode } from '@openline3d/session';
import { bezel, door, eyeCaps, glandCurb, LIGHT, plinth, roofGrille, screw, sheet, shell, type Rect } from '../shared/critical/cabinet';
import { face, nameplate, say, sign, words } from '../shared/critical/faces';
import { drawNotKnown, figure, Hmi, UI } from '../shared/critical/hmi';
import { useSide } from '../shared/critical/live';
import { labelSheet, type Label, type LabelSheet } from '../shared/sheet';
import { BASE, PANEL_H, panelTop, POLE, RECESS, ROWS, rowY, WINDOW } from './layout';
import { circuitOf, type RppProps } from './spec';

const CURB = 0.02;
const DEAD_PAINT = '#dcdedb';
const deadFront = () => once('rpp-dead-front', () => new THREE.MeshStandardMaterial({ color: DEAD_PAINT, roughness: 0.55, metalness: 0.1, envMapIntensity: 0.6 }));
const caseMat = () => once('rpp-breaker', () => new THREE.MeshStandardMaterial({ color: '#24282b', roughness: 0.5, metalness: 0.05, envMapIntensity: 0.7 }));
const leverMat = () => once('rpp-lever', () => new THREE.MeshStandardMaterial({ color: '#e4e6e4', roughness: 0.45, envMapIntensity: 0.6 }));
const pane = () =>
  once(
    'rpp-window',
    () => new THREE.MeshStandardMaterial({ color: '#dfeaf0', roughness: 0.05, metalness: 0, transparent: true, opacity: 0.1, envMapIntensity: 1.2, depthWrite: false }),
  );

/** Breaker case: 3 in long, one inch a pole. The column centres leave the lugs in the middle. */
const CASE = { w: 0.078, x: 0.052 };
/** Directory card beside the main breaker. */
const DIR = { x: 0.139, w: 0.152, h: 0.138 };

function labelsOf(p: RppProps): Record<string, Label> {
  const out: Record<string, Label> = {
    name: nameplate(0.26, 0.062, [p.facts.tag, [p.rating, p.facts.volts, p.facts.fedFrom && `FED FROM ${p.facts.fedFrom}`].filter(Boolean).join('  ')]),
    warn: sign(0.1, 0.066, 'WARNING', ['Hazardous voltage inside', 'Qualified persons only']),
    on: words(0.012, 0.007, 'ON', '#24282b', '#ff6b5e', 800),
  };
  for (const n of Array.from({ length: 42 }, (_, i) => i + 1)) out[`n${n}`] = words(0.013, 0.0095, String(n), null, '#15181a', 700);
  const over = p.over.reduce((n, x) => n + x.n, 0);
  if (over) out.over = nameplate(0.13, 0.05, [`NO PLACE FOR ${over} MORE`, p.over.map((x) => `${x.tag} ${x.n}`).join('  ')]);
  p.circuits.forEach((c, k) => {
    for (const t of c) if (t) out[`t${t}`] = words(0.085, 0.015, t, '#f7f7f3', '#15181a', 700);
    out[`m${k}`] = nameplate(0.13, 0.05, [`PANEL ${k + 1}`, p.facts.volts ?? '']);
    const { odd, even } = p.directory[k]!;
    out[`d${k}`] = face(DIR.w, DIR.h, (g, W, H) => {
      g.fillStyle = '#fbfaf5';
      g.fillRect(0, 0, W, H);
      g.fillStyle = '#23282b';
      g.fillRect(0, 0, W, H * 0.15);
      say(g, 'CIRCUIT DIRECTORY', W / 2, H * 0.08, W * 0.9, H * 0.095, '#ffffff', 700);
      const lh = (H * 0.83) / (ROWS + 1);
      const line = Math.max(1, H * 0.004);
      // a side has seven breakers, so it never has more than seven lines
      [odd, even].forEach((rows, k) => {
        const x = W * 0.5 * k;
        if (odd.length + even.length) say(g, k ? 'EVEN, RIGHT' : 'ODD, LEFT', x + W * 0.03, H * 0.17 + lh * 0.5, W * 0.44, lh * 0.52, '#5a6166', 600, 'left');
        rows.forEach(([n, t], i) => {
          const y = H * 0.17 + lh * (i + 1.5);
          say(g, n, x + W * 0.03, y, W * 0.19, lh * 0.62, '#15181a', 600, 'left');
          say(g, t, x + W * 0.24, y, W * 0.23, lh * 0.68, '#15181a', 700, 'left');
          g.fillStyle = 'rgba(21,24,26,0.22)';
          g.fillRect(x + W * 0.02, y + lh * 0.48, W * 0.46, line);
        });
      });
      g.fillStyle = 'rgba(21,24,26,0.5)';
      g.fillRect(W * 0.5, H * 0.17, line, H * 0.8);
      if (!odd.length && !even.length) say(g, 'No loads in the one-line', W / 2, H * 0.5, W * 0.7, lh * 0.7, '#5a6166', 600);
    });
  });
  return out;
}

function breaker(b: Batch, x: number, y: number, z: number, side: -1 | 1) {
  const h = POLE * 3 - 0.0025;
  b.box(caseMat(), CASE.w, h, 0.016, [x, y, z + 0.008]);
  // raised middle with the handle in it; the handle points at the bus when on
  b.box(blackPlastic(), CASE.w * 0.5, h * 0.86, 0.008, [x, y, z + 0.02]);
  b.box(leverMat(), 0.009, h * 0.6, 0.016, [x - side * 0.008, y, z + 0.031], [0, -side * 0.42, 0]);
}

/** One panelboard on the dead front. `k` counts from the top, `n` is its number. */
function panelboard(b: Batch, s: LabelSheet, p: RppProps, k: number, n: number, z: number) {
  const top = panelTop(k);
  b.box(brushedSteel(), 0.42, 0.0025, 0.002, [0, top - PANEL_H + 0.012, z + 0.001]);
  // main breaker, handle across the bus
  const my = top - 0.105;
  b.bevel(blackPlastic(), 0.11, 0.16, 0.024, 0.004, [0, my, z + 0.012]);
  b.box(caseMat(), 0.036, 0.07, 0.006, [0, my + 0.008, z + 0.027]);
  b.box(leverMat(), 0.024, 0.02, 0.034, [0, my + 0.024, z + 0.04], [-0.5, 0, 0]);
  s.put(b, `m${n}`, [-0.148, my + 0.045, z + 0.001]);
  if (n === 0) s.put(b, 'warn', [-0.148, my - 0.04, z + 0.001]);
  b.box(blackPlastic(), DIR.w + 0.008, DIR.h + 0.008, 0.002, [DIR.x, my, z + 0.001]);
  s.put(b, `d${n}`, [DIR.x, my, z + 0.003]);
  p.circuits[n]!.forEach((t, i) => {
    const side = i % 2 ? 1 : -1;
    const y = rowY(k, Math.floor(i / 2));
    const x = side * CASE.x;
    if (t) {
      breaker(b, x, y, z, side);
      s.put(b, `t${t}`, [side * 0.168, y, z + 0.001]);
    } else {
      // one filler for each pole, so that every line has the same distance from the next
      b.box(deadFront(), CASE.w, POLE * 3, 0.003, [x, y, z + 0.0015]);
      for (const q of [-1, 0, 1]) seamFrame(b, deadFront(), CASE.w, POLE, [x, y + q * POLE, z + 0.0034], 0.0006, { printed: true });
    }
    for (const q of [0, 1, 2]) s.put(b, `n${circuitOf(i) + q * 2}`, [side * 0.105, y + (1 - q) * POLE, z + 0.001]);
  });
}

/** Door, window, dead front and the panelboards behind it. Drawn once for each side that has panels. */
function side(b: Batch, s: LabelSheet, p: RppProps, first: number, w: number, h: number, z: number) {
  const top = h - CURB;
  const win: Rect = [-w / 2 + WINDOW.side, w / 2 - WINDOW.side, WINDOW.y0, WINDOW.y1];
  const y0 = BASE + 0.004;
  door(b, LIGHT, [-w / 2, w / 2, y0, top - 0.006], z, { hinge: 'left', handleY: 1.06, cut: [win] });
  const zp = z - 0.013;
  b.plane(pane(), win[1] - win[0], win[3] - win[2], [0, (win[2] + win[3]) / 2, zp]);
  // rubber seal round the pane
  for (const x of [win[0], win[1]]) b.box(blackPlastic(), 0.008, win[3] - win[2], 0.01, [x, (win[2] + win[3]) / 2, zp]);
  for (const y of [win[2], win[3]]) b.box(blackPlastic(), win[1] - win[0], 0.008, 0.01, [0, y, zp]);
  // side, head and foot of the space between the door and the dead front
  const zd = z - 0.024 - RECESS;
  const zm = (zd + z - 0.026) / 2;
  const dd = z - 0.026 - zd;
  for (const q of [-1, 1]) b.box(LIGHT.body(), 0.018, top - BASE - 0.002, dd, [q * (w / 2 - 0.012), (top + BASE) / 2, zm]);
  for (const y of [BASE + 0.01, top - 0.011]) b.box(LIGHT.body(), w - 0.044, 0.018, dd, [0, y, zm]);
  sheet(b, deadFront(), [-w / 2 + 0.024, w / 2 - 0.024, BASE + 0.022, top - 0.022], zd + 0.004, 0.003);
  for (const x of [-1, 1]) for (const y of [0.2, 0.95, 1.66]) screw(b, x * (w / 2 - 0.09), y, zd + 0.004, 0.005);
  for (let k = 0; k < 2; k++) if (p.circuits[first + k]) panelboard(b, s, p, k, first + k, zd + 0.004);
}

function body(p: RppProps, [w, h, d]: V3) {
  const s = labelSheet(`rpp|${JSON.stringify(p)}`, labelsOf(p));
  return built(`rpp|${JSON.stringify(p)}`, (b) => {
    const top = h - CURB;
    const both = p.panels > 2;
    const room = 0.024 + RECESS;
    shell(b, LIGHT, { x0: -w / 2, x1: w / 2, y0: BASE, y1: top, d, front: room, back: both ? room : undefined });
    plinth(b, -w / 2, w / 2, BASE, d);
    eyeCaps(b, -w / 2, w / 2, top, d);
    side(b, s, p, 0, w, h, d / 2);
    if (both) {
      b.push([0, 0, 0], [0, Math.PI, 0]);
      side(b, s, p, 2, w, h, d / 2);
      s.put(b, 'name', [0, p.display.y, d / 2 + 0.001]);
      b.pop();
    }
    bezel(b, p.display.x, p.display.y, p.display.w, p.display.h, d / 2);
    s.put(b, 'name', [0, h - 0.073, d / 2 + 0.001]);
    if (p.over.length) s.put(b, 'over', [0.205, p.display.y, d / 2 + 0.001]);
    glandCurb(b, LIGHT, 0, 0, w - 0.14, 0.2, top, h);
    // between the gland plate and the joint behind the door
    const vent = [0.125, d / 2 - room - 0.02] as const;
    for (const q of [-1, 1]) roofGrille(b, LIGHT, 0, (q * (vent[0] + vent[1])) / 2, w - 0.2, vent[1] - vent[0], top);
  });
}

function Monitor({ id, p, d }: { id: string; p: RppProps; d: number }) {
  const view = useNode(id);
  const bus = useSide(id, 'bus');
  // the feed can say that it does not know the cabinet while the model still calculates a live bus
  const lit = view?.tone === 'unknown' ? 'unknown' : bus;
  const known = !!view?.loadKnown;
  const kw = known ? figure(Math.round(view.kw)) : '--';
  const a = known ? figure(Math.round(view.amps)) : '--';
  const pct = !known || view.pct === null ? null : Math.round(view.pct);
  const q = p.display;
  return (
    <Screen
      w={q.w}
      h={q.h}
      position={[q.x, q.y, d / 2 + 0.0065]}
      k={lit === 'live' ? `${kw}|${a}|${pct}` : lit}
      pxPerM={4000}
      draw={(g, W, H) => {
        if (lit === 'unknown') return drawNotKnown(g, W, H, p.facts.tag);
        if (lit === 'dead') {
          g.fillStyle = '#000';
          g.fillRect(0, 0, W, H);
          return;
        }
        const s = new Hmi(g, W, H);
        const over = pct !== null && pct > 100;
        s.head(p.facts.tag, over ? 'Overload' : 'Supplying load', !over);
        s.cell('Load', `${kw} kW`, 4, 14.5, 30, 7.2);
        s.cell('Current', `${a} A`, 38, 14.5, 28, 7.2);
        s.cell('Voltage', p.facts.volts, 70, 14.5, 27, 7.2);
        s.text(p.rating ? `Of ${p.rating} rating` : 'Of rating', 4, 34, 4, { c: UI.dim });
        s.text(pct === null ? '-' : `${figure(pct)} %`, 96, 34, 6, { bold: 700, align: 'right' });
        if (pct !== null) s.bar(4, 40, 92, 5, pct / 100, over ? UI.warn : UI.live);
      }}
    />
  );
}

export function Rpp({ unit }: UnitModelProps) {
  const id = unit.ids[0]!;
  const p = unit.props as RppProps;
  return (
    <Pick id={id}>
      <Parts parts={body(p, unit.size)} />
      <Monitor id={id} p={p} d={unit.size[2]} />
    </Pick>
  );
}
