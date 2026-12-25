import { describe, expect, it } from 'vitest';
import { buildModel, parseOneLine, Plant, type Model, type ResolvedUnit, type UnitSpec, type V3 } from '@openline3d/core';
import { listUnits } from '../../layout/src/index';
import { atsSpec, plateOf as atsPlate, type AtsProps } from '../src/ats/spec';
import { batteryCabinetSpec, type BatteryProps } from '../src/battery-cabinet/spec';
import { plateOf as pduPlate, pduSpec, type PduProps } from '../src/pdu/spec';
import { circuitOf, rppSpec, type RppProps } from '../src/rpp/spec';
import { FAN_R, fansOf } from '../src/sts/model';
import { plateOf as stsPlate, stsSpec, type StsProps } from '../src/sts/spec';
import { plateOf as upsPlate, upsSpec, type UpsProps } from '../src/ups/spec';

type Part = Record<string, unknown> & { id: string };
type Wire = [from: string, to: string, port?: string];

/** Two utilities on two buses, and whatever a test puts between them and a load. */
function modelOf(nodes: Part[], wires: Wire[]): Model {
  const r = parseOneLine({
    schema: 'open-line-3d/1',
    id: 'test',
    name: 'Test',
    nodes: [
      { id: 'U1', type: 'utility', rating: { v: 480 } },
      { id: 'U2', type: 'utility', rating: { v: 480 } },
      { id: 'B1', type: 'bus', rating: { v: 480 } },
      { id: 'B2', type: 'bus', rating: { v: 480 } },
      { id: 'L', type: 'load', load: 'generic', rating: { kw: 100 } },
      ...nodes,
    ],
    edges: ([['U1', 'B1'], ['U2', 'B2'], ...wires] as Wire[]).map(([from, to, port], i) => ({ id: `e${i}`, from, to, ...(port ? { port } : {}) })),
  });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return buildModel(r.doc);
}

const inside = (u: ResolvedUnit, at: V3, half: V3, slack: number) => {
  const [w, h, d] = u.size;
  const eps = 1e-6;
  return Math.abs(at[0]) + half[0] <= w / 2 + slack + eps && at[1] - half[1] >= -eps && at[1] + half[1] <= h + slack + eps && Math.abs(at[2]) + half[2] <= d / 2 + slack + eps;
};

/** What every unit has to keep to, whatever it stands for. */
function check(spec: UnitSpec, model: Model, ids: string[]): ResolvedUnit {
  const u = spec.resolve({ model, ids });
  for (const v of u.size) expect(v).toBeGreaterThan(0.2);
  for (const p of u.parts) {
    const half = p.size.map((s) => s / 2) as V3;
    // only the depth may pass the front plane, for handles and bezels
    expect(inside(u, [p.center[0], p.center[1], 0], [half[0], half[1], 0], 0), `${p.part} sideways`).toBe(true);
    expect(inside(u, p.center, half, 0.15), `${p.part} depth`).toBe(true);
  }
  for (const id of ids) {
    expect(u.parts.some((p) => p.id === id)).toBe(true);
    for (const end of ['line', 'load'] as const) expect(u.ports.some((p) => p.id === id && p.end === end)).toBe(true);
  }
  const seen = new Set<string>();
  for (const p of u.ports) {
    expect(inside(u, p.at, [0, 0, 0], 0)).toBe(true);
    expect(p.at[1]).toBeCloseTo(p.entry === 'top' ? u.size[1] : 0, 6);
    const key = p.at.map((v) => v.toFixed(3)).join();
    expect(seen.has(key), 'two conductors on one spot').toBe(false);
    seen.add(key);
  }
  expect(spec.sources.filter((s) => s.basis === 'verified').length).toBeGreaterThanOrEqual(2);
  expect(JSON.parse(JSON.stringify(u.props))).toEqual(u.props);
  expect(spec.resolve({ model, ids })).toEqual(u);
  return u;
}

