/**
 * What hangs over the equipment. Trays, busway and conduit always show, because the power runs on
 * them; the structure, lights, sprinklers and hangers fade out when the camera is above.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { PlanRoute, RoomPlan, V3 } from '@openline3d/core';
import { useSessionStore } from '@openline3d/session';
import { useView, type Place } from '../view';
import { DROP, headsOf } from '../space/fixtures';
import { dropsOf, endsOf, RAIL_HALF, type Drop, type Of } from '../space/holds';
import { toRoof, type Space } from '../space/space';
import { RoomBatch } from './batch';
import { goesWith, type Gone } from './gone';
import { cutWithWall, fadeOut, type PlanLight } from './patch';
import * as M from './materials';

const RAIL = 0.1;
/** how far under the tray line the rungs lie: conductors rest on them */
export const RUNG = 0.03;

interface Seg {
  axis: 'x' | 'z';
  c: number;
  y: number;
  lo: number;
  hi: number;
  w: number;
}
function straight(t: RoomPlan['trays'][number]): Seg | null {
  const [a, b] = [t.a, t.b];
  if (Math.abs(a[1] - b[1]) > 0.02) return null;
  if (Math.abs(a[2] - b[2]) < 0.02) return { axis: 'x', c: a[2], y: a[1], lo: Math.min(a[0], b[0]), hi: Math.max(a[0], b[0]), w: t.width };
  if (Math.abs(a[0] - b[0]) < 0.02) return { axis: 'z', c: a[0], y: a[1], lo: Math.min(a[2], b[2]), hi: Math.max(a[2], b[2]), w: t.width };
  return null;
}
const at = (s: Seg, a: number, dy: number, dc: number): V3 => (s.axis === 'x' ? [a, s.y + dy, s.c + dc] : [s.c + dc, s.y + dy, a]);

/** Ladder tray along the plan's segments, open where another tray joins it. */
function trays(b: RoomBatch, segs: readonly Seg[], mat: THREE.Material) {
  const along = (s: Seg, a0: number, a1: number, dy0: number, dy1: number, dc0: number, dc1: number) => {
    if (a1 - a0 < 0.01) return;
    b.span(mat, at(s, a0, dy0, dc0), at(s, a1, dy1, dc1));
  };
  for (const s of segs) {
    for (const side of [-1, 1]) {
      const c = s.c + (side * s.w) / 2;
      // leave the rail out where a crossing tray runs through it
      const gaps = segs
        .filter((q) => q !== s && q.axis !== s.axis && Math.abs(q.y - s.y) < 0.05 && q.lo < c - 0.02 && q.hi > c + 0.02 && q.c + q.w / 2 > s.lo && q.c - q.w / 2 < s.hi)
        .map((q) => [q.c - q.w / 2, q.c + q.w / 2] as const)
        .sort((p, q) => p[0] - q[0]);
      let from = s.lo;
      for (const [g0, g1] of gaps) {
        along(s, from, Math.min(g0, s.hi), -RAIL / 2, RAIL / 2, (side * s.w) / 2 - RAIL_HALF, (side * s.w) / 2 + RAIL_HALF);
        from = Math.max(from, g1);
      }
      along(s, from, s.hi, -RAIL / 2, RAIL / 2, (side * s.w) / 2 - RAIL_HALF, (side * s.w) / 2 + RAIL_HALF);
    }
    const n = Math.max(1, Math.round((s.hi - s.lo) / 0.23));
    for (let i = 0; i < n; i++) {
      const a = s.lo + ((s.hi - s.lo) * (i + 0.5)) / n;
      along(s, a - 0.014, a + 0.014, -RUNG - 0.022, -RUNG, -s.w / 2 + 0.012, s.w / 2 - 0.012);
    }
  }
}

