import * as THREE from 'three';
import { built, fitText, lampMaterial, Parts, Pick, SANS, Screen, type Batch, type UnitModelProps, type V3 } from '@openline3d/scene-kit';
import { useNode, type Side } from '@openline3d/session';
import { unknownLens } from '../shared/known';
import { drawNotKnown } from '../ups/head';
import { LabelSheet } from '../shared/labelSheet';
import { supplyOfLoad, turns, workOf } from '../pump/running';
import { bankFace, drawBank } from './bank';
import { drawEvPost, drawEvWall, evFace } from './charger';
import { type LoadText } from './common';
import { drawElevator, drawJunction, drawRelay, drawStand, relayAt, relayFace } from './draw';
import { bankX, outline, type LoadForm, type LoadSize } from './sizes';
import { type LoadBoxProps } from './spec';

const DRAW: Record<LoadForm, (b: Batch, ls: LabelSheet, s: LoadSize, t: LoadText) => void> = {
  relay: drawRelay,
  'ev-wall': drawEvWall,
  'ev-post': drawEvPost,
  elevator: drawElevator,
  bank: drawBank,
  roof: (b, ls, s, t) => {
    drawStand(b, s);
    drawJunction(b, ls, s, t, true);
  },
  junction: (b, ls, s, t) => drawJunction(b, ls, s, t),
};

type Row = readonly [label: string, value: string, unit: string];
/** A small operator display. Dark when the load has no supply, NOT KNOWN when nobody can tell. */
function Display({ now, tag, title, rows, w, h, at }: { now: Side; tag: string; title: string; rows: readonly Row[]; w: number; h: number; at: V3 }) {
  return (
    <Screen
      w={w}
      h={h}
      position={at}
      k={now === 'live' ? `${title}|${rows.join('|')}` : `${now}|${tag}`}
      pxPerM={w > 0.2 ? 1800 : 3200}
      draw={(g, W, H) => {
        if (now === 'unknown') return drawNotKnown(g, W, H, tag);
        const on = now === 'live';
        g.fillStyle = on ? '#0f1f29' : '#050607';
        g.fillRect(0, 0, W, H);
        if (!on) return;
        g.textBaseline = 'middle';
        // one row leaves room for a title that can be read on the small window of a relay panel
        const head = H * (rows.length === 1 ? 0.42 : 0.26);
        g.fillStyle = '#1d3c4d';
        g.fillRect(0, 0, W, head);
        g.fillStyle = '#dff3ff';
        g.textAlign = 'center';
        fitText(g, title, W / 2, head * 0.54, W * 0.92, head * 0.62, 700, SANS);
        const lh = (H - head) / rows.length;
        rows.forEach(([a, v, u], i) => {
          const y = head + lh * (i + 0.5);
          g.textAlign = 'left';
          g.fillStyle = '#8fb0c2';
          fitText(g, a, W * 0.05, y, W * 0.36, lh * 0.44, 600, SANS);
          g.textAlign = 'right';
          g.fillStyle = '#eaf6ff';
          fitText(g, v, W * 0.78, y, W * 0.34, lh * 0.78, 700, SANS);
          g.textAlign = 'left';
          g.fillStyle = '#8fb0c2';
          fitText(g, u, W * 0.81, y, W * 0.16, lh * 0.44, 600, SANS);
        });
      }}
    />
  );
}

/** One decimal as on the nameplate, so that 11.5 kW on the plate is not 12 on the display; none from 100 kW up. */
export const powerOf = (kw: number) => (kw < 100 ? String(Number(kw.toFixed(1))) : kw.toFixed(0));

const dome = new THREE.SphereGeometry(0.0055, 12, 8);
const unitBox = new THREE.BoxGeometry(1, 1, 1);