describe('ups', () => {
  it('has a local emergency stop only on the large units that offer one', () => {
    const stop = (kva: number) => (check(upsSpec, ups({ v: 480, kva }), ['X']).props as { stop?: boolean }).stop;
    expect([stop(80), stop(225), stop(750)]).toEqual([false, false, true]);
  });
  const ups = (
    rating: object | undefined,
    wires: Wire[] = [
      ['B1', 'X', 'input'],
      ['B2', 'X', 'bypass'],
    ],
  ) =>
    modelOf(
      [
        { id: 'X', type: 'ups', ...(rating ? { rating } : {}), params: { runtimeMin: 5 } },
        { id: 'BAT', type: 'battery' },
      ],
      [...wires, ['BAT', 'X', 'dc'], ['X', 'L']],
    );

  it('resolves for every size and for an unknown one', () => {
    let last = 0;
    for (const kva of [20, 150, 225, 300, 500, 750, 1000, 1200, 1500, 4000]) {
      const u = check(upsSpec, ups({ v: 480, kva }), ['X']);
      expect(u.size[0]).toBeGreaterThanOrEqual(last);
      last = u.size[0];
    }
    check(upsSpec, ups(undefined), ['X']);
    check(upsSpec, ups({ kw: 400 }), ['X']);
  });
  it('follows the size tables', () => {
    expect(check(upsSpec, ups({ v: 480, kva: 750 }), ['X']).size[0]).toBeCloseTo(2.002, 3);
    // 480 V tables: 560 mm cabinets with their wiring sidecar, then 2654 mm to 1200 kVA
    for (const [kva, w] of [
      [80, 0.762],
      [100, 0.762],
      [200, 0.875],
      [250, 0.875],
      [1000, 2.654],
      [1200, 2.654],
      [1250, 5],
    ] as const)
      expect([kva, check(upsSpec, ups({ v: 480, kva }), ['X']).size[0].toFixed(3)]).toEqual([kva, w.toFixed(3)]);
    const big = check(upsSpec, ups({ v: 480, kva: 1500 }), ['X']);
    expect(big.size[0]).toBeCloseTo(5.6, 3);
    expect((big.props as UpsProps).cabinets).toHaveLength(7);
  });
  it('keeps the space behind that the documents ask for', () => {
    const rear = (kva: number) => check(upsSpec, ups({ v: 480, kva }), ['X']).clearance?.rear;
    // the small ones blow their air out at the back, the large ones through the roof
    expect([80, 250, 300, 1200, 1500].map(rear)).toEqual([0.254, 0.254, 0, 0, 0]);
  });
  it('lands input, bypass and battery apart, in that order, before the output', () => {
    const u = check(upsSpec, ups({ v: 480, kva: 750 }), ['X']);
    expect(u.ports.map((p) => p.end)).toEqual(['line', 'line', 'line', 'load']);
    const p = u.props as UpsProps;
    expect([p.input, p.bypass, p.battery]).toEqual(['B1', 'B2', 'BAT']);
  });
  it('knows when there is no second supply', () => {
    expect((upsSpec.resolve({ model: ups({ kva: 100 }, [['B1', 'X', 'input']]), ids: ['X'] }).props as UpsProps).bypass).toBeNull();
  });
  it('shows the time on battery that the plant then takes', () => {
    const model = ups({ v: 480, kva: 200, kw: 200 });
    const plant = new Plant(model);
    plant.apply({ cmd: 'utility.set', id: 'U1', on: false });
    plant.step(1);
    expect(plant.state.ups.X!.mode).toBe('battery');
    const before = plant.batteryMinutes('X')!;
    for (let t = 0; t < 60; t++) plant.step(1);
    const after = plant.batteryMinutes('X')!;
    expect(before - after).toBeCloseTo(1, 1);
  });
});

