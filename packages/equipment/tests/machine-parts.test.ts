/** The boxes and the ports of a spec against what the model draws. */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildModel, type ResolvedUnit } from '@openline3d/core';
import { Batch, type Part } from '@openline3d/scene-kit';
import { createSession } from '@openline3d/session';
import { ats } from '../src/ats';
import { dryParts } from '../src/dry-transformer/model';
import { currentName } from '../src/dry-transformer/monitor';
import { dryTransformerSpec } from '../src/dry-transformer/spec';
import { genLayout } from '../src/generator/layout';
import { ENCLOSURES } from '../src/generator/sizes';
import { padmountParts } from '../src/padmount-transformer/model';
import { padmountTransformerSpec } from '../src/padmount-transformer/spec';
import { beltRun, fanMarks } from '../src/pump/fan';
import { driveFacts, driveParts } from '../src/pump/model';
import { workOf, workPanel } from '../src/pump/running';
import { motorPaint } from '../src/pump/shaft';
import { driveLayout, pumpSpec, type FanLayout } from '../src/pump/spec';
import { loadFacts } from '../src/shared/facts';
import { disconnectStand } from '../src/shared/piping';
import type { TransformerProps } from '../src/transformer';
import { groundLead, groundTail } from '../src/utility-service/riser';
import { levels, poleR, POLES } from '../src/utility-service/sizes';
import { fakeCanvas, painted } from './canvas';
import { wired } from './documents';
import { stage } from './stage';

beforeAll(fakeCanvas);

const partOf = (u: ResolvedUnit, part: string) => u.parts.find((p) => p.part === part)!;
/** Whether a drawn point lies within a millimetre of each corner of the front of this box. */
function drawnAt(points: Iterable<THREE.BufferAttribute | THREE.InterleavedBufferAttribute>, { center: [x, y], size: [w, h] }: ResolvedUnit['parts'][number]): boolean {
  const seen = new Set<string>();
  for (const p of points)
    for (let i = 0; i < p.count; i++)
      for (const sx of [-1, 1])
        for (const sy of [-1, 1]) if (Math.abs(p.getX(i) - x - (sx * w) / 2) < 0.001 && Math.abs(p.getY(i) - y - (sy * h) / 2) < 0.001) seen.add(`${sx},${sy}`);
  return seen.size === 4;
}
const pointsOf = (parts: readonly Part[]) => parts.map((p) => p.geometry.getAttribute('position'));
const chain = (v: number, vSecondary: number, kva: number) =>
  buildModel(
    wired(
      [
        { id: 'U', type: 'utility', rating: { v } },
        { id: 'T', type: 'transformer', rating: { v, vSecondary, kva } },
        { id: 'L', type: 'load', rating: { kw: 20 } },
      ],
      [
        ['U', 'T'],
        ['T', 'L'],
      ],
    ),
  );

describe('the box of a nameplate is where the plate is drawn', () => {
  it.each([200, 400, 600, 1200, 2000, 3200, 5000])('on a transfer switch of %i A', async (a) => {
    const doc = wired(
      [
        { id: 'U', type: 'utility', rating: { v: 480 } },
        { id: 'G', type: 'generator', rating: { kw: 200, v: 480 } },
        { id: 'A', type: 'ats', rating: { a } },
        { id: 'L', type: 'load' },
      ],
      [
        ['U', 'A', 'normal'],
        ['G', 'A', 'emergency'],
        ['A', 'L'],
      ],
    );
    const s = await stage(ats, doc, ['A']);
    expect(s.errors).toEqual([]);
    const points: (THREE.BufferAttribute | THREE.InterleavedBufferAttribute)[] = [];
    s.scene.traverse((o) => {
      if (o instanceof THREE.Mesh && o.parent!.position.length() === 0 && o.position.length() === 0) points.push(o.geometry.getAttribute('position'));
    });
    expect(drawnAt(points, partOf(ats.spec.resolve({ model: buildModel(doc), ids: ['A'] }), 'nameplate'))).toBe(true);
    await s.end();
  });
  it.each([
    [480, 15],
    [480, 300],
    [480, 1000],
    [4160, 45],
    [4160, 500],
    [13800, 1500],
    [24900, 3000],
    [34500, 2500],
  ])('on a dry transformer of %i V and %i kVA', (v, kva) => {
    const u = dryTransformerSpec.resolve({ model: chain(v, 208, kva), ids: ['T'] });
    expect(drawnAt(pointsOf(dryParts(u.props as TransformerProps, `T-${v}-${kva}`)), partOf(u, 'nameplate'))).toBe(true);
  });
});

describe('a step-up transformer', () => {
  it('on a pad takes its supply on the low-voltage side, and warns of the higher voltage', () => {
    const at = (v: number, vSecondary: number) => {
      const u = padmountTransformerSpec.resolve({ model: chain(v, vSecondary, 1000), ids: ['T'] });
      const x = (end: string) => u.ports.find((p) => p.end === end)!.at[0];
      painted.length = 0;
      padmountParts(u.props as TransformerProps, `T-${v}`);
      return { hv: partOf(u, 'hv-compartment').center[0], lv: partOf(u, 'lv-compartment').center[0], line: x('line'), load: x('load'), said: [...painted] };
    };
    const up = at(4160, 13800);
    expect([up.line, up.load]).toEqual([up.lv, up.hv]);
    expect(up.said).toContain('13.8 kV inside');
    expect(up.said).not.toContain('4.16 kV inside');
    // the plate keeps the order of the document
    expect(up.said.join()).toContain('4.16 kV - 13.8 kV');
    const down = at(24900, 4160);
    expect([down.line, down.load]).toEqual([down.hv, down.lv]);
    expect(down.said).toContain('24.9 kV inside');
  });
  it('names the current on its screen by the side that it is measured on', () => {
    expect(currentName({ vHigh: 480, vLow: 13800 })).toBe('HV CURRENT');
    expect(currentName({ vHigh: 13800, vLow: 480 })).toBe('LV CURRENT');
    expect(currentName({ vHigh: 0, vLow: 480 })).toBe('LV CURRENT');
  });
});

