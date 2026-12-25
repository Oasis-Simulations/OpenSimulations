/** What the screens and plates say when the document leaves out a power, a voltage, a rating or a battery time. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Batch } from '@openline3d/scene-kit';
import { parseOneLine, type Command } from '@openline3d/core';
import { createSession, type Session } from '@openline3d/session';
import { readMonitor } from '../src/dry-transformer/monitor';
import { readController } from '../src/generator/screen';
import { drawMotorPlate, motorRows, PLATE, platePlace, plateScale, ratedKw } from '../src/pump/plate';
import { driveFacts, seenByMachine } from '../src/pump/model';
import { workPanel } from '../src/pump/running';
import { FRAMES } from '../src/shared/nema';
import { tefcMotor } from '../src/shared/piping';
import { readUps } from '../src/ups/read';
import { drawUps, upsState, type UpsReading } from '../src/ups/screen';
import { upsSpec, type UpsProps } from '../src/ups/spec';

const FULL = {
  v: { v: 480 } as object | null,
  ups: { kw: 400, kva: 400 } as object | null,
  runtimeMin: 5 as number | null,
  load: { kw: 200 } as object | null,
  load2: { kw: 50 } as object | null,
};
const rated = (r: object | null) => (r ? { rating: r } : {});
/** Utility and generator, transfer switch, UPS with a drawn battery and one load, a second load beside it, a machine. */
function plant(change: Partial<typeof FULL> = {}): Session {
  const o = { ...FULL, ...change };
  const nodes = [
    { id: 'U', type: 'utility', ...rated(o.v) },
    { id: 'IB', type: 'breaker' },
    { id: 'G', type: 'generator', rating: { ...o.v, kw: 500 } },
    { id: 'GB', type: 'breaker' },
    { id: 'A', type: 'ats', rating: { a: 800 } },
    { id: 'M', type: 'bus' },
    { id: 'UI', type: 'breaker' },
    { id: 'X', type: 'ups', ...rated(o.ups), ...(o.runtimeMin ? { params: { runtimeMin: o.runtimeMin } } : {}) },
    { id: 'BAT', type: 'battery' },
    { id: 'BB', type: 'breaker' },
    { id: 'L', type: 'load', load: 'generic', ...rated(o.load) },
    { id: 'L2', type: 'load', load: 'pump', name: 'Air compressor', ...rated(o.load2) },
  ];
  const wires = [
    ['U', 'IB'],
    ['IB', 'A', 'normal'],
    ['G', 'GB'],
    ['GB', 'A', 'emergency'],
    ['A', 'M'],
    ['M', 'UI'],
    ['UI', 'X', 'input'],
    ['BAT', 'BB'],
    ['BB', 'X', 'dc'],
    ['X', 'L'],
    ['M', 'L2'],
  ];
  const r = parseOneLine({
    schema: 'open-line-3d/1',
    id: 't',
    name: 'T',
    nodes,
    edges: wires.map(([from, to, port], i) => ({ id: `e${i}`, from, to, ...(port ? { port } : {}) })),
  });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return createSession(r.doc);
}
const run = (s: Session, seconds: number, ...c: Command[]) => {
  for (const x of c) expect(s.getState().apply(x).ok, JSON.stringify(x)).toBe(true);
  for (let t = 0; t < seconds; t += 5) s.getState().advance(5);
};
const OPEN: Command = { cmd: 'switch.set', id: 'UI', to: 'open' };
const DARK: Command = { cmd: 'utility.set', id: 'U', on: false };
const ups = (s: Session): UpsReading => {
  const st = s.getState();
  const r = readUps(st, 'X', upsSpec.resolve({ model: st.model, ids: ['X'] }).props as UpsProps);
  if (!r || r === 'unknown') throw new Error(String(r));
  return r;
};
interface Word {
  text: string;
  x0: number;
  x1: number;
  y: number;
  px: number;
}
/** Every text that a drawing prints, with the room it takes. Letters count as wide as the wide ones of the font. */
function words(draw: (g: CanvasRenderingContext2D) => void): Word[] {
  const out: Word[] = [];
  const own: Record<string, unknown> = { font: '10px Arial', textAlign: 'left' };
  const px = () => Number(/([\d.]+)px/.exec(String(own.font))![1]);
  const wide = (t: string) => t.length * px() * 0.66;
  const g = new Proxy(own, {
    get: (t, k: string) =>
      k === 'measureText'
        ? (x: string) => ({ width: wide(x) })
        : k === 'fillText'
          ? (text: string, x: number, y: number) => {
              const w = wide(text);
              const x0 = t.textAlign === 'right' ? x - w : t.textAlign === 'center' ? x - w / 2 : x;
              out.push({ text, x0, x1: x0 + w, y, px: px() });
            }
          : (t[k] ?? (() => {})),
    set: (t, k: string, v) => ((t[k] = v), true),
  });
  draw(g as unknown as CanvasRenderingContext2D);
  return out;
}
const said = (s: Session) => words((g) => drawUps(g, 1000, 660, ups(s))).map((w) => w.text);

