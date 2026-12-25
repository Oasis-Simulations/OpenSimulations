import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildModel, type Model, type OneLine, type UnitSpec } from '@openline3d/core';
import type { Part } from '@openline3d/scene-kit';
import { chillerParts } from '../src/chiller/model';
import { chillerLayout, chillerSpec } from '../src/chiller/spec';
import { loadBoxParts } from '../src/load-box/model';
import { loadBoxSpec, type LoadBoxProps } from '../src/load-box/spec';
import { crahParts } from '../src/crah/model';
import { crahLayout, crahSpec } from '../src/crah/spec';
import { driveFacts, driveParts } from '../src/pump/model';
import { driveLayout, machineOf, pumpSpec } from '../src/pump/spec';
import { cabinetLabel, rackFaces, rackLive, rackParts, signLines } from '../src/rack-row/model';
import { rackLayout, rackRowSpec, ROOF } from '../src/rack-row/spec';
import { loadFacts } from '../src/shared/facts';
import { motorFor, switchFor } from '../src/shared/nema';
import { fakeCanvas } from './canvas';

type Load = Partial<OneLine['nodes'][number]> & { load: 'rack-row' | 'crah' | 'chiller' | 'pump' | 'motor' | 'lighting' | 'ev-charger' | 'elevator' | 'load-bank' | 'generic' };
const model = (l: Load, ...ports: string[]): Model =>
  buildModel({
    schema: 'open-line-3d/1',
    id: 't',
    name: 't',
    hz: 60,
    origin: { kind: 'hand' },
    assemblies: [],
    nodes: [
      { id: 'U', type: 'utility', rating: { v: 480 } },
      { id: 'P', type: 'panel', rating: { v: 480, a: 800 } },
      { id: 'L', type: 'load', ...l },
    ],
    edges: [{ id: 'U>P', from: 'U', to: 'P' }, ...(ports.length ? ports : [undefined]).map((port, i) => ({ id: `P>L${i}`, from: 'P', to: 'L', ...(port && { port }) }))],
    procedures: [],
    interlocks: [],
    automation: [],
  } as unknown as OneLine);
const kw = (v: number) => ({ kw: v, v: 480 });
const resolve = (spec: UnitSpec, l: Load) => spec.resolve({ model: model(l), ids: ['L'] });

beforeAll(fakeCanvas);

const cases: [UnitSpec, Load][] = [
  ...[40, 90, 125, 150, 190, 250, 260, 280, 340, 440, 590, 900].map((k): [UnitSpec, Load] => [chillerSpec, { load: 'chiller', rating: kw(k) }]),
  ...[1, 2.2, 4, 7.5, 11, 15, 22, 30, 37, 45, 55, 75, 90, 110, 150, 185, 400].map((k): [UnitSpec, Load] => [pumpSpec, { load: 'pump', rating: kw(k) }]),
  ...[2, 7.5, 15, 30, 45, 75, 110, 200, 500].map((k): [UnitSpec, Load] => [pumpSpec, { load: 'motor', name: 'Air compressor', rating: kw(k) }]),
  ...[2.2, 7.5, 11, 22, 30, 37, 55, 75, 110, 185].map((k): [UnitSpec, Load] => [pumpSpec, { load: 'motor', name: 'Exhaust fan', rating: kw(k) }]),
  ...[1, 7.5, 30, 110, 185].map((k): [UnitSpec, Load] => [pumpSpec, { load: 'motor', name: 'Mixer', rating: kw(k) }]),
  ...[1.5, 2.3, 4.8, 7.5, 10.5, 13, 20].map((k): [UnitSpec, Load] => [crahSpec, { load: 'crah', rating: kw(k) }]),
  ...[1, 5, 10, 20, 21, 40].map((n): [UnitSpec, Load] => [rackRowSpec, { load: 'rack-row', params: { racks: n } }]),
  [rackRowSpec, { load: 'rack-row', params: { racks: 4, u: 48 } }],
  ...[chillerSpec, pumpSpec, crahSpec, rackRowSpec].map((s): [UnitSpec, Load] => [s, { load: s.kind as Load['load'] }]),
  [pumpSpec, { load: 'motor' }],
];
const label = ([s, l]: [UnitSpec, Load]) => `${s.kind} ${l.name ?? ''} ${l.rating?.kw ?? ''} ${JSON.stringify(l.params ?? {})}`;

