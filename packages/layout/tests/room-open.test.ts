import { describe, expect, it } from 'vitest';
import type { OneLineInput, PlacedUnit } from '@openline3d/core';
import { openCatalog } from '@openline3d/equipment/catalog.ts';
import { compileRoom, isLot, isRoof, planSvg } from '../src/index';
import { CASES, modelOf, sample } from './room-cases';

const plan = (doc: OneLineInput) => compileRoom(modelOf(doc), openCatalog);
type Plan = ReturnType<typeof plan>;
const unit = (p: Plan, key: string) => p.units.find((u) => u.key === key)!;
const room = (p: Plan, key: string) => p.rooms.find((r) => r.id === unit(p, key).room)!;
const apart = (a: PlacedUnit, b: PlacedUnit) => Math.hypot(a.pos[0] - b.pos[0], a.pos[2] - b.pos[2]);

describe('what stands in the open and in no yard', () => {
  const shop = plan(sample('commercial-service'));
  const server = plan(sample('server-room'));

  it('puts the switches of rooftop equipment on a strip of the roof, over the ceilings', () => {
    for (const [p, key] of [
      [shop, 'RTU-1'],
      [shop, 'RTU-2'],
      [server, 'CU-1'],
      [server, 'DS-1'],
    ] as const) {
      const r = room(p, key);
      expect([key, isRoof(r), isLot(r)]).toEqual([key, true, false]);
      expect(unit(p, key).pos[1]).toBe(r.floorY);
      const under = p.rooms.filter((q) => !q.outdoor && q.rect[0] < r.rect[2] && q.rect[2] > r.rect[0] && q.rect[1] < r.rect[3] && q.rect[3] > r.rect[1]);
      expect(under.length).toBeGreaterThan(0);
      for (const q of under) expect(r.floorY).toBeGreaterThan(q.ceilingY);
    }
  });
  it('keeps the disconnect in sight of the unit that it cuts off', () => {
    expect(room(server, 'DS-1').id).toBe(room(server, 'CU-1').id);
    expect(apart(unit(server, 'DS-1'), unit(server, 'CU-1'))).toBeLessThan(3);
  });
  it('puts the vehicle charger at a parking bay beside the building, outside every fence', () => {
    const bay = room(shop, 'EV-1');
    expect(isLot(bay)).toBe(true);
    // a car fits before it
    const south = bay.rect[3] - unit(shop, 'EV-1').pos[2];
    expect(south).toBeGreaterThan(5);
    for (const r of shop.rooms)
      if (r !== bay && !isRoof(r))
        expect(Math.min(r.rect[2], bay.rect[2]) - Math.max(r.rect[0], bay.rect[0]) > 0.01 && Math.min(r.rect[3], bay.rect[3]) - Math.max(r.rect[1], bay.rect[1]) > 0.01).toBe(
          false,
        );
  });
  it('leads every feed on the roof up to its unit', () => {
    for (const p of [shop, server])
      for (const u of p.units.filter((q) => isRoof(p.rooms.find((r) => r.id === q.room)!))) {
        const r = p.routes.find((q) => q.pts.length > 1 && q.pts.some((v) => v[1] > unit(p, u.key).pos[1] && Math.hypot(v[0] - u.pos[0], v[2] - u.pos[2]) < 1));
        expect(r, u.key).toBeDefined();
      }
  });
});

describe('notes', () => {
  it.each(CASES)('%s: each has an id, plain words, and units that are there', (_name, make) => {
    const p = plan(make());
    const keys = new Set(p.units.map((u) => u.key));
    const seen = new Set<string>();
    let info = false;
    for (const n of p.notes) {
      expect(n.id).toMatch(/^[a-z]+(-[a-z]+)*$/);
      expect(n.text).toMatch(/^[A-Z].*\.$/);
      expect(n.text).not.toMatch(/[–—]|\bsafe\b|undefined|NaN/);
      for (const k of n.units) expect(keys.has(k), `${n.id} names ${k}`).toBe(true);
      expect(seen.has(n.text)).toBe(false);
      seen.add(n.text);
      // what to look at twice stands first
      if (n.severity === 'info') info = true;
      else expect(info).toBe(false);
    }
  });
  it('says where the drawing gives no place', () => {
    const ids = (s: string) => plan(sample(s)).notes.map((n) => n.id);
    expect(ids('commercial-service')).toEqual(expect.arrayContaining(['roof-units', 'charger-bays']));
    expect(ids('data-hall-2n')).not.toContain('roof-units');
  });
});

it('writes a plan drawing that is well formed, whatever the ids are', () => {
  const bad = '<x y="1">&\'';
  const p = plan(sample('server-room'));
  const nasty = {
    ...p,
    units: p.units.map((u, i) => (i ? u : { ...u, key: bad, tag: bad })),
    rooms: p.rooms.map((r, i) => (i ? r : { ...r, id: bad, name: bad })),
    doors: p.doors.map((d) => ({ ...d, between: [bad, null] as typeof d.between })),
  };
  const svg = planSvg(nasty);
  expect(svg).not.toContain(bad);
  expect(svg).not.toMatch(/<x |<script/);
  // no bare ampersand, and no attribute that ends early
  expect(svg).not.toMatch(/&(?!(amp|lt|gt|quot|#\d+|#x[0-9a-f]+);)/i);
  expect(svg.replace(/<[a-zA-Z/][^<>]*>/g, '')).not.toMatch(/[<>]/);
});