function hangers(rods: RoomBatch, stay: RoomBatch, segs: readonly Seg[], space: Space, rod: THREE.Material, strut: THREE.Material, steel: THREE.Material) {
  for (const s of segs) {
    const n = Math.max(1, Math.round((s.hi - s.lo) / 2.1));
    for (let i = 0; i < n; i++) {
      const a = s.lo + ((s.hi - s.lo) * (i + 0.5)) / n;
      const p = at(s, a, 0, 0);
      const r = space.roomAt(p[0], p[2]);
      if (r && !r.outdoor) {
        if (r.ceilingY - s.y < 0.15) continue;
        const e = s.w / 2 + 0.05;
        stay.span(strut, at(s, a - 0.021, -RAIL / 2 - 0.042, -e - 0.05), at(s, a + 0.021, -RAIL / 2 - 0.001, e + 0.05));
        for (const side of [-1, 1]) rods.rod(rod, at(s, a, -RAIL / 2 - 0.07, side * e), at(s, a, r.ceilingY + 0.05 - s.y, side * e), 0.006, 5);
      } else if (s.y > 1) {
        // out of doors the tray stands on posts
        const e = s.w / 2 + 0.09;
        stay.span(steel, [at(s, a, 0, e)[0] - 0.05, -0.05, at(s, a, 0, e)[2] - 0.05], [at(s, a, 0, e)[0] + 0.05, s.y + 0.04, at(s, a, 0, e)[2] + 0.05]);
        stay.span(strut, at(s, a - 0.03, -RAIL / 2 - 0.06, -s.w / 2 - 0.04), at(s, a + 0.03, -RAIL / 2 - 0.001, e + 0.05));
      }
    }
  }
}

/** Fire seals where a tray goes through a wall. */
function sleeves(b: RoomBatch, segs: readonly Seg[], space: Space, mat: THREE.Material) {
  for (const s of segs)
    for (const w of space.walls) {
      if (w.axis === s.axis || w.c < s.lo + 0.02 || w.c > s.hi - 0.02 || s.c < w.a0 || s.c > w.a1 || s.y > w.y1) continue;
      const t = w.t / 2 + 0.025;
      const e = s.w / 2 + 0.07;
      b.wall({ wall: w.index, base: s.y - 0.12, top: s.y + 0.16 }, () => b.span(mat, at(s, w.c - t, -0.12, -e), at(s, w.c + t, 0.16, e)));
    }
}

/** Conduit where a cable leaves the tray and drops to a unit, with a hub on the cabinet. */
function drops(b: RoomBatch, all: readonly Drop[], conduit: THREE.Material, strut: THREE.Material) {
  for (const { x, z, lo, hi, of } of all) {
    const top = hi - 0.1;
    b.of(of, () => {
      b.rod(conduit, [x, lo, z], [x, top, z], 0.038, 12);
      b.rod(conduit, [x, lo + 0.001, z], [x, lo + 0.035, z], 0.054, 12);
      b.rod(conduit, [x, top - 0.03, z], [x, top + 0.012, z], 0.047, 12);
      for (let y = lo + 1.2; y < top - 0.4; y += 1.5) b.box(strut, [x, y, z], [0.13, 0.04, 0.1]);
    });
  }
}
export const BUSWAY = { w: 0.2, h: 0.13 };
function busways(b: RoomBatch, routes: readonly PlanRoute[], ends: (edge: string) => Of, duct: THREE.Material, band: THREE.Material) {
  for (const r of routes) {
    if (r.kind !== 'busway') continue;
    b.of(ends(r.edge), () => {
      for (let i = 1; i < r.pts.length; i++) {
        const [p, q] = [r.pts[i - 1]!, r.pts[i]!];
        const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]] as const;
        const L = Math.hypot(...d);
        if (L < 0.02) continue;
        const k = Math.abs(d[0]) > 0.7 * L ? 0 : Math.abs(d[1]) > 0.7 * L ? 1 : 2;
        const half: V3 =
          k === 0 ? [L / 2 + BUSWAY.h / 2, BUSWAY.h / 2, BUSWAY.w / 2] : k === 1 ? [BUSWAY.w / 2, L / 2, BUSWAY.h / 2] : [BUSWAY.w / 2, BUSWAY.h / 2, L / 2 + BUSWAY.h / 2];
        const c: V3 = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
        b.box(duct, c, [half[0] * 2, half[1] * 2, half[2] * 2]);
        // joint packs, every 3 m
        for (let a = 1.5; a < L - 0.3; a += 3) {
          const m: V3 = [p[0] + (d[0] * a) / L, p[1] + (d[1] * a) / L, p[2] + (d[2] * a) / L];
          const s: V3 = [half[0] * 2 + 0.018, half[1] * 2 + 0.018, half[2] * 2 + 0.018];
          s[k] = 0.14;
          b.box(band, m, s);
        }
      }
    });
  }
}