function Live({ id, tag, s }: { id: string; tag: string; s: LoadSize }) {
  const n = useNode(id);
  const now = supplyOfLoad(n);
  const lamp = (color: string, lit: boolean, glow?: number) => (now === 'unknown' ? unknownLens() : lampMaterial(color, lit, glow));
  const kw = n?.kw ?? 0;
  const work = workOf(n);
  // a load without a power in the document counts as on: nobody can say that it is off
  const loaded = turns(work);
  const known = work !== 'supplied';
  const load: Row = ['LOAD', known ? powerOf(kw) : '-', 'kW'];
  // the current needs a voltage in the document as well
  const amps: Row = ['CURRENT', n?.loadKnown ? n.amps.toFixed(0) : '-', 'A'];
  const say = (running: string, idle: string) => (known ? (loaded ? running : idle) : 'SUPPLY ON');
  // a charger says what the plant knows, the load: its connectors hang in their holders, so no word about a vehicle
  switch (s.form) {
    case 'relay': {
      const f = relayFace(s);
      return (
        <>
          <Parts
            parts={built(`relay-leds|${s.count}|${now}|${loaded}`, (b) => {
              for (let i = 0; i < s.count; i++) {
                const [x, y, z] = relayAt(s, i);
                b.box(lamp('#38c45a', loaded), 0.006, 0.006, 0.003, [x + Math.sign(x) * f.w * 0.09, y, z - 0.0008]);
              }
            })}
          />
          <Display now={now} tag={tag} title={say('LIGHTING ON', 'NO LOAD')} rows={[load]} w={0.108} h={0.029} at={[-0.03, f.lcdY, s.D / 2 + 0.0032]} />
        </>
      );
    }
    case 'ev-wall':
      return (
        <group position={[0, 0, outline(s).back]}>
          <Display now={now} tag={tag} title={say('LOAD ON', 'NO LOAD')} rows={[load]} w={0.128} h={0.068} at={[0, s.y0 + s.H - 0.083, s.D / 2 + 0.0037]} />
          <mesh material={lamp('#4aa3ff', now === 'live', 1.6)} geometry={unitBox} position={[0, s.y0 + s.H - 0.03, s.D / 2 + 0.0006]} scale={[0.09, 0.004, 0.0016]} />
        </group>
      );
    case 'ev-post': {
      const f = evFace(s);
      return (
        <>
          <Display now={now} tag={tag} title={say('LOAD ON', 'NO LOAD')} rows={[load, amps]} w={f.screen[0]} h={f.screen[1]} at={f.screenAt} />
          {!f.wide && <mesh material={lamp('#4aa3ff', now === 'live', 1.6)} geometry={unitBox} position={[0, s.H - 0.05, f.zf + 0.0008]} scale={[f.bw - 0.02, 0.006, 0.002]} />}
        </>
      );
    }
    case 'bank': {
      const f = bankFace(s);
      const c = f.ctrl;
      return (
        <>
          <Display
            now={now}
            tag={tag}
            title={say('LOAD APPLIED', 'NO LOAD APPLIED')}
            rows={[load, amps]}
            w={0.21}
            h={0.14}
            at={[bankX(s, 0) + c.x + f.screen[0], c.y + f.screen[1], f.zf + c.d + 0.0092]}
          />
          <mesh material={lamp('#38c45a', loaded)} geometry={dome} position={[bankX(s, 0) + c.x + c.w * 0.4, c.y + f.screen[1], f.zf + c.d]} />
        </>
      );
    }
    default:
      return null;
  }
}

/** Everything of a load box that stands still. */
export function loadBoxParts(p: LoadBoxProps, tag: string) {
  const s = p.size;
  const t: LoadText = { ...p, tag };
  const { form } = s;
  return built(`load|${tag}|${JSON.stringify(p)}`, (b) => DRAW[form](b, new LabelSheet(2048, 1024, form === 'bank' ? 1800 : 2400), s, t));
}

export function LoadBox({ unit }: UnitModelProps) {
  const id = unit.ids[0]!;
  const p = unit.props as unknown as LoadBoxProps;
  const s = p.size;
  return (
    <Pick id={id}>
      <Parts parts={loadBoxParts(p, unit.tag)} />
      <Live id={id} s={s} tag={unit.tag} />
    </Pick>
  );
}
