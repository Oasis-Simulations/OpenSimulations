import { describe, expect, it } from 'vitest';
import { buildModel, parseOneLine, type OneLineNode } from '@openline3d/core';
import { commandsIn } from '../src/app/commands';
import { find, findables } from '../src/app/search';
import { blankDocument } from '../src/doc/blank';

const plant = (loads: Partial<OneLineNode>[]) => {
  const r = parseOneLine({
    ...blankDocument(),
    assemblies: [],
    nodes: [{ id: 'U', type: 'utility' }, { id: 'MSB', type: 'bus' }, ...loads.map((l, i) => ({ id: `L${i + 1}`, type: 'load', ...l }))],
    edges: [{ from: 'U', to: 'MSB' }, ...loads.map((_, i) => ({ from: 'MSB', to: `L${i + 1}` }))],
  });
  if (!r.ok) throw new Error(r.issues.map((i) => i.text).join(' '));
  return findables(buildModel(r.doc));
};

describe('the field that finds a tag', () => {
  it('tells nine pumps on one bus apart, and finds each of them', () => {
    const all = plant(Array.from({ length: 9 }, () => ({ tag: 'PUMP' })));
    const pumps = find(all, 'pump');
    expect(new Set(pumps.map((x) => x.what)).size).toBe(9);
    for (const x of pumps) expect(find(all, x.id)[0]!.id).toBe(x.id);
  });
  it('knows the letters of every script', () => {
    const all = plant([{ tag: '泵' }, { tag: 'ПН-1' }, { tag: 'ЩР-1' }]);
    expect(find(all, '泵').map((x) => x.id)).toEqual(['L1']);
    expect(find(all, 'пн1').map((x) => x.id)).toEqual(['L2']);
  });
  it('does not mind dashes and blanks', () => {
    expect(find(plant([{ tag: 'CRAH-01 A' }]), 'crah01a').map((x) => x.id)).toEqual(['L1']);
    expect(find(plant([]), '--')).toEqual([]);
  });
});

describe('the commands in an address', () => {
  it('are read as the plant takes them', () => {
    expect(commandsIn('switch.set:52-M-A:open;utility.set:U:false;utility.set:U;load.set:L:12.5;gen.start:G').map((c) => c.ok && c.command)).toEqual([
      { cmd: 'switch.set', id: '52-M-A', to: 'open' },
      { cmd: 'utility.set', id: 'U', on: false },
      { cmd: 'utility.set', id: 'U', on: true },
      { cmd: 'load.set', id: 'L', kw: 12.5 },
      { cmd: 'gen.start', id: 'G' },
    ]);
    expect(commandsIn(null)).toEqual([]);
  });
  it.each([
    'switch.set:A:bogus',
    'switch.set:A',
    'switch.open:A',
    'switch.trip',
    'gen.start:G:now',
    'load.set:L:',
    'load.set:L:x',
    'utility.set:U:off',
    'ups.set:U:open',
    'toString:A',
  ])('%s is refused, and never reaches the plant', (text) => {
    expect(commandsIn(text)).toEqual([{ ok: false, error: expect.stringContaining(text) }]);
  });
});