describe('rating plates', () => {
  const one = (type: string, rating?: object) =>
    modelOf(
      [{ id: 'X', type, ...(rating ? { rating } : {}) }],
      [
        ['B1', 'X'],
        ['X', 'L'],
      ],
    );
  const props = (spec: UnitSpec, rating?: object) => spec.resolve({ model: one(spec.kind, rating), ids: ['X'] }).props;
  const ups = (r?: object) => Object.fromEntries(upsPlate(props(upsSpec, r) as UpsProps));
  const sts = (r?: object) => Object.fromEntries(stsPlate(props(stsSpec, r) as StsProps));
  const ats = (r?: object) => Object.fromEntries(atsPlate(props(atsSpec, r) as AtsProps));
  const pdu = (r?: object) => Object.fromEntries(pduPlate(props(pduSpec, r) as PduProps));

  it('print the phases of the document, and none where nobody gave them', () => {
    const of = (phases?: number) => (phases ? { v: 208, vSecondary: 120, phases } : { v: 208, vSecondary: 120 });
    for (const [phases, words] of [
      [1, '208 V, 1 phase, 60 Hz'],
      [3, '208 V, 3 phase, 60 Hz'],
      [undefined, '208 V, 60 Hz'],
    ] as const) {
      expect(ups({ v: 208, ...(phases ? { phases } : {}) }).Voltage).toBe(words);
      expect(sts({ v: 208, ...(phases ? { phases } : {}) }).Voltage).toBe(words);
      expect(ats({ v: 208, ...(phases ? { phases } : {}) }).Voltage).toBe(words);
      expect(pdu(of(phases))).toMatchObject({ Input: words, Output: words.replace('208', '120') });
    }
  });
  it('take one phase from the supply when that is known', () => {
    const m = modelOf(
      [
        { id: 'P', type: 'panel', rating: { v: 208, phases: 1 } },
        { id: 'X', type: 'ups', rating: { v: 208, kva: 10 } },
      ],
      [
        ['B1', 'P'],
        ['P', 'X', 'input'],
        ['X', 'L'],
      ],
    );
    expect(Object.fromEntries(upsPlate(upsSpec.resolve({ model: m, ids: ['X'] }).props as UpsProps)).Voltage).toBe('208 V, 1 phase, 60 Hz');
  });
  it('a PDU has the rating of the document and no other: no kVA made of kW, nothing rounded', () => {
    expect(JSON.stringify(props(pduSpec, { v: 480, vSecondary: 208, kw: 100 }))).not.toContain('kVA');
    expect(pdu({ v: 480, vSecondary: 208, kw: 100 }).Rating).toBe('100 kW');
    expect(pdu({ kva: 112.5 }).Rating).toBe('112.5 kVA');
    expect(pdu({ kva: 150, kw: 135 }).Rating).toBe('150 kVA / 135 kW');
    expect(pdu().Rating).toBeUndefined();
    // the cabinet still follows the kW
    expect(pduSpec.resolve({ model: one('pdu', { kw: 120 }), ids: ['X'] }).size[0]).toBe(1.118);
  });
  it('a PDU without a secondary voltage in the document claims none', () => {
    const p = pdu({ v: 480, kva: 150 });
    expect(p.Input).toBe('480 V, 60 Hz');
    expect(p.Output).toBeUndefined();
  });
  it('a UPS with another voltage at its output has both', () => {
    expect(ups({ v: 480, vSecondary: 208, kva: 80 })).toMatchObject({ Input: '480 V, 60 Hz', Output: '208 V, 60 Hz' });
  });
});

describe('ats', () => {
  const ats = (rating: object | undefined, params?: object) =>
    modelOf(
      [{ id: 'X', type: 'ats', ...(rating ? { rating } : {}), ...(params ? { params } : {}) }],
      [
        ['B1', 'X', 'normal'],
        ['B2', 'X', 'emergency'],
        ['X', 'L'],
      ],
    );
  it('resolves from 30 to 4000 A, with and without bypass isolation', () => {
    for (const a of [30, 100, 200, 260, 400, 600, 800, 1200, 2000, 3000, 4000, 5000]) {
      check(atsSpec, ats({ v: 480, a }), ['X']);
      check(atsSpec, ats({ v: 480, a }, { bypassIsolation: true }), ['X']);
    }
    check(atsSpec, ats(undefined), ['X']);
  });
  it('hangs small switches on a wall and stands large ones on the floor', () => {
    const small = check(atsSpec, ats({ a: 200 }), ['X']);
    expect(small.props).toMatchObject({ mount: 'wall', bypassIsolation: false });
    expect(small.siting).toBe('wall');
    expect(small.rearAccess).toBeUndefined();
    expect(check(atsSpec, ats({ a: 600 }), ['X']).siting).toBe('floor');
    const big = check(atsSpec, ats({ a: 2000 }), ['X']);
    expect(big.props).toMatchObject({ mount: 'floor' });
    expect(big.size).toEqual([0.813, 2.286, 1.219]);
    // lugs behind bolted covers at the rear
    expect(big).toMatchObject({ siting: 'floor', rearAccess: true });
    expect(big.clearance!.rear).toBeGreaterThan(0.9);
  });
  it('lands normal first and emergency second', () => {
    const u = check(atsSpec, ats({ a: 1200 }), ['X']);
    expect(u.ports.map((p) => p.end)).toEqual(['line', 'line', 'load']);
    expect(u.props).toMatchObject({ normal: 'B1', emergency: 'B2' });
  });
});

