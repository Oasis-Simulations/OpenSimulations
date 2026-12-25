import { useRef } from 'react';
import * as THREE from 'three';
import { blackPlastic, brushedSteel, built, buttonBlack, Parts, Pick, Screen, type Batch, type UnitModelProps, type V3 } from '@openline3d/scene-kit';
import { useNode, useSession } from '@openline3d/session';
import {
  bezel,
  cavity,
  channelBase,
  door,
  eyeCaps,
  glandCurb,
  GREY,
  leverHandle,
  louvres,
  quarterTurn,
  ring22,
  screws,
  sheet,
  shell,
  zinc,
  type Rect,
} from '../shared/critical/cabinet';
import { face, nameplate, ratingPlate, say, sign, words } from '../shared/critical/faces';
import { unknownLens } from '../shared/known';
import { drawNotKnown, UI } from '../shared/critical/hmi';
import { sideOf, useSide } from '../shared/critical/live';
import { Lamp, Turn } from '../shared/critical/Moving';
import { labelSheet, type Label } from '../shared/sheet';
import { ampsOf, controllerSupply, drawAts, knownOf, TIMERS, voltsOf, type AtsReading } from './screen';
import { CONTROLLER as C, plateOf, STRUT, type AtsProps } from './spec';

const BASE = 0.075;
const CURB = 0.02;
/** Lamps and switches, from the middle of the controller. */
const LAMPS = [
  { x: -0.128, y: -0.008, text: 'NORMAL AVAILABLE', color: '#eef2f4' },
  { x: -0.128, y: -0.032, text: 'ON NORMAL', color: '#35c06a' },
  { x: 0.012, y: -0.008, text: 'EMERGENCY AVAILABLE', color: '#eef2f4' },
  { x: 0.012, y: -0.032, text: 'ON EMERGENCY', color: '#e5392e' },
  { x: -0.128, y: -0.056, text: 'ENGINE START', color: '#f2b226' },
] as const;
const MODE = { x: -0.075, y: -0.127 };
const TEST = { x: 0.075, y: -0.127 };

const legends = (w: number, h: number, y0: number): Label =>
  face(w, h, (g, W, H) => {
    const k = W / w;
    const X = (x: number) => W / 2 + x * k;
    const Y = (y: number) => H / 2 - (y - y0) * k;
    g.fillStyle = '#23282b';
    g.fillRect(0, 0, W, H);
    const t = (s: string, x: number, y: number, px: number, max: number, align: CanvasTextAlign = 'center') => say(g, s, X(x), Y(y), max * k, px * k, '#e4e8ea', 700, align);
    for (const l of LAMPS) t(l.text, l.x + 0.011, l.y, 0.0088, 0.112, 'left');
    t('AUTO', MODE.x - 0.034, MODE.y + 0.024, 0.0095, 0.04);
    t('MANUAL', MODE.x + 0.034, MODE.y + 0.024, 0.0095, 0.045);
    t('MODE', MODE.x, MODE.y - 0.03, 0.009, 0.06);
    t('TEST', TEST.x, TEST.y - 0.03, 0.009, 0.06);
    g.strokeStyle = '#59646b';
    g.lineWidth = 0.0006 * k;
    g.beginPath();
    g.moveTo(X(-0.135), Y(-0.076));
    g.lineTo(X(0.135), Y(-0.076));
    g.stroke();
  });
const LEGEND = { w: 0.284, h: 0.176, y: -0.085 };

function labelsOf(p: AtsProps): Record<string, Label> {
  const { facts } = p;
  const rows = plateOf(p);
  return {
    name: nameplate(0.3, 0.09, [facts.tag, [p.rating, facts.volts].filter(Boolean).join('   ')]),
    title: words(0.34, 0.03, p.bypassIsolation ? 'TRANSFER SWITCH WITH BYPASS ISOLATION' : 'AUTOMATIC TRANSFER SWITCH', null, '#1a1e21'),
    rating: ratingPlate(0.19, 0.026 + rows.length * 0.0145, 'TRANSFER SWITCH', rows),
    warn: sign(0.15, 0.1, 'WARNING', ['Hazardous voltage inside', 'More than one source']),
    legends: legends(LEGEND.w, LEGEND.h, LEGEND.y),
    bypass: words(0.2, 0.026, 'BYPASS SWITCH', null, '#1a1e21'),
    isolate: words(0.2, 0.026, 'ISOLATION HANDLE', null, '#1a1e21'),
    normalMark: words(0.07, 0.02, 'NORMAL', null, '#1a1e21'),
    emergencyMark: words(0.07, 0.02, 'EMERGENCY', null, '#1a1e21'),
    autoMark: words(0.07, 0.02, 'AUTOMATIC', null, '#1a1e21'),
  };
}

