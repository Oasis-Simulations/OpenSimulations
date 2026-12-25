import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Model } from '@openline3d/core';
import { useNode, useSession, type NodeView } from '@openline3d/session';
import { blackPlastic, brushedSteel, built, darkSteel, fitText, Parts, Pick, SANS, textMaterial, type Batch, type Part, type UnitModelProps, type V3 } from '@openline3d/scene-kit';
import { loadFacts, type LoadFacts } from '../shared/facts';
import { NOT_KNOWN, UNKNOWN_FLAG } from '../shared/known';
import { along } from '../shared/piping';
import { drawNameplate } from '../shared/screens';
import { labelSheet, tintBox, tintDisc, type LabelSheet } from '../shared/sheet';
import { useSpin } from '../shared/spin';
import { shortTag } from '../ups/head';
import { phasesOf } from '../ups/phases';
import { buildCompressor, compressorMarks } from './compressor';
import { buildFan, fanMarks } from './fan';
import { WorkScreen } from './Panel';
import { drawMotorPlate, motorRows, PLATE, plateScale, ratedKw } from './plate';
import { turns, workOf } from './running';
import { buildShaft, shaftMarks, type Needles } from './shaft';
import { driveLayout, switchY, type CompressorLayout, type DriveLayout, type FanLayout, type ShaftLayout } from './spec';

const TITLES = { pump: 'Pump', compressor: 'Air compressor', fan: 'Fan', motor: 'Motor' } as const;

/** The facts of a load, and its phases where the document has them. */
export interface DriveFacts extends LoadFacts {
  phases: 1 | 3 | null;
}
export const driveFacts = (model: Model, id: string): DriveFacts => {
  const f = loadFacts(model, id);
  // the shared words round to tenths, and a small motor needs the hundredths
  const ratings = f.kw ? [ratedKw(f.kw), ...f.ratings.slice(1)] : f.ratings;
  return { ...f, ratings, phases: phasesOf(model, id) };
};

function labels(f: DriveFacts, l: DriveLayout): LabelSheet {
  const pw = l.machine === 'compressor' ? 0.24 : Math.min(0.26, l.stand.box.w * 0.74);
  const scale = plateScale(l.frame);
  return labelSheet(`drive|${l.machine}|${pw}|${JSON.stringify(f)}`, {
    plate: { w: pw, h: pw / 2, draw: (g, W, H) => drawNameplate(g, W, H, f, TITLES[l.machine]) },
    motor: { w: PLATE.w * scale, h: PLATE.h * scale, draw: (g, W, H) => drawMotorPlate(g, W, H, `Motor  ${shortTag(f.tag, 24)}`, motorRows(f)) },
    volt: {
      w: pw * 0.72,
      h: pw * 0.32,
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
    dial: {
      w: 0.096,
      h: 0.096,
      draw(g, W, H) {
        // marks without numbers: the model has no pressure
        g.fillStyle = '#f4f3ee';
        g.fillRect(0, 0, W, H);
        g.save();
        g.translate(W / 2, H / 2);
        g.strokeStyle = '#15181d';
        for (let i = 0; i <= 20; i++) {
          const a = ((225 - i * 13.5) * Math.PI) / 180;
          const big = i % 5 === 0;
          g.lineWidth = W * (big ? 0.014 : 0.007);
          g.beginPath();
          g.moveTo(Math.cos(a) * W * 0.36, -Math.sin(a) * W * 0.36);
          g.lineTo(Math.cos(a) * W * (big ? 0.27 : 0.31), -Math.sin(a) * W * (big ? 0.27 : 0.31));
          g.stroke();
        }
        g.restore();
        g.fillStyle = '#15181d';
        g.textAlign = 'center';
        g.font = `600 ${H * 0.075}px ${SANS}`;
        g.fillText('Pressure', W / 2, H * 0.74);
      },
    },
    turn: {
      w: 0.036,
      h: 0.056,
      draw(g, W, H) {
        g.fillStyle = '#f0efe9';
        g.fillRect(0, 0, W, H);
        g.fillStyle = '#15181d';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        fitText(g, 'Rotation', W / 2, H * 0.14, W * 0.9, H * 0.16, 700);
        // the near side of the wheel goes down
        g.fillRect(W * 0.44, H * 0.27, W * 0.12, H * 0.36);
        g.beginPath();
        g.moveTo(W * 0.5, H * 0.92);
        g.lineTo(W * 0.24, H * 0.6);
        g.lineTo(W * 0.76, H * 0.6);
        g.fill();
      },
    },
  });
}

const cone = () => new THREE.CylinderGeometry(1, 1, 1, 26);
/** Hub halves, the element between them, and one painted mark that makes the turning easy to see. */
function coupling(b: Batch, r: number, len: number) {
  const g = cone();
  const steel = darkSteel();
  for (const s of [-1, 1]) {
    b.add(g, steel, [s * len * 0.3, 0, 0], along('x'), [r * 0.72, len * 0.4, r * 0.72]);
    b.add(g, steel, [s * len * 0.1, 0, 0], along('x'), [r, len * 0.12, r]);
    tintBox(b, '#f0efe9', len * 0.38, 0.003, r * 0.42, [s * len * 0.3, r * 0.72, 0]);
    tintBox(b, '#f0efe9', len * 0.11, 0.003, r * 0.42, [s * len * 0.1, r, 0]);
    for (let i = 0; i < 6; i++) {
      const a = ((i + 0.5) / 6) * Math.PI * 2;
      b.cyl(brushedSteel(), 0.005, 0.005, len * 0.02, 6, [s * len * 0.165, Math.cos(a) * r * 0.85, Math.sin(a) * r * 0.85], along('x'));
    }
  }
  tintDisc(b, '#8c2f24', r * 0.9, len * 0.08, 26, [0, 0, 0], along('x'));
  g.dispose();
}
/** Radial blades about x, one of them marked. */
function blades(b: Batch, r: number, n: number, depth: number, x = 0, colour = '#23272a') {
  tintDisc(b, colour, r * 0.26, depth, 20, [x, 0, 0], along('x'));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const p: V3 = [x, Math.cos(a) * r * 0.62, Math.sin(a) * r * 0.62];
    tintBox(b, i ? colour : '#d9dbd8', 0.006, r * 0.74, r * 0.34, p, [a, 0.55, 0]);
  }
}