describe('load specs', () => {
  it.each(cases.map((c) => [label(c), ...c] as const))('%s: parts and ports fit', (_, spec, l) => {
    const u = resolve(spec, l);
    const [w, h, d] = u.size;
    expect(Math.min(w, h, d)).toBeGreaterThan(0.3);
    expect(u.parts.some((p) => p.id === 'L' && p.part === 'body')).toBe(true);
    const half = [w / 2, h / 2, d / 2];
    for (const p of u.parts)
      for (const k of [0, 1, 2]) expect(Math.abs(p.center[k]! - (k === 1 ? h / 2 : 0)) + p.size[k]! / 2, `${p.part} axis ${k}`).toBeLessThanOrEqual(half[k]! + 0.15);
    for (const end of ['line', 'load'] as const) {
      const ports = u.ports.filter((p) => p.end === end);
      expect(ports.length).toBeGreaterThan(0);
      for (const p of ports) {
        expect(p.at[1]).toBe(p.entry === 'top' ? h : 0);
        expect(Math.abs(p.at[0])).toBeLessThanOrEqual(w / 2);
        expect(Math.abs(p.at[2])).toBeLessThanOrEqual(d / 2);
      }
    }
    expect(resolve(spec, l)).toEqual(u);
  });

  it('counts cabinets from the document, then from the power', () => {
    const at = (l: Omit<Load, 'load'>) => resolve(rackRowSpec, { load: 'rack-row', ...l }).size;
    expect(at({ params: { racks: 10 }, rating: kw(500) })[0]).toBeCloseTo(6);
    expect(at({ rating: kw(120) })[0]).toBeCloseTo(6);
    expect(at({ rating: kw(121) })[0]).toBeCloseTo(6.6);
    expect(at({ params: { racks: 1 } })).toEqual([0.6, 2.011, 1.2]);
    expect(at({ params: { racks: 1, u: 48 } })[1]).toBeCloseTo(2.277, 2);
  });
  it('puts the number of cabinets on the sign only when the document has it', () => {
    const at = (l: Omit<Load, 'load'>) => {
      const m = model({ load: 'rack-row', ...l });
      return signLines(loadFacts(m, 'L'), rackLayout(m, 'L').given)[0];
    };
    expect(at({ rating: kw(30) })).toBe('30 kW   480 V');
    expect(at({})).toBe('480 V');
    expect(at({ params: { racks: 1 } })).toBe('1 cabinet   480 V');
    expect([cabinetLabel('ROW-1', 2, 6), cabinetLabel('ROW-1', 2, null)]).toEqual(['ROW-1-03', 'ROW-1']);
    // more than the model draws: the sign still says what the document says
    expect(at({ params: { racks: 60 }, rating: kw(30) })).toBe('60 cabinets   30 kW   480 V');
  });
  it('draws the feeds of a row that the document has, and no more', () => {
    const feedsOf = (m: Model) => {
      const u = rackRowSpec.resolve({ model: m, ids: ['L'] });
      return [rackLayout(m, 'L').feeds, u.ports.filter((p) => p.end === 'line').length, u.parts.filter((p) => p.part.startsWith('feed')).map((p) => p.part)];
    };
    expect(feedsOf(model({ load: 'rack-row' }))).toEqual([['A'], 1, ['feedA']]);
    expect(feedsOf(model({ load: 'rack-row' }, 'feedB'))).toEqual([['B'], 1, ['feedB']]);
    expect(feedsOf(model({ load: 'rack-row' }, 'feedA', 'feedB'))).toEqual([['A', 'B'], 2, ['feedA', 'feedB']]);
  });
  it('lets each feed of a row down through a brush entry of the roof', () => {
    const m = model({ load: 'rack-row' }, 'feedA', 'feedB');
    const u = rackRowSpec.resolve({ model: m, ids: ['L'] });
    // three entries on each side of the field, and the field between them
    expect(ROOF.z).toHaveLength(3);
    expect(ROOF.x - ROOF.w / 2).toBeGreaterThan(ROOF.field[0] / 2);
    const first = -u.size[0] / 2 + 0.3;
    for (const p of u.ports.filter((q) => q.end === 'line')) {
      expect(Math.abs(Math.abs(p.at[0] - first) - ROOF.x)).toBeLessThan(ROOF.w / 2);
      expect(ROOF.z.some((z) => Math.abs(p.at[2] - z) < ROOF.d / 2)).toBe(true);
    }
  });
  it('takes chiller and air handler sizes from their tables', () => {
    expect(resolve(chillerSpec, { load: 'chiller', rating: kw(280) }).size).toEqual([4.761, 2.307, 1.338]);
    expect(resolve(chillerSpec, { load: 'chiller', rating: kw(300) }).size).toEqual([4.787, 2.307, 1.258]);
    expect(resolve(chillerSpec, { load: 'chiller', rating: kw(260) }).size).toEqual([4.488, 2.563, 1.524]);
    const s = resolve(crahSpec, { load: 'crah', rating: kw(7.5) });
    expect(s.size[0] - 0.34).toBeCloseTo(2.73);
    expect(s.props).toEqual({ fans: 3 });
  });
  it('gives a double machine two compressors on each side and the connections of the catalogue', () => {
    const at = (k: number) => {
      const m = model({ load: 'chiller', rating: kw(k) });
      const l = chillerLayout(m, 'L');
      return [l.twin, chillerSpec.resolve({ model: m, ids: ['L'] }).props!.compressors, Math.round(l.headE * 2000), Math.round(l.headC * 2000)];
    };
    expect(at(301)).toEqual([false, 2, 219, 219]);
    expect(at(340)).toEqual([true, 4, 219, 273]);
    expect(at(392)).toEqual([true, 4, 219, 273]);
    expect(at(440)).toEqual([true, 4, 324, 324]);
    expect(at(900)).toEqual([true, 4, 324, 324]);
  });
});