function controllerPanel(b: Batch, x: number, y: number, z: number) {
  bezel(b, x, y + C.screen.y, C.screen.w, C.screen.h, z);
  sheet(b, blackPlastic(), [x - C.w / 2, x + C.w / 2, y - C.h / 2, y + C.h / 2], z + 0.006, 0.006);
  for (const l of LAMPS) b.disc(blackPlastic(), 0.0062, 0.003, 18, [x + l.x, y + l.y, z + 0.0085]);
  ring22(b, x + MODE.x, y + MODE.y, z + 0.0075);
  ring22(b, x + TEST.x, y + TEST.y, z + 0.0075);
  b.disc(buttonBlack(), 0.0105, 0.008, 24, [x + TEST.x, y + TEST.y, z + 0.0155]);
}

/** Two lengths of channel on the wall; the enclosure is bolted to them. */
function wallRails(b: Batch, w: number, y0: number, h: number, zBack: number) {
  for (const y of [y0 + 0.11, h - 0.11]) {
    b.box(zinc(), w - 0.03, STRUT, STRUT, [0, y, zBack + STRUT / 2], undefined, true);
    for (const s of [-1, 1]) b.box(cavity(), 0.001, 0.022, 0.026, [s * (w / 2 - 0.0145), y, zBack + STRUT / 2 + 0.004]);
  }
}