it('the breakers of a generator keep a size and a place on the door, however many there are', () => {
  for (const e of ENCLOSURES)
    for (const n of [1, 2, 6, 24, 50, 120]) {
      const l = genLayout(e, n);
      const what = `${e.kw} kW with ${n}`;
      l.breakers.forEach((c, i) => {
        expect(Math.min(c.w, c.h), what).toBeGreaterThan(0);
        expect(c.y - c.h / 2, what).toBeGreaterThan(l.y0);
        const below = l.breakers[i + 2];
        if (below) expect(c.y - c.h / 2, what).toBeGreaterThan(below.y + below.h / 2);
      });
    }
});

const machine = (name: string, kw: number, v?: number) =>
  buildModel(
    wired(
      [
        { id: 'U', type: 'utility', ...(v && { rating: { v } }) },
        { id: 'M', type: 'load', load: 'motor', name, rating: { kw, ...(v && { v }) } },
      ],
      [['U', 'M']],
    ),
  );

describe('a motor driven machine', () => {
  it.each(['Pump', 'Mixer', 'Exhaust fan'])('%s: the supply arrives where the conduit of the disconnect ends', (name) => {
    for (const kw of [2, 11, 75, 185]) {
      const model = machine(name, kw, 480);
      const l = driveLayout(model, 'M');
      if (l.machine === 'compressor') throw new Error('not a compressor');
      const s = disconnectStand(new Batch(), l.stand.box, l.size[1], new THREE.MeshBasicMaterial(), false);
      for (const p of pumpSpec.resolve({ model, ids: ['M'] }).ports) {
        expect(p.at[0], `${kw} kW`).toBeCloseTo(l.stand.x + s.x, 6);
        expect(p.at[2], `${kw} kW`).toBeCloseTo(l.stand.z + s.z, 6);
      }
    }
  });
  it.each([2, 7.5, 30, 75, 185])('a fan of %d kW has the box of its motor round the motor, and inside the fan', (kw) => {
    const model = machine('Exhaust fan', kw, 480);
    const u = pumpSpec.resolve({ model, ids: ['M'] });
    const { center, size } = partOf(u, 'motor');
    expect(center[2] + size[2] / 2).toBeLessThan(u.size[2] / 2);
    const drawn = driveParts(driveLayout(model, 'M'), driveFacts(model, 'M')).find((p) => p.material === motorPaint())!.geometry.boundingBox!;
    expect(drawn.min.z).toBeGreaterThan(center[2] - size[2] / 2 - 0.02);
    expect(drawn.max.z).toBeLessThan(center[2] + size[2] / 2);
    // the shaft and the cowl of its fan have another finish
    expect(drawn.max.z - drawn.min.z).toBeGreaterThan(size[2] * 0.6);
    // its eye stands over the frame, its feet reach a little under it
    expect(Math.abs((drawn.max.y + drawn.min.y) / 2 - center[1])).toBeLessThan(size[1] * 0.2);
  });
  it('the belts of a fan touch both sheaves and cut into none', () => {
    for (const kw of [2, 11, 30, 75, 185]) {
      const k = fanMarks(driveLayout(machine('Exhaust fan', kw, 480), 'M') as FanLayout);
      for (const s of [-1, 1] as const) {
        const [a, b] = beltRun(k, s);
        const run = [b[0] - a[0], b[1] - a[1]] as const;
        for (const [p, x, y, r] of [
          [a, k.x, k.y, k.big],
          [b, k.xm, k.ym, k.small],
        ] as const) {
          expect(Math.hypot(p[0] - x, p[1] - y)).toBeCloseTo(r, 6);
          expect(run[0] * (p[0] - x) + run[1] * (p[1] - y), `${kw} kW`).toBeCloseTo(0, 6);
        }
      }
    }
  });
  it.each(['chiller', 'crah'])('%s: a power that is known without a voltage is shown', (load) => {
    const doc = wired(
      [
        { id: 'U', type: 'utility' },
        { id: 'M', type: 'load', load, rating: { kw: 30 } },
      ],
      [['U', 'M']],
    );
    const { views, model } = createSession(doc).getState();
    expect(views.M).toMatchObject({ kwKnown: true, loadKnown: false });
    expect(workOf(views.M)).toBe('running');
    expect(workPanel(views.M, loadFacts(model, 'M')).rows[0]).toEqual(['Power', '30 kW']);
  });
});

it('the tails of the arresters end on the ground lead of the pole', () => {
  for (const p of POLES.filter((x) => x.form === 'primary'))
    for (const i of [0, 1, 2]) {
      const end = groundTail(p, i).at(-1)!;
      expect(end).toEqual(groundLead(p, end[1]));
      expect(end[1]).toBeCloseTo(levels(p).arr - 0.24, 6);
      expect(Math.hypot(end[0], end[2]) - poleR(p, end[1]), `${p.v} V`).toBeCloseTo(0.0035, 3);
    }
});
