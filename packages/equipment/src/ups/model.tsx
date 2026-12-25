import { built, lampMaterial, Parts, Pick, Screen, type Batch, type UnitModelProps, type V3 } from '@openline3d/scene-kit';
import { door, emergencyOff, eyeCaps, fanGuard, glandCurb, screws, sheet, shell, type Rect } from '../shared/critical/cabinet';
import { nameplate, ratingPlate, sign, words } from '../shared/critical/faces';
import { UI } from '../shared/critical/hmi';
import { RoofFans } from '../shared/critical/Moving';
import { unknownLens } from '../shared/known';
import { labelSheet, type Label } from '../shared/sheet';
import { casterFrame, channelFrame, GRAPHITE, operatorPanel, panelLight } from './hardware';
import { drawDark, drawNotKnown, useReading } from './head';
import { readUps } from './read';
import { drawUps, upsState } from './screen';
import { plateOf, type PlacedBay, type UpsProps } from './spec';

const BASE = 0.1;
/** The roof is lower than the unit by the height of the cable curb and the fan guards. */
const CURB = 0.034;
const FAN_R = 0.105;

/** The small cabinets blow out at the back, so only the power sections have fans in the roof. */
function fansOf(p: UpsProps, d: number): [number, number][] {
  const power = p.cabinets.flatMap((c) => c.bays).filter((b) => b.use === 'power');
  return power.flatMap((b): [number, number][] => [-0.2, 0.12].map((z) => [(b.x0 + b.x1) / 2, Math.min(z, d / 2 - 0.2)]));
}

const powerCabinets = (p: UpsProps) => p.cabinets.filter((c) => c.bays.length === 1 && c.bays[0]!.use === 'power');

function labelsOf(p: UpsProps): Record<string, Label> {
  const { facts } = p;
  const rows = plateOf(p);
  return {
    name: nameplate(0.3, 0.09, [facts.tag, [p.rating, [facts.volts, p.output].filter(Boolean).join(' to ')].filter(Boolean).join('   ')]),
    rating: ratingPlate(0.19, 0.026 + rows.length * 0.0145, 'UNINTERRUPTIBLE POWER SUPPLY', rows),
    warn: sign(0.15, 0.1, 'WARNING', [
      'Hazardous voltage inside',
      ...(p.battery
        ? ['More than one source,', 'the battery is one of them']
        : p.bypass
          ? ['More than one source,', 'input and bypass']
          : ['Stored energy inside', 'after the supply is off']),
    ]),
    ...(p.stop ? { epo: words(0.09, 0.022, 'EMERGENCY OFF', null, '#eef0f0') } : {}),
    io: words(0.2, 0.028, 'INPUT AND OUTPUT', null, '#d9dddf'),
    ...Object.fromEntries(powerCabinets(p).map((_, i) => [`m${i}`, words(0.2, 0.028, `POWER CABINET ${i + 1}`, null, '#d9dddf')])),
  };
}

function bayDoor(b: Batch, bay: PlacedBay, y0: number, y1: number, z: number, hinge: 'left' | 'right') {
  const { x0, x1 } = bay;
  const side = 0.074;
  const field = (a: number, c: number): Rect => [x0 + side, x1 - side, a, c];
  const r: Rect = [x0, x1, y0, y1];
  if (bay.use === 'wiring') {
    // a cover that a fitter takes off, not a door
    const leaf: Rect = [x0 + 0.0015, x1 - 0.0015, y0 + 0.0015, y1 - 0.0015];
    sheet(b, GRAPHITE.door(), leaf, z, 0.024, [], true);
    screws(b, leaf, z, 0.8, 0.026);
  } else if (bay.use === 'control') door(b, GRAPHITE, r, z, { hinge, handleY: 1.02, vents: [field(y0 + 0.07, 1.08)] });
  else if (bay.use === 'io') door(b, GRAPHITE, r, z, { hinge, handleY: 1.02, vents: [field(y0 + 0.07, y0 + 0.36), field(y1 - 0.3, y1 - 0.07)] });
  else door(b, GRAPHITE, r, z, { hinge, handleY: 1.02, vents: [field(y0 + 0.07, 0.94), field(1.1, y1 - 0.07)] });
}

