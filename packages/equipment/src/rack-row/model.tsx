import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Model } from '@openline3d/core';
import { useNode, useSession, type Side } from '@openline3d/session';
import {
  bezelMaterial,
  blackPlastic,
  built,
  fitText,
  lampMaterial,
  once,
  Parts,
  Pick,
  rackDoorPerfTexture,
  SANS,
  type Batch,
  type UnitModelProps,
  type V3,
} from '@openline3d/scene-kit';
import { loadFacts, type LoadFacts } from '../shared/facts';
import { unknownLens } from '../shared/known';
import { labelSheet, tint, tintBox, tintDisc, type Label } from '../shared/sheet';
import { paint } from '../ups/hardware';
import { fasciaMaterial, fasciaPlane, ledClock, outletPlane, REAR } from './fascia';
import { CABINET, cabinetX, cordsOf, PDU, pduY, rackLayout, ROOF, SIGN, U, type Feed, type RackLayout } from './spec';
import { perforated } from '../shared/critical/cabinet';
import { supplyOfLoad } from '../pump/running';
import { shortTag, useSide } from '../ups/head';

/**
 * A row of more than this many cabinets is drawn without edge breaks, caster forks and lock cylinders,
 * so that a row of any length stays under 60,000 triangles. From where such a row fits the view nobody can see them.
 */
const FINE_UP_TO = 20;
const coat = () => paint('#4a4f54', 0.46, 0.16, 0.85);
const GAP = 0.004;
const BACK: V3 = [0, Math.PI, 0];

/**
 * Door mesh. The holes are blended, not cut: the texture then averages with distance to a grey
 * veil that still lets the LEDs through, where a cut-out would sparkle.
 */
const mesh = () =>
  once('rack-door-mesh', () => {
    const alphaMap = rackDoorPerfTexture(10, 0.64);
    return new THREE.MeshStandardMaterial({
      color: '#3c4145',
      roughness: 0.55,
      metalness: 0.2,
      envMapIntensity: 0.9,
      alphaMap,
      transparent: true,
      depthWrite: true,
      forceSinglePass: true,
    });
  });
const HOLE_TILE = 0.09;
function meshPlane(b: Batch, w: number, h: number, pos: V3, rot?: V3) {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / HOLE_TILE, (uv.getY(i) * h) / HOLE_TILE);
  b.add(g, mesh(), pos, rot);
  g.dispose();
}

/** The label of a cabinet. Where the number of cabinets is a guess, a number on each would be one too. */
export const cabinetLabel = (tag: string, i: number, given: number | null) => `${shortTag(tag, 16)}${given ? `-${String(i + 1).padStart(2, '0')}` : ''}`;

/** What the row prints. Each feed has the terminal that the model gives it, so that the sign and the lamps name the same side. */
export function rackFacts(model: Model, id: string): LoadFacts {
  const f = loadFacts(model, id);
  const cords = cordsOf(model, id);
  return { ...f, fedFrom: f.fedFrom.map((x, i) => ({ ...x, port: cords[i]! })) };
}
/** The lines under the tag on the row sign. The number of cabinets is there only when the document gives it. */
export function signLines(f: LoadFacts, given: number | null): string[] {
  return [
    [...(given ? [`${given} ${given === 1 ? 'cabinet' : 'cabinets'}`] : []), ...f.ratings].join('   '),
    ...f.fedFrom.map((x) => (f.fedFrom.length === 1 || !x.port ? `Fed from ${x.text}` : `Feed ${x.port.slice('feed'.length)}: ${x.text}`)),
  ]
    .filter(Boolean)
    .slice(0, 3);
}

