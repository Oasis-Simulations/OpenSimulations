import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildModel, parseOneLine, type Model, type ResolvedUnit, type UnitSpec } from '@openline3d/core';
import { createSession, type SessionState } from '@openline3d/session';
import type { Part } from '@openline3d/scene-kit';
import { ampsOf, controllerSupply, drawAts, HEAD_SIZE, headOf, knownOf, RESERVE_S, voltsOf, type AtsReading } from '../src/ats/screen';
import { atsSize } from '../src/ats/sizes';
import { atsSpec, type AtsProps } from '../src/ats/spec';
import { breakerSizeFor, switchSizeFor } from '../src/disconnect/sizes';
import { disconnectSpec, type DisconnectProps } from '../src/disconnect/spec';
import { throwLabelAt } from '../src/disconnect/switchBox';
import { dryParts } from '../src/dry-transformer/model';
import { coilHeight, COIL, drySizeFor, frontOf, MONITOR, monitorY } from '../src/dry-transformer/sizes';
import { dryTransformerSpec, type DryProps } from '../src/dry-transformer/spec';
import { genLayout, LUG, PAD, RIB } from '../src/generator/layout';
import { engineKnown, readController } from '../src/generator/screen';
import { ENCLOSURES, enclosureFor } from '../src/generator/sizes';
import { generatorSpec, ratingOf, type GeneratorProps } from '../src/generator/spec';
import { powerOf } from '../src/load-box/model';
import { loadBoxSpec, type LoadBoxProps } from '../src/load-box/spec';
import { PAD_SIZES, padSizeFor } from '../src/padmount-transformer/sizes';
import { padmountTransformerSpec, type PadmountProps } from '../src/padmount-transformer/spec';
import { doorMarks, LATCH } from '../src/pump/compressor';
import { standFlag } from '../src/pump/model';
import { driveLayout, pumpSpec, switchY } from '../src/pump/spec';
import { fedFrom, feeds } from '../src/shared/feeds';
import { drawUps, upsState, type UpsReading } from '../src/ups/screen';
import { CABLE_R, cablePath, GUARD, GUARD_AZ, guardTop } from '../src/utility-service/riser';
import { levels, phaseX, POLES, poleFor, poleR } from '../src/utility-service/sizes';
import { utilityServiceSpec } from '../src/utility-service/spec';
import { fakeCanvas } from './canvas';

beforeAll(fakeCanvas);

type N = Record<string, unknown>;
const parsed = (name: string) => {
  const r = parseOneLine(JSON.parse(readFileSync(new URL(`../../../samples/${name}.json`, import.meta.url), 'utf8')));
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.doc;
};
const doc = (nodes: N[], links: [string, string][], more: N[] = []): Model => {
  const r = parseOneLine({ schema: 'open-line-3d/1', id: 't', name: 't', nodes, edges: [...links.map(([from, to]) => ({ id: `${from}>${to}`, from, to })), ...more] });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return buildModel(r.doc);
};

/** Widths of the bold face of the displays, in thousandths of its size. Letters that are not here are as wide as an average one. */
const WIDE: Record<string, number> = {
  ' ': 278,
  ',': 278,
  '.': 278,
  '-': 333,
  i: 278,
  l: 278,
  t: 333,
  f: 333,
  r: 389,
  s: 556,
  m: 889,
  w: 778,
  N: 722,
  M: 833,
  A: 722,
  S: 667,
  O: 778,
  P: 667,
  E: 667,
  T: 611,
  L: 611,
  W: 944,
  I: 278,
  '…': 1000,
};
/** What a display prints, and where, in hundredths of its width. */
function printed(draw: (g: CanvasRenderingContext2D, W: number, H: number) => void): { text: string; size: number; x0: number; x1: number; y: number }[] {
  const said: ReturnType<typeof printed> = [];
  const W = 1000;
  const g: Record<string, unknown> = { font: '10px x', textAlign: 'left' };
  const size = () => Number(/([\d.]+)px/.exec(String(g.font))![1]);
  const wide = (t: string) => ([...t].reduce((n, c) => n + (WIDE[c] ?? 611), 0) * size()) / 1000;
  g.measureText = (t: string) => ({ width: wide(t) });
  g.fillText = (text: string, x: number, y: number) => {
    const x0 = x - (g.textAlign === 'right' ? wide(text) : g.textAlign === 'center' ? wide(text) / 2 : 0);
    said.push({ text, size: size() / (W / 100), x0: x0 / (W / 100), x1: (x0 + wide(text)) / (W / 100), y: y / (W / 100) });
  };
  const all = new Proxy(g, { get: (t, k: string) => t[k] ?? (() => undefined), set: (t, k: string, v) => ((t[k] = v), true) });
  draw(all as unknown as CanvasRenderingContext2D, W, W * 0.6);
  return said;
}