function body(p: AtsProps, [w, h, d]: V3) {
  const s = labelSheet(`ats|${JSON.stringify(p)}`, labelsOf(p));
  return built(`ats|${w}|${h}|${d}|${JSON.stringify(p)}`, (b) => {
    const z = d / 2;
    const { x: cx, y: cy } = p.controller;
    const small = p.mount === 'wall' || d < 1;
    if (p.mount === 'wall') {
      wallRails(b, w, p.y0, h, -d / 2);
      b.push([0, 0, STRUT / 2]);
      shell(b, GREY, { x0: -w / 2, x1: w / 2, y0: p.y0, y1: h, d: d - STRUT, plain: true });
      b.pop();
    }
    if (small) {
      const floor = p.mount === 'floor';
      const y0 = floor ? BASE : p.y0;
      const top = floor ? h - CURB : h;
      if (floor) {
        shell(b, GREY, { x0: -w / 2, x1: w / 2, y0: BASE, y1: top, d });
        channelBase(b, GREY, -w / 2, w / 2, BASE, d);
        glandCurb(b, GREY, 0, -d / 2 + 0.17, w - 0.12, 0.22, top, h);
      }
      const r: Rect = [-w / 2, w / 2, y0 + 0.004, top - 0.004];
      door(b, GREY, r, z, { hinge: 'left' });
      const n = h - y0 > 1.3 ? 3 : 2;
      for (let i = 0; i < n; i++) quarterTurn(b, w / 2 - 0.035, y0 + 0.12 + ((top - y0 - 0.24) * i) / (n - 1), z);
      if (floor) {
        louvres(b, GREY.door(), 0, y0 + 0.17, w * 0.6, 6, z);
        if (h > 1.7) louvres(b, GREY.door(), 0, top - 0.075, w * 0.6, 3, z);
        eyeCaps(b, -w / 2, w / 2, top, d);
      }
    } else {
      const top = h - CURB;
      shell(b, GREY, { x0: -w / 2, x1: w / 2, y0: BASE, y1: top, d });
      eyeCaps(b, -w / 2, w / 2, top, d);
      glandCurb(b, GREY, 0, -d / 2 + 0.24, Math.min(w - 0.12, 1.4), 0.36, top, h);
      for (const sec of p.sections) {
        const { x0, x1 } = sec;
        const mx = (x0 + x1) / 2;
        const sw = x1 - x0;
        channelBase(b, GREY, x0, x1, BASE, d);
        const lower: Rect = [x0, x1, BASE + 0.004, 0.72];
        const upper: Rect = [x0, x1, 0.72, h - 0.24];
        const head: Rect = [x0, x1, h - 0.24, top - 0.004];
        door(b, GREY, upper, z, { hinge: 'left' });
        leverHandle(b, x1 - 0.06, 1.12, z);
        sheet(b, GREY.door(), [lower[0] + 0.0015, lower[1] - 0.0015, lower[2], lower[3] - 0.0015], z);
        screws(b, lower, z, 0.4, 0.024);
        louvres(b, GREY.door(), mx, 0.34, sw * 0.62, 10, z);
        sheet(b, GREY.door(), [head[0] + 0.0015, head[1] - 0.0015, head[2] + 0.0015, head[3]], z);
        screws(b, head, z, 0.4, 0.024);
        if (sec.use === 'bypass') bypassFront(b, mx, z, s);
        else if (sec.use === 'power') s.put(b, 'warn', [mx, 1.6, z + 0.001]);
        if (sec !== p.sections[0]) louvres(b, GREY.door(), mx, h - 0.13, sw * 0.62, 5, z);
      }
    }
    controllerPanel(b, cx, cy, z);
    s.put(b, 'legends', [cx, cy + LEGEND.y, z + 0.0072]);
    // plates: on the head cover of a large unit, on the door of a small one
    const big = !small;
    const py = big ? h - 0.125 : p.mount === 'wall' ? h - 0.09 : h - (h > 1.7 ? 0.2 : 0.12);
    s.put(b, 'name', [cx, py, z + 0.001]);
    const under = cy - C.h / 2;
    if (p.mount === 'wall' && h - p.y0 < 0.9) {
      s.put(b, 'rating', [cx - 0.12, under - 0.075, z + 0.001]);
      s.put(b, 'warn', [cx + 0.09, under - 0.075, z + 0.001]);
    } else {
      if (big) s.put(b, 'title', [cx, h - 0.3, z + 0.001]);
      s.put(b, 'rating', [cx - 0.1, under - 0.1, z + 0.001]);
      s.put(b, 'warn', [cx + 0.1, under - 0.1, z + 0.001]);
    }
  });
}

/** Manual bypass section: the switch handle, its positions, and the isolation handle for the drawout switch. */
function bypassFront(b: Batch, x: number, z: number, s: ReturnType<typeof labelSheet>) {
  s.put(b, 'bypass', [x, 1.79, z + 0.001]);
  s.put(b, 'normalMark', [x - 0.13, 1.7, z + 0.001]);
  s.put(b, 'autoMark', [x, 1.735, z + 0.001]);
  s.put(b, 'emergencyMark', [x + 0.13, 1.7, z + 0.001]);
  b.disc(blackPlastic(), 0.06, 0.012, 36, [x, 1.6, z + 0.006]);
  b.bevel(blackPlastic(), 0.034, 0.17, 0.03, 0.008, [x, 1.63, z + 0.027]);
  s.put(b, 'isolate', [x, 1.38, z + 0.001]);
  b.disc(blackPlastic(), 0.034, 0.01, 30, [x, 1.29, z + 0.005]);
  b.disc(brushedSteel(), 0.012, 0.012, 6, [x, 1.29, z + 0.012]);
}

const selector = new THREE.BoxGeometry(0.0075, 0.024, 0.012);

