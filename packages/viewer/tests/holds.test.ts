/** Nothing hangs in the air: whatever is selected, each piece of cable, conduit and pipe ends at something that is drawn. */
import { describe, expect, it } from 'vitest';
import type { V3 } from '@openline3d/core';
import { openCatalog } from '@openline3d/equipment/catalog.ts';
import { compileRoom } from '@openline3d/layout';
import { CASES, modelOf, sample } from '../../layout/tests/room-cases';
import { crosses, frameOf, subjectOf } from '../src/camera/frame';
import { layRoutes } from '../src/flow/Conductors';
import { restOnWall } from '../src/room/Struts';
import { dropsOf, endsOf, hungOn, liftIn, onTray, RAIL_HALF, runsOf, wallUnder } from '../src/space/holds';
import { spaceOf, toRoof } from '../src/space/space';
import { findTarget, rayBox, targetsOf } from '../src/space/targets';
import { wallHeight } from '../src/space/walls';
import { waterPipes } from '../src/space/water';

const SAMPLES = ['data-hall-2n', 'industrial-mv', 'commercial-service', 'server-room'];
const DOCS: [string, () => unknown][] = [...SAMPLES.map((n): [string, () => unknown] => [n, () => sample(n)]), ...CASES.filter(([n]) => !SAMPLES.includes(n)).slice(0, 8)];

describe.each(DOCS)('%s', (_, doc) => {
  const model = modelOf(doc());
  const plan = compileRoom(model, openCatalog);
  const space = spaceOf(plan);
  const all = targetsOf(plan);
  const bodies = all.filter((t) => t.body);
  const ends = endsOf(plan, model.edges);
  const { trays } = plan;
  const cables = layRoutes(plan.routes, model, trays, space.floorAt, (r) => toRoof(r, space)).flatMap((l) =>
    l.by === 'ground' ? [] : runsOf(l.pts, l.by, ends(l.route.edge), trays).map((r) => ({ what: `the cable ${l.route.edge}`, ...r })),
  );
  const conduit = dropsOf(
    plan.routes.filter((r) => r.kind === 'tray' && !toRoof(r, space)),
    ends,
    trays,
  ).map((d) => ({ what: 'a conduit', of: d.of, pts: [[d.x, d.lo, d.z] as V3] }));
  const water = waterPipes(space, model).map((p) => ({ what: 'a water pipe', of: [p.unit, null] as const, pts: [p.pts[0]!] }));

  // a cable turns off its tray in a curve, so its last hand's width may be beside it
  const near = [-0.25, 0, 0.25];
  const touches = (p: V3, gone: ReadonlySet<string>) =>
    near.some((x) => near.some((z) => onTray([p[0] + x, p[1], p[2] + z], trays))) ||
    p[1] < space.floorAt(p[0], p[2], p[1]) + 0.3 ||
    bodies.some((b) => !gone.has(b.host) && rayBox(b, p, [0, 1, 0], 0.2) === 0);

  it('draws no cable, conduit or pipe whose unit is not there, for any item', () => {
    const bad = new Set<string>();
    let hidden = 0;
    const seen = new Set<string>();
    for (const id of new Set(all.map((t) => t.id))) {
      const f = frameOf(subjectOf(findTarget(all, id)!, all), space, all, { aspect: 1.5 });
      const key = [...f.away].sort().join();
      if (seen.has(key)) continue;
      seen.add(key);
      const gone = new Set(f.away);
      for (const { what, of, pts } of [...cables, ...conduit, ...water]) {
        if (of.some((k) => k !== null && gone.has(k))) {
          hidden++;
          continue;
        }
        const tips = pts.length > 1 ? [pts[0]!, pts[pts.length - 1]!] : pts;
        for (const p of tips) if (!touches(p, gone)) bad.add(`${id}: ${what} ends in the air at ${p.map((v) => v.toFixed(1)).join(' ')}`);
      }
      if (gone.size && [...gone].some((k) => plan.routes.some((r) => ends(r.edge).includes(k) && r.kind !== 'internal' && r.kind !== 'underground')))
        expect(hidden).toBeGreaterThan(0);
    }
    expect([...bad]).toEqual([]);
  });

  it('keeps the state line of a cable inside the rails of its tray, on every leg of its way', () => {
    // a line that stands out through the rail on one leg and not on the next reads as a cable that was cut off
    const bad = new Set<string>();
    let n = 0;
    for (const l of layRoutes(plan.routes, model, trays, space.floorAt, (r) => toRoof(r, space))) {
      if (l.how !== 'tray') continue;
      for (const p of l.pts)
        for (const t of trays) {
          if (!onTray(p, [t])) continue;
          const off = Math.abs(Math.abs(t.a[0] - t.b[0]) >= Math.abs(t.a[2] - t.b[2]) ? p[2] - t.a[2] : p[0] - t.a[0]);
          // a cable that crosses the rail on its way out is not in the tray any more
          if (off + l.jacket > t.width / 2 - RAIL_HALF - 0.012) continue;
          n++;
          const lift = liftIn(p, trays, 0.075, l.jacket);
          if (off + lift > t.width / 2 - RAIL_HALF) bad.add(`${l.route.edge} stands out ${(off + lift).toFixed(3)} of ${(t.width / 2).toFixed(3)}`);
          if (lift <= l.jacket) bad.add(`${l.route.edge} is inside its jacket`);
        }
    }
    expect([...bad]).toEqual([]);
    if (plan.routes.some((r) => r.kind === 'tray')) expect(n).toBeGreaterThan(0);
  });

  it('puts struts behind every unit on a wall that is cut away, and a roof only on a wall that stands', () => {
    const hung = hungOn(space);
    const rooms = new Set(space.roofs.map((r) => r.room.id));
    // a unit clear of the floor is on the wall list, on the roof, or stands on legs of its own
    for (const u of plan.units)
      if (u.siting === 'wall' && !rooms.has(u.room) && !space.room(u.room)?.outdoor) {
        const b = bodies.find((t) => t.host === u.key)!;
        if (b.center[1] - b.size[1] / 2 > 0.2) expect(hung.map((h) => h.unit.key)).toContain(u.key);
      }
    for (const r of space.roofs) expect(wallUnder(r, space.walls)).toBeGreaterThanOrEqual(0);
    for (const id of new Set(all.map((t) => t.id))) {
      const f = frameOf(subjectOf(findTarget(all, id)!, all), space, all, { aspect: 1.5 });
      const { eye, at } = f.pose;
      const cut = space.walls.map((w) => (crosses(w, eye, f.focus) ? w.y0 : wallHeight(w, false, eye[0], eye[2], at[0], at[2], w.y1)));
      const rest = restOnWall(hung, cut, new Set(f.away));
      for (const h of hung) if (!f.away.includes(h.unit.key) && cut[h.wall]! < h.lo) expect(rest.has(h.unit.key), `${id}: ${h.unit.tag}`).toBe(false);
    }
  });
});