/** Every rule of the unit contract that a number can check. */
function sound(spec: UnitSpec, model: Model, ids: string[]): ResolvedUnit {
  const u = spec.resolve({ model, ids });
  const [w, h, d] = u.size;
  const what = `${spec.kind} ${ids.join(',')}`;
  for (const v of u.size) expect(v, what).toBeGreaterThan(0.05);
  for (const p of u.parts) {
    // a handle may stand out of the envelope
    const out = p.part === 'handle' ? 0.15 : 0.002;
    expect(Math.abs(p.center[0]) + p.size[0] / 2, `${what} ${p.part} x`).toBeLessThanOrEqual(w / 2 + out);
    expect(Math.abs(p.center[2]) + p.size[2] / 2, `${what} ${p.part} z`).toBeLessThanOrEqual(d / 2 + (p.part === 'controller' || p.part === 'cell' ? 0.05 : out));
    expect(p.center[1] + p.size[1] / 2, `${what} ${p.part} top`).toBeLessThanOrEqual(h + 0.002);
    expect(p.center[1] - p.size[1] / 2, `${what} ${p.part} bottom`).toBeGreaterThanOrEqual(-0.002);
  }
  for (const id of ids) {
    expect(
      u.parts.some((p) => p.id === id),
      `${what}: a box for ${id}`,
    ).toBe(true);
    for (const end of ['line', 'load'] as const) {
      const port = u.ports.find((p) => p.id === id && p.end === end);
      expect(port, `${what}: ${end} port of ${id}`).toBeDefined();
      expect(port!.at[1], `${what}: port height`).toBeCloseTo(port!.entry === 'top' ? h : 0, 6);
      expect(Math.abs(port!.at[0]), `${what}: port x`).toBeLessThanOrEqual(w / 2);
      expect(Math.abs(port!.at[2]), `${what}: port z`).toBeLessThanOrEqual(d / 2);
    }
  }
  expect(spec.sources.length).toBeGreaterThan(0);
  for (const s of spec.sources) expect(s.fact.length).toBeGreaterThan(10);
  return u;
}
const grows = (sizes: readonly number[]) => sizes.every((v, i) => !i || v >= sizes[i - 1]!);

describe('generator', () => {
  const gen = (rating: N | undefined, breakers = 0) => {
    const b = Array.from({ length: breakers }, (_, i) => ({ id: `B${i}`, type: 'breaker', rating: { a: 800 } }));
    const m = doc(
      [{ id: 'G', type: 'generator', rating }, ...b, { id: 'L', type: 'load' }],
      b.length
        ? b
            .flatMap((x): [string, string][] => [
              ['G', x.id],
              [x.id, 'L'],
            ])
            .slice(0, 2 * breakers)
        : [['G', 'L']],
    );
    return sound(generatorSpec, m, ['G', ...b.map((x) => x.id)]);
  };
  it('has an enclosure for every rating, and for none', () => {
    for (const kw of [5, 20, 60, 125, 250, 500, 750, 1000, 2000, 2500, 3250, 9000]) for (const n of [0, 1, 2, 3]) gen({ kw, v: 480 }, n);
    gen(undefined);
    gen({ kva: 1250 });
  });
  it('grows with the rating', () => {
    expect(grows(ENCLOSURES.map((e) => e.kw))).toBe(true);
    expect(enclosureFor(1750).kw).toBe(1750);
    expect(enclosureFor(1751).kw).toBe(2500);
  });
  it('takes kW from kVA only through the power factor', () => {
    // it chooses the enclosure and is no rating: the plate has the kVA alone
    expect(gen({ kva: 1250 }).props).toMatchObject({ sizeKw: 1000, kw: null, kva: 1250 });
    expect(gen(undefined).props).toMatchObject({ sizeKw: null, kw: null, kva: null });
  });
  it('prints on its plate what the document gives, and no more', () => {
    const plate = (rating?: N) => ratingOf(gen(rating).props as GeneratorProps);
    expect(plate({ kw: 500, v: 480, phases: 3 })).toBe('500 kW  480 V  3PH');
    expect(plate({ kw: 20, v: 240, phases: 1 })).toBe('20 kW  240 V  1PH');
    expect(plate({ kw: 500, v: 480 })).toBe('500 kW  480 V');
    expect(plate({ kva: 625, v: 480 })).toBe('625 kVA  480 V');
    expect(plate({ kw: 500, kva: 625 })).toBe('500 kW  625 kVA');
    expect(plate(undefined)).toBe('');
  });
  it('keeps the sign on the tank clear of the ribs, the lugs, the ground pad and the fill box at every size', () => {
    for (const e of ENCLOSURES)
      for (const n of [0, 1, 4]) {
        const l = genLayout(e, n);
        const what = `${e.kw} kW`;
        const apart = (x: number, w: number) => Math.abs(l.notice.x - x) - (l.notice.w + w) / 2;
        for (const x of l.ribs.front) expect(apart(x, RIB), `${what} rib`).toBeGreaterThan(0.015);
        for (const x of l.lugs) expect(apart(x, LUG), `${what} lug`).toBeGreaterThan(0.015);
        expect(apart(l.ground, PAD), `${what} ground`).toBeGreaterThan(0.015);
        expect(apart(l.fuel.x, l.fuel.w), `${what} fill box`).toBeGreaterThan(0.015);
        expect(Math.abs(l.notice.x) + l.notice.w / 2, `${what} tank`).toBeLessThan(l.L / 2);
        expect(l.notice.y + l.notice.h / 2, `${what} height`).toBeLessThan(l.tank);
      }
  });
  it('stands on one tank: each row is a row of the table', () => {
    // 1750 kW on the 24 hour tank: 9594 x 3033 x 4214 mm, tank 635 mm (G6-154 page 8)
    expect(enclosureFor(1750)).toMatchObject({ L: 9.594, W: 3.033, H: 4.214, tank: 0.635 });
    for (const e of ENCLOSURES) expect(e.H - e.tank, `${e.kw} kW: box over the tank`).toBeGreaterThan(1.2);
  });
});

