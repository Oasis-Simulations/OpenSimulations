/** Walls, floors, doors and signs. Seen from outside or above, walls in the way sink to a sill. */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { PlanRoom, RoomUse } from '@openline3d/core';
import { useSealedConcreteTextures } from '@openline3d/scene-kit';
import { onRoof, wallUnder } from '../space/holds';
import { useView } from '../view';
import type { Place } from '../view';
import { footprint } from '../space/space';
import { wallBetween, wallHeight, wallPieces, type Wall } from '../space/walls';
import { RoomBatch, type Built } from './batch';
import { cutWithWall, litByPlan, type PlanLight } from './patch';
import { exitSign, extinguisherSign, roomPlate, SignSheet } from './signs';
import { besideDoor } from './spots';
import * as M from './materials';

const SMOOTH: ReadonlySet<RoomUse> = new Set<RoomUse>(['data-hall', 'corridor', 'general']);
/** gap between a trim and the wall behind it */
const OFF = 0.004;

/** A point `a` along the wall, `off` metres out from its middle on the given side, at height y. */
const onWall = (w: Wall, a: number, y: number, off: number): [number, number, number] => (w.axis === 'x' ? [a, y, w.c + off] : [w.c + off, y, a]);
const facing = (w: Wall, side: 1 | -1) => (w.axis === 'x' ? (side > 0 ? 0 : Math.PI) : side > 0 ? Math.PI / 2 : -Math.PI / 2);