describe('a UPS on battery', () => {
  it.each([
    ['its load', { load: null }],
    ['its load, and the battery time', { load: null, runtimeMin: null }],
  ])('gives no charge and no time when the document has no power for %s, and nothing at all once the battery may be empty', (_, change) => {
    const s = plant(change);
    run(s, 120, OPEN);
    const r = ups(s);
    expect([r.kw, r.pct, r.charge, r.minutes]).toEqual([null, null, null, null]);
    expect(s.getState().plant.chargeKnown('X')).toBe(false);
    expect(upsState(r).note).toContain('Battery not known');
    expect(said(s).join(' ')).not.toContain('%');
    // at the rating of the UPS its battery is empty after five minutes, so after an hour nobody knows whether the load is live
    run(s, 3600);
    const st = s.getState();
    expect(readUps(st, 'X', upsSpec.resolve({ model: st.model, ids: ['X'] }).props as UpsProps)).toBe('unknown');
  });
  it('gives the time only with a rating and a battery time in the document', () => {
    const minutes = (change: Partial<typeof FULL>) => {
      const s = plant(change);
      run(s, 60, OPEN);
      expect(ups(s).mode).toBe('battery');
      return { minutes: ups(s).minutes, said: said(s) };
    };
    const full = minutes({});
    expect(full.minutes).toBeGreaterThan(1);
    expect(full.said.join(' ')).toMatch(/Time left \d/);
    for (const change of [{ runtimeMin: null }, { ups: null }, { ups: null, runtimeMin: null }]) {
      const r = minutes(change);
      expect(r.minutes, JSON.stringify(change)).toBeNull();
      expect(r.said[r.said.indexOf('Time left') + 1]).toBe('-');
      expect(r.said.join(' ')).not.toMatch(/\bmin\b/);
    }
  });
  it('warns before the end also without a time', () => {
    const r = { ...ups(plant()), mode: 'battery' as const, input: false, supply: false, minutes: null };
    expect(upsState({ ...r, charge: 40 }).note).toBeNull();
    expect(upsState({ ...r, charge: 6 }).note).toBe('Battery nearly empty');
  });
});

describe('the screen of a generator', () => {
  const screen = (s: Session) => {
    const st = s.getState();
    const r = readController(st.plant.state.generators.G!, st.views.G, null, st.plant.fuelKnown('G'));
    return { word: r.word, cell: (label: string) => r.cells.find(([l]) => l === label)![1] };
  };
  it('has no fuel level after twelve hours with a load that has no power in the document', () => {
    const s = plant({ load2: null });
    expect(screen(s).cell('FUEL')).toMatch(/^\d+$/);
    run(s, 12 * 3600, DARK);
    expect([screen(s).cell('LOAD'), screen(s).cell('FUEL')]).toEqual(['--', '--']);
  });
  it('has it when every power is known', () => {
    const s = plant();
    run(s, 12 * 3600, DARK);
    expect(Number(screen(s).cell('FUEL'))).toBe(Math.round(s.getState().plant.state.generators.G!.fuelPct));
  });
  it('shows a load that is known although the document has no voltage', () => {
    const s = plant({ v: null });
    run(s, 60, DARK);
    expect(s.getState().views.G).toMatchObject({ kwKnown: true, loadKnown: false });
    expect(Number(screen(s).cell('LOAD'))).toBeGreaterThan(200);
    expect(screen(s).word).toMatch(/ON LOAD/);
    expect(screen(s).cell('VOLTAGE L-L')).toBe('--');
  });
  it('says no "NO LOAD" about a load without a power', () => {
    const g = plant().getState().plant.state.generators.G!;
    expect(readController({ ...g, state: 'running_unloaded', rpm: 1800, kw: 0 }, { automatic: true, kwKnown: false }, 480, false).word).toBe('RUNNING');
  });
});