function labels(f: LoadFacts, { racks, given, feeds }: RackLayout) {
  const plate = (g: CanvasRenderingContext2D, W: number, H: number, bg: string) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    g.textBaseline = 'middle';
  };
  const all: Record<string, Label> = {
    sign: {
      w: SIGN.w,
      h: SIGN.h,
      draw(g, W, H) {
        plate(g, W, H, '#f0efe9');
        g.fillStyle = '#15181d';
        g.fillRect(0, 0, W, H * 0.045);
        g.textAlign = 'left';
        fitText(g, f.tag, W * 0.05, H * 0.31, W * 0.9, H * 0.36, 800);
        signLines(f, given).forEach((t, i) => fitText(g, t, W * 0.05, H * (0.6 + i * 0.145), W * 0.9, H * 0.115, 600));
      },
    },
  };
  for (const k of feeds)
    all[k] = {
      w: 0.034,
      h: 0.034,
      draw(g, W, H) {
        plate(g, W, H, '#f0efe9');
        g.fillStyle = '#15181d';
        g.textAlign = 'center';
        g.font = `800 ${H * 0.8}px ${SANS}`;
        g.fillText(k, W / 2, H * 0.55);
      },
    };
  for (let i = 0; i < racks; i++)
    all[`n${i}`] = {
      w: 0.15,
      h: 0.034,
      draw(g, W, H) {
        plate(g, W, H, '#f0efe9');
        g.fillStyle = '#15181d';
        g.textAlign = 'center';
        fitText(g, cabinetLabel(f.tag, i, given), W / 2, H * 0.55, W * 0.92, H * 0.72, 800);
      },
    };
  return labelSheet(`rack-row|${racks}|${given}|${feeds.join('')}|${JSON.stringify(f)}`, all);
}

/** Underside of the frame, over casters of 56 mm. */
const BASE = 0.066;
const RAIL0 = 0.092;

/** Swing handle that lies in its dish, with the lock above it. `s` is the side of the cabinet it faces. */
function handle(b: Batch, at: V3, s: 1 | -1, plain: boolean) {
  b.push(at, s > 0 ? undefined : BACK);
  if (plain) b.box(blackPlastic(), 0.026, 0.2, 0.006, [0, 0, 0.003]);
  else b.bevel(blackPlastic(), 0.026, 0.2, 0.006, 0.0028, [0, 0, 0.003]);
  b.bevel(bezelMaterial(), 0.018, 0.128, 0.011, 0.0045, [0, -0.026, 0.0095]);
  if (!plain) {
    tintDisc(b, '#8f959a', 0.0075, 0.003, 18, [0, 0.066, 0.0072]);
    tintBox(b, '#0b0c0d', 0.0016, 0.0075, 0.0006, [0, 0.066, 0.009]);
  }
  b.pop();
}

