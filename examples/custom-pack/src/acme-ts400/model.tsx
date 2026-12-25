import { useRef } from 'react';
import { MeshStandardMaterial, type Group } from 'three';
import {
  addLabel,
  ansi61,
  ansi61Dark,
  blackPlastic,
  brushedSteel,
  built,
  darkSteel,
  lampMaterial,
  once,
  Parts,
  Pick,
  plateMaterial,
  SANS,
  Screen,
  signMaterial,
  useDamped,
  type UnitModelProps,
  type V3,
} from '@openline3d/scene-kit';
import { useNode, useSession } from '@openline3d/session';
import { CONTROLLER, PLATE, type Ts400Props } from './spec';

const BASE = 0.075;
const DOOR = 0.02;
const GAP = 0.004;

/** Everything that never moves, merged into one mesh per material and shared by every copy of this size. */
const fixed = (p: Ts400Props, [w, h, d]: V3) =>
  built(`acme-ts400|${w}|${JSON.stringify(p)}`, (b) => {
    const front = d / 2;
    const dw = w - 2 * GAP;
    const dh = h - BASE - 2 * GAP;
    const dy = BASE + GAP + dh / 2;
    // base channel set back from the door, then the box, then the door that stands in front of it
    b.box(darkSteel(), w - 0.02, BASE, d - 0.06, [0, BASE / 2, -0.01]);
    b.bevel(ansi61Dark(), w, h - BASE, d - DOOR, 0.004, [0, BASE + (h - BASE) / 2, -DOOR / 2], undefined, true);
    b.bevel(ansi61(), dw, dh, DOOR - 0.001, 0.004, [0, dy, front - DOOR / 2 - 0.0005], undefined, true);
    for (const y of [0.18, 0.5, 0.82]) b.cyl(brushedSteel(), 0.007, 0.007, 0.09, 12, [-w / 2 + 0.012, BASE + dh * y, front + 0.004]);
    for (const y of [0.12, 0.88]) {
      b.disc(blackPlastic(), 0.016, 0.01, 24, [w / 2 - 0.04, BASE + dh * y, front + 0.004]);
      b.box(brushedSteel(), 0.004, 0.018, 0.002, [w / 2 - 0.04, BASE + dh * y, front + 0.0102]);
    }
    // louvres low on the door
    for (let i = 0; i < 6; i++) b.box(ansi61Dark(), w * 0.5, 0.006, 0.008, [0, BASE + 0.12 + i * 0.022, front + 0.003], [0.5, 0, 0]);
    b.bevel(blackPlastic(), CONTROLLER.w, CONTROLLER.h, 0.012, 0.003, [0, p.controllerY, front + 0.0055]);
    b.disc(blackPlastic(), 0.045, 0.014, 32, [0, p.crankY, front + 0.0065]);
    addLabel(b, plateMaterial([p.tag, p.rating].filter(Boolean), PLATE.w, PLATE.h), PLATE.w, PLATE.h, [0, h - PLATE.fromTop, front + 0.001]);
    addLabel(b, signMaterial('WARNING', ['Hazardous voltage inside', 'Fed from two sources'], 0.2, 0.13), 0.2, 0.13, [0, p.crankY - 0.28, front + 0.001]);
  });

const notKnown = () => once('acme-not-known', () => new MeshStandardMaterial({ color: '#7d858c', roughness: 0.6 }));
const WORDS = { normal: 'ON NORMAL', emergency: 'ON EMERGENCY', neutral: 'BETWEEN SOURCES', unknown: 'NOT KNOWN' } as const;

/** The parts that follow the plant. Each value is read by itself, so a part draws again only when its own value changes. */
function Live({ id, p, front }: { id: string; p: Ts400Props; front: number }) {
  const last = useSession((s) => s.plant.state.ats[id]?.position ?? 'neutral');
  // a live feed can go quiet or say that it does not know: then nothing here may claim a position
  const view = useNode(id);
  const position = view?.tone === 'unknown' || !view?.positionKnown ? 'unknown' : last;
  const normal = useSession((s) => Boolean(s.plant.state.ats[id]?.s1Ok));
  const emergency = useSession((s) => Boolean(s.plant.state.ats[id]?.s2Ok));
  const kw = position === 'unknown' ? '--' : Math.round(view?.kw ?? 0);
  // the controller has no supply of its own: without a source its screen and lamps are dark
  const on = normal || emergency;
  const rows = [WORDS[position], `NORMAL ${normal ? 'AVAILABLE' : 'LOST'}`, `EMERGENCY ${emergency ? 'AVAILABLE' : 'OFF'}`, `${kw} kW`];
  const lamps: [number, string, boolean][] = [
    [-0.09, '#3fae49', normal && position === 'normal'],
    [0.09, '#d6332b', emergency && position === 'emergency'],
  ];
  const crank = useRef<Group>(null);
  useDamped(last === 'normal' ? 0.7 : last === 'emergency' ? -0.7 : 0, 0.6, (a) => crank.current && (crank.current.rotation.z = a));
  return (
    <>
      <Screen
        w={0.2}
        h={0.11}
        position={[0, p.controllerY + 0.022, front + 0.0128]}
        k={on ? rows.join('|') : 'dark'}
        pxPerM={3200}
        draw={(g, W, H) => {
          g.fillStyle = on ? '#0d1a24' : '#050607';
          g.fillRect(0, 0, W, H);
          if (!on) return;
          rows.forEach((text, i) => {
            g.fillStyle = i ? '#b9c8d2' : '#ffffff';
            g.font = `${i ? 500 : 700} ${H * (i ? 0.13 : 0.2)}px ${SANS}`;
            g.fillText(text, W * 0.06, H * (i ? 0.26 + i * 0.21 : 0.25));
          });
        }}
      />
      {lamps.map(([x, color, lit]) => (
        <mesh key={x} position={[x, p.controllerY - 0.068, front + 0.0135]} material={lampMaterial(color, on && lit)}>
          <sphereGeometry args={[0.007, 16, 10]} />
        </mesh>
      ))}
      {/* the crank points at the source the switch is on, and stands upright between the two. It stays where it
          was last seen, in plain gray, when nobody knows whether that is still so */}
      <group ref={crank} position={[0, p.crankY, front + 0.024]}>
        <mesh material={position === 'unknown' ? notKnown() : darkSteel()} castShadow>
          <boxGeometry args={[0.026, 0.15, 0.02]} />
        </mesh>
      </group>
    </>
  );
}

export function AcmeTs400({ unit }: UnitModelProps) {
  const id = unit.ids[0]!;
  const p = unit.props as Ts400Props;
  return (
    <Pick id={id}>
      <Parts parts={fixed(p, unit.size)} />
      <Live id={id} p={p} front={unit.size[2] / 2} />
    </Pick>
  );
}
