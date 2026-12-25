/**
 * The gates of the yards. They stand shut, as the gate of a yard with live gear does; a walker opens one
 * by coming near, and it shuts behind them. One leaf carries the warning that the yard asks for.
 */
import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { Model } from '@openline3d/core';
import { fitText, SANS } from '@openline3d/scene-kit';
import { useSessionStore } from '@openline3d/session';
import type { Fence, Space } from '../space/space';
import { useView, type Place } from '../view';
import { RoomBatch } from './batch';
import { meshPanel } from './mesh';
import { cutWithWall } from './patch';
import { SignSheet } from './signs';

/** Underside and top of a leaf. */
const FOOT = 0.07;
const HEAD = 2.13;
/** Space between a leaf and its post, and between the two leaves. */
const GAP = 0.06;
const OPEN = 1.5;

export interface GateLeaf {
  gate: number;
  fence: number;
  hinge: [number, number];
  /** turned so that the leaf runs from its hinge to the middle of the opening */
  rest: number;
  width: number;
  /** which way it turns to open outwards */
  swing: 1 | -1;
  /** its front looks out of the yard, so the sign is on this one */
  sign: boolean;
}
/** Two leaves for each gate, hung on the two posts. */
export function gateLeaves(space: Pick<Space, 'fences' | 'roomAt'>): GateLeaf[] {
  let n = 0;
  return space.fences.flatMap((f: Fence, fence) => {
    if (!f.gate) return [];
    const gate = n++;
    const { x, z, w } = f.gate;
    const L = Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]);
    const [dx, dz] = [(f.b[0] - f.a[0]) / L, (f.b[1] - f.a[1]) / L];
    return ([1, -1] as const).map((s): GateLeaf => {
      const [ex, ez] = [dx * s, dz * s];
      // the front of the leaf; where a yard lies on both sides either one will do
      const out = !space.roomAt(x - ez * 0.6, z + ex * 0.6);
      return {
        gate,
        fence,
        hinge: [x - (ex * w) / 2 + ex * GAP, z - (ez * w) / 2 + ez * GAP],
        rest: Math.atan2(-ez, ex),
        width: w / 2 - GAP * 1.5,
        swing: out ? -1 : 1,
        sign: out,
      };
    });
  });
}

/** Volts of the highest part in the yard behind a fence: they decide what its sign has to say. */
export function voltsBehind(space: Pick<Space, 'plan'>, model: Pick<Model, 'nodes'>, f: Pick<Fence, 'a' | 'b'>): number {
  const [x, z] = [(f.a[0] + f.b[0]) / 2, (f.a[1] + f.b[1]) / 2];
  const E = 0.4;
  const yards = space.plan.rooms.filter((r) => r.outdoor && x > r.rect[0] - E && x < r.rect[2] + E && z > r.rect[1] - E && z < r.rect[3] + E).map((r) => r.id);
  const ids = space.plan.units.filter((u) => yards.includes(u.room)).flatMap((u) => u.ids);
  return Math.max(
    0,
    ...ids.flatMap((id) => {
      const n = model.nodes.get(id);
      return n ? [n.vLine, n.vLoad] : [];
    }),
  );
}

const SIGN = { w: 0.62, h: 0.42, y: 1.45 } as const;
/** Above 1000 V the words are those of NEC 110.34(C); below it, 110.27(C) wants a warning that keeps others out. */
const warning = (high: boolean) => (g: CanvasRenderingContext2D, w: number, h: number) => {
  const head = high ? '#b3231c' : '#e07a1a';
  g.fillStyle = '#f7f7f4';
  g.fillRect(0, 0, w, h);
  g.fillStyle = head;
  g.fillRect(0, 0, w, h * 0.38);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = high ? '#ffffff' : '#15181b';
  fitText(g, high ? 'DANGER' : 'WARNING', w / 2, h * 0.205, w * 0.9, h * 0.31, 800);
  g.fillStyle = '#15181b';
  const [one, two] = high ? ['HIGH VOLTAGE', 'KEEP OUT'] : ['LIVE ELECTRICAL EQUIPMENT', 'AUTHORIZED PERSONS ONLY'];
  fitText(g, one, w / 2, h * 0.56, w * 0.92, h * (high ? 0.24 : 0.17), 800, SANS);
  fitText(g, two, w / 2, h * 0.82, w * 0.92, h * (high ? 0.24 : 0.17), 800, SANS);
  g.strokeStyle = '#15181b';
  g.lineWidth = 2;
  g.strokeRect(1, 1, w - 2, h - 2);
};

