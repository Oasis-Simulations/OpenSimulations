import * as THREE from 'three';
import { blackPlastic, built, filterMedia, once, Screen, type Batch, type UnitModelProps, type V3 } from '@openline3d/scene-kit';
import { useNode } from '@openline3d/session';
import { door, emergencyOff, eyeCaps, glandCurb, louvres, perforated, roofGrille, screws, sheet, shell, type Rect } from '../shared/critical/cabinet';
import { nameplate, ratingPlate, sign, words } from '../shared/critical/faces';
import { figure, Hmi, UI, windings } from '../shared/critical/hmi';
import { labelSheet, type Label } from '../shared/sheet';
import { cabinetOf } from '../ups/cabinet';
import { casterFrame, channelFrame, operatorPanel, paddle, PALE } from '../ups/hardware';
import { drawDark, drawNotKnown, stateHead } from '../ups/head';
import { plateOf, type PduProps } from './spec';

const BASE = 0.075;
const CURB = 0.02;
/** Top of the vented covers over the transformer. */
const LOW = 0.6;
/** Top of the vent band at the foot of the cabinet to 500 kVA. */
const BASE_VENT = 0.25;

const smoked = () => once('pdu-window', () => new THREE.MeshStandardMaterial({ color: '#15191c', roughness: 0.12, metalness: 0.1, envMapIntensity: 1.1 }));

/** Columns of pressed louvres that fill a field. */
function louvreField(b: Batch, [x0, x1, y0, y1]: Rect, z: number, columns: number) {
  const pitch = (x1 - x0) / columns;
  const rows = Math.max(2, Math.floor((y1 - y0) / 0.024));
  for (let i = 0; i < columns; i++) louvres(b, PALE.body(), x0 + pitch * (i + 0.5), (y0 + y1) / 2, pitch - 0.028, rows, z);
}
/** Two louvred fields in a side of the widest cabinet, as wide as the side: the transformer cools through them. */
function sideLouvres(b: Batch, side: 1 | -1, w: number, h: number, d: number) {
  b.push([(side * w) / 2, 0, 0], [0, (side * Math.PI) / 2, 0]);
  for (const [y0, y1] of [
    [0.42, 0.78],
    [h - 0.8, h - 0.44],
  ] as const)
    louvreField(b, [-d / 2 + 0.11, d / 2 - 0.13, y0, y1], 0.0005, 7);
  b.pop();
}

function labelsOf(p: PduProps): Record<string, Label> {
  const { facts } = p;
  const rows = plateOf(p);
  return {
    name: nameplate(0.28, 0.08, [facts.tag, [p.rating, p.primary && (p.secondary ? `${p.primary} to ${p.secondary}` : p.primary)].filter(Boolean).join('   ')]),
    rating: ratingPlate(0.2, 0.026 + rows.length * 0.0145, 'POWER DISTRIBUTION UNIT', rows),
    epo: words(0.09, 0.022, 'EMERGENCY OFF', '#f0f0ea', '#1a1e21'),
    trafo: words(0.24, 0.026, 'ISOLATION TRANSFORMER', '#f0f0ea', '#1a1e21'),
    warn: sign(0.15, 0.1, 'WARNING', ['Hazardous voltage inside', 'Qualified persons only']),
    // the document does not number them, so the plate does not either
    panel: nameplate(0.2, 0.045, ['PANELBOARD', p.secondary ?? '']),
  };
}

/** Height of the feet of the wide cabinet, and the top of its louvred base band. */
const SKID = 0.1;
const BAND = 0.36;