function buildShell(place: Place, light: PlanLight, cut: { value: number[] }, slabTex: M.SlabTextures, rich: boolean) {
  const { space, plan, fixtures } = place;
  const b = new RoomBatch();
  const lamp = (id: string | null) => fixtures.find((f) => f.room === id)?.y ?? (space.room(id)?.ceilingY ?? 3.4) - 0.5;
  const wallMat = {
    block: litByPlan(cutWithWall(M.paintedBlock(), cut), light, 'wall'),
    gypsum: litByPlan(cutWithWall(M.gypsum(), cut), light, 'wall'),
    facade: cutWithWall(M.facade(), cut),
    base: cutWithWall(M.wallBase(), cut),
    frame: cutWithWall(M.frameSteel(), cut),
    satin: cutWithWall(M.satin(), cut),
    red: cutWithWall(M.fireRed(), cut),
  };
  const slabMat = litByPlan(M.slab(slabTex), light, 'floor', 1, rich ? 14 : 0);
  const tileMat = litByPlan(M.raised('solid'), light, 'floor', 0.8, rich ? 12 : 0);
  const perfMat = litByPlan(M.raised('perf'), light, 'floor', 0.5, 0);
  const signs = new SignSheet();
  const lit = new SignSheet(true);
  cutWithWall(signs.material, cut);
  cutWithWall(lit.material, cut);
  const signWalls: { sheet: SignSheet; wall: Wall; base: number }[] = [];
  const finishOf = (id: string | null) => {
    const r = space.room(id);
    return !r || r.outdoor ? wallMat.facade : SMOOTH.has(r.use) ? wallMat.gypsum : wallMat.block;
  };

  // two half slabs per piece, each with the finish of the room it faces
  for (const p of wallPieces(space.walls)) {
    const w = space.walls[p.wall]!;
    const h = w.t / 2;
    for (const [side, room] of [
      [-1, w.neg],
      [1, w.pos],
    ] as const) {
      const [c0, c1] = side < 0 ? [w.c - h, w.c] : [w.c, w.c + h];
      const box = (mat: THREE.Material, d0: number, d1: number, y0: number, y1: number, e = 0) =>
        w.axis === 'x' ? b.span(mat, [p.a0 + e, y0, d0], [p.a1 - e, y1, d1]) : b.span(mat, [d0, y0, p.a0 + e], [d1, y1, p.a1 - e]);
      b.wall({ wall: w.index, base: p.y0, top: p.y1 }, () => box(finishOf(room), c0, c1, p.y0, p.y1));
      if (room === null && p.y0 <= w.y0 + 0.01) box(M.plinth(), c0, c1, -0.35, w.y0);
      const r = space.room(room);
      if (p.y0 <= w.y0 + 0.01 && r && !r.outdoor) {
        const f = r.floorY;
        b.wall({ wall: w.index, base: f, top: f + 0.1 }, () =>
          side < 0 ? box(wallMat.base, c0 - 0.012, c0 + 0.002, f, f + 0.1, 0.002) : box(wallMat.base, c1 - 0.002, c1 + 0.012, f, f + 0.1, 0.002),
        );
      }
    }
  }

  // door frames, exit signs, a name plate and an extinguisher beside the door
  for (const w of space.walls) {
    for (const o of w.openings) {
      const d = plan.doors[o.door]!;
      const [s, e] = [o.at - o.w / 2, o.at + o.w / 2];
      const t = w.t / 2 + 0.02;
      const y0 = o.top - d.height;
      const piece = (a0: number, a1: number, lo: number, hi: number) =>
        b.wall({ wall: w.index, base: lo, top: hi }, () =>
          w.axis === 'x' ? b.span(wallMat.frame, [a0, lo, w.c - t], [a1, hi, w.c + t]) : b.span(wallMat.frame, [w.c - t, lo, a0], [w.c + t, hi, a1]),
        );
      piece(s - 0.045, s + 0.012, y0, o.top + 0.045);
      piece(e - 0.012, e + 0.045, y0, o.top + 0.045);
      piece(s + 0.012, e - 0.012, o.top - 0.012, o.top + 0.045);
      for (const side of [-1, 1] as const) {
        const here = space.room(side < 0 ? w.neg : w.pos);
        const there = space.room(side < 0 ? w.pos : w.neg);
        const out = (w.t / 2 + OFF) * side;
        if (d.exit && here && !here.outdoor && (!there || there.outdoor || there.use === 'corridor')) {
          const y = o.top + 0.27;
          b.wall({ wall: w.index, base: y - 0.1, top: y + 0.1 }, () =>
            b.box(wallMat.satin, onWall(w, o.at, y, out + 0.02 * side), w.axis === 'x' ? [0.34, 0.2, 0.04] : [0.04, 0.2, 0.34]),
          );
          lit.add(b, 'exit', onWall(w, o.at, y, out + 0.0425 * side), 0.31, 0.17, facing(w, side), exitSign);
          signWalls.push({ sheet: lit, wall: w, base: y - 0.1 });
        }
        // the plate is on the side you come from and names the room behind the door
        const name = there ? there.name : here && !here.outdoor ? 'Outside' : '';
        if (name) {
          const a = besideDoor(space, w, o, side, { half: 0.2, deep: 0.05, gap: 0.32, first: side > 0 === (w.axis === 'x') ? -1 : 1 });
          if (a !== null) {
            signs.add(
              b,
              `room:${there?.id ?? ''}`,
              onWall(w, a, y0 + 1.55, out + 0.004 * side),
              0.36,
              0.13,
              facing(w, side),
              roomPlate(name, there?.side ? `Side ${there.side}` : ''),
            );
            signWalls.push({ sheet: signs, wall: w, base: y0 + 1.48 });
          }
        }
        if (d.exit && here && !here.outdoor) {
          const a = besideDoor(space, w, o, side, { half: 0.17, deep: 0.2, gap: 0.42, first: side > 0 === (w.axis === 'x') ? 1 : -1, working: true });
          if (a !== null) {
            const y = here.floorY;
            b.wall({ wall: w.index, base: y + 0.62, top: y + 1.2 }, () => {
              const c = onWall(w, a, 0, out + 0.1 * side);
              b.rod(wallMat.red, [c[0], y + 0.66, c[2]], [c[0], y + 1.06, c[2]], 0.072, 14);
              b.rod(wallMat.red, [c[0], y + 1.06, c[2]], [c[0], y + 1.12, c[2]], 0.04, 10);
              b.box(wallMat.base, [c[0], y + 1.155, c[2]], [0.05, 0.07, 0.05]);
            });
            signs.add(b, 'extinguisher', onWall(w, a, y + 1.72, out + 0.004 * side), 0.3, 0.1, facing(w, side), extinguisherSign);
            signWalls.push({ sheet: signs, wall: w, base: y + 1.67 });
          }
        }
      }
    }
  }
  for (const sheet of [signs, lit]) {
    const mine = signWalls.filter((x) => x.sheet === sheet);
    sheet.finish((add, i) => b.wall({ wall: mine[i]!.wall.index, base: mine[i]!.base, top: mine[i]!.base + 0.2 }, add));
  }

  // floors
  for (const r of plan.rooms) {
    if (r.outdoor) continue;
    b.lamps(lamp(r.id));
    const [x0, z0, x1, z1] = grown(r, space.walls);
    if (r.use === 'data-hall' || r.floorY > 0.05) {
      b.floor(tileMat, x0, z0, x1, z1, r.floorY);
      for (const [a, c, d, e] of coldAisles(place, r)) b.floor(perfMat, a, c, d, e, r.floorY + 0.002);
    } else {
      b.floor(slabMat, x0, z0, x1, z1, r.floorY);
    }
  }
  // a pad where the plan stands a unit above the floor
  for (const u of plan.units) {
    const r = space.room(u.room);
    if (!r || r.outdoor || u.siting === 'wall') continue;
    const up = u.pos[1] - r.floorY;
    if (up > 0.02 && up < 0.4) {
      const f = footprint(u, 0.1);
      b.span(M.plinth(), [f.x0, r.floorY - 0.02, f.z0], [f.x1, u.pos[1] - 0.001, f.z1]);
    }
  }
  const own = [...Object.values(wallMat), slabMat, tileMat, perfMat];
  return {
    parts: b.build(),
    dispose: () => {
      own.forEach((m) => m.dispose());
      signs.dispose();
      lit.dispose();
    },
  };
}