function Live({ id, p, d }: { id: string; p: AtsProps; d: number }) {
  const view = useNode(id);
  const position = useSession((s) => knownOf(s, id).position);
  const known = useSession((s) => knownOf(s, id).state);
  // a controller whose position is a guess has timers and an engine call that are guesses too; its mode was set by a person
  const sure = position !== 'unknown';
  const auto = useSession((s) => s.plant.state.ats[id]?.mode !== 'manual');
  const start = useSession((s) => !!s.plant.state.ats[id]?.startSignal);
  const timer = useSession((s) => s.plant.state.ats[id]?.timer?.name ?? null);
  const seconds = useSession((s) => Math.ceil(s.plant.state.ats[id]?.timer?.remaining ?? 0));
  const s1 = useSession((s) => !!s.plant.state.ats[id]?.s1Ok);
  const s2 = useSession((s) => !!s.plant.state.ats[id]?.s2Ok);
  const normalV = useSession((s) => s.solution.nodes[id]?.terminals.normal?.v ?? 0);
  const emergencyV = useSession((s) => s.solution.nodes[id]?.terminals.emergency?.v ?? 0);
  const normal = useSide(id, 'normal');
  const emergency = useSide(id, 'emergency');
  const load = useSide(id, 'load');
  const lostAt = useRef<number | null>(null);
  const supply = useSession((s) => {
    const n = sideOf(s.solution, id, 'normal');
    const e = sideOf(s.solution, id, 'emergency');
    const { t } = s.plant.state;
    // a plant that was set back in time starts the count again
    lostAt.current = n !== 'dead' || e !== 'dead' ? null : Math.min(lostAt.current ?? t, t);
    return controllerSupply(n, e, lostAt.current === null ? 0 : t - lostAt.current);
  });
  const powered = supply === 'source' || supply === 'reserve';
  const r: AtsReading = {
    tag: p.facts.tag,
    reserve: supply === 'reserve',
    position,
    auto: known ? auto : null,
    normal,
    emergency,
    normalV: voltsOf(normal, normalV),
    emergencyV: voltsOf(emergency, emergencyV),
    load,
    timer: timer && sure ? (TIMERS[timer] ?? timer) : null,
    seconds: sure ? seconds : 0,
    kw: view?.kwKnown ? Math.round(view.kw) : null,
    amps: ampsOf(view),
    // a share of a rating in amperes, so without a current there is none
    pct: ampsOf(view) === null || view?.pct == null ? null : Math.round(view.pct),
    start: sure ? start : null,
  };
  const { x, y } = p.controller;
  const z = d / 2;
  const on = (side: 'normal' | 'emergency') => (position === 'unknown' ? 'unknown' : position === side);
  const lit = [normal === 'unknown' ? 'unknown' : s1, on('normal'), emergency === 'unknown' ? 'unknown' : s2, on('emergency'), sure ? start : 'unknown'] as const;
  return (
    <>
      <Screen
        w={C.screen.w}
        h={C.screen.h}
        position={[x, y + C.screen.y, z + 0.0065]}
        k={powered ? JSON.stringify(r) : supply}
        pxPerM={3800}
        draw={(g, W, H) => {
          if (powered) return drawAts(g, W, H, r);
          if (supply === 'unknown') return drawNotKnown(g, W, H, r.tag);
          g.fillStyle = '#000';
          g.fillRect(0, 0, W, H);
        }}
      />
      {LAMPS.map((l, i) => (
        <Lamp key={l.text} at={[x + l.x, y + l.y, z + 0.0095]} color={l.color} lit={supply === 'unknown' ? 'unknown' : powered && lit[i]!} r={0.0048} />
      ))}
      <Turn at={[x + MODE.x, y + MODE.y, z + 0.0185]} axis="z" angle={!known ? 0 : auto ? 0.7 : -0.7}>
        <mesh geometry={selector} material={known ? buttonBlack() : unknownLens()} />
        <mesh position={[0, 0.0065, 0.0062]} scale={[0.0016, 0.009, 0.0006]} material={pointer()}>
          <boxGeometry />
        </mesh>
      </Turn>
    </>
  );
}
const mark = new THREE.MeshStandardMaterial({ color: UI.ink, roughness: 0.5 });
const pointer = () => mark;

export function Ats({ unit }: UnitModelProps) {
  const id = unit.ids[0]!;
  const p = unit.props as AtsProps;
  return (
    <Pick id={id}>
      <Parts parts={body(p, unit.size)} />
      <Live id={id} p={p} d={unit.size[2]} />
    </Pick>
  );
}
