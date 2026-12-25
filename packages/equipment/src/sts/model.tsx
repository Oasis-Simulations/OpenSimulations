import { built, Parts, Pick, Screen, type UnitModelProps, type V3 } from '@openline3d/scene-kit';
import { door, eyeCaps, fanGuard, glandCurb, roofGrille, shell, type Rect } from '../shared/critical/cabinet';
import { nameplate, ratingPlate, sign } from '../shared/critical/faces';
import { RoofFans } from '../shared/critical/Moving';
import { labelSheet, type Label } from '../shared/sheet';
import { casterFrame, channelFrame, operatorPanel, paddle, PALE, slots } from '../ups/hardware';
import { drawDark, drawNotKnown, shortTag, useReading } from '../ups/head';
import { readSts } from './read';
import { drawSts, through } from './screen';
import { plateOf, type StsProps } from './spec';

const BASE = 0.1;
const CURB = 0.034;
export const FAN_R = 0.09;

function labelsOf(p: StsProps): Record<string, Label> {
  const { facts } = p;
  const rows = plateOf(p);
  const sw = (p.control.x1 - p.control.x0 - 0.1) / 2;
  return {
    name: nameplate(Math.min(0.28, p.control.x1 - p.control.x0 - 0.12), 0.08, [facts.tag, [p.rating, facts.volts].filter(Boolean).join('   ')]),
    rating: ratingPlate(0.2, 0.026 + rows.length * 0.016, 'STATIC TRANSFER SWITCH', rows),
    warn: sign(0.16, 0.107, 'WARNING', ['Hazardous voltage inside', 'More than one source']),
    s1: nameplate(sw, 0.048, ['SOURCE 1', p.s1 ? shortTag(p.s1) : 'Not connected']),
    s2: nameplate(sw, 0.048, ['SOURCE 2', p.s2 ? shortTag(p.s2) : 'Not connected']),
    // which breakers these are is known, where each of them stands is not
    inside: nameplate(0.26, 0.048, ['BREAKERS', 'Inputs, bypasses, output']),
  };
}

/** Middle of each fan in the roof, x and z. None where the manual shows a grille. */
export function fansOf(p: StsProps): [number, number][] {
  if (p.exhaust) return [];
  const n = 2 + 2 * p.bays.length;
  const w = (p.bays[p.bays.length - 1]?.x1 ?? p.breakers.x1) - p.breakers.x0;
  return Array.from({ length: n }, (_, i) => [p.breakers.x0 + (w * (i + 0.5)) / n, 0.16]);
}

function body(p: StsProps, [w, h, d]: V3) {
  const s = labelSheet(`sts|${JSON.stringify(p)}`, labelsOf(p));
  return built(`sts|${JSON.stringify(p)}`, (b) => {
    const z = d / 2;
    const top = h - CURB;
    const y0 = BASE + 0.004;
    const y1 = top - 0.006;
    shell(b, PALE, { x0: -w / 2, x1: w / 2, y0: BASE, y1: top, d, outlet: p.closedBack ? 'none' : 'louvres' });
    (p.bays.length ? channelFrame : casterFrame)(b, PALE, -w / 2, w / 2, BASE, d);
    eyeCaps(b, -w / 2, w / 2, top, d);
    // in front of the cable entry
    const e = p.exhaust;
    glandCurb(b, PALE, 0, -d / 2 + (e ? 0.15 : 0.18), Math.min(w - 0.16, 1.1), e ? 0.2 : 0.22, top, h);
    if (e) roofGrille(b, PALE, e.x, e.z, e.w, e.d, top);
    for (const [x, fz] of fansOf(p)) fanGuard(b, x, top, fz, FAN_R);

    /** a plain leaf: paddles down its free edge, pressed vents at the foot */
    const leaf = (x0: number, x1: number, hinge: 'left' | 'right') => {
      door(b, PALE, [x0, x1, y0, y1], z, { hinge });
      const x = hinge === 'left' ? x1 - 0.034 : x0 + 0.034;
      for (const y of [y1 - 0.14, 1.04, y0 + 0.5]) paddle(b, x, y, z);
      const vent: Rect = [x0 + 0.07, x1 - 0.07, y0 + 0.07, y0 + 0.35];
      slots(b, vent, z);
    };
    const c = p.control;
    leaf(c.x0, c.x1, 'left');
    const q = p.display;
    operatorPanel(b, q.x, q.y, q.w, q.h, z);
    s.put(b, 'name', [q.x, h - 0.17, z + 0.0012]);
    const cx = (c.x0 + c.x1) / 2;
    const sw = (c.x1 - c.x0 - 0.1) / 2;
    s.put(b, 's1', [cx - sw / 2 - 0.007, 1.335, z + 0.0012]);
    s.put(b, 's2', [cx + sw / 2 + 0.007, 1.335, z + 0.0012]);

    const k = p.breakers;
    const mx = (k.x0 + k.x1) / 2;
    leaf(k.x0, k.x1, 'right');
    s.put(b, 'inside', [mx, h - 0.17, z + 0.0012]);
    s.put(b, 'warn', [mx + 0.02, 1.52, z + 0.0012]);
    s.put(b, 'rating', [mx + 0.02, 1.33, z + 0.0012]);
    p.bays.forEach((a) => {
      leaf(a.x0, a.x1, 'right');
      s.put(b, 'warn', [(a.x0 + a.x1) / 2, 1.52, z + 0.0012]);
    });
  });
}

function Live({ id, p, size: [, h, d] }: { id: string; p: StsProps; size: V3 }) {
  const r = useReading((s) => readSts(s, id, p));
  const q = p.display;
  return (
    <>
      <Screen
        w={q.w}
        h={q.h}
        position={[q.x, q.y, d / 2 + 0.0075]}
        k={JSON.stringify(r)}
        pxPerM={3800}
        draw={(g, W, H) => (r === 'unknown' ? drawNotKnown(g, W, H, p.facts.tag) : r ? drawSts(g, W, H, r) : drawDark(g, W, H))}
      />
      {/* as on the UPS: with an unknown state the fans turn, since still ones look dead */}
      {!p.exhaust && <RoofFans at={fansOf(p).map(([x, z]): V3 => [x, h - CURB + 0.012, z])} r={FAN_R} on={r === 'unknown' || (r !== null && through(r) !== null)} />}
    </>
  );
}

export function Sts({ unit }: UnitModelProps) {
  const id = unit.ids[0]!;
  const p = unit.props as StsProps;
  return (
    <Pick id={id}>
      <Parts parts={body(p, unit.size)} />
      <Live id={id} p={p} size={unit.size} />
    </Pick>
  );
}