function shell(b: Batch, racks: number, w: number, h: number, feeds: readonly Feed[], sheet: ReturnType<typeof labels>) {
  const plain = racks > FINE_UP_TO;
  /** a member of a door frame */
  const bar = (bw: number, bh: number, at: V3) => (plain ? b.box(c, bw, bh, 0.022, at) : b.bevel(c, bw, bh, 0.022, 0.003, at));
  const c = coat();
  const d = CABINET.d;
  const cw = CABINET.w - GAP;
  const doorY0 = BASE + 0.008;
  const doorY1 = h - 0.022;
  const dh = doorY1 - doorY0;
  const dy = (doorY0 + doorY1) / 2;
  const front = d / 2;
  const bodyD = d - 0.05;
  const lock = '#0e1012';
  const zinc = '#8f959a';
  const caster = new THREE.CylinderGeometry(1, 1, 1, plain ? 8 : 14);

  for (let i = 0; i < racks; i++) {
    const x = cabinetX(racks, i);
    // skins, roof and floor
    for (const s of [-1, 1]) b.box(c, 0.018, h - BASE, bodyD, [x + s * (cw / 2 - 0.009), (h + BASE) / 2, 0], undefined, true);
    b.box(c, cw, 0.016, bodyD, [x, h - 0.008, 0], undefined, true);
    b.box(c, cw, 0.02, bodyD, [x, BASE + 0.01, 0]);
    // the space around the rails
    b.box(c, cw - 0.036, h - BASE - 0.036, 0.02, [x, (h + BASE) / 2, 0]);
    // head rail behind each door, which closes the slot under the roof
    for (const s of [-1, 1]) b.box(c, cw - 0.036, 0.05, 0.02, [x, h - 0.041, s * (bodyD / 2 - 0.01)]);
    // six cable entries, three along each side, closed by two brushes that meet in the middle
    for (const s of [-1, 1])
      for (const z of ROOF.z) {
        const at = x + s * ROOF.x;
        b.box(c, ROOF.w + 0.02, 0.004, ROOF.d + 0.02, [at, h + 0.001, z]);
        tintBox(b, '#0b0c0d', ROOF.w, 0.004, ROOF.d, [at, h + 0.0022, z]);
        if (!plain) tintBox(b, '#34393d', ROOF.w - 0.008, 0.002, 0.003, [at, h + 0.0048, z]);
      }
    // the roof lets the air out between them
    tintBox(b, '#0b0c0d', ROOF.field[0], 0.002, ROOF.field[1], [x, h + 0.0006, 0]);
    perforated(b, '#454a4f', ROOF.field[0], ROOF.field[1], [x, h + 0.0036, 0], [-Math.PI / 2, 0, 0]);
    // casters and levelling feet
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        if (plain) {
          tint(b, '#101214', caster, [x + sx * 0.19, 0.028, sz * 0.43], [0, 0, Math.PI / 2], [0.028, 0.034, 0.028]);
          tintBox(b, '#141618', 0.036, BASE, 0.036, [x + sx * 0.258, BASE / 2, sz * 0.545]);
          continue;
        }
        // twin wheel in its fork, and the foot with its black cap that takes the load once the cabinet stands
        for (const k of [-1, 1]) tint(b, '#101214', caster, [x + sx * 0.19 + k * 0.0085, 0.028, sz * 0.43], [0, 0, Math.PI / 2], [0.028, 0.014, 0.028]);
        for (const k of [-1, 1]) tintBox(b, '#2a2d30', 0.003, 0.042, 0.03, [x + sx * 0.19 + k * 0.0185, 0.044, sz * 0.43]);
        tintBox(b, zinc, 0.05, 0.004, 0.06, [x + sx * 0.19, BASE - 0.002, sz * 0.43]);
        tintDisc(b, '#141618', 0.022, 0.02, 14, [x + sx * 0.258, 0.01, sz * 0.545], [0, 0, 0]);
        tintDisc(b, zinc, 0.0065, BASE - 0.018, 6, [x + sx * 0.258, BASE / 2 + 0.01, sz * 0.545], [0, 0, 0]);
      }

    // front door: frame, mesh, swing handle, hinges
    const stile = 0.036;
    const head = 0.052;
    const zf = front - 0.0125;
    for (const s of [-1, 1]) bar(stile, dh, [x + s * (cw / 2 - stile / 2 - 0.001), dy, zf]);
    bar(cw - 2 * stile - 0.002, head, [x, doorY1 - head / 2, zf]);
    bar(cw - 2 * stile - 0.002, head, [x, doorY0 + head / 2, zf]);
    meshPlane(b, cw - 2 * stile, dh - 2 * head, [x, dy, zf + 0.004]);
    const hx = x + cw / 2 - stile / 2 - 0.001;
    handle(b, [hx, 1.06, front - 0.0015], 1, plain);
    for (const f of [0.08, 0.5, 0.92]) tintBox(b, lock, 0.01, 0.06, 0.008, [x - cw / 2 + 0.006, doorY0 + dh * f, front + 0.002]);

    // split rear doors
    const leaf = cw / 2 - 0.0025;
    const zr = -front + 0.0125;
    const st = 0.024;
    for (const s of [-1, 1]) {
      const cx = x + s * (leaf / 2 + 0.0015);
      for (const e of [-1, 1]) bar(st, dh, [cx + e * (leaf / 2 - st / 2), dy, zr]);
      for (const y of [doorY1 - head / 2, doorY0 + head / 2]) bar(leaf - 2 * st, head, [cx, y, zr]);
      meshPlane(b, leaf - 2 * st, dh - 2 * head, [cx, dy, zr - 0.004], BACK);
      for (const f of [0.08, 0.5, 0.92]) tintBox(b, lock, 0.01, 0.06, 0.008, [x + s * (cw / 2 - 0.006), doorY0 + dh * f, -front - 0.002]);
    }
    const lx = x + st / 2 + 0.0015;
    handle(b, [lx, 1.06, 0.0015 - front], -1, plain);

    // rack PDUs on the rear posts, with their brackets, inlet cords and the bundles beside them
    const py = pduY(h);
    for (const side of feeds) {
      const s = side === 'A' ? 1 : -1;
      const px = x + s * PDU.x;
      tintBox(b, '#17191b', PDU.w, PDU.h, PDU.d, [px, py, PDU.z]);
      for (const f of [-0.42, 0.42]) tintBox(b, zinc, 0.022, 0.03, 0.03, [px + s * 0.012, py + f * PDU.h, PDU.z + 0.037]);
      const cord = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
      const top = h - 0.02 - (py + PDU.h / 2);
      tint(b, '#111315', cord, [px, py + PDU.h / 2 + top / 2, PDU.z], undefined, [0.012, top, 0.012]);
      tint(b, '#2f5f9e', cord, [x + s * 0.2, h * 0.52, -0.445], undefined, [0.012, h * 0.82, 0.012]);
      tint(b, '#16181a', cord, [x + s * 0.178, h * 0.5, -0.44], undefined, [0.014, h * 0.78, 0.014]);
      cord.dispose();
      const ties = plain ? 3 : 6;
      for (let k = 0; k < ties; k++) tintBox(b, '#2b2e31', 0.056, 0.012, 0.032, [x + s * 0.19, 0.3 + (k * (h - 0.55)) / (ties - 1), -0.445]);
      sheet.put(b, side, [px, py + PDU.h / 2 - 0.03, PDU.z - PDU.d / 2 - 0.0025], BACK);
      // the same marks on the rear and front rails, where a closed door does not hide them
      sheet.put(b, side, [x + s * 0.2, doorY1 - head / 2, -front + 0.0002], BACK);
      sheet.put(b, side, [x + 0.125 + (side === 'B' ? 0.082 : 0), doorY1 - head / 2, front - 0.0002]);
    }
    sheet.put(b, `n${i}`, [x - 0.12, doorY1 - head / 2, front - 0.0002]);
    sheet.put(b, `n${i}`, [x, doorY1 - head / 2, -front + 0.0002], BACK);
  }

  // seal between neighbours, so no daylight shows through the joint
  for (let i = 1; i < racks; i++) tintBox(b, '#0b0c0d', 0.012, h - BASE - 0.03, bodyD - 0.02, [cabinetX(racks, i) - CABINET.w / 2, (h + BASE) / 2 - 0.004, 0]);

  // end panels, in two halves with cam locks
  for (const s of [-1, 1]) {
    const x = s * (w / 2 - GAP / 2 - 0.001);
    const rot: V3 = [0, (s * Math.PI) / 2, 0];
    const half = (h - BASE - 0.03) / 2;
    for (const k of [0, 1]) {
      const y = BASE + 0.008 + half * (k + 0.5) + k * 0.006;
      b.bevel(c, bodyD - 0.05, half, 0.005, 0.002, [x, y, 0], rot);
      for (const z of [-0.42, 0.42]) tintDisc(b, lock, 0.013, 0.004, 14, [x + s * 0.0035, y + half * 0.4, z], [0, 0, Math.PI / 2]);
      for (const z of [-0.42, 0.42]) tintBox(b, zinc, 0.001, 0.003, 0.014, [x + s * 0.006, y + half * 0.4, z]);
    }
    sheet.put(b, 'sign', [s * (w / 2 + 0.0024), SIGN.y, 0], rot);
  }
}

