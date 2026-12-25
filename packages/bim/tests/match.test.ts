import { describe, expect, it } from 'vitest';
import type { OneLineInput } from '@openline3d/core';
import { matchTags, type BuildingElement } from '../src/index';
import { assign } from '../src/match/assign';
import { doc, sample } from './helpers';
import { busy, SLOW } from '../../../tools/testing/pace';

let n = 0;
const el = (type: string, texts: Record<string, string> | string, more: Partial<BuildingElement> = {}): BuildingElement => {
  const t = typeof texts === 'string' ? { Name: texts } : texts;
  return { id: `e${++n}`, name: t.Name ?? type, type, texts: Object.values(t), sources: Object.keys(t), center: [0, 1, 0], size: [1.5, 2.2, 0.8], ...more };
};
const BOARD = 'IfcElectricDistributionBoard';
const XFMR = 'IfcTransformer';
const PROXY = 'IfcBuildingElementProxy';
type Node = OneLineInput['nodes'][number];
const unit = (id: string, type: Node['type'], more: Partial<Node> = {}) => ({ id, type, ...more }) as Node;

/** The element text a single unit is matched with, or null. */
function one(node: Node, ...elements: BuildingElement[]): string | null {
  const r = matchTags(doc([node]), elements);
  const m = r.matches.find((x) => x.id === node.id);
  return m ? (elements.find((e) => e.id === m.element)!.texts[0] ?? null) : null;
}

describe('tags as people write them', () => {
  const ways: [string, Node, string, string][] = [
    ['the same text', unit('XFMR-A', 'transformer'), XFMR, 'XFMR-A'],
    ['spaces and small letters', unit('XFMR-A', 'transformer'), XFMR, 'xfmr a'],
    ['underscores', unit('XFMR-A', 'transformer'), XFMR, 'XFMR_A'],
    ['another short form', unit('XFMR-A', 'transformer'), XFMR, 'TX-A'],
    ['one letter', unit('XFMR-1', 'transformer'), XFMR, 'T1'],
    ['the whole word', unit('T-1', 'transformer'), XFMR, 'Transformer 01'],
    ['leading zeros', unit('GEN-1', 'generator'), 'IfcElectricGenerator', 'GEN-001'],
    ['no separator', unit('PDU1-A', 'pdu'), BOARD, 'PDU-1A'],
    ['a class in front', unit('LP-1A', 'panel'), BOARD, 'PNL-LP1A'],
    ['a class on the drawing only', unit('PNL-LP1A', 'panel'), BOARD, 'LP-1A'],
    ['a Revit name', unit('LP-1A', 'panel'), 'IfcElectricApplianceType', 'M_Lighting and Appliance Panelboard - 208V MLO:225 A:LP-1A:575479'],
    ['a sentence', unit('ATS-1', 'ats'), PROXY, 'Automatic Transfer Switch 1, 400 A'],
    ['long dashes', unit('UPS-A', 'ups'), 'IfcElectricFlowStorageDevice', 'UPS – A'],
    ['accents', unit('GEN-2', 'generator'), PROXY, 'Gén 2'],
    ['a pump by its letter', unit('P-101', 'load', { load: 'pump' }), 'IfcPump', 'PUMP 101'],
    ['a storey in front', unit('LP-1A', 'panel'), BOARD, 'L2-LP-1A'],
    ['a storey in front, with zeros', unit('LP-1A', 'panel'), BOARD, 'LVL02_LP-01A'],
    ['letter and number the other way round', unit('CRAH1-A', 'load', { load: 'crah' }), 'IfcUnitaryEquipment', 'CRAH-A1'],
  ];
  it.each(ways)('%s', (_name, node, type, text) => {
    expect(one(node, el(type, text))).toBe(text);
  });

  it('reads the properties that hold a tag', () => {
    const e = el(BOARD, { Name: 'Switchboard:4000 A:882133', Tag: '882133', Mark: 'MSB-A' });
    const r = matchTags(doc([unit('U', 'ats', { tag: 'MSB-A' })]), [el(BOARD, 'Switchboard:4000 A:882134'), e]);
    expect(r.matches[0]).toMatchObject({ element: e.id, score: 1 });
    expect(r.matches[0]!.why).toBe('"Mark" reads "MSB-A", the same as the tag. The model also says it is a switchboard, panel or switch.');
  });

  const wrong: [string, Node, string, string][] = [
    ['another number', unit('CRAH1-A', 'load', { load: 'crah' }), 'IfcUnitaryEquipment', 'CRAH2-A'],
    ['another side', unit('XFMR-A', 'transformer'), XFMR, 'XFMR-B'],
    ['11 is not 1-1', unit('UPS-1-1', 'ups'), 'IfcElectricFlowStorageDevice', 'UPS-11'],
    ['1-2 is not 2-1', unit('LP-1-2', 'panel'), BOARD, 'LP-2-1'],
    ['a longer tag', unit('LP-1', 'panel'), BOARD, 'LP-1-3'],
    ['the source of the element', unit('ATS-1', 'ats'), BOARD, 'Panel EP-1, fed from ATS-1'],
    ['a door', unit('XFMR-1', 'transformer'), 'IfcDoor', 'XFMR-1'],
    ['a door that serves the room', unit('XFMR-1', 'transformer'), 'IfcDoor', 'Transformer 1 room door'],
    ['a cable', unit('MCC-1', 'ats'), 'IfcCableSegment', 'MCC-1'],
    ['the transformer of a panel', unit('LP-1A', 'panel'), XFMR, 'XFMR-LP-1A'],
    ['a pump is not a panel', unit('HP-1', 'panel'), 'IfcPump', 'HWP-1'],
    ['a storey with too little behind it', unit('A', 'panel'), BOARD, 'L2-A'],
    ['another panel on the storey', unit('LP-1', 'panel'), BOARD, 'L1-LP-2'],
    ['a storey the model does not confirm', unit('L2-LP-1', 'panel'), BOARD, 'LP-1'],
    ['a housekeeping pad', unit('GEN-1', 'generator'), PROXY, 'GEN-1 housekeeping pad'],
  ];
  it.each(wrong)('does not match %s', (_name, node, type, text) => {
    expect(one(node, el(type, text))).toBeNull();
  });
});