describe('battery cabinet', () => {
  const bank = (cabinets: number | undefined, breakers: number, chemistry?: string) => {
    const ids = Array.from({ length: breakers }, (_, i) => `BCB-${i + 1}`);
    const model = modelOf(
      [
        { id: 'X', type: 'ups', rating: { kva: 500 } },
        { id: 'BAT', type: 'battery', params: { ...(cabinets ? { cabinets } : {}), ...(chemistry ? { chemistry } : {}) } },
        ...ids.map((id) => ({ id, type: 'breaker', rating: { a: 800 } })),
      ],
      [
        ['B1', 'X', 'input'],
        ['X', 'L'],
        ...(breakers
          ? ids.flatMap((id): Wire[] => [
              ['BAT', id],
              [id, 'X', 'dc'],
            ])
          : ([['BAT', 'X', 'dc']] as Wire[])),
      ],
    );
    return { model, ids: ['BAT', ...ids] };
  };
  it('resolves for any number of cabinets and string breakers', () => {
    for (const n of [undefined, 1, 2, 4, 12, 40])
      for (const k of [0, 1, 2, 4, 20])
        for (const c of [undefined, 'lithium']) {
          const { model, ids } = bank(n, k, c);
          check(batteryCabinetSpec, model, ids);
        }
  });
  it('gives each string breaker a place of its own', () => {
    const { model, ids } = bank(2, 6);
    const p = check(batteryCabinetSpec, model, ids).props as BatteryProps;
    expect(new Set(p.breakers.map((b) => `${b.x}|${b.y}`)).size).toBe(6);
    expect(p.ups).toBe('X');
  });
  it('keeps space behind it for the air: more for lead-acid than for lithium', () => {
    const { model, ids } = bank(1, 1);
    expect(check(batteryCabinetSpec, model, ids).clearance?.rear).toBe(0.203);
    model.nodes.get('BAT')!.node.params = { chemistry: 'lithium' };
    expect(batteryCabinetSpec.resolve({ model, ids }).clearance?.rear).toBe(0.0254);
  });
  it('is one unit with its breaker in the room', () => {
    const { model } = bank(4, 1);
    expect(listUnits(model).find((u) => u.base === 'battery-cabinet')?.ctx.ids).toEqual(['BAT', 'BCB-1']);
  });
});

describe('pdu', () => {
  const pdu = (rating?: object) =>
    modelOf(
      [{ id: 'X', type: 'pdu', ...(rating ? { rating } : {}) }],
      [
        ['B1', 'X'],
        ['X', 'L'],
      ],
    );
  it('resolves for every size and for an unknown one', () => {
    for (const kva of [30, 50, 125, 150, 225, 300, 500, 750, 1000]) check(pduSpec, pdu({ v: 480, vSecondary: 415, kva }), ['X']);
    check(pduSpec, pdu(), ['X']);
  });
  it('keeps the space behind and beside it that the documents ask for', () => {
    const at = (kva: number) => {
      const u = check(pduSpec, pdu({ v: 480, vSecondary: 208, kva }), ['X']);
      return [kva, !!u.rearAccess, u.clearance?.rear, u.clearance?.side];
    };
    expect([75, 225, 300, 500, 1000].map(at)).toEqual([
      [75, true, 1.067, 0],
      [225, true, 1.067, 0],
      [300, true, 1.067, 0],
      [500, false, 0.127, 0],
      [1000, false, 0.152, 0.152],
    ]);
  });
  it('has three doors above 500 kVA, with the monitor on the middle one', () => {
    const p = check(pduSpec, pdu({ v: 480, vSecondary: 208, kva: 1000 }), ['X']).props as PduProps;
    const middle = p.control;
    expect(p.air).toBe('sides');
    expect(1 + p.doors.length + p.plain.length).toBe(3);
    const others = [...p.doors, ...p.plain].map((d) => (d.x0 + d.x1) / 2);
    const x = (middle.x0 + middle.x1) / 2;
    expect([others.some((o) => o < x), others.some((o) => o > x)]).toEqual([true, true]);
    expect(p.display.x).toBeCloseTo(x, 6);
  });
  it('prints both voltages', () => {
    expect(check(pduSpec, pdu({ v: 480, vSecondary: 415, kva: 300 }), ['X']).props).toMatchObject({ primary: '480 V', secondary: '415 V' });
  });
});