function body(p: UpsProps, [w, h, d]: V3) {
  const s = labelSheet(`ups|${JSON.stringify(p)}`, labelsOf(p));
  return built(`ups|${w}|${h}|${d}|${JSON.stringify(p)}`, (b) => {
    const top = h - CURB;
    const y0 = BASE + 0.004;
    const z = d / 2;
    p.cabinets.forEach((c, i) => {
      shell(b, GRAPHITE, {
        x0: c.x0,
        x1: c.x1,
        y0: BASE,
        y1: top,
        d,
        left: i === 0,
        right: i === p.cabinets.length - 1,
        outlet: p.exhaust === 'rear' && c.bays[0]!.use !== 'wiring' ? 'grilles' : 'none',
      });
      // the small cabinets are rolled in; wider ones come on a pallet jack
      (p.exhaust === 'rear' ? casterFrame : channelFrame)(b, GRAPHITE, c.x0, c.x1, BASE, d);
      eyeCaps(b, c.x0, c.x1, top, d);
      c.bays.forEach((bay, k) => {
        // the two leaves of a power section close against each other
        const pairLeft = bay.use === 'power' && c.bays[k + 1]?.use === 'power';
        bayDoor(b, bay, y0, top - 0.006, z, p.exhaust === 'top' && (k === 0 || pairLeft) ? 'left' : 'right');
        const cx = (bay.x0 + bay.x1) / 2;
        if (bay.use === 'power') s.put(b, 'warn', [cx, 1.02, z + 0.001]);
        if (bay.use === 'io') s.put(b, 'io', [cx, 1.5, z + 0.001]);
      });
    });
    powerCabinets(p).forEach((c, i) => s.put(b, `m${i}`, [(c.x0 + c.x1) / 2, top - 0.042, z + 0.001]));
    const { x, y } = p.display;
    operatorPanel(b, x, y, p.display.w, p.display.h, z);
    s.put(b, 'name', [x, h - 0.17, z + 0.001]);
    if (p.stop) {
      const e = { x: x + 0.115, y: 1.275 };
      emergencyOff(b, e.x, e.y, z);
      s.put(b, 'epo', [e.x, e.y - 0.056, z + 0.001]);
    }
    s.put(b, 'rating', [p.stop ? x - 0.08 : x, p.stop ? 1.26 : 1.28, z + 0.001]);
    if (!p.cabinets.some((c) => c.bays.length > 1)) s.put(b, 'warn', [x, 1.14, z + 0.001]);
    glandCurb(b, GRAPHITE, p.gland.x, p.gland.z, p.gland.w, p.gland.d, top, h);
    for (const [fx, fz] of fansOf(p, d)) fanGuard(b, fx, top, fz, FAN_R);
  });
}
function Live({ id, p, size: [, h, d] }: { id: string; p: UpsProps; size: V3 }) {
  const r = useReading((s) => readUps(s, id, p));
  const q = p.display;
  // red and green are kept for live and open, as everywhere else
  const light = r === 'unknown' ? unknownLens() : lampMaterial(!r ? '#8d9498' : upsState(r).normal ? UI.live : UI.warn, r !== null, 1);
  const top = h - CURB;
  const at = panelLight(q.y, q.h, d / 2);
  return (
    <>
      <Screen
        w={q.w}
        h={q.h}
        position={[q.x, q.y, d / 2 + 0.0075]}
        k={JSON.stringify(r)}
        pxPerM={3600}
        draw={(g, W, H) => (r === 'unknown' ? drawNotKnown(g, W, H, p.facts.tag) : r ? drawUps(g, W, H, r) : drawDark(g, W, H))}
      />
      <mesh position={[q.x, at.y, at.z]} material={light}>
        <boxGeometry args={[q.w * 0.4, 0.004, 0.003]} />
      </mesh>
      {/* a fan either turns or it stands: with an unknown state it turns, since a still one looks dead */}
      {p.exhaust === 'top' && <RoofFans at={fansOf(p, d).map(([x, z]): V3 => [x, top + 0.012, z])} r={FAN_R} on={r === 'unknown' || (r !== null && r.mode !== 'off')} />}
    </>
  );
}

export function Ups({ unit }: UnitModelProps) {
  const id = unit.ids[0]!;
  const p = unit.props as UpsProps;
  return (
    <Pick id={id}>
      <Parts parts={body(p, unit.size)} />
      <Live id={id} p={p} size={unit.size} />
    </Pick>
  );
}