describe('a storey in the tag', () => {
  it('may be left out in the model when the element is on that storey', () => {
    const on = (level: string) => one(unit('L2-LP-1', 'panel'), el(BOARD, 'LP-1', { level }));
    expect(on('Level 02')).toBe('LP-1');
    expect(on('Level 3')).toBeNull();
    expect(on('Basement 2')).toBeNull();
  });
  it('stays a question when two storeys have the same tag', () => {
    const r = matchTags(doc([unit('LP-1', 'panel')]), [el(BOARD, 'L1-LP-1'), el(BOARD, 'L2-LP-1')]);
    expect(r.missing).toEqual(['LP-1']);
    expect(r.candidates['LP-1']).toHaveLength(2);
  });
  it('keeps each storey with its own panel', () => {
    const [a, b] = [el(BOARD, 'L1-LP-1'), el(BOARD, 'L2-LP-1')];
    const r = matchTags(doc([unit('L2-LP-1', 'panel'), unit('L1-LP-1', 'panel')]), [a, b]);
    expect(Object.fromEntries(r.matches.map((m) => [m.id, m.element]))).toEqual({ 'L1-LP-1': a.id, 'L2-LP-1': b.id });
  });
});

describe('the best set of matches', () => {
  it('uses an element once and prefers the exact tag', () => {
    const a = el(BOARD, 'LP-1');
    const b = el(BOARD, 'PNL-LP-01');
    const r = matchTags(doc([unit('A', 'panel', { tag: 'PNL-LP-1' }), unit('B', 'panel', { tag: 'LP-1' })]), [a, b]);
    expect(Object.fromEntries(r.matches.map((m) => [m.id, m.element]))).toEqual({ A: b.id, B: a.id });
  });
  it('lists what is missing and what else it could be', () => {
    const near = el(BOARD, 'MSB');
    const r = matchTags(doc([unit('MSB-A', 'panel'), unit('EP-9', 'panel')]), [near]);
    expect(r.matches).toEqual([]);
    expect(r.missing).toEqual(['MSB-A', 'EP-9']);
    expect(r.candidates['MSB-A']![0]).toMatchObject({ element: near.id });
    expect(r.candidates['EP-9']).toBeUndefined();
  });
  it('says so when two elements carry one tag', () => {
    const r = matchTags(doc([unit('LP-1', 'panel')]), [el(BOARD, 'LP-1'), el(BOARD, 'LP-1')]);
    expect(r.matches[0]!.why).toContain('2 elements carry this tag');
    expect(r.matches[0]!.score).toBeLessThan(0.9);
    expect(r.candidates['LP-1']).toHaveLength(1);
  });
  it('a clear tag wins over the wrong class', () => {
    const r = matchTags(doc([unit('XFMR-1', 'transformer')]), [el(BOARD, 'XFMR-1')]);
    expect(r.matches[0]!.why).toContain('But the model says it is a switchboard');
  });
  it('gives devices the lineup, and a modelled device its own element', () => {
    const model = sample('commercial-service');
    const msb = el(BOARD, 'Main Switchboard', { size: [3, 2.3, 0.6] });
    const f2 = el('IfcProtectiveDevice', 'F2', { center: [0.5, 1, 0.2], size: [0.2, 0.3, 0.1] });
    const far = el('IfcProtectiveDevice', 'F3', { center: [40, 1, 0], size: [0.2, 0.3, 0.1] });
    const gen = el('IfcElectricGenerator', 'Generator #1');
    const r = matchTags(model, [msb, f2, far, gen]);
    const of = (id: string) => r.matches.find((m) => m.id === id);
    expect(of('MSB')!.element).toBe(msb.id);
    expect(of('F1')).toMatchObject({ element: msb.id, via: 'MSB', why: 'Part of MSB.' });
    expect(of('F2')).toMatchObject({ element: f2.id });
    expect(of('F2')!.via).toBeUndefined();
    expect(of('F3')).toMatchObject({ element: msb.id, via: 'MSB' });
    expect(of('GCB-1')).toMatchObject({ element: gen.id, via: 'GEN-1' });
    expect(r.missing).toContain('ATS-1');
    expect(r.missing).not.toContain('F1');
  });
  it('keeps what a person chose and works around it', () => {
    const [a, b] = [el(BOARD, 'MSB'), el(PROXY, 'Panel 17')];
    const model = sample('commercial-service');
    const r = matchTags(model, [a, b], [{ id: 'MSB', element: b.id, score: 1, why: 'Chosen by hand.', confirmed: true }]);
    expect(r.matches.find((m) => m.id === 'MSB')).toMatchObject({ element: b.id, confirmed: true });
    expect(r.matches.find((m) => m.id === 'F1')).toMatchObject({ element: b.id, via: 'MSB', confirmed: true });
  });
  it('lets go of an element that was kept for a unit which is gone', () => {
    const a = el(BOARD, 'LP-1');
    const r = matchTags(doc([unit('LP-1', 'panel')]), [a], [{ id: 'OLD', element: a.id, score: 1, why: 'Chosen by hand.' }]);
    expect(r.matches).toMatchObject([{ id: 'LP-1', element: a.id }]);
    expect(r.missing).toEqual([]);
  });
  it('stays quick when a large one-line has next to nothing in the building', () => {
    const model = doc(Array.from({ length: 2000 }, (_, i) => unit(`LP-${i}`, 'panel')));
    for (const elements of [[], [el(BOARD, 'LP-7')]]) {
      const t = busy();
      expect(matchTags(model, elements).missing).toHaveLength(2000 - elements.length);
      expect(busy() - t).toBeLessThan(1000 * SLOW);
    }
  });
  it('stays quick on a large building', () => {
    const many = Array.from({ length: 20000 }, (_, i) => el(i % 3 ? 'IfcFlowTerminal' : 'IfcWall', { Name: `M_Fixture:Type ${i % 40}:${300000 + i}`, Mark: `L${i}` }));
    const t = busy();
    matchTags(sample('data-hall-2n'), many);
    expect(busy() - t).toBeLessThan(3000 * SLOW);
  });
});

describe('assign', () => {
  it('finds the best total, and leaves a row free when nothing fits', () => {
    const w = [
      [0.9, 0.8],
      [0.85, 0],
      [0, 0],
    ];
    expect(assign(3, 2, (i, j) => w[i]![j]!)).toEqual([1, 0, -1]);
    expect(assign(0, 0, () => 0)).toEqual([]);
  });
});