describe('load box siting', () => {
  const at = (l: Load) => resolve(loadBoxSpec, l);
  it('puts what stands outside in the yard, fed from below or on its own stand', () => {
    for (const l of [
      { load: 'ev-charger', rating: kw(100) },
      { load: 'load-bank', rating: kw(400) },
    ] as Load[]) {
      const u = at(l);
      expect([u.siting, u.rearAccess]).toEqual(['outdoor', true]);
      expect(u.ports.every((p) => p.entry === 'bottom' && p.at[1] === 0)).toBe(true);
    }
    expect(at({ load: 'generic', rating: kw(45), params: { where: 'roof' } }).siting).toBe('outdoor');
  });
  it('stands an elevator controller on the floor and leaves small boxes on the wall', () => {
    expect(at({ load: 'elevator', rating: kw(30) }).siting).toBe('floor');
    expect(at({ load: 'ev-charger', rating: kw(11) }).siting).toBeUndefined();
    expect(at({ load: 'lighting', rating: kw(20) }).siting).toBeUndefined();
  });
  it('leaves the space over a load bank free for its hot air', () => {
    expect(at({ load: 'load-bank', rating: kw(400) }).clearance!.top).toBeGreaterThan(2);
  });
  it('does not say the same thing twice on the plate', () => {
    expect((at({ load: 'elevator', name: 'Elevator', rating: kw(30) }).props as LoadBoxProps).rating).toBe('30 kW  480 V');
    expect((at({ load: 'elevator', name: 'Freight car 2', rating: kw(30) }).props as LoadBoxProps).rating).toBe('FREIGHT CAR 2  30 kW  480 V');
  });
});

describe('motor tables', () => {
  it.each([
    [7.5, 10, '215T'],
    [11, 15, '254T'],
    [37, 50, '326T'],
    [55, 75, '365T'],
    [75, 100, '405T'],
    [110, 150, '445T'],
  ])('%d kW is %d hp in frame %s', (k, hp, frame) => {
    const m = motorFor(k);
    expect([m.hp, m.frame.frame]).toEqual([hp, frame]);
  });
  it('gives the disconnect 125 percent of the motor current', () => {
    expect(switchFor(7.5, 480).a).toBe(60);
    expect(switchFor(37, 480).a).toBe(100);
    expect(switchFor(110, 480).a).toBe(200);
    expect(switchFor(37, 208).a).toBe(200);
  });
  it.each([
    [{ load: 'pump' }, 'pump'],
    [{ load: 'motor', name: 'Air compressor' }, 'compressor'],
    [{ load: 'motor', name: 'Exhaust fan' }, 'fan'],
    [{ load: 'motor', tag: 'FAN-7' }, 'fan'],
    [{ load: 'motor', name: 'Mixer' }, 'motor'],
    [{ load: 'motor', name: 'Fan', params: { machine: 'motor' } }, 'motor'],
  ] as [Load, string][])('%j is a %s', (l, want) => {
    expect(machineOf(model(l), 'L')).toBe(want);
  });
});