describe('rpp', () => {
  it('needs working space behind it when it has panelboards at the rear', () => {
    const two = check(rppSpec, rpp({ v: 415, a: 400 }, [{ kw: 120, racks: 10 }], 2), ['X']);
    const four = check(rppSpec, rpp({ v: 415, a: 400 }, [{ kw: 120, racks: 10 }], 4), ['X']);
    expect(two.rearAccess).toBeUndefined();
    expect(four.rearAccess).toBe(true);
    expect(four.clearance).toMatchObject({ front: 1.07, rear: 1.07 });
  });
  const rpp = (rating: object | undefined, loads: { kw?: number; racks?: number }[], panels?: number) =>
    modelOf(
      [
        { id: 'X', type: 'panel', ...(rating ? { rating } : {}), params: { rpp: true, ...(panels ? { panels } : {}) } },
        ...loads.map((l, i) => ({ id: `R${i}`, type: 'load', load: 'rack-row', ...(l.kw ? { rating: { kw: l.kw } } : {}), ...(l.racks ? { params: { racks: l.racks } } : {}) })),
      ],
      [['B1', 'X'], ...loads.map((_, i): Wire => ['X', `R${i}`])],
    );
  it('resolves for one to four panels and any load list', () => {
    for (const n of [undefined, 1, 2, 3, 4, 9]) check(rppSpec, rpp({ v: 415, a: 400 }, [{ kw: 120, racks: 10 }], n), ['X']);
    check(rppSpec, rpp(undefined, []), ['X']);
    check(
      rppSpec,
      rpp(
        { a: 100 },
        Array.from({ length: 20 }, () => ({})),
      ),
      ['X'],
    );
  });
  it('has one breaker for each rack and names every load once in the directory', () => {
    const p = check(
      rppSpec,
      rpp({ v: 415, a: 400 }, [
        { kw: 120, racks: 10 },
        { kw: 120, racks: 10 },
      ]),
      ['X'],
    ).props as RppProps;
    expect(p.circuits.flat().filter((c) => c === 'R0')).toHaveLength(10);
    expect(p.circuits.flat().filter((c) => c === 'R1')).toHaveLength(10);
    expect(p.directory[0]).toEqual({
      odd: [
        ['1 to 29', 'R0'],
        ['31 to 41', 'R1'],
      ],
      even: [
        ['2 to 30', 'R0'],
        ['32 to 42', 'R1'],
      ],
    });
  });
  it('gives each circuit number to one load in the directory', () => {
    for (const racks of [
      [3, 5, 1, 7],
      [9, 9, 9],
      [1, 1, 1, 1, 1, 20],
    ]) {
      const p = check(
        rppSpec,
        rpp(
          { v: 415, a: 400 },
          racks.map((n) => ({ racks: n })),
        ),
        ['X'],
      ).props as RppProps;
      p.directory.forEach(({ odd, even }, k) => {
        const said = new Map<number, string>();
        for (const [side, lines] of [
          [1, odd],
          [0, even],
        ] as const)
          for (const [range, tag] of lines) {
            const [from, to] = range.split(' to ').map(Number) as [number, number];
            expect(from % 2).toBe(side);
            for (let n = from; n <= to; n += 2) {
              expect(said.has(n), `circuit ${n} twice`).toBe(false);
              said.set(n, tag);
            }
          }
        // and it is the load of the breaker that has this number
        p.circuits[k]!.forEach((t, i) => {
          for (const q of [0, 2, 4]) expect(said.get(circuitOf(i) + q) ?? null).toBe(t);
        });
      });
    }
  });
  it('grows to the panelboards that the racks need, four at most (Vertiv FDC manual, p. 48)', () => {
    const at = (racks: number[], panels?: number) =>
      check(
        rppSpec,
        rpp(
          { v: 415, a: 400 },
          racks.map((n) => ({ racks: n })),
          panels,
        ),
        ['X'],
      ).props as RppProps;
    expect(at([20]).panels).toBe(2);
    expect(at([20, 20]).panels).toBe(3);
    expect(at([20, 20]).over).toEqual([]);
    expect(at([90]).panels).toBe(4);
    // the drawing decides when it gives a number
    expect(at([20], 1).over).toEqual([{ tag: 'R0', n: 6 }]);
  });
  it('keeps a breaker for every load and counts the breakers that have no place', () => {
    const p = check(rppSpec, rpp({ v: 415, a: 400 }, [{ racks: 90 }, { racks: 90 }, { racks: 1 }]), ['X']).props as RppProps;
    for (const t of ['R0', 'R1', 'R2']) expect(p.circuits.flat()).toContain(t);
    expect(p.circuits.flat().filter(Boolean).length + p.over.reduce((s, x) => s + x.n, 0)).toBe(181);
  });
});