function equipment(b: Batch, mat: THREE.Material, racks: number, units: number, h: number, feeds: readonly Feed[]) {
  const fh = units * U;
  const y = RAIL0 + fh / 2;
  const front = [0, 1, 2].map((c) => fasciaPlane(c, units));
  const rear = fasciaPlane(REAR, units);
  const outlets = ([0, 1] as const).map((s) => outletPlane(s, PDU.w - 0.004, PDU.h - 0.004));
  for (let i = 0; i < racks; i++) {
    const x = cabinetX(racks, i);
    // no two neighbours alike
    b.add(front[[0, 2, 1, 0, 1, 2][i % 6]!]!, mat, [x, y, CABINET.d / 2 - 0.11]);
    b.add(rear, mat, [x, y, -CABINET.d / 2 + 0.2], BACK);
    for (const f of feeds) b.add(outlets[f === 'A' ? 0 : 1]!, mat, [x + (f === 'A' ? 1 : -1) * PDU.x, pduY(h), PDU.z - PDU.d / 2 - 0.0012], BACK);
  }
  [...front, rear, ...outlets].forEach((g) => g.dispose());
}

/** Lamps of one feed: on the PDU, and beside the A or B mark on both door headers. */
function lamps(b: Batch, mat: THREE.Material, racks: number, h: number, feed: 'A' | 'B') {
  const s = feed === 'A' ? 1 : -1;
  const y = h - 0.022 - 0.026;
  const seg = racks > FINE_UP_TO ? 6 : 12;
  for (let i = 0; i < racks; i++) {
    const x = cabinetX(racks, i);
    b.disc(mat, 0.0062, 0.004, seg, [x + 0.156 + (feed === 'B' ? 0.082 : 0), y, CABINET.d / 2]);
    b.disc(mat, 0.0062, 0.004, seg, [x + s * 0.168, y, -CABINET.d / 2]);
    b.disc(mat, 0.007, 0.004, seg, [x + s * PDU.x, pduY(h) + PDU.h / 2 - 0.062, PDU.z - PDU.d / 2 - 0.003]);
  }
}