const boxes: [UnitSpec, Load][] = [
  ...[5, 60, 180].map((k): [UnitSpec, Load] => [loadBoxSpec, { load: 'lighting', rating: kw(k) }]),
  ...[11, 50, 100].map((k): [UnitSpec, Load] => [loadBoxSpec, { load: 'ev-charger', rating: kw(k) }]),
  ...[200, 400, 2500].map((k): [UnitSpec, Load] => [loadBoxSpec, { load: 'load-bank', rating: kw(k) }]),
  ...[5, 45, 400].map((k): [UnitSpec, Load] => [loadBoxSpec, { load: 'generic', rating: kw(k) }]),
  ...[5, 45, 200].map((k): [UnitSpec, Load] => [loadBoxSpec, { load: 'generic', rating: kw(k), params: { where: 'roof' } }]),
  [loadBoxSpec, { load: 'elevator', rating: kw(30) }],
];
/** How far handles, knobs and hinges stand out of the box of the spec, in metres. */
const OUT = { side: 0.026, rear: 0.022, front: 0.062, top: 0.012 };

/** Stands for the drawn equipment faces, which take seconds to paint without a real canvas. */
const plain = new THREE.MeshBasicMaterial();

describe('load models', () => {
  const parts = (kind: string, m: Model): readonly Part[] => {
    if (kind === 'load-box') return loadBoxParts(loadBoxSpec.resolve({ model: m, ids: ['L'] }).props as LoadBoxProps, 'L');
    const f = loadFacts(m, 'L');
    if (kind === 'chiller') return chillerParts(chillerLayout(m, 'L'), f);
    if (kind === 'crah') return crahParts(crahLayout(m, 'L'), f);
    if (kind === 'pump') return driveParts(driveLayout(m, 'L'), driveFacts(m, 'L'));
    const r = rackLayout(m, 'L');
    return [...rackParts(f, r), ...rackFaces(r, true, () => plain), ...r.feeds.flatMap((x) => rackLive(r, x, 'live'))];
  };
  it.each([...cases, ...boxes].map((c) => [`${c[1].load} ${label(c)}`, ...c] as const))('%s: what is drawn fills the envelope and stays in it', (_, spec, l) => {
    const m = model(l);
    const { size } = spec.resolve({ model: m, ids: ['L'] });
    const box = new THREE.Box3();
    let triangles = 0;
    const all = parts(spec.kind, m);
    for (const p of all) {
      p.geometry.computeBoundingBox();
      box.union(p.geometry.boundingBox!);
      triangles += p.geometry.index!.count / 3;
      for (const v of p.geometry.getAttribute('position').array) if (!Number.isFinite(v)) throw new Error('a point is not a number');
    }
    const want = [
      [-size[0] / 2, size[0] / 2],
      [0, size[1]],
      [-size[2] / 2, size[2] / 2],
    ] as const;
    const lo = box.min.toArray();
    const hi = box.max.toArray();
    // nothing may go through the floor, and only handles, knobs and hinges stand out
    expect(lo[1]).toBeGreaterThan(-0.002);
    const low = [OUT.side, 0.002, OUT.rear];
    const high = [OUT.side, OUT.top, OUT.front];
    // a box on the wall starts above the floor
    const y0 = spec.kind === 'load-box' ? (spec.resolve({ model: m, ids: ['L'] }).props as LoadBoxProps).size.y0 : 0;
    want.forEach(([a, b], k) => {
      expect(lo[k], `low side of axis ${k}`).toBeGreaterThan(a - low[k]!);
      expect(hi[k], `high side of axis ${k}`).toBeLessThan(b + high[k]!);
      expect(hi[k]! - lo[k]!, `extent of axis ${k}`).toBeGreaterThan((b - a - (k === 1 ? y0 : 0)) * 0.97);
    });
    expect(all.length).toBeLessThanOrEqual(20);
    expect(triangles).toBeLessThan(spec.kind === 'chiller' ? 50000 : 60000);
  });
});