const cellOf = (cells: readonly (readonly string[])[], label: string) => cells.find(([l]) => l === label)![1];

describe('generator controller', () => {
  const read = (act: (s: SessionState) => void) => {
    const s = createSession(parsed('commercial-service'));
    act(s.getState());
    const st = s.getState();
    return readController(st.plant.state.generators['GEN-1']!, st.views['GEN-1'], 480, st.plant.fuelKnown('GEN-1'));
  };
  const cell = (r: ReturnType<typeof read>, label: string) => r.cells.find(([l]) => l === label)![1];
  it('is ready in automatic', () => {
    const r = read(() => {});
    expect(r.auto).toBe(true);
    expect(r.word).toBe('READY, IN AUTO');
  });
  it('says that it is out of automatic after a start and after a stop by hand', () => {
    const run = read((s) => {
      s.apply({ cmd: 'gen.start', id: 'GEN-1' });
      s.advance(20);
    });
    expect(run.auto).toBe(false);
    expect(cell(run, 'ENGINE SPEED')).toBe('1800');
    expect(cell(run, 'FREQUENCY')).toBe('60.0');
    const off = read((s) => {
      s.apply({ cmd: 'gen.start', id: 'GEN-1' });
      s.advance(20);
      s.apply({ cmd: 'gen.stop', id: 'GEN-1' });
      s.advance(900);
    });
    expect(cell(off, 'ENGINE SPEED')).toBe('0');
    expect(off.auto).toBe(false);
    expect(off.word).not.toContain('AUTO');
  });
  it('is not ready while its breaker stands open that only a person closes', () => {
    const s = createSession(parsed('server-room'));
    const st = () => s.getState();
    st().apply({ cmd: 'switch.set', id: 'GCB', to: 'open' });
    st().apply({ cmd: 'gen.auto', id: 'GEN-1' });
    st().advance(60);
    const r = readController(st().plant.state.generators['GEN-1']!, st().views['GEN-1'], 480, true);
    expect([r.word, r.auto, r.strip]).toEqual(['STANDING BY', false, 'CANNOT TAKE LOAD']);
  });
  it('shows no voltage that the document does not give', () => {
    const g = createSession(parsed('commercial-service')).getState().plant.state.generators['GEN-1']!;
    const volts = (rpm: number, v: number | null) => cell(readController({ ...g, state: 'on_bus', rpm, v: rpm ? 480 : 0 }, undefined, v, true), 'VOLTAGE L-L');
    expect([volts(1800, 208), volts(1800, null), volts(0, null)]).toEqual(['208', '--', '0']);
  });
  it('knows nothing of an engine that the feed does not know', () => {
    const s = createSession(parsed('server-room'));
    expect(engineKnown(s.getState().views['GEN-1'])).toBe(true);
    s.getState().feed({ 'GEN-1': { state: 'unknown' } });
    expect(engineKnown(s.getState().views['GEN-1'])).toBe(false);
  });
  it('says ON LOAD only while it carries load', () => {
    const g = createSession(parsed('commercial-service')).getState().plant.state.generators['GEN-1']!;
    const word = (kw: number, kwKnown = true) => readController({ ...g, state: 'on_bus', rpm: 1800, kw }, { automatic: true, kwKnown }, 480, true).word;
    expect(word(120)).toBe('ON LOAD');
    expect(word(0)).toBe('ON THE BUS');
    expect(word(0, false)).toBe('ON THE BUS');
  });
  it('takes speed and frequency from the plant, so a 50 Hz set reads 1500', () => {
    const s = createSession({ ...parsed('commercial-service'), hz: 50 });
    s.getState().apply({ cmd: 'utility.set', id: 'UTIL', on: false });
    s.getState().advance(30);
    const st = s.getState();
    const r = readController(st.plant.state.generators['GEN-1']!, st.views['GEN-1'], 400, st.plant.fuelKnown('GEN-1'));
    expect([cell(r, 'ENGINE SPEED'), cell(r, 'FREQUENCY')]).toEqual(['1500', '50.0']);
    expect(r.auto).toBe(true);
  });
});

