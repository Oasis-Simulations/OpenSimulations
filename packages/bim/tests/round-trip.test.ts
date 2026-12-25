import { describe, expect, it } from 'vitest';
import type { PlacedUnit, V3 } from '@openline3d/core';
import { anchorsOf, loadBuilding, matchTags, writeIfc } from '../src/index';
import { boxesOf } from '../src/write/ifc';
import { bytes, planOf, sample, SAMPLES } from './helpers';

/** The box of a placed unit in the world, worked out without the writer's own geometry. */
function worldBox(u: PlacedUnit): { min: V3; max: V3 } {
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  const [c, s] = [Math.cos(u.rotY), Math.sin(u.rotY)];
  for (const b of boxesOf(u))
    for (const i of [-0.5, 0.5])
      for (const j of [-0.5, 0.5])
        for (const k of [-0.5, 0.5]) {
          const [x, y, z] = [b.center[0] + i * b.size[0], b.center[1] + j * b.size[1], b.center[2] + k * b.size[2]];
          const w: V3 = [u.pos[0] + c * x + s * z, u.pos[1] + y, u.pos[2] - s * x + c * z];
          for (let a = 0; a < 3; a++) {
            min[a] = Math.min(min[a]!, w[a]!);
            max[a] = Math.max(max[a]!, w[a]!);
          }
        }
  return { min, max };
}

describe.each(SAMPLES)('%s: room to IFC and back', (id) => {
  const model = sample(id);
  const plan = planOf(model);
  const text = writeIfc(plan, model);

  it('is the same file every time', () => {
    expect(writeIfc(planOf(sample(id)), sample(id))).toBe(text);
    const guids = [...text.matchAll(/^#\d+=IFC(?!CARTESIAN|SIUNIT)[A-Z0-9]+\('([0-9A-Za-z_$]{22})'/gm)].map((m) => m[1]);
    expect(guids.length).toBeGreaterThan(plan.units.length);
    expect(new Set(guids).size).toBe(guids.length);
    expect(guids.every((g) => /^[0-3]/.test(g!))).toBe(true);
  });

  it('gives every unit its element, box and front', async () => {
    const b = await loadBuilding(bytes(text), `${id}.ifc`);
    const m = matchTags(model, b.elements);
    expect(m.missing).toEqual([]);
    const got = new Map(m.matches.map((x) => [x.id, x]));
    const anchors = anchorsOf(b, m.matches, plan);
    const el = new Map(b.elements.map((e) => [e.id, e]));
    for (const u of plan.units) {
      const top = u.assembly ?? u.ids[0]!;
      const e = el.get(got.get(top)!.element)!;
      expect(e.name).toBe(u.tag);
      const want = worldBox(u);
      for (let a = 0; a < 3; a++) {
        expect(Math.abs(e.center[a]! + b.offset[a]! - e.size[a]! / 2 - want.min[a]!), `${u.tag} low ${a}`).toBeLessThan(1e-3);
        expect(Math.abs(e.center[a]! + b.offset[a]! + e.size[a]! / 2 - want.max[a]!), `${u.tag} high ${a}`).toBeLessThan(1e-3);
      }
      const n = anchors[top]!.normal;
      expect(n[0] * Math.sin(u.rotY) + n[2] * Math.cos(u.rotY), `front of ${u.tag}`).toBeGreaterThan(0.99);
      for (const node of u.ids) {
        expect(got.has(node), node).toBe(true);
        expect(anchors[node], node).toBeDefined();
      }
    }
    expect(new Set(plan.units.map((u) => got.get(u.assembly ?? u.ids[0]!)!.element)).size).toBe(plan.units.length);
    b.dispose();
  });
});