function body(p: PduProps, [w, h, d]: V3) {
  const s = labelSheet(`pdu|${JSON.stringify(p)}`, labelsOf(p));
  return built(`pdu|${w}|${h}|${d}|${JSON.stringify(p)}`, (b) => {
    const z = d / 2;
    const top = h - CURB;
    const wide = p.air === 'sides';
    const base = wide ? SKID : BASE;
    shell(b, PALE, { x0: -w / 2, x1: w / 2, y0: base, y1: top, d, outlet: wide ? 'none' : 'louvres' });
    (wide ? channelFrame : casterFrame)(b, PALE, -w / 2, w / 2, base, d);
    eyeCaps(b, -w / 2, w / 2, top, d);
    glandCurb(b, PALE, 0, -d / 2 + 0.17, w - 0.14, 0.22, top, h);
    if (p.air === 'covers') roofGrille(b, PALE, 0, 0.14, w - 0.2, d * 0.5 - 0.04, top);
    if (wide) for (const side of [-1, 1] as const) sideLouvres(b, side, w, h, d);

    const y1 = top - 0.006;
    const { control } = p;
    const leaves = [...p.plain, control, ...p.doors];
    const vented = ({ x0, x1 }: { x0: number; x1: number }, y0: number, y2: number, v: Rect) => {
      const r: Rect = [x0 + 0.0015, x1 - 0.0015, y0, y2 - 0.0015];
      sheet(b, PALE.door(), r, z, 0.024, [v], true);
      perforated(b, PALE.mesh, v[1] - v[0], v[3] - v[2], [(v[0] + v[1]) / 2, (v[2] + v[3]) / 2, z - 0.007]);
      b.plane(filterMedia(), v[1] - v[0], v[3] - v[2], [(v[0] + v[1]) / 2, (v[2] + v[3]) / 2, z - 0.019]);
      screws(b, r, z, 0.42, 0.02);
    };
    /** foot of a door */
    let foot: (k: { x0: number; x1: number }) => number;
    if (p.air === 'covers') {
      // vented covers over the transformer, one under each door
      for (const k of leaves) vented(k, base + 0.004, LOW, [k.x0 + 0.045, k.x1 - 0.045, base + 0.05, LOW - 0.09]);
      foot = () => LOW + 0.0015;
    } else if (p.air === 'front') {
      vented({ x0: -w / 2, x1: w / 2 }, base + 0.004, BASE_VENT, [-w / 2 + 0.045, w / 2 - 0.045, base + 0.035, BASE_VENT - 0.035]);
      foot = () => BASE_VENT + 0.0015;
    } else {
      // the panelboard door goes to the floor, the band runs under the other two
      const x1 = p.doors[0]!.x0;
      const r: Rect = [-w / 2 + 0.0015, x1 - 0.0015, base + 0.004, BAND - 0.0015];
      sheet(b, PALE.door(), r, z, 0.024, [], true);
      screws(b, r, z, 0.3, 0.02);
      louvreField(b, [r[0] + 0.09, r[1] - 0.09, r[2] + 0.04, r[3] - 0.04], z, 8);
      foot = (k) => (k === p.doors[0] ? base + 0.004 : BAND + 0.0015);
    }
    const first = p.plain[0] ?? p.doors[0]!;
    s.put(b, 'trafo', [(first.x0 + first.x1) / 2, p.air === 'covers' ? LOW - 0.045 : p.air === 'sides' ? y1 - 0.2 : BASE_VENT + 0.09, z + 0.001]);

    // the monitor door closes against its left neighbour when it has one
    const latch = p.plain.length ? control.x0 + 0.03 : control.x1 - 0.03;
    door(b, PALE, [control.x0, control.x1, foot(control), y1], z, { hinge: p.plain.length ? 'right' : 'left' });
    for (const y of p.air === 'covers' ? [LOW + 0.1, y1 - 0.06] : [1.08]) paddle(b, latch, y, z);
    for (const k of p.plain) {
      door(b, PALE, [k.x0, k.x1, foot(k), y1], z, { hinge: 'left' });
      paddle(b, k.x1 - 0.03, 1.08, z);
    }
    p.doors.forEach((k, i) => {
      const pair = i === 0 && p.doors.length > 1;
      const cx = (k.x0 + k.x1) / 2;
      if (wide) {
        door(b, PALE, [k.x0, k.x1, foot(k), y1], z, { hinge: 'right' });
        paddle(b, k.x0 + 0.03, 1.08, z);
        // a narrow window over the row of breakers, too dark to see them from outside
        const g: Rect = [cx - 0.115, cx + 0.115, 0.27, h - 0.4];
        b.bevel(blackPlastic(), g[1] - g[0] + 0.03, g[3] - g[2] + 0.03, 0.006, 0.002, [cx, (g[2] + g[3]) / 2, z + 0.002]);
        b.box(smoked(), g[1] - g[0], g[3] - g[2], 0.002, [cx, (g[2] + g[3]) / 2, z + 0.0062]);
      } else door(b, PALE, [k.x0, k.x1, foot(k), y1], z, { hinge: pair ? 'left' : 'right', handleY: 1.08, vents: [[k.x0 + 0.07, k.x1 - 0.07, y1 - 0.13, y1 - 0.05]] });
      s.put(b, 'panel', [cx, y1 - 0.2, z + 0.001]);
    });
    // on the wide cabinet the window takes the middle of the last door
    const last = p.plain[0] ?? p.doors[p.doors.length - 1]!;
    s.put(b, 'rating', [(first.x0 + first.x1) / 2, 1.45, z + 0.001]);
    s.put(b, 'warn', [(last.x0 + last.x1) / 2, last === first ? 1.29 : 1.45, z + 0.001]);

    const q = p.display;
    operatorPanel(b, q.x, q.y, q.w, q.h, z);
    s.put(b, 'name', [q.x, h - 0.17, z + 0.001]);
    emergencyOff(b, q.x, 1.33, z);
    s.put(b, 'epo', [q.x, 1.273, z + 0.001]);
  });
}