/** Runs the plant in the small steps of the clock, and gives what a screen reads at each change that it hears of. */
function heard<T>(s: ReturnType<typeof createSession>, seconds: number, read: (st: SessionState) => T): { last: T; at: number[] } {
  let last = read(s.getState());
  const at: number[] = [];
  const stop = s.subscribe((st) => {
    last = read(st);
    at.push(st.plant.state.t);
  });
  for (let i = 0; i < seconds; i++) s.getState().advance(1);
  stop();
  return { last, at };
}
describe('a screen while nothing moves', () => {
  it('of a set that carries load for four hours shows the fuel, the coolant and the hours of the plant', () => {
    const s = createSession(parsed('commercial-service'));
    s.getState().apply({ cmd: 'utility.set', id: 'UTIL', on: false });
    s.getState().advance(60);
    const g = () => s.getState().plant.state.generators['GEN-1']!;
    const read = (st: SessionState) => readController(st.plant.state.generators['GEN-1']!, st.views['GEN-1'], 480, st.plant.fuelKnown('GEN-1')).cells;
    const before = read(s.getState());
    const { last } = heard(s, 4 * 3600, read);
    expect(last).toEqual(read(s.getState()));
    expect(last).not.toEqual(before);
    expect(cellOf(last, 'ENGINE HOURS')).toBe('4.0');
    expect(Number(cellOf(last, 'FUEL'))).toBe(Math.round(g().fuelPct));
  });
  it.each(['auto', 'manual'] as const)('of a transfer switch in %s without any source hears of the moment at which its reserve ends', (to) => {
    const s = createSession(parsed('commercial-service'));
    for (const c of [
      { cmd: 'ats.mode', id: 'ATS-1', to },
      { cmd: 'switch.set', id: 'GCB-1', to: 'open' },
      { cmd: 'utility.set', id: 'UTIL', on: false },
    ] as const)
      expect(s.getState().apply(c).ok).toBe(true);
    const from = s.getState().plant.state.t;
    const { at } = heard(s, 321, () => null);
    const supply = (t: number) => controllerSupply('dead', 'dead', t - from);
    // the first change that it hears of after its battery is empty comes within two seconds
    const dark = at.find((t) => supply(t) === 'dark');
    expect(dark).toBeDefined();
    expect(dark! - from).toBeLessThan(RESERVE_S + 2);
  });
});

describe('transfer switch', () => {
  const mm = (s: { w: number; h: number; d: number }) => [s.w, s.h, s.d].map((x) => Math.round(x * 1000));
  it('counts the poles: 400 A with four needs the floor box', () => {
    expect(mm(atsSize(400, false, 3))).toEqual([610, 1168, 356]);
    expect(mm(atsSize(400, false, 4))).toEqual([711, 1473, 495]);
    expect(atsSize(400, false, 4).mount).toBe('floor');
    expect(mm(atsSize(260, false, 4))).toEqual([610, 1168, 356]);
    // the spec hands the poles on
    const m = doc(
      [
        { id: 'U', type: 'utility', rating: { v: 480 } },
        { id: 'G', type: 'generator', rating: { kw: 200, v: 480 } },
        { id: 'A', type: 'ats', rating: { a: 400, poles: 4 } },
        { id: 'L', type: 'load' },
      ],
      [],
      [
        { id: 'n', from: 'U', to: 'A', port: 'normal' },
        { id: 'e', from: 'G', to: 'A', port: 'emergency' },
        { id: 'l', from: 'A', to: 'L' },
      ],
    );
    const u = atsSpec.resolve({ model: m, ids: ['A'] });
    expect((u.props as AtsProps).mount).toBe('floor');
    expect(u.size[1]).toBeCloseTo(1.473, 3);
  });
  it('lives on its reserve while it calls the engine, and no longer than that', () => {
    expect(controllerSupply('live', 'dead', 0)).toBe('source');
    expect(controllerSupply('dead', 'live', 900)).toBe('source');
    expect(controllerSupply('dead', 'dead', 0)).toBe('reserve');
    expect(controllerSupply('dead', 'dead', RESERVE_S - 1)).toBe('reserve');
    expect(controllerSupply('dead', 'dead', RESERVE_S)).toBe('dark');
    // a source that nobody knows is no reason to go dark
    expect(controllerSupply('dead', 'unknown', 900)).toBe('unknown');
  });
  it('claims no position when the feed does not know the switch', () => {
    const s = createSession(parsed('commercial-service'));
    const ats = Object.keys(s.getState().plant.state.ats)[0]!;
    expect(knownOf(s.getState(), ats)).toEqual({ state: true, position: 'normal' });
    s.getState().feed({ [ats]: { state: 'unknown' } });
    const k = knownOf(s.getState(), ats);
    expect(k).toEqual({ state: false, position: 'unknown' });
    const head = headOf({ reserve: false, position: k.position, auto: null });
    expect(head).toEqual(['Position not known']);
    s.getState().feed({ [ats]: null });
    expect(knownOf(s.getState(), ats).position).toBe('normal');
  });
  const reading: AtsReading = {
    tag: 'ATS-1',
    reserve: false,
    position: 'normal',
    auto: true,
    normal: 'live',
    emergency: 'dead',
    normalV: 480,
    emergencyV: 0,
    load: 'live',
    timer: null,
    seconds: 0,
    kw: 120,
    amps: 170,
    pct: 40,
    start: false,
  };
  it('writes its state at one size, whatever it says and however long the tag is', () => {
    const tags = ['ATS-1', 'ATS-LIFE-SAFETY-EAST-WING-LEVEL-02-0004A'];
    for (const tag of tags)
      for (const reserve of [true, false])
        for (const position of ['normal', 'emergency', 'neutral', 'unknown'] as const)
          for (const auto of [true, false, null]) {
            const r = { ...reading, tag, reserve, position, auto };
            const said = printed((g, W, H) => drawAts(g, W, H, r));
            const words = headOf(r);
            const top = said.filter((t) => t.y < 11.4);
            const what = `${tag} ${words.join(', ')}`;
            for (const w of words) expect(top.find((t) => t.text === w)?.size, what).toBeCloseTo(HEAD_SIZE, 6);
            const name = top.find((t) => !words.includes(t.text))!;
            expect(name.size, what).toBeCloseTo(HEAD_SIZE, 6);
            for (const w of top) if (w !== name) expect(w.x0 - name.x1, what).toBeGreaterThan(1.5);
            expect(name.text.slice(-3), what).toBe(tag.slice(-3));
          }
    expect(headOf({ reserve: true, position: 'normal', auto: false })).toEqual(['No source, on battery', 'Manual']);
  });
  it('shows dashes and no zeros when the document gives no voltage', () => {
    const v = (loadKnown: boolean, kw: number, amps: number) => ampsOf({ loadKnown, kw, amps });
    expect([voltsOf('live', 0), voltsOf('live', 480), voltsOf('dead', 480), voltsOf('unknown', 480)]).toEqual([null, 480, 0, null]);
    expect([v(true, 80, 0), v(true, 0, 0), v(true, 80, 96.2), v(false, 80, 96)]).toEqual([null, 0, 96, null]);
    const said = printed((g, W, H) => drawAts(g, W, H, { ...reading, normalV: null, amps: null, pct: null })).map((t) => t.text);
    expect(said).toEqual(expect.arrayContaining(['-- V', '-- A']));
    expect(said).not.toContain('0 A');
  });
});