function Turning({ parts, position, axis, spin }: { parts: readonly Part[]; position: V3; axis: 'x' | 'z'; spin: { on: boolean; rate: number } }) {
  const ref = useRef<THREE.Group>(null);
  useSpin(spin.on, spin.rate, (a) => {
    // a fan turns clockwise seen from its drive, toward the outlet
    if (ref.current) ref.current.rotation[axis] = axis === 'z' ? -a : a;
  });
  return (
    <group ref={ref} position={position}>
      <Parts parts={parts} shadows={false} />
    </group>
  );
}

const needleGeo = new THREE.PlaneGeometry(0.0032, 0.04).translate(0, 0.012, 0);
const LOW = Math.PI * 0.55;
function Gauges({ at, on }: { at: Needles; on: boolean }) {
  const ref = useRef<THREE.Mesh>(null);
  // still water keeps the system under a little pressure; the pump adds to it
  useSpin(on, 0, (_, share) => {
    if (ref.current) ref.current.rotation.z = LOW - 1.75 * share * share;
  });
  return (
    <>
      <mesh ref={ref} geometry={needleGeo} material={blackPlastic()} position={at.discharge} rotation={[0, 0, LOW]} />
      <mesh geometry={needleGeo} material={blackPlastic()} position={at.suction} rotation={[0, 0, LOW]} />
    </>
  );
}

function ShaftMachine({ l, f, on, sheet }: { l: ShaftLayout; f: DriveFacts; on: boolean; sheet: LabelSheet }) {
  const { fixed, needles } = useMemo(() => shaftParts(l, f, sheet), [l, f, sheet]);
  const m = shaftMarks(l);
  const turning = useMemo(
    () =>
      built(`drive-turn|${JSON.stringify(m)}|${l.xm}`, (b) => {
        coupling(b, m.hub.r, m.hub.len);
        blades(b, m.fan.r, 7, 0.05, m.fan.x - m.hub.x);
      }),
    // the marks are plain numbers from the layout
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [l],
  );
  return (
    <>
      <Parts parts={fixed} />
      <Turning parts={turning} position={[m.hub.x, l.ys, l.zs]} axis="x" spin={{ on, rate: 1.4 }} />
      {needles && <Gauges at={needles} on={on} />}
    </>
  );
}
const needleCache = new Map<string, Needles | null>();
function shaftParts(l: ShaftLayout, f: DriveFacts, sheet: LabelSheet) {
  const key = `drive-shaft|${JSON.stringify([l, f])}`;
  const fixed = built(key, (b) => needleCache.set(key, buildShaft(b, l, sheet)));
  return { fixed, needles: needleCache.get(key) ?? null };
}