describe('the plate of a motor', () => {
  const full = { kw: 37 as number | null, v: 480 as number | null, phases: 3 as 1 | 3 | null, hz: 60 };
  const none = { kw: null, v: null, phases: null };
  it.each([
    [1, none],
    [2, { ...none, kw: 1250 }],
    [3, { phases: null }],
    [3, { ...none, kw: 0.75, v: 13800 }],
    [4, {}],
  ])('with %i rows has no text over another', (count, change) => {
    const rows = motorRows({ ...full, ...change });
    expect(rows).toHaveLength(count);
    const [W, H] = [PLATE.w * 4200, PLATE.h * 4200];
    const all = words((g) => drawMotorPlate(g, W, H, 'Motor  CHWP-NORTH-PLANT-LEVEL-02-EAST-0001', rows));
    expect(all).toHaveLength(1 + 2 * count);
    for (const [i, a] of all.entries()) {
      expect(a.x1, a.text).toBeLessThan(W * 0.97);
      expect(a.px, a.text).toBeGreaterThan(10);
      for (const b of all.slice(i + 1)) {
        const apart = a.x1 < b.x0 || b.x1 < a.x0 || Math.abs(a.y - b.y) > (a.px + b.px) / 2;
        expect(apart, `${a.text} and ${b.text}`).toBe(true);
      }
    }
  });
  it('has neither the enclosure nor a rounded power', () => {
    expect(motorRows({ ...full, kw: 0.75 })).toEqual([
      ['Load', '0.75 kW'],
      ['Volts', '480'],
      ['Phase', '3'],
      ['Hz', '60'],
    ]);
    expect([ratedKw(0.75), ratedKw(7.5), ratedKw(37), ratedKw(1250)]).toEqual(['0.75 kW', '7.5 kW', '37 kW', '1.25 MW']);
    const { model } = plant({ load2: { kw: 0.75 } }).getState();
    expect(driveFacts(model, 'L2').ratings).toEqual(['0.75 kW', '480 V']);
  });
  it('is free of the terminal box and of the lifting eye on every frame', () => {
    for (const [name, f] of Object.entries(FRAMES)) {
      const m = tefcMotor(new Batch(), new THREE.MeshStandardMaterial(), f);
      const top = m.boxFace[1] + m.boxSize[1] * 0.525;
      const { angle, r } = platePlace(f, top);
      const half = 0.038 * plateScale(f);
      expect(r * Math.sin(angle) - half * Math.cos(angle), `${name}: over the box`).toBeGreaterThan(top + 0.003);
      expect(r * Math.cos(angle) - half * Math.sin(angle), `${name}: before the eye`).toBeGreaterThan(f.D * 0.0254 * 0.03 + 0.003);
    }
  });
});

it('a machine with a power and no voltage says what it draws', () => {
  const st = plant({ v: null, load2: { kw: 30 } }).getState();
  const p = workPanel(seenByMachine(st.views.L2), driveFacts(st.model, 'L2'));
  expect([p.state, p.rows[0]]).toEqual(['Running', ['Power', '30 kW']]);
});

describe('the monitor of a substation transformer', () => {
  const v = { kwKnown: true, loadKnown: true, pct: 61.6, amps: 1139.7 };
  it('says nothing of the fans without a kVA', () => {
    expect(readMonitor({ ...v, pct: null })).toEqual({ pct: null, amps: 1140, fans: null });
  });
  it('has the percent without a voltage', () => {
    expect(readMonitor({ ...v, loadKnown: false, amps: 0 })).toEqual({ pct: 62, amps: null, fans: false });
  });
  it('knows nothing with a load that has no power', () => {
    expect(readMonitor({ ...v, kwKnown: false, loadKnown: false })).toEqual({ pct: null, amps: null, fans: null });
    expect(readMonitor({ ...v, pct: 126 }).fans).toBe(true);
  });
});