/** A room's floor runs under its walls to their middle, so a doorway has a floor too. */
function grown(r: PlanRoom, walls: readonly Wall[]): [number, number, number, number] {
  const out: [number, number, number, number] = [...r.rect];
  for (const w of walls) {
    if (w.neg !== r.id && w.pos !== r.id) continue;
    const outer = w.neg === null || w.pos === null;
    const c = w.c + (outer ? (w.pos === r.id ? -w.t / 2 : w.t / 2) : 0);
    if (w.axis === 'x') {
      if (w.pos === r.id) out[1] = Math.min(out[1], c);
      else out[3] = Math.max(out[3], c);
    } else if (w.pos === r.id) out[0] = Math.min(out[0], c);
    else out[2] = Math.max(out[2], c);
  }
  return out;
}

/** Perforated tiles where rack rows draw their air: in front of the racks, on whole tiles. */
export function coldAisles(place: Pick<Place, 'plan'>, r: PlanRoom): [number, number, number, number][] {
  const snap = (v: number) => Math.round(v / 0.6) * 0.6;
  return place.plan.units
    .filter((u) => u.kind === 'rack-row' && u.room === r.id)
    .map((u) => {
      const f = footprint(u);
      const n = [Math.round(Math.sin(u.rotY)), Math.round(Math.cos(u.rotY))] as const;
      const depth = 1.2;
      const box: [number, number, number, number] =
        n[1] !== 0
          ? [snap(f.x0), n[1] > 0 ? snap(f.z1) : snap(f.z0) - depth, snap(f.x1), n[1] > 0 ? snap(f.z1) + depth : snap(f.z0)]
          : [n[0] > 0 ? snap(f.x1) : snap(f.x0) - depth, snap(f.z0), n[0] > 0 ? snap(f.x1) + depth : snap(f.x0), snap(f.z1)];
      return [Math.max(box[0], r.rect[0]), Math.max(box[1], r.rect[1]), Math.min(box[2], r.rect[2]), Math.min(box[3], r.rect[3])] as [number, number, number, number];
    })
    .filter((q, i, all) => !all.slice(0, i).some((p) => Math.min(p[2], q[2]) - Math.max(p[0], q[0]) > 0.3 && Math.min(p[3], q[3]) - Math.max(p[1], q[1]) > 0.3));
}

