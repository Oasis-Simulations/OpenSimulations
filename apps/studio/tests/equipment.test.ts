import { describe, expect, it, vi } from 'vitest';
import { buildModel } from '@openline3d/core';
import { sampleById } from '../src/doc/samples';
import { setEquipment, toggleEquipment } from '../src/app/actions';
import { createStudio } from '../src/app/studio';
import { ALL_PACKS, equipmentChoices, OPEN_UNITS, packChoice } from '../src/app/ui';
import { packUnits, swapOf } from '../src/panes/plan';

// A test extension with one replacement UPS.
vi.mock('../src/panes/extensions', async () => {
  const { openPack: open } = await import('@openline3d/equipment');
  const ups = open.units.find((u) => u.spec.kind === 'ups')!;
  const pack = (id: string, name: string, ...kinds: string[]) => ({
    id,
    name,
    units: kinds.map((kind) => ({ ...ups, spec: { ...ups.spec, kind, title: 'ACME U-750', replaces: 'ups', matches: () => true } })),
  });
  return { packs: [pack('acme', 'ACME', 'acme-ups'), pack('other', 'open'), pack('third', 'open')] };
});

const doc = sampleById('data-hall-2n')!;
const model = buildModel(doc);

describe('a pack beside the open units', () => {
  it('says how many units changed and which, both ways', () => {
    const there = swapOf(model, OPEN_UNITS, ALL_PACKS);
    expect(there.changed.sort()).toEqual(['UPS-A', 'UPS-B']);
    expect(there.total).toBeGreaterThan(10);
    expect(swapOf(model, ALL_PACKS, OPEN_UNITS).changed.sort()).toEqual(['UPS-A', 'UPS-B']);
  });
  it('names the product, and knows when the document names none', () => {
    expect(packUnits(model, ALL_PACKS).find((u) => u.key === 'UPS-A')).toMatchObject({ product: 'ACME U-750', asked: null, ids: ['UPS-A'] });
    const named = buildModel({ ...doc, nodes: doc.nodes.map((n) => (n.id === 'UPS-A' ? { ...n, model: 'ACME U-750' } : n)) });
    expect(packUnits(named, ALL_PACKS).find((u) => u.key === 'UPS-A')!.asked).toMatch(/ACME U-750/);
    expect(packUnits(model, OPEN_UNITS)).toEqual([]);
  });
  it('one command goes there and back', () => {
    const s = createStudio(doc, false);
    toggleEquipment(s);
    expect(s.ui.getState().equipment, 'without a pack there is nothing to change').toBe(ALL_PACKS);
    s.ui.setState({ packs: [{ id: 'acme', name: 'ACME', units: 1 }] });
    const start = s.ui.getState().equipment;
    toggleEquipment(s);
    expect(s.ui.getState().equipment).toBe(OPEN_UNITS);
    toggleEquipment(s);
    expect(s.ui.getState().equipment).toBe(start);
    setEquipment(s, OPEN_UNITS);
    expect(s.ui.getState().show).toBe('built');
  });
  it('each choice has one line that says what it is', () => {
    for (const c of equipmentChoices([{ id: 'acme', name: 'ACME', units: 1 }])) expect(c.note, c.text).toMatch(/^\S.*[^.]$/);
  });
  it('each of several packs can be chosen, whatever its name is', () => {
    const packs = [
      { id: 'acme', name: 'ACME', units: 1 },
      { id: 'other', name: 'open', units: 0 },
      { id: 'third', name: 'open', units: 0 },
    ];
    const values = equipmentChoices(packs).map((c) => c.value);
    expect(new Set(values).size).toBe(values.length);
    expect(values).toContain(OPEN_UNITS);
    expect(packUnits(model, packChoice(packs[0]!)).map((u) => u.key).sort()).toEqual(['UPS-A', 'UPS-B']); // prettier-ignore
    expect(packUnits(model, packChoice(packs[1]!))).toEqual([]);
  });
  it('the way back leads to the choice before, also from one pack to another', () => {
    const [a, b] = [packChoice({ id: 'acme' }), packChoice({ id: 'other' })];
    expect(swapOf(model, a, b)).toMatchObject({ from: a, to: b });
  });
});
