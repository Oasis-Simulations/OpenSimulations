import { beforeAll, describe, expect, it } from 'vitest';
import { buildModel, type OneLine, type UnitSpec } from '@openline3d/core';
import { dryParts } from '../src/dry-transformer/model';
import { dryTransformerSpec, type DryProps } from '../src/dry-transformer/spec';
import { padmountParts } from '../src/padmount-transformer/model';
import { padmountTransformerSpec, type PadmountProps } from '../src/padmount-transformer/spec';
import { driveFacts, driveParts } from '../src/pump/model';
import { driveLayout } from '../src/pump/spec';
import { poleParts } from '../src/utility-service/model';
import { utilityServiceSpec, type UtilityProps } from '../src/utility-service/spec';
import { fakeCanvas, painted } from './canvas';

/** A plate prints what the document gives. What it does not give is not printed as a usual value. */
beforeAll(fakeCanvas);

const model = (nodes: object[], edges: [string, string][]) =>
  buildModel({
    schema: 'open-line-3d/1',
    id: 't',
    name: 't',
    hz: 60,
    origin: { kind: 'hand' },
    assemblies: [],
    nodes,
    edges: edges.map(([from, to]) => ({ id: `${from}>${to}`, from, to })),
    procedures: [],
    interlocks: [],
    automation: [],
  } as unknown as OneLine);
const print = (make: () => unknown): string => {
  painted.length = 0;
  make();
  expect(painted.length).toBeGreaterThan(0);
  return painted.join(' | ');
};
/** a voltage, a current, a power, a number of phases or a horsepower */
const VALUE = /\d\s?(?:k?V|VOLTS|A|kVA|kW|PH|HP)\b/;
const TRAFO = { id: 'T', type: 'transformer' };
const chain = (rating?: object, supply?: object) =>
  model(
    [
      { id: 'U', type: 'utility', ...(supply && { rating: supply }) },
      { ...TRAFO, ...(rating && { rating }) },
      { id: 'L', type: 'load' },
    ],
    [
      ['U', 'T'],
      ['T', 'L'],
    ],
  );
const props = <P>(spec: UnitSpec, m: ReturnType<typeof model>, id: string) => spec.resolve({ model: m, ids: [id] }).props as P;

describe('plates of a document without ratings', () => {
  it('of a dry transformer have no voltage and no power', () => {
    const said = print(() => dryParts(props<DryProps>(dryTransformerSpec, chain(), 'T'), 'T-bare-dry'));
    expect(said).toContain('T-bare-dry');
    expect(said).not.toMatch(VALUE);
    expect(said).toContain('Hazardous voltage');
  });
  it('of a substation transformer warn without a voltage', () => {
    const said = print(() => dryParts({ ...props<DryProps>(dryTransformerSpec, chain({ kva: 2000 }), 'T') }, 'T-bare-sub'));
    expect(said).toContain('2000 kVA');
    expect(said).not.toMatch(/\d\s?(?:k?V|A)\b/);
  });
  it('of a pad-mounted transformer have no voltage and no power', () => {
    const said = print(() => padmountParts(props<PadmountProps>(padmountTransformerSpec, chain(), 'T'), 'T-bare-pad'));
    expect(said).toContain('T-bare-pad');
    expect(said).not.toMatch(VALUE);
  });
  it('of a service pole have no voltage and no phases', () => {
    const said = print(() => poleParts(props<UtilityProps>(utilityServiceSpec, chain(), 'U'), 'U-bare'));
    expect(said).toContain('U-bare');
    expect(said).not.toMatch(VALUE);
  });
  it('of a pump motor have no horsepower, no frame and no phases', () => {
    const m = model(
      [
        { id: 'U', type: 'utility' },
        { id: 'L', type: 'load', load: 'pump', tag: 'P-bare' },
      ],
      [['U', 'L']],
    );
    const said = print(() => driveParts(driveLayout(m, 'L'), driveFacts(m, 'L')));
    expect(said).not.toMatch(VALUE);
    expect(said).not.toMatch(/\b(?:HP|Frame|Phase)\b/);
  });
});

describe('plates of a document with ratings', () => {
  const full = { v: 13800, vSecondary: 480, kva: 1500 };
  it.each([
    ['a dry transformer', () => dryParts(props<DryProps>(dryTransformerSpec, chain(full, { v: 13800 }), 'T'), 'T-full')],
    ['a pad-mounted transformer', () => padmountParts(props<PadmountProps>(padmountTransformerSpec, chain(full, { v: 13800 }), 'T'), 'T-full')],
  ])('of %s have both voltages and the power', (_, make) => {
    const said = print(make);
    expect(said).toContain('1500 kVA');
    expect(said).toContain('13.8 kV - 480 V');
  });
  it('of a pump motor have the load of the document', () => {
    const m = model(
      [
        { id: 'U', type: 'utility', rating: { v: 480, phases: 3 } },
        { id: 'L', type: 'load', load: 'pump', tag: 'P-full', rating: { kw: 30, v: 480, phases: 3 } },
      ],
      [['U', 'L']],
    );
    const said = print(() => driveParts(driveLayout(m, 'L'), driveFacts(m, 'L')));
    expect(said).toContain('30 kW');
    expect(said).not.toMatch(/\bHP\b/);
  });
});