describe('transformers', () => {
  const xf = (rating: N) =>
    doc(
      [
        { id: 'U', type: 'utility', rating: { v: rating.v } },
        { id: 'T', type: 'transformer', rating },
        { id: 'L', type: 'load' },
      ],
      [
        ['U', 'T'],
        ['T', 'L'],
      ],
    );
  it('pad-mounts resolve from 45 to 5000 kVA and beyond', () => {
    for (const kva of [undefined, 10, 45, 75, 300, 750, 1000, 1500, 2500, 3000, 5000, 20000])
      sound(padmountTransformerSpec, xf({ v: 12470, vSecondary: 480, ...(kva ? { kva } : {}) }), ['T']);
    expect(grows(PAD_SIZES.map((p) => p.kva))).toBe(true);
  });
  const inches = (...m: number[]) => m.map((x) => +(x / 0.0254).toFixed(1));
  it('reads the pad-mount table by its drawing: the cabinet is as wide as its two compartments', () => {
    // width, height, then the two doors, which the drawing adds up to the width
    const doors = { 3000: [42, 40], 3750: [42, 40], 5000: [43, 40] };
    for (const [kva, [hv, lv]] of Object.entries(doors) as [string, [number, number]][]) {
      const p = padSizeFor(Number(kva));
      expect(inches(p.cab, p.hv), `${kva} kVA`).toEqual([hv + lv, hv]);
    }
    expect([3000, 3750, 5000].map((k) => inches(padSizeFor(k).H)[0])).toEqual([75, 84, 81]);
  });
  it('dry types resolve in both forms and every voltage class', () => {
    for (const v of [208, 480, 600, 2400, 4160, 13800, 24900, 34500, 46000])
      for (const kva of [undefined, 3, 15, 75, 225, 300, 1000, 2500, 5000, 9000]) sound(dryTransformerSpec, xf({ v, vSecondary: 208, ...(kva ? { kva } : {}) }), ['T']);
    expect(drySizeFor(300, 480).form).toBe('hood');
    expect(drySizeFor(1500, 13800).form).toBe('panel');
  });
  it('follows the printed tables', () => {
    const t = drySizeFor(75, 480);
    expect(inches(t.H, t.W, t.D)).toEqual([32, 27, 26]);
    const row = (kva: number, v: number) => {
      const s = drySizeFor(kva, v);
      return [s.form, ...inches(s.H, s.W, s.D)];
    };
    // 480 and 600 V primary, not the table for 2400 and 4160 V
    expect(row(500, 480)).toEqual(['hood', 60, 48, 43.5]);
    expect(row(750, 480)).toEqual(['hood', 72, 52, 44]);
    expect(row(1000, 600)).toEqual(['hood', 81, 66, 61]);
    // a small unit at 4160 V is no substation
    expect(row(45, 4160)).toEqual(['hood', 36, 28.3, 27]);
    expect(row(225, 2400)).toEqual(['hood', 52, 38, 34]);
    expect(row(300, 4160)).toEqual(['panel', 64, 49, 42]);
    expect(row(300, 24900)).toEqual(['panel', 91.5, 84, 54]);
  });
  it('sizes a step-up unit by its high side', () => {
    const at = (v: number, vSecondary: number) => dryTransformerSpec.resolve({ model: xf({ v, vSecondary, kva: 1000 }), ids: ['T'] }).size;
    expect(at(480, 13800)).toEqual(at(13800, 480));
    expect(at(480, 13800)).not.toEqual(at(480, 208));
  });
  it('keeps the bars and the coils of the substation type inside its case', () => {
    for (const v of [4160, 13800, 24900, 34500])
      for (const kva of [225, 300, 500, 750, 1000, 1500, 2000, 2500, 3000, 5000]) {
        const s = drySizeFor(kva, v);
        if (s.form !== 'panel') continue;
        const { model, ids } = { model: xf({ v, vSecondary: 480, kva }), ids: ['T'] };
        const box = new THREE.Box3();
        const mine = dryParts(dryTransformerSpec.resolve({ model, ids }).props as DryProps, 'T');
        for (const p of mine as readonly Part[]) {
          p.geometry.computeBoundingBox();
          box.union(p.geometry.boundingBox!);
        }
        const what = `${kva} kVA ${v} V`;
        // only the lifting eyes stand over the roof
        expect(box.max.y, what).toBeLessThan(s.H + 0.055);
        expect(COIL.y0 + coilHeight(s) + COIL.bus + COIL.busH / 2, what).toBeLessThan(s.H - 0.08);
        expect(coilHeight(s), what).toBeGreaterThan(0.5);
      }
  });
  it('keeps the monitor off the mesh at every size', () => {
    for (const v of [2400, 4160, 13800, 24900, 34500])
      for (const kva of [300, 500, 750, 1000, 1500, 2000, 2500, 3000, 5000]) {
        const s = drySizeFor(kva, v);
        const [lo, hi] = frontOf(s).plain;
        expect(monitorY(s) - MONITOR.h / 2, `${kva} kVA ${v} V`).toBeGreaterThan(lo + 0.01);
        expect(monitorY(s) + MONITOR.h / 2, `${kva} kVA ${v} V`).toBeLessThan(hi - 0.01);
      }
  });
  it('says on the unit when the rating is not in the table', () => {
    const dry = (kva: number, v: number) => (dryTransformerSpec.resolve({ model: xf({ v, vSecondary: 208, kva }), ids: ['T'] }).props as DryProps).note;
    expect(dry(3000, 4160)).toBe('');
    expect(dry(5000, 4160)).toBe('CASE DRAWN AT 3000 kVA SIZE');
    expect(dry(2000, 480)).toBe('CASE DRAWN AT 1000 kVA SIZE');
    expect(dry(75, 13800)).toBe('CASE DRAWN AT 225 kVA SIZE');
    expect(dry(225, 13800)).toBe('');
    expect(dry(45, 4160)).toBe('');
    const pad = (kva: number) => (padmountTransformerSpec.resolve({ model: xf({ v: 12470, vSecondary: 480, kva }), ids: ['T'] }).props as PadmountProps).note;
    expect(pad(5000)).toBe('');
    expect(pad(7500)).toBe('TANK DRAWN AT 5000 kVA SIZE');
    expect(pad(25)).toBe('TANK DRAWN AT 45 kVA SIZE');
    expect(pad(45)).toBe('');
  });
});

