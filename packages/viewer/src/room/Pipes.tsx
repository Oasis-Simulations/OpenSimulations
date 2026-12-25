/** Water pipes from the flanges of the machines to the wall, in the colours of the pipe on the unit. */
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { V3 } from '@openline3d/core';
import { enamel, foam, jacket, sweep } from '@openline3d/equipment/shared/piping';
import { bendOf, COVER, type WaterPipe } from '../space/water';
import type { Place } from '../view';
import { RoomBatch } from './batch';
import { goesWith, type Gone } from './gone';
import { cutWithWall, sameLook } from './patch';
import * as M from './materials';

const STILL = new THREE.Matrix4();
const pipeGrey = () => enamel('#8b9296');
type Skins = Record<WaterPipe['skin'], THREE.Material>;

function draw(b: RoomBatch, p: WaterPipe, place: Place, seal: THREE.Material, skins: Skins) {
  const [from, next] = p.pts as [V3, V3?];
  const flange = p.r * 1.72;
  if (!next) {
    b.rod(skins.bare, from, [from[0], from[1] + 0.022, from[2]], flange, 26);
    return;
  }
  const up = next[1] - from[1] > 0.1;
  const over = p.r + COVER[p.skin];
  // the mating flange on a riser; a grooved end carries its coupling already
  if (up) {
    b.rod(skins.bare, [from[0], from[1] + 0.001, from[2]], [from[0], from[1] + 0.023, from[2]], flange, 26);
    b.rod(skins.bare, [from[0], from[1] + 0.02, from[2]], [from[0], from[1] + 0.1, from[2]], p.r, 26);
  }
  const start: V3 = up && over > p.r ? [from[0], from[1] + 0.07, from[2]] : from;
  const g = sweep([start, ...p.pts.slice(1)], over, bendOf(over), 24, 7);
  b.push(g, skins[p.skin], STILL);
  g.dispose();
  const wall = place.space.walls[p.wall!]!;
  const end = p.pts[p.pts.length - 1]!;
  const before = p.pts[p.pts.length - 2]!;
  const [dx, dz] = [Math.sign(Math.round((before[0] - end[0]) * 100)), Math.sign(Math.round((before[2] - end[2]) * 100))];
  const at = (d: number): V3 => [end[0] + dx * d, end[1], end[2] + dz * d];
  const face = wall.t / 2;
  b.wall({ wall: wall.index, base: end[1] - over - 0.04, top: end[1] + over + 0.04 }, () => b.rod(seal, at(face - 0.01), at(face + 0.018), over + 0.04, 26));
}

export function Pipes({ place, cut, gone }: { place: Place; cut: { value: number[] }; gone: Gone }) {
  const { parts, own } = useMemo(() => {
    const seal = goesWith(cutWithWall(M.frameSteel(), cut), gone);
    const own = (m: THREE.Material) => goesWith(sameLook(m), gone);
    const skins: Skins = { bare: own(pipeGrey()), foam: own(foam()), jacket: own(jacket()) };
    const b = new RoomBatch(gone);
    for (const p of place.water) b.of([p.unit, null], () => draw(b, p, place, seal, skins));
    return { parts: b.build(), own: [seal, ...Object.values(skins)] };
  }, [place, cut, gone]);
  useEffect(
    () => () => {
      parts.forEach((p) => p.geometry.dispose());
      own.forEach((m) => m.dispose());
    },
    [parts, own],
  );
  return (
    <group name="water-pipes">
      {parts.map((p, i) => (
        <mesh key={i} geometry={p.geometry} material={p.material} castShadow receiveShadow />
      ))}
    </group>
  );
}