export function Shell({ place, light, cut, rich }: { place: Place; light: PlanLight; cut: { value: number[] }; rich: boolean }) {
  const tex = useSealedConcreteTextures(1, 1);
  const { parts, dispose } = useMemo(() => buildShell(place, light, cut, tex, rich), [place, light, cut, tex, rich]);
  useEffect(
    () => () => {
      parts.forEach((p) => p.geometry.dispose());
      dispose();
    },
    [parts, dispose],
  );
  useWallCut(place, cut.value);
  return (
    <group name="shell">
      {parts.map((p: Built, i) => (
        <mesh key={i} geometry={p.geometry} material={p.material} receiveShadow />
      ))}
      <Doors place={place} cut={cut} />
    </group>
  );
}

/** Milliseconds in which a new room takes its walls as the camera wants them, without a move. */
const SETTLE = 400;
/** What is left of a wall on its way out of the picture when it goes at once: its foot, a dark bar across the foreground. */
const FOOT = 0.14;
/**
 * The next height of a wall on its way to `want`. A wall that goes away altogether does not linger as a low
 * bar, and in a room that just came, as when the models are changed, nothing moves at all.
 */
export function nextCut(now: number, want: number, bottom: number, dt: number, fresh: boolean): number {
  const near = want === bottom ? FOOT : 0.003;
  return fresh || Math.abs(now - want) < near ? want : THREE.MathUtils.damp(now, want, 7, Math.min(dt, 0.1));
}

function useWallCut(place: Place, cut: number[]) {
  const view = useView();
  const camera = useThree((s) => s.camera);
  const goal = useRef<number[]>([]);
  const born = useRef({ place, at: 0 });
  if (born.current.place !== place) {
    born.current = { place, at: 0 };
    // the walls of the room before had other places and heights
    goal.current = [];
  }
  useFrame((_, dt) => {
    const { rig } = view;
    born.current.at ||= performance.now();
    const fresh = performance.now() - born.current.at < SETTLE;
    let moving = false;
    // the point the user moved on to matters more than what the camera was sent to
    const f = rig.focus;
    const focus = f && Math.hypot(f[0]![0] - rig.target.x, f[0]![1] - rig.target.z) < 6 ? f : null;
    // the wall under a piece of roof stays while someone looks at what stands on it
    const under = !rig.walking && onRoof(rig.target, place.space.roofs) ? place.space.roofs.map((r) => wallUnder(r, place.space.walls)) : [];
    for (const w of place.space.walls) {
      const now = goal.current[w.index] ?? w.y1;
      const hides = focus && !rig.high && focus.some(([x, z]) => wallBetween(w, camera.position.x, camera.position.z, x, z));
      const want =
        (rig.walking && !rig.moving) || under.includes(w.index)
          ? w.y1
          : hides
            ? w.y0
            : wallHeight(w, rig.high, camera.position.x, camera.position.z, rig.target.x, rig.target.z, now);
      goal.current[w.index] = want;
      const h = cut[w.index]!;
      cut[w.index] = nextCut(h, want, w.y0, dt, fresh);
      moving ||= cut[w.index] !== h;
    }
    if (moving) view.wake(100);
  });
}

// ------------------------------------------------------------------ doors

const LEAF = 0.045;
interface Leaf {
  door: number;
  wall: number;
  hinge: [number, number, number];
  /** turned so that the leaf runs from its hinge across the opening */
  rest: number;
  width: number;
  height: number;
  swing: 1 | -1;
}
function leavesOf(place: Place): Leaf[] {
  const out: Leaf[] = [];
  for (const w of place.space.walls)
    for (const o of w.openings) {
      const d = place.plan.doors[o.door]!;
      const pair = o.w > 1.35;
      const width = (pair ? o.w / 2 : o.w) - 0.016;
      const y = o.top - d.height + 0.008;
      // leaves open away from the room people leave: out of doors, or into the corridor
      const away = place.space.room(w.pos)?.use === 'corridor' || w.pos === null ? 1 : -1;
      const base = w.axis === 'x' ? 0 : -Math.PI / 2;
      for (const end of pair ? ([0, 1] as const) : ([0] as const)) {
        const a = end === 0 ? o.at - o.w / 2 + 0.012 : o.at + o.w / 2 - 0.012;
        const s = (end === 0 ? -1 : 1) * away * (w.axis === 'x' ? 1 : -1);
        out.push({ door: o.door, wall: w.index, hinge: onWall(w, a, y, 0), rest: base + (end === 0 ? 0 : Math.PI), width, height: d.height - 0.02, swing: s as 1 | -1 });
      }
    }
  return out;
}