function buildLid(place: Place, segs: readonly Seg[], fade: { value: number }) {
  const { plan, space, fixtures } = place;
  const b = new RoomBatch();
  const mats = {
    deck: fadeOut(M.deck(), fade),
    joist: fadeOut(M.joist(), fade),
    layIn: fadeOut(M.layIn(), fade),
    lamp: fadeOut(M.lampBody(), fade),
    lens: fadeOut(M.lens(), fade),
    pipe: fadeOut(M.pipeRed(), fade),
    rod: fadeOut(M.rodSteel(), fade),
    head: fadeOut(M.brassHead(), fade),
    duct: fadeOut(M.ductSteel(), fade),
  };
  for (const r of plan.rooms) {
    if (r.outdoor) continue;
    const [x0, z0, x1, z1] = r.rect;
    const y = r.ceilingY;
    const closed = r.use === 'data-hall' || r.use === 'corridor' || r.use === 'general';
    if (closed) b.floor(mats.layIn, x0, z0, x1, z1, y, true);
    else {
      b.floor(mats.deck, x0, z0, x1, z1, y + 0.26, true);
      // open web joists along the short side: two chords and a zigzag
      const alongX = x1 - x0 < z1 - z0;
      const [s0, s1, l0, l1] = alongX ? [x0, x1, z0, z1] : [z0, z1, x0, x1];
      const n = Math.max(1, Math.round((l1 - l0) / 1.6));
      const p = (s: number, h: number, l: number): V3 => (alongX ? [s, h, l] : [l, h, s]);
      for (let i = 0; i < n; i++) {
        const l = l0 + ((l1 - l0) * (i + 0.5)) / n;
        for (const [h0, h1] of [
          [y, y + 0.03],
          [y + 0.225, y + 0.258],
        ] as const)
          b.span(mats.joist, p(s0, h0, l - 0.032), p(s1, h1, l + 0.032));
        const m = Math.max(2, Math.round((s1 - s0) / 0.55));
        for (let k = 0; k < m; k++) {
          const [a, c] = [s0 + ((s1 - s0) * k) / m, s0 + ((s1 - s0) * (k + 1)) / m];
          b.rod(mats.joist, p(a, k % 2 ? y + 0.23 : y + 0.02, l), p(c, k % 2 ? y + 0.02 : y + 0.23, l), 0.011, 5);
        }
      }
    }
    // sprinklers: a main down the room, branches to the heads
    const heads = headsOf([r]);
    const zs = [...new Set(heads.map((h) => h.z.toFixed(3)))].map(Number);
    const py = closed ? y + 0.05 : y - 0.1;
    for (const h of heads) {
      if (closed) b.rod(mats.head, [h.x, y - 0.002, h.z], [h.x, y - 0.012, h.z], 0.04, 12);
      b.rod(mats.head, [h.x, closed ? y : py, h.z], [h.x, (closed ? y : py) - 0.06, h.z], 0.01, 6);
      b.rod(mats.head, [h.x, (closed ? y : py) - 0.06, h.z], [h.x, (closed ? y : py) - 0.066, h.z], 0.024, 10);
    }
    if (!closed) {
      const main = x0 + 0.7;
      for (const z of zs) b.rod(mats.pipe, [main, py, z], [Math.max(...heads.map((h) => h.x)), py, z], 0.017, 8);
      b.rod(mats.pipe, [main, py, z0 + 0.35], [main, py, z1 - 0.35], 0.032, 10);
      duct(b, r.rect, y, [...segs, ...pipes(plan.routes, space)], mats.duct, mats.rod);
    }
  }
  for (const f of fixtures) {
    const r = space.room(f.room)!;
    const box = (m: THREE.Material, len: number, h: number, w: number, dy: number) => b.box(m, [f.x, f.y + dy, f.z], f.axis === 'x' ? [len, h, w] : [w, h, len]);
    box(mats.lamp, f.len, 0.055, 0.085, 0.032);
    box(mats.lamp, f.len, 0.012, 0.13, 0.008);
    box(mats.lens, f.len - 0.03, 0.022, 0.1, -0.008);
    for (const s of [-1, 1]) {
      const o = s * (f.len / 2 - 0.3);
      const p: V3 = f.axis === 'x' ? [f.x + o, f.y + 0.05, f.z] : [f.x, f.y + 0.05, f.z + o];
      b.rod(mats.rod, p, [p[0], r.ceilingY + (DROP > 0 ? 0.02 : 0), p[2]], 0.0035, 4);
    }
  }
  return { b, mats };
}

/** Service conductors come over the wall in conduit; the duct has to keep clear of them. */
function pipes(routes: readonly PlanRoute[], space: Space): Seg[] {
  return routes
    .flatMap((r) => (r.kind === 'underground' || toRoof(r, space) ? r.pts.slice(1).map((q, i) => ({ a: r.pts[i]!, b: q, width: 0.16 })) : []))
    .flatMap((t) => (t.a[1] > 2 ? (straight(t) ?? []) : []));
}