/** Sheave seen from the front: rim, hub and arms, one arm marked. Turns about z. */
function sheave(b: Batch, r: number, z: number, x = 0, y = 0) {
  b.push([x, y, z], [0, -Math.PI / 2, 0]);
  tintDisc(b, '#4a5054', r * 0.3, 0.07, 24, [0, 0, 0], along('x'));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    tintBox(b, i ? '#4a5054' : '#f0efe9', 0.03, r * 0.72, r * 0.16, [0, Math.cos(a) * r * 0.52, Math.sin(a) * r * 0.52], [a, 0, 0]);
  }
  b.add(rimGeometry(r), darkSteel(), [0, 0, 0], [0, Math.PI / 2, 0]);
  b.pop();
}
const rings = new Map<number, THREE.BufferGeometry>();
function rimGeometry(r: number) {
  let g = rings.get(r);
  if (!g) {
    g = new THREE.LatheGeometry(
      [
        [r * 0.84, -0.032],
        [r, -0.032],
        [r * 0.96, -0.012],
        [r, 0],
        [r * 0.96, 0.012],
        [r, 0.032],
        [r * 0.84, 0.032],
        [r * 0.84, -0.032],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
      36,
    ).rotateX(Math.PI / 2);
    rings.set(r, g);
  }
  return g;
}

function FanMachine({ l, f, on, sheet }: { l: FanLayout; f: DriveFacts; on: boolean; sheet: LabelSheet }) {
  const k = fanMarks(l);
  const fixed = useMemo(() => fanParts(l, f, sheet), [l, f, sheet]);
  const big = useMemo(
    () =>
      built(`fan-wheel|${JSON.stringify(k)}`, (b) => {
        sheave(b, k.big, k.zb + 0.045);
        // backward curved wheel behind the inlet
        const z = k.zi + 0.05;
        tintDisc(b, '#59636a', k.ri * 0.16, 0.05, 24, [0, 0, z]);
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2;
          tintBox(b, i ? '#59636a' : '#e4e6e3', k.ri * 0.62, 0.008, 0.05, [Math.cos(a) * k.ri * 0.52, Math.sin(a) * k.ri * 0.52, z + 0.012], [0, 0, a + 0.7]);
        }
        tintDisc(b, '#3f484e', k.ri * 0.86, 0.006, 40, [0, 0, z + 0.045]);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [l],
  );
  const small = useMemo(
    () =>
      built(`fan-motor|${JSON.stringify(k)}|${l.frame.frame}`, (b) => {
        sheave(b, k.small, k.zb + 0.045);
        const m = l.frame;
        const cowl = (m.C - m.N) * 0.0254 * 0.17;
        const back = k.zb + 0.012 - m.C * 0.0254 + cowl * 0.38;
        b.push([0, 0, back], [0, -Math.PI / 2, 0]);
        blades(b, m.P * 0.0254 * 0.36, 7, 0.05);
        b.pop();
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [l],
  );
  return (
    <>
      <Parts parts={fixed} />
      <Turning parts={big} position={[k.x, k.y, 0]} axis="z" spin={{ on, rate: 0.9 }} />
      <Turning parts={small} position={[k.xm, k.ym, 0]} axis="z" spin={{ on, rate: 0.9 / 0.62 }} />
    </>
  );
}
/** V-belts, drawn still: a moving belt without a mark looks the same. */
function belts(b: Batch, l: FanLayout) {
  const k = fanMarks(l);
  const dy = k.y - k.ym;
  const t = Math.asin((k.big - k.small) / dy);
  for (const s of [-1, 1]) {
    const ax = k.x + s * Math.cos(t) * k.big;
    const ay = k.y - Math.sin(-t) * k.big;
    const bx = k.xm + s * Math.cos(t) * k.small;
    const by = k.ym - Math.sin(-t) * k.small;
    for (const z of [-0.02, 0, 0.02])
      tintBox(b, '#141617', 0.012, Math.hypot(ax - bx, ay - by), 0.014, [(ax + bx) / 2, (ay + by) / 2, k.zb + 0.045 + z], [0, 0, Math.atan2(bx - ax, ay - by)]);
  }
}

function CompressorMachine({ l, f, view, turning, sheet }: { l: CompressorLayout; f: DriveFacts; view: NodeView | undefined; turning: boolean; sheet: LabelSheet }) {
  const k = compressorMarks(l);
  const fixed = useMemo(() => compressorParts(l, f, sheet), [l, f, sheet]);
  const fan = useMemo(() => built(`comp-fan|${k.fan.r}`, (b) => blades(b, k.fan.r, 6, 0.06, 0, '#30363a')), [k.fan.r]);
  const at: V3 = [k.panel.x, k.panel.y, k.panel.z + 0.0005];
  return (
    <>
      <Parts parts={fixed} />
      <Turning parts={fan} position={[k.fan.x - 0.02, k.fan.y, k.fan.z]} axis="x" spin={{ on: turning, rate: 1.2 }} />
      <WorkScreen view={view} f={f} w={k.panel.w} h={k.panel.h} at={at} />
    </>
  );
}

const compressorParts = (l: CompressorLayout, f: DriveFacts, sheet: LabelSheet) => built(`drive-comp|${JSON.stringify([l, f])}`, (b) => buildCompressor(b, l, sheet));
const fanParts = (l: FanLayout, f: DriveFacts, sheet: LabelSheet) =>
  built(`drive-fan|${JSON.stringify([l, f])}`, (b) => {
    buildFan(b, l, sheet);
    belts(b, l);
  });
/** Everything that stands still, for any of the machines. */
export function driveParts(l: DriveLayout, f: DriveFacts): readonly Part[] {
  const sheet = labels(f, l);
  return l.machine === 'compressor' ? compressorParts(l, f, sheet) : l.machine === 'fan' ? fanParts(l, f, sheet) : shaftParts(l, f, sheet).fixed;
}

/**
 * A machine without a display says on its local disconnect that nobody knows its state. Its shaft goes on
 * turning meanwhile, because one that stands still would look dead.
 */
export function standFlag(l: ShaftLayout | FanLayout): { at: V3; w: number; h: number } {
  const { x, z, box } = l.stand;
  const pw = Math.min(0.26, box.w * 0.74);
  const y = switchY(box, l.size[1]);
  // the free strip of the door between the nameplate and the warning sign
  const top = y + box.h * 0.2 - pw / 4;
  const bottom = y - box.h * 0.18 + pw * 0.16;
  const h = Math.min(top - bottom - 0.006, pw * 0.27);
  return { at: [x - 0.025, (top + bottom) / 2, z + box.d - 0.0195], w: h / 0.27, h };
}
const flagPlane = new THREE.PlaneGeometry(1, 1);

/**
 * A power that is known without a voltage is still a power. `workOf` asks whether the current is known too,
 * and it is shared with units that are finished, so this unit answers for itself.
 */
export const seenByMachine = <V extends Pick<NodeView, 'kwKnown' | 'loadKnown'>>(view: V | undefined): V | undefined => view && { ...view, loadKnown: view.kwKnown };

export function Pump({ unit }: UnitModelProps) {
  const id = unit.ids[0]!;
  const node = useNode(id);
  const view = useMemo(() => seenByMachine(node), [node]);
  const model = useSession((s) => s.model);
  const l = useMemo(() => driveLayout(model, id), [model, id]);
  const f = useMemo(() => driveFacts(model, id), [model, id]);
  const work = workOf(view);
  const turning = turns(work);
  const flag = work === 'unknown' && l.machine !== 'compressor' ? standFlag(l) : null;
  const sheet = useMemo(() => labels(f, l), [f, l]);
  return (
    <Pick id={id}>
      {l.machine === 'compressor' ? (
        <CompressorMachine l={l} f={f} view={view} turning={turning} sheet={sheet} />
      ) : l.machine === 'fan' ? (
        <FanMachine l={l} f={f} on={turning} sheet={sheet} />
      ) : (
        <ShaftMachine l={l} f={f} on={turning} sheet={sheet} />
      )}
      {flag && <mesh geometry={flagPlane} material={textMaterial(NOT_KNOWN, 0.16, 0.0432, UNKNOWN_FLAG.bg, UNKNOWN_FLAG.fg)} position={flag.at} scale={[flag.w, flag.h, 1]} />}
    </Pick>
  );
}