/** Steel doors. A walker opens one by coming near; it shuts behind them. */
function Doors({ place, cut }: { place: Place; cut: { value: number[] } }) {
  const view = useView();
  const camera = useThree((s) => s.camera);
  const leaves = useMemo(() => leavesOf(place), [place]);
  const meshes = useMemo(() => {
    const tag = leaves.map((l) => [l.wall, 0, 0]).flat();
    const make = (mat: THREE.Material, geos: THREE.BufferGeometry) => {
      const g = geos.clone();
      g.setAttribute('aPart', new THREE.InstancedBufferAttribute(new Float32Array(tag), 3));
      const m = new THREE.InstancedMesh(g, cutWithWall(mat, cut), leaves.length);
      m.frustumCulled = false;
      m.raycast = () => undefined;
      return m;
    };
    // one leaf, 1 m by 1 m, from its hinge to +x; hardware is on both faces
    const b = new RoomBatch();
    const [leaf, steel, glass] = [new THREE.Material(), new THREE.Material(), new THREE.Material()];
    b.box(leaf, [0.5, 0.5, 0], [1, 1, LEAF]);
    b.box(glass, [0.8, 0.72, 0], [0.11, 0.27, LEAF + 0.004]);
    for (const s of [-1, 1]) {
      b.box(steel, [0.86, 0.455, s * (LEAF / 2 + 0.006)], [0.055, 0.1, 0.012]);
      b.box(steel, [0.8, 0.46, s * (LEAF / 2 + 0.045)], [0.13, 0.011, 0.016]);
      b.box(steel, [0.86, 0.46, s * (LEAF / 2 + 0.028)], [0.018, 0.011, 0.04]);
      b.box(steel, [0.5, 0.055, s * (LEAF / 2 + 0.001)], [0.94, 0.1, 0.002]);
    }
    const parts = b.build();
    const of = (m: THREE.Material) => {
      const g = parts.find((p) => p.material === m)!.geometry;
      g.deleteAttribute('aPart');
      return g;
    };
    return [make(M.leafSteel(), of(leaf)), make(M.satin(), of(steel)), make(M.lite(), of(glass))];
  }, [leaves, cut]);
  useEffect(
    () => () =>
      meshes.forEach((m) => {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
        m.dispose();
      }),
    [meshes],
  );
  const tmp = useMemo(() => ({ o: new THREE.Object3D(), first: true }), [leaves]); // eslint-disable-line react-hooks/exhaustive-deps
  useMemo(() => {
    view.doors = place.plan.doors.map(() => 0);
  }, [place, view]);
  useFrame((_, dt) => {
    let moved = tmp.first;
    const eye = camera.position;
    place.plan.doors.forEach((d, i) => {
      const near = view.rig.walking && !view.frozen && Math.hypot(eye.x - d.at[0], eye.z - d.at[1]) < 1.5 + d.width / 2;
      const now = view.doors[i] ?? 0;
      const want = near ? 1 : 0;
      if (now === want) return;
      const next = THREE.MathUtils.damp(now, want, near ? 6 : 2.6, Math.min(dt, 0.1));
      view.doors[i] = Math.abs(next - want) < 0.002 ? want : next;
      moved = true;
      view.wake(100);
    });
    if (!moved) return;
    tmp.first = false;
    leaves.forEach((l, i) => {
      const o = tmp.o;
      o.position.set(...l.hinge);
      o.rotation.set(0, l.rest + l.swing * (view.doors[l.door] ?? 0) * 1.5, 0);
      o.scale.set(l.width, l.height, 1);
      o.updateMatrix();
      for (const m of meshes) m.setMatrixAt(i, o.matrix);
    });
    for (const m of meshes) m.instanceMatrix.needsUpdate = true;
  });
  if (!leaves.length) return null;
  return (
    <>
      {meshes.map((m, i) => (
        <primitive key={i} object={m} dispose={null} />
      ))}
    </>
  );
}