describe('utility service', () => {
  it('resolves at every voltage, and without one', () => {
    for (const v of [undefined, 208, 480, 4160, 12470, 24900, 34500, 69000, 138000]) {
      const m = doc(
        [
          { id: 'U', type: 'utility', ...(v ? { rating: { v } } : {}) },
          { id: 'L', type: 'load' },
        ],
        [['U', 'L']],
      );
      sound(utilityServiceSpec, m, ['U']);
    }
  });
  const primaries = POLES.filter((p) => p.form === 'primary');
  it('stands by the drawing: centre phase at 4 in, arm at 12 in, then 42, 60 and 60 in, cutouts at 24 and 52 in', () => {
    const p = poleFor(12470);
    const l = levels(p);
    const inches = (m: number) => Math.round(m / 0.0254);
    expect([p.H - l.centre, p.H - l.arm, l.arm - l.cut, l.cut - l.arr, l.arr - l.neutral].map(inches)).toEqual([4, 12, 42, 60, 60]);
    expect(phaseX(p).map(inches)).toEqual([-52, -24, 52]);
  });
  it('leads the cables round the pole and never through it or through each other', () => {
    for (const p of primaries) {
      const runs = [0, 1, 2].map((i) => new THREE.CatmullRomCurve3(cablePath(p, i).map((q) => new THREE.Vector3(...q))).getSpacedPoints(400));
      runs.forEach((run, i) => {
        for (const q of run) expect(Math.hypot(q.x, q.z), `${p.v} V, cable ${i} at ${q.y.toFixed(2)} m`).toBeGreaterThan(poleR(p, q.y) + CABLE_R * 0.95);
        for (const other of runs.slice(i + 1))
          for (const q of run)
            for (const o of other) if (q.distanceTo(o) < 2 * CABLE_R * 0.94) throw new Error(`${p.v} V: cable ${i} touches another at ${q.toArray().map((n) => n.toFixed(3))}`);
      });
    }
  });
  it('covers all three with a guard that lies on the wood', () => {
    for (const p of primaries)
      for (const i of [0, 1, 2]) {
        const [x, y, z] = cablePath(p, i).at(-1)!;
        expect(y).toBeLessThan(guardTop(p));
        const off = x * Math.cos(GUARD_AZ) - z * Math.sin(GUARD_AZ) - poleR(p, y);
        const along = -x * Math.sin(GUARD_AZ) - z * Math.cos(GUARD_AZ);
        expect(off + CABLE_R).toBeLessThan(GUARD.high);
        expect(Math.abs(along) + CABLE_R).toBeLessThan(GUARD.half);
      }
  });
  it('uses a secondary rack below 1000 V and crossarms above', () => {
    expect(poleFor(480).form).not.toBe('primary');
    expect(poleFor(12470).form).toBe('primary');
    expect(grows(POLES.map((p) => p.v))).toBe(true);
  });
});