const LAMP = '#e9f2ff';

export const rackParts = (f: LoadFacts, l: RackLayout) =>
  built(`rack-row|${l.racks}|${l.given}|${l.units}|${l.feeds.join('')}|${JSON.stringify(f)}`, (b) => shell(b, l.racks, l.size[0], l.size[1], l.feeds, labels(f, l)));
/** Equipment behind the doors and the lamps of one feed, as `RackRow` draws them. */
export const rackLive = (l: RackLayout, feed: Feed, now: Side) =>
  built(`rack-row-${feed}|${l.racks}|${l.units}|${now}`, (b) => lamps(b, now === 'unknown' ? unknownLens() : lampMaterial(LAMP, now === 'live'), l.racks, l.size[1], feed));
export const rackFaces = (l: RackLayout, lit: boolean | 'unknown', faces: () => THREE.Material = () => fasciaMaterial(lit)) =>
  built(`rack-row-faces|${l.racks}|${l.units}|${l.feeds.join('')}|${lit}`, (b) => equipment(b, faces(), l.racks, l.units, l.size[1], l.feeds));

export function RackRow({ unit }: UnitModelProps) {
  const id = unit.ids[0]!;
  const view = useNode(id);
  const model = useSession((s) => s.model);
  const sides = { A: useSide(id, 'feedA'), B: useSide(id, 'feedB') };
  const l = useMemo(() => rackLayout(model, id), [model, id]);
  const facts = useMemo(() => rackFacts(model, id), [model, id]);
  const fixed = useMemo(() => rackParts(facts, l), [facts, l]);
  const supply = supplyOfLoad(view);
  // cabinets that nobody knows about show gray lamps that stand still: dark ones would look dead
  const lit = supply === 'unknown' ? supply : supply === 'live';

  // only a clock for the shader; it asks for no frame of its own
  useFrame((state) => {
    if (lit === true) ledClock.value = state.clock.elapsedTime % 1000;
  });

  return (
    <Pick id={id}>
      <Parts parts={fixed} />
      <Parts parts={rackFaces(l, lit)} />
      {l.feeds.map((f) => (
        <Parts key={f} parts={rackLive(l, f, l.feeds.length === 1 ? supply : supply === 'unknown' ? supply : sides[f])} />
      ))}
    </Pick>
  );
}
