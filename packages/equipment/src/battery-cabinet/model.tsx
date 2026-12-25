import { built, HitBox, Parts, Pick, Screen, type Batch, type UnitModelProps, type V3 } from '@openline3d/scene-kit';
import { useNode } from '@openline3d/session';
import { BreakerHandle, breakerCase, breakerFace, breakerSize, facePos } from '../shared/critical/Breaker';
import { door, eyeCaps, glandCurb, louvres, shell } from '../shared/critical/cabinet';
import { nameplate, sign, words } from '../shared/critical/faces';
import { labelSheet, type Label } from '../shared/sheet';
import { casterFrame, channelFrame, GRAPHITE, operatorPanel } from '../ups/hardware';
import { useReading } from '../ups/head';
import { leverOf, readBattery } from './read';
import { drawBattery } from './screen';
import type { BatteryProps, BreakerSlot } from './spec';

const BASE = 0.1;
const CURB = 0.02;

function labelsOf(p: BatteryProps): Record<string, Label> {
  const out: Record<string, Label> = {
    name: nameplate(0.3, 0.09, [p.tag, [p.volts, p.feeds && `FEEDS ${p.feeds}`].filter(Boolean).join('   ')]),
    danger: sign(0.2, 0.13, 'DANGER', ['DC stored energy', 'Battery stays energized', 'with its breaker open']),
  };
  for (let i = 0; i < p.count; i++) out[`c${i}`] = words(0.26, 0.034, p.count > 1 ? `BATTERY CABINET ${i + 1} OF ${p.count}` : 'BATTERY CABINET', '#17191b', '#e9ecec');
  for (const b of p.breakers) {
    const s = sizeOf(b);
    out[`f${b.id}`] = breakerFace(s, b.a);
    out[`t${b.id}`] = nameplate(0.18 * b.k, 0.05 * b.k, [b.tag, b.rating ? `${b.rating}  BATTERY BREAKER` : 'BATTERY BREAKER']);
  }
  return out;
}
const sizeOf = (b: BreakerSlot) => {
  const s = breakerSize(b.a);
  return { w: s.w * b.k, h: s.h * b.k };
};

/** Groups of pressed louvres in the outer sides of the lithium cabinet, which cools without fans. */
function sideVents(b: Batch, x: number, side: 1 | -1, d: number) {
  b.push([x, 0, 0], [0, (side * Math.PI) / 2, 0]);
  for (const y of [0.42, 0.86, 1.3, 1.74]) for (const at of [-0.17, 0.17]) louvres(b, GRAPHITE.body(), at * (d / 0.75), y, 0.2, 6, 0);
  b.pop();
}

function body(p: BatteryProps, [w, h, d]: V3) {
  const s = labelSheet(`battery|${JSON.stringify(p)}`, labelsOf(p));
  return built(`battery|${JSON.stringify(p)}`, (b) => {
    const z = d / 2;
    const top = h - CURB;
    for (let i = 0; i < p.count; i++) {
      const x0 = -w / 2 + p.cw * i;
      const x1 = x0 + p.cw;
      const cx = (x0 + x1) / 2;
      shell(b, GRAPHITE, { x0, x1, y0: BASE, y1: top, d, left: i === 0, right: i === p.count - 1, outlet: p.lithium ? 'none' : 'grilles' });
      (p.lithium ? casterFrame : channelFrame)(b, GRAPHITE, x0, x1, BASE, d);
      eyeCaps(b, x0, x1, top, d);
      door(b, GRAPHITE, [x0, x1, BASE + 0.004, top - 0.006], z, { hinge: 'left', handleY: 1.3 });
      glandCurb(b, GRAPHITE, cx, -d / 2 + 0.2, p.cw - 0.16, 0.24, top, h);
      if (i > 0) s.put(b, `c${i}`, [cx, p.lithium ? 1.25 : top - 0.26, z + 0.001]);
      if (i > 0) s.put(b, 'danger', [cx, 1.45, z + (p.lithium ? 0.003 : 0.001)]);
    }
    if (p.lithium) for (const k of [-1, 1] as const) sideVents(b, (k * w) / 2, k, d);
    const q = p.display;
    operatorPanel(b, q.x, q.y, q.w, q.h, z);
    s.put(b, 'name', [q.x, 1.72, z + 0.001]);
    s.put(b, 'c0', [q.x, 1.645, z + 0.001]);
    // the first cabinet carries the sign clear of its breakers
    const n = p.breakers.filter((k) => Math.abs(k.x - q.x) < 0.01).length;
    s.put(b, 'danger', [n > 1 && !p.lithium ? q.x + 0.27 : q.x, n > 1 ? (p.lithium ? 1.86 : 1.03) : n ? 0.64 : 1.27, z + 0.001]);
    for (const k of p.breakers) {
      const size = sizeOf(k);
      breakerCase(b, size, k.x, k.y, z);
      s.put(b, `f${k.id}`, facePos(k.x, k.y, z));
      s.put(b, `t${k.id}`, [k.x, k.y + size.h / 2 + 0.05 * k.k, z + 0.001]);
    }
  });
}

function Monitor({ id, p, d }: { id: string; p: BatteryProps; d: number }) {
  const r = useReading((s) => readBattery(s, id, p));
  const q = p.display;
  // the monitor runs from the battery itself, which is live at every charge
  return <Screen w={q.w} h={q.h} position={[q.x, q.y, d / 2 + 0.0075]} k={JSON.stringify(r)} pxPerM={3800} draw={(g, W, H) => drawBattery(g, W, H, r)} />;
}

function Device({ slot, d }: { slot: BreakerSlot; d: number }) {
  const view = useNode(slot.id);
  const size = sizeOf(slot);
  return (
    <Pick id={slot.id}>
      <BreakerHandle size={size} at={[slot.x, slot.y, d / 2]} {...leverOf(view)} />
      <HitBox id={slot.id} size={[size.w + 0.06, size.h + 0.16, 0.05]} position={[slot.x, slot.y, d / 2 + 0.03]} />
    </Pick>
  );
}

export function BatteryCabinet({ unit }: UnitModelProps) {
  const id = unit.ids[0]!;
  const p = unit.props as BatteryProps;
  const d = unit.size[2];
  return (
    <>
      <Pick id={id}>
        <Parts parts={body(p, unit.size)} />
        <Monitor id={id} p={p} d={d} />
      </Pick>
      {p.breakers.map((b) => (
        <Device key={b.id} slot={b} d={d} />
      ))}
    </>
  );
}