/** A transformer between the source and the device keeps the device out of any lineup. */
const loose = (type: string, extra: N = {}, load: N = {}) =>
  doc(
    [
      { id: 'U', type: 'utility', rating: { v: 13800 } },
      { id: 'T', type: 'transformer', rating: { v: 13800, vSecondary: 480, kva: 1500 } },
      { id: 'D', type, ...extra },
      { id: 'L', type: 'load', ...load },
    ],
    [
      ['U', 'T'],
      ['T', 'D'],
      ['D', 'L'],
    ],
  );

describe('disconnect', () => {
  it('resolves for every device, rating and none', () => {
    for (const type of ['switch', 'breaker', 'fuse'])
      for (const a of [undefined, 15, 30, 60, 100, 200, 400, 600, 800, 1200, 1600, 4000, 6000]) {
        const u = sound(disconnectSpec, loose(type, a ? { rating: { a } } : {}), ['D']);
        const top = u.size[1];
        expect(top).toBeLessThan(2.35);
      }
  });
  it('keeps the handle below 2.0 m', () => {
    for (const a of [30, 60, 100, 200, 400, 600, 800, 1200, 4000]) {
      const u = disconnectSpec.resolve({ model: loose('switch', { rating: { a } }), ids: ['D'] });
      const h = u.parts.find((p) => p.part === 'handle')!;
      expect(h.center[1] + h.size[1] / 2).toBeLessThan(2.0);
    }
  });
  it('sizes a breaker by its frame and prints its trip rating', () => {
    const u = disconnectSpec.resolve({ model: loose('breaker', { rating: { a: 250, frameA: 400 } }), ids: ['D'] });
    expect(u.size[0]).toBeCloseTo(breakerSizeFor(400).W, 6);
    const p = u.props as DisconnectProps;
    expect(p.rating).toContain('250 A');
    expect(p.rating).toContain('400 A FRAME');
    expect(p.form).toBe('toggle');
  });
  it('prints no rating that the drawing does not give', () => {
    const p = disconnectSpec.resolve({ model: loose('switch'), ids: ['D'] }).props as DisconnectProps;
    expect(p.rating).not.toMatch(/\d A/);
    expect(p.amps).toBeNull();
  });
  it('matches the printed table', () => {
    const s = switchSizeFor(200);
    expect([s.H, s.W, s.D].map((x) => +(x / 0.0254).toFixed(2))).toEqual([29.9, 14.62, 6.36]);
    const b = breakerSizeFor(225);
    expect([b.H, b.W, b.D].map((x) => +(x / 0.0254).toFixed(2))).toEqual([23.25, 8.56, 6.28]);
  });
  it('has room on the cover for the flag that hides ON and OFF', () => {
    for (const a of [30, 60, 100, 200, 400, 600, 800, 1200])
      for (const [s, form] of [
        [switchSizeFor(a), 'lever'],
        [breakerSizeFor(a), 'toggle'],
      ] as const) {
        const l = throwLabelAt(s, form);
        expect(Math.abs(l.x) + l.w / 2, `${a} A ${form}`).toBeLessThan(s.W / 2);
        expect(Math.min(l.y - l.h / 2, s.H - l.y - l.h / 2), `${a} A ${form}`).toBeGreaterThan(0.01);
      }
  });
  it('hangs on the wall up to the largest box and stands on the floor above it', () => {
    for (const type of ['switch', 'breaker', 'fuse']) {
      const siting = (a: number) => disconnectSpec.resolve({ model: loose(type, { rating: { a } }), ids: ['D'] }).siting;
      expect(siting(1200)).toBe('wall');
      expect(siting(1600)).toBe('floor');
    }
  });
});