/** One round supply duct along a long wall, where no tray is in its way. */
function duct(b: RoomBatch, [x0, z0, x1, z1]: readonly [number, number, number, number], ceiling: number, segs: readonly Seg[], mat: THREE.Material, rod: THREE.Material) {
  const alongX = x1 - x0 >= z1 - z0;
  const [a0, a1, c0, c1] = alongX ? [x0, x1, z0, z1] : [z0, z1, x0, x1];
  if (a1 - a0 < 5 || c1 - c0 < 4) return;
  const R = 0.21;
  const y = ceiling - R - 0.06;
  const free = (c: number) =>
    !segs.some((s) => {
      if (Math.abs(s.y - y) > R + 0.14) return false;
      const same = (s.axis === 'x') === alongX;
      const [lo, hi, from, to] = same ? [s.c - s.w / 2, s.c + s.w / 2, s.lo, s.hi] : [s.lo, s.hi, s.c - s.w / 2, s.c + s.w / 2];
      return lo < c + R + 0.08 && hi > c - R - 0.08 && to > a0 && from < a1;
    });
  const c = [c0 + 0.75, c1 - 0.75, c0 + 1.2, c1 - 1.2].find(free);
  if (c === undefined) return;
  const p = (a: number, dy = 0): V3 => (alongX ? [a, y + dy, c] : [c, y + dy, a]);
  b.rod(mat, p(a0 + 0.02), p(a1 - 0.5), R, 24);
  for (let a = a0 + 1.4; a < a1 - 0.8; a += 1.5) b.rod(mat, p(a - 0.012), p(a + 0.012), R + 0.008, 24);
  for (let a = a0 + 2.1; a < a1 - 0.9; a += 3) {
    b.rod(rod, p(a, R), p(a, ceiling - y + 0.02), 0.005, 5);
    b.box(mat, p(a, -R - 0.02), alongX ? [0.5, 0.07, 0.16] : [0.16, 0.07, 0.5]);
  }
}

export function Overhead({ place, light, cut, gone }: { place: Place; light: PlanLight; cut: { value: number[] }; gone: Gone }) {
  const view = useView();
  const fade = light.uLid;
  const { model } = useSessionStore().getState();
  const { fixed, lid, dispose } = useMemo(() => {
    const segs = place.plan.trays.map(straight).filter((s): s is Seg => !!s);
    const b = new RoomBatch(gone);
    const ends = endsOf(place.plan, model.edges);
    const tray = M.galvanizedRail();
    const strut = goesWith(M.rodSteel(), gone);
    const conduit = goesWith(M.galvanizedRail(), gone);
    conduit.color.set('#c3c9cc');
    const duct = goesWith(M.ductSteel(), gone);
    const seal = cutWithWall(M.wallBase(), cut);
    seal.color.set('#a63b22');
    trays(b, segs, tray);
    const fromTrays = place.plan.routes.filter((r) => r.kind === 'tray' && !toRoof(r, place.space));
    drops(b, dropsOf(fromTrays, ends, place.plan.trays), conduit, strut);
    busways(b, place.plan.routes, ends, duct, strut);
    sleeves(b, segs, place.space, seal);
    const top = buildLid(place, segs, fade);
    hangers(top.b, b, segs, place.space, top.mats.rod, strut, M.post());
    const own = [tray, strut, conduit, duct, seal, ...Object.values(top.mats)];
    return { fixed: b.build(), lid: top.b.build(), dispose: () => own.forEach((m) => m.dispose()) };
  }, [place, fade, cut, gone, model]);
  useEffect(
    () => () => {
      [...fixed, ...lid].forEach((p) => p.geometry.dispose());
      dispose();
    },
    [fixed, lid, dispose],
  );
  const group = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    const { rig } = view;
    const want = rig.high ? 0 : 1;
    if (rig.lid !== want) {
      const next = THREE.MathUtils.damp(rig.lid, want, 8, Math.min(dt, 0.1));
      rig.lid = Math.abs(next - want) < 0.01 ? want : next;
      view.wake(100);
    }
    fade.value = rig.lid;
    if (group.current) group.current.visible = rig.lid > 0.01;
  });
  return (
    <group name="overhead">
      {fixed.map((p, i) => (
        <mesh key={i} geometry={p.geometry} material={p.material} receiveShadow />
      ))}
      <group ref={group} name="lid">
        {lid.map((p, i) => (
          <mesh key={i} geometry={p.geometry} material={p.material} />
        ))}
      </group>
    </group>
  );
}