describe('sts', () => {
  const sts = (rating?: object) =>
    modelOf(
      [{ id: 'X', type: 'sts', ...(rating ? { rating } : {}) }],
      [
        ['B1', 'X', 's1'],
        ['B2', 'X', 's2'],
        ['X', 'L'],
      ],
    );
  it('resolves from 100 to 4000 A and for an unknown size', () => {
    for (const a of [100, 250, 400, 600, 800, 1200, 1600, 2000, 3000, 4000]) check(stsSpec, sts({ v: 480, a }), ['X']);
    check(stsSpec, sts(), ['X']);
  });
  it('follows the size table of large switches', () => {
    expect(check(stsSpec, sts({ v: 480, a: 4000 }), ['X']).size).toEqual([4.572, 2.286, 0.914]);
  });
  it('keeps the space behind a switch of 800 to 1200 A free', () => {
    expect(check(stsSpec, sts({ v: 480, a: 600 }), ['X']).rearAccess).toBeFalsy();
    for (const a of [800, 1200]) {
      const u = check(stsSpec, sts({ v: 480, a }), ['X']);
      expect([a, u.rearAccess, u.clearance?.rear]).toEqual([a, true, 1.07]);
    }
  });
  it('draws a 2000 A switch larger than one of 1600 A, with room to work behind it', () => {
    const u = check(stsSpec, sts({ v: 480, a: 2000 }), ['X']);
    expect(u.size).toEqual([3.048, 1.956, 1.524]);
    expect([u.rearAccess, u.clearance?.rear]).toEqual([true, 1.07]);
    // these two are served from the front only
    for (const a of [1600, 4000]) expect(check(stsSpec, sts({ v: 480, a }), ['X']).rearAccess).toBeFalsy();
  });
  it('has its air outlet in the roof where the manual draws it, and no fan nearer to an edge than a hand is wide', () => {
    const mm = (v: number) => Math.round(v * 1000);
    const roof = (a: number) => {
      const u = check(stsSpec, sts({ v: 480, a }), ['X']);
      const e = (u.props as StsProps).exhaust;
      const [w, , d] = u.size;
      return e && [e.x - e.w / 2 + w / 2, w / 2 - e.x - e.w / 2, e.z - e.d / 2 + d / 2, d / 2 - e.z - e.d / 2].map(mm);
    };
    // left, right, rear, front: figures 7.1 and 7.2 of the manual
    expect(roof(250)).toEqual([100, 252, 303, 185]);
    expect(roof(600)).toEqual([152, 307, 282, 139]);
    for (const a of [100, 250, 400, 600, 800, 1200, 1600, 2000, 4000]) {
      const u = stsSpec.resolve({ model: sts({ v: 480, a }), ids: ['X'] });
      const fans = fansOf(u.props as StsProps);
      expect(fans.length > 0, `${a} A`).toBe(roof(a) === null);
      for (const [x, z] of fans) {
        expect(u.size[0] / 2 - Math.abs(x) - FAN_R, `${a} A side`).toBeGreaterThan(0.075);
        expect(u.size[2] / 2 - Math.abs(z) - FAN_R, `${a} A front`).toBeGreaterThan(0.075);
      }
    }
  });
  it('has nothing to breathe through at a back that may touch a wall', () => {
    const back = (a: number) => (check(stsSpec, sts({ v: 480, a }), ['X']).props as StsProps).closedBack;
    expect([250, 600, 1200, 1600, 2000].map(back)).toEqual([true, true, false, false, false]);
  });
  it('lands source 1 first and source 2 second', () => {
    const u = check(stsSpec, sts({ a: 600 }), ['X']);
    expect(u.ports.map((p) => p.end)).toEqual(['line', 'line', 'load']);
    expect(u.props as StsProps).toMatchObject({ s1: 'B1', s2: 'B2' });
  });
  it('changes over when the active source goes', () => {
    const plant = new Plant(sts({ a: 600 }));
    expect(plant.state.sts.X).toBe('s1');
    plant.apply({ cmd: 'utility.set', id: 'U1', on: false });
    expect(plant.state.sts.X).toBe('s2');
    expect(plant.solution.nodes.X!.terminals.load!.live).toBe(true);
  });
});
