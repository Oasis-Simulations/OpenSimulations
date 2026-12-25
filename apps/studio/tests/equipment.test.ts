import { describe, expect, it, vi } from 'vitest';
import { buildModel } from '@openline3d/core';
import { sampleById } from '../src/doc/samples';
import { setEquipment, toggleEquipment } from '../src/app/actions';
import { createStudio } from '../src/app/studio';
import { ALL_PACKS, equipmentChoices, OPEN_UNITS } from '../src/app/ui';
import { packUnits, swapOf } from '../src/panes/plan';

// A test extension with one replacement UPS.
vi.mock('../src/panes/extensions', async () => {
  const { openPack: open } = await import('@openline3d/equipment');
  const ups = open.units.find((u) => u.spec.kind === 'ups')!;
  return { packs: [{ id: 'acme', name: 'ACME', units: [{ ...ups, spec: { ...ups.spec, kind: 'acme-ups', title: 'ACME U-750', replaces: 'ups', matches: () => true } }] }] };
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
    s.ui.setState({ packs: [{ name: 'ACME', units: 1 }] });
    const start = s.ui.getState().equipment;
    toggleEquipment(s);
    expect(s.ui.getState().equipment).toBe(OPEN_UNITS);
    toggleEquipment(s);
    expect(s.ui.getState().equipment).toBe(start);
    setEquipment(s, OPEN_UNITS);
    expect(s.ui.getState().show).toBe('built');
  });
  it('each choice has one line that says what it is', () => {
    for (const c of equipmentChoices([{ name: 'ACME', units: 1 }])) expect(c.note, c.text).toMatch(/^\S.*[^.]$/);
  });
});