function Monitor({ id, p, size: [, , d] }: { id: string; p: PduProps; size: V3 }) {
  const view = useNode(id);
  const { lineState: line, loadState: load } = view ?? { lineState: 'dead', loadState: 'dead' };
  const known = line !== 'unknown' && load !== 'unknown' && view?.tone !== 'unknown';
  const kw = view?.loadKnown ? Math.round(view.kw) : null;
  // amperes of the output side, so without the voltage of that side there are none
  const a = view?.loadKnown && p.secondary ? Math.round(view.amps) : null;
  const pct = view?.pct == null || !view.loadKnown ? null : Math.round(view.pct);
  const q = p.display;
  // the monitor takes its supply from the output side of the transformer
  const lit = load === 'live';
  // through a transformer both sides are live, whichever way the power goes
  const backfed = lit && (line === 'dead' || !!view?.reverse);
  return (
    <Screen
      w={q.w}
      h={q.h}
      position={[q.x, q.y, d / 2 + 0.0075]}
      k={!known ? `not known|${p.facts.tag}` : lit ? [p.facts.tag, p.primary, p.secondary, backfed, kw, a, pct].join('|') : 'dark'}
      pxPerM={3800}
      draw={(g, W, H) => {
        if (!known) return drawNotKnown(g, W, H, p.facts.tag);
        if (!lit) return drawDark(g, W, H);
        const s = new Hmi(g, W, H);
        const over = pct !== null && pct > 100;
        stateHead(s, p.facts.tag, backfed ? 'Live from the load side' : over ? 'Overload' : 'Supplying load', null, !over && !backfed);
        s.wire(
          [
            [30, 19],
            [70, 19],
          ],
          true,
        );
        s.block(50, 19, 13, 11, true, windings);
        s.text(p.primary ?? '-', 4, 19, 6, { bold: 700, max: 25 });
        s.text(p.secondary ?? '-', 96, 19, 6, { bold: 700, align: 'right', max: 25 });
        s.rule(28.5);
        s.cell('Load', kw === null ? null : `${figure(kw)} kW`, 4, 33.5, 44, 7.4);
        s.cell('Output current', a === null ? null : `${figure(a)} A`, 53, 33.5, 44, 7.4);
        s.text('Of rating', 4, 50, 3.8, { c: UI.dim });
        s.text(pct === null ? '-' : `${figure(pct)} %`, 96, 50, 5.4, { bold: 700, align: 'right' });
        if (pct !== null) s.bar(4, 54.5, 92, 4, pct / 100, over ? UI.warn : UI.live);
      }}
    />
  );
}

export const Pdu = (props: UnitModelProps) => cabinetOf(props, body, Monitor);