describe('load box', () => {
  const box = (load: string | undefined, kw?: number, params?: N) =>
    sound(loadBoxSpec, loose('switch', {}, { ...(load ? { load } : {}), ...(kw ? { rating: { kw, v: 480 } } : {}), ...(params ? { params } : {}) }), ['L']);
  const form = (u: ResolvedUnit) => (u.props as LoadBoxProps).size.form;
  it('resolves for every kind of load at every size', () => {
    for (const load of ['lighting', 'elevator', 'ev-charger', 'load-bank', 'generic', undefined]) for (const kw of [undefined, 1, 12, 45, 100, 400, 1500, 6000]) box(load, kw);
    for (const kw of [undefined, 5, 45, 400, 3000]) box('generic', kw, { where: 'roof' });
  });
  it('gives each kind its own form', () => {
    expect(form(box('lighting', 60))).toBe('relay');
    expect(form(box('ev-charger', 12))).toBe('ev-wall');
    expect(form(box('ev-charger', 100))).toBe('ev-post');
    expect(form(box('elevator', 30))).toBe('elevator');
    expect(form(box('load-bank', 400))).toBe('bank');
    expect(form(box('generic', 45, { where: 'roof' }))).toBe('roof');
    expect(form(box('generic', 45))).toBe('junction');
    expect(form(box(undefined))).toBe('junction');
  });
  it('stands a load bank on the floor and adds cabinets above 1000 kW', () => {
    const one = box('load-bank', 1000);
    expect(one.parts[0]!.center[1] - one.parts[0]!.size[1] / 2).toBeCloseTo(0, 6);
    expect(box('load-bank', 2500).size[0]).toBeGreaterThan(one.size[0] * 3);
  });
});

describe('what a load says', () => {
  it('prints the same power on the display as on the plate', () => {
    expect([11.5, 50, 7.2, 99.96, 150.4].map(powerOf)).toEqual(['11.5', '50', '7.2', '100', '150']);
  });
});

describe('machines', () => {
  const load = (name: string, kw: number) => loose('switch', {}, { load: 'motor', name, rating: { kw, v: 480 } });
  it('stands the largest fan at the shaft height of the discharge that is drawn', () => {
    // top horizontal discharge: shaft at 47 3/4 in and 58 5/8 in more to the top of the housing
    const h = pumpSpec.resolve({ model: load('Exhaust fan', 75), ids: ['L'] }).size[1];
    expect(h).toBeGreaterThan((47.75 + 58.625) * 0.0254);
    expect(h).toBeLessThan(2.95);
  });
  it('keeps the latches of a compressor below its colour band', () => {
    for (const h of [0.8, 0.95, 1.1, 1.4, 1.8, 2.2]) {
      const { band, latches } = doorMarks(h);
      expect(latches[1] + LATCH, `${h} m`).toBeLessThan(band.y - band.h / 2);
      expect(latches[1]).toBeGreaterThan(latches[0] + 0.2);
    }
  });
  it('finds a free strip on the door of every disconnect for the flag NOT KNOWN', () => {
    for (const name of ['Pump', 'Exhaust fan', 'Mixer'])
      for (const kw of [1, 7.5, 22, 55, 110, 185, 400]) {
        const l = driveLayout(load(name, kw), 'L');
        if (l.machine === 'compressor') throw new Error('not a compressor');
        const f = standFlag(l);
        const what = `${name} ${kw} kW`;
        expect(f.h, what).toBeGreaterThan(0.012);
        expect(f.w, what).toBeLessThan(l.stand.box.w);
        expect(Math.abs(f.at[1] - switchY(l.stand.box, l.size[1])) + f.h / 2, what).toBeLessThan(l.stand.box.h / 2);
      }
  });
});

describe('nameplate text', () => {
  it('names the supply and the loads by their tags', () => {
    const m = loose('switch');
    expect(fedFrom(m, 'D')).toBe('T');
    expect(feeds(m, 'D')).toBe('L');
    expect(feeds(m, 'T', ['D'])).toBe('L');
  });
});

describe('head of a UPS display', () => {
  it('leaves a gap between a long tag and the longest note', () => {
    const r: UpsReading = {
      tag: 'EMERGENCY-SWITCH-UNIT-0001X',
      mode: 'battery',
      input: true,
      supply: true,
      proof: 7,
      walk: 0,
      bypass: true,
      dc: true,
      load: true,
      twoFeeds: true,
      parallel: 'ups',
      banks: 2,
      banksIn: 1,
      banksLost: 0,
      charge: 97,
      minutes: 10,
      kw: 200,
      pct: 50,
      volts: '480',
    };
    const note = upsState(r).note!;
    expect(note.length).toBeGreaterThan(40);
    const said = printed((g, W, H) => drawUps(g, W, H, r));
    const tag = said.find((t) => t.text.startsWith('EMERGEN'))!;
    const beside = said.find((t) => t.text === note)!;
    expect(beside.x0 - tag.x1).toBeGreaterThan(2);
    expect(said.filter((t) => t.text.startsWith('EMERGEN'))).toHaveLength(1);
  });
});