export function Gates({ place, cut, steel, link }: { place: Place; cut: { value: number[] }; steel: THREE.Material; link: THREE.Material }) {
  const view = useView();
  const camera = useThree((s) => s.camera);
  const session = useSessionStore();
  const leaves = useMemo(() => gateLeaves(place.space), [place]);
  const gates = useMemo(() => place.space.fences.flatMap((f) => (f.gate ? [f.gate] : [])), [place]);
  const built = useMemo(() => {
    const { model } = session.getState();
    const sheet = new SignSheet();
    cutWithWall(sheet.material, cut);
    const back = new THREE.MeshStandardMaterial({ color: '#b9bec1', roughness: 0.5, metalness: 0.4 });
    cutWithWall(back, cut);
    const batches: { b: RoomBatch; mine: number[] }[] = [];
    // leaves of one width are one draw; stretching one leaf would stretch its mesh
    for (const width of new Set(leaves.map((l) => l.width))) {
      const mine = leaves.flatMap((l, i) => (l.width === width ? [i] : []));
      const b = new RoomBatch();
      leaf(b, width, steel, link);
      batches.push({ b, mine });
      for (const high of [true, false]) {
        const signed = mine.filter((i) => leaves[i]!.sign && voltsBehind(place.space, model, place.space.fences[leaves[i]!.fence]!) > 1000 === high);
        if (!signed.length) continue;
        const s = new RoomBatch();
        // on the back of the mesh nothing is to be read, but the plate is there
        s.box(back, [width / 2, SIGN.y, 0.026], [SIGN.w, SIGN.h, 0.004]);
        sheet.add(s, high ? 'high' : 'low', [width / 2, SIGN.y, 0.0295], SIGN.w, SIGN.h, 0, warning(high));
        batches.push({ b: s, mine: signed });
      }
    }
    sheet.finish();
    const meshes = batches.flatMap(({ b, mine }) =>
      b.build().map(({ geometry, material }) => {
        geometry.setAttribute('aPart', new THREE.InstancedBufferAttribute(new Float32Array(mine.flatMap((i) => [leaves[i]!.fence, 0, 0])), 3));
        const m = new THREE.InstancedMesh(geometry, material, mine.length);
        m.frustumCulled = false;
        m.raycast = () => undefined;
        m.castShadow = material === steel;
        m.receiveShadow = true;
        return { m, mine };
      }),
    );
    return { meshes, sheet, back };
  }, [leaves, place, cut, steel, link, session]);
  useEffect(
    () => () => {
      for (const { m } of built.meshes) {
        m.geometry.dispose();
        m.dispose();
      }
      built.sheet.dispose();
      built.back.dispose();
    },
    [built],
  );
  const open = useMemo(() => ({ at: gates.map(() => 0), first: true, o: new THREE.Object3D() }), [built, gates]); // eslint-disable-line react-hooks/exhaustive-deps
  useFrame((_, dt) => {
    let moved = open.first;
    const eye = camera.position;
    gates.forEach((g, i) => {
      const near = view.rig.walking && !view.frozen && Math.hypot(eye.x - g.x, eye.z - g.z) < 1.7 + g.w / 2;
      const [now, want] = [open.at[i]!, near ? 1 : 0];
      if (now === want) return;
      const next = THREE.MathUtils.damp(now, want, near ? 5 : 2.2, Math.min(dt, 0.1));
      open.at[i] = Math.abs(next - want) < 0.002 ? want : next;
      // the light map stands still; it is drawn again once, when the leaf has come to rest
      if (open.at[i] === want) view.shadows = true;
      moved = true;
      view.wake(100);
    });
    if (!moved) return;
    open.first = false;
    for (const { m, mine } of built.meshes) {
      mine.forEach((i, k) => {
        const l = leaves[i]!;
        open.o.position.set(l.hinge[0], 0, l.hinge[1]);
        open.o.rotation.set(0, l.rest + l.swing * open.at[l.gate]! * OPEN, 0);
        open.o.updateMatrix();
        m.setMatrixAt(k, open.o.matrix);
      });
      m.instanceMatrix.needsUpdate = true;
    }
  });
  return (
    <>
      {built.meshes.map(({ m }, i) => (
        <primitive key={i} object={m} dispose={null} />
      ))}
    </>
  );
}

/** One leaf from its hinge to +x: a frame of pipe with a rail and a brace, mesh, hinges and a latch. */
function leaf(b: RoomBatch, w: number, steel: THREE.Material, link: THREE.Material) {
  const mid = (FOOT + HEAD) / 2;
  for (const y of [FOOT + 0.02, mid, HEAD - 0.02]) b.rod(steel, [0, y, 0], [w, y, 0], 0.02, 8);
  for (const x of [0, w]) b.rod(steel, [x, FOOT, 0], [x, HEAD, 0], 0.022, 8);
  b.rod(steel, [0, FOOT + 0.02, 0], [w, mid, 0], 0.012, 6);
  for (const y of [0.35, HEAD - 0.25]) b.rod(steel, [-GAP, y, 0], [0, y, 0], 0.03, 8);
  // half of the fork latch on each leaf
  b.box(steel, [w, 1.02, 0], [0.05, 0.12, 0.06]);
  const g = meshPanel(w, HEAD - FOOT);
  b.push(g, link, new THREE.Matrix4().setPosition(w / 2, mid, 0));
  g.dispose();
}
