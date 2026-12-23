import { describe, expect, it } from 'vitest';
import { asTag, cable, hint, isTypeWord, longBusLabel, read, tagDoubt } from '../src/grammar';

const rated: [string, Record<string, number>][] = [
  ['480V', { v: 480 }],
  ['13.8 kV', { v: 13800 }],
  ['13.8KV-480Y/277V', { v: 13800, vSecondary: 480, phases: 3, wires: 4 }],
  ['13.8 kV - 480 V', { v: 13800, vSecondary: 480 }],
  ['12.47kV–208Y/120V', { v: 12470, vSecondary: 208, phases: 3, wires: 4 }],
  ['480-208Y/120V', { v: 480, vSecondary: 208, phases: 3, wires: 4 }],
  ['480V Δ - 208Y/120V', { v: 480, vSecondary: 208, phases: 3, wires: 4 }],
  ['12.47KV/120V', { v: 12470, vSecondary: 120 }],
  ['13.8-4.16KV', { v: 13800, vSecondary: 4160 }],
  ['12.47kV/7.2kV', { v: 12470 }],
  ['277/480V, 3-phase, 4-wire', { v: 480, phases: 3, wires: 4 }],
  ['480Y/277V, 3Ø, 4W, 60HZ', { v: 480, phases: 3, wires: 4, hz: 60 }],
  ['120/240V, 1PH, 3W', { v: 240, phases: 1, wires: 3 }],
  ['1600AF/1200AT', { frameA: 1600, a: 1200 }],
  ['1600AF / 1600AT, 100%', { a: 1600 }],
  ['4000 A', { a: 4000 }],
  ['4,000 A', { a: 4000 }],
  ['400A/3P', { a: 400, poles: 3 }],
  ['3P-400A', { a: 400, poles: 3 }],
  ['225/3', { a: 225, poles: 3 }],
  ['200AS/150AF', { frameA: 200, a: 150 }],
  ['2500A. FRAME', { a: 2500 }],
  ['65kAIC', { ka: 65 }],
  ['65,000 A.I.C.', { ka: 65 }],
  ['42K AIC', { ka: 42 }],
  ['25 KAIC BRACING', { ka: 25 }],
  ['2500 KVA', { kva: 2500 }],
  ['2.5 MVA', { kva: 2500 }],
  ['1000/1333 KVA', { kva: 1000 }],
  ['5.75% Z', { zPct: 5.75 }],
  ['%Z=5.75', { zPct: 5.75 }],
  ['Z = 5.75%', { zPct: 5.75 }],
  ['2000kW, 0.8PF, 480/277V, 3PH, 4W', { kw: 2000, pf: 0.8, v: 480, phases: 3, wires: 4 }],
  ['480Y/277 V, 3PH, 3W', { v: 480, phases: 3, wires: 3 }],
  // a kVA number never ends up as kW, and the power factor is its own number
  ['500 kVA', { kva: 500 }],
  ['500 kVA, 400 kW', { kva: 500, kw: 400 }],
  ['320 kVA, 415 V, 0.8 PF', { kva: 320, v: 415, pf: 0.8 }],
  ['PF = 0.85', { pf: 0.85 }],
  ['90% PF', { pf: 0.9 }],
  ['cos phi 0.9', { pf: 0.9 }],
  ['28 A, 480 V, 50 Hz', { a: 28, v: 480, hz: 50 }],
  ['75 kVAr', {}],
  ['1200A, 5 KV, 60 KVBIL, 50 KA RMS SYM. BRACING', { a: 1200, v: 5000, ka: 50 }],
];

describe('ratings', () => {
  it.each(rated)('%s', (s, want) => expect(read(s).rating).toEqual(want));
  it('sees a normally open device and a current transformer ratio', () => {
    expect(read('N.O.').normal).toBe('open');
    expect(read('1200A N.O.').rating).toEqual({ a: 1200 });
    expect(read('NORMALLY CLOSED').normal).toBe('closed');
    expect(read('1200/5')).toMatchObject({ ct: true, rating: {} });
  });
  it('reads horsepower and leaves the rest alone', () => {
    expect(read('200 HP').hp).toBe(200);
    expect(read('PUMP 3 OF 4 AT 12 FEET').rating).toEqual({});
  });
  it('does not take a tag apart', () => {
    for (const t of ['52-M-A', 'CB101', 'T-480', 'MSB-2']) expect(read(t).rating).toEqual({});
  });
});

describe('cable text', () => {
  it.each([
    ['4 sets 4#600 kcmil', { sets: 4, count: 4, size: '#600KCMIL' }],
    ['(4) 4#500 MCM, #4/0G, 4"C', { sets: 4, count: 4, size: '#500MCM' }],
    ['3-1/C #4/0 AWG 15kV', { count: 3, size: '#4/0' }],
    ['3 #2/0 + 1 #6 GND IN 2" C', { count: 3, size: '#2/0' }],
    ['4 #6 & 1 #10 GND IN 1" C.', { count: 4, size: '#6' }],
    ['2Sets:3:750mcm-2-4"C', { sets: 2, size: '750MCM' }],
  ])('%s', (s, want) => expect(cable(s)).toMatchObject(want));
  it.each(['#3', 'PUMP #1', '480V', 'CB-101', '1600AF/1200AT', 'NOTE 4'])('%s is not cable', (s) => expect(cable(s)).toBeNull());
});

describe('tags', () => {
  it.each(['CB601', 'M08-BKR-109A', '52-M-A', 'T-1', 'ATS1-A', 'MSB-A', 'PANEL 801', 'MVS bus 1', 'Transformer 1', 'XFMR-B'])('%s', (s) =>
    expect(asTag(s).sure).toBeGreaterThan(0.55),
  );
  it.each(['480V', '1600AF/1200AT', 'SEE NOTE 4', '4 sets 4#600 kcmil', '3P', 'N.O.', '65kA', '(PROVIDED BY OTHERS)'])('%s is not one', (s) =>
    expect(asTag(s).sure).toBeLessThan(0.3),
  );
  it.each(['480Y/277 V, 3PH, 4W', '480Y/277', '208GY/120V', 'Dyn11', 'YNd1', 'TECK 90', 'RW90', 'XHHW-2'])('%s is a system or a cable, not a tag', (s) =>
    expect(asTag(s).sure).toBe(0),
  );
  it.each(['MCCB TP', 'ACB 500 A, 4P, EDO', 'VCB 630 A, 11 kV', '3P MCCB', 'BREAKER', 'TRANSFORMER', 'LBS', 'MCB TPN'])('%s says what it is, not which one', (s) =>
    expect(isTypeWord(s)).toBe(true),
  );
  it.each(['CB-1', 'ACB1', 'MCCB-3', '52-M', 'GCB', 'DM', 'MAIN NO.1', 'Q_TX2 (ACB)', 'LT', 'MAIN'])('%s says which one', (s) => expect(isTypeWord(s)).toBe(false));
  it.each([
    '3Ø, 4W',
    '1PH 3W',
    '12.47Y/7.2',
    '34.5Y/19.9 KV',
    '480-VOLT',
    '11 kV BUS',
    '2500AAF',
    '800AS/800AF (ELEV)',
    '20 20A',
    '# PANELS 9 EA',
    'WALL',
    'FINISHED GRADE',
    'MOUNT TRANSFORMER',
    'PUMP MANUFACTURER',
    '5 = 400A',
  ])('%s is a size, a place or a note, not a tag', (s) => expect(asTag(s).sure).toBeLessThan(0.3));
  it.each(['MSB-A', 'LP3', '1L4', 'T-1', 'WR1', 'M08-BKR-109A', 'PANEL LC', 'GCB', 'Main switchboard B', 'TX-A'])('%s has the shape of a tag', (s) =>
    expect(tagDoubt(s)).toBeNull(),
  );
  it.each(['MAIN', 'NATURAL GAS GENERATOR', 'INVERTER', '1-0189F-E0004-001', 'CB-9 CB-10 CB-11', 'GEN'])('%s may be no tag', (s) => expect(tagDoubt(s)).not.toBeNull());
  it('drops what stands around a tag', () => {
    expect(asTag('(E)P-1').tag).toBe('P-1');
    expect(asTag('CB101:').tag).toBe('CB101');
    expect(asTag('PANEL "L"').tag).toBe('PANEL L');
    expect(asTag("'PP1'").tag).toBe('PP1');
    expect(asTag('E P-5').tag).toBe('P-5');
    expect(asTag('MSB 2000A 480V').tag).toBe('MSB');
  });
  it.each([
    ['ATS-1', 'ats'],
    ['T620', 'transformer'],
    ['AUTOMATIC TRANSFER SWITCH', 'ats'],
    ['UPS-A', 'ups'],
    ['LP-1', 'panel'],
    ['PUMP CONTROL PANEL', 'panel'],
    ['CRAH1-A', 'load'],
    ['PUGET UTILITY FEEDER 1', 'utility'],
    ['MCC-1', 'bus'],
  ])('%s names a %s', (s, type) => expect(hint(s)?.type).toBe(type));
});

describe('words of other offices and languages', () => {
  it.each([
    ['POINT OF DELIVERY', 'utility'],
    ['MAIN SUPPLY', 'utility'],
    ['ACOMETIDA', 'utility'],
    ['TABLERO TD-01', 'panel'],
    ['QUADRO GERAL', 'panel'],
    ['TRAFO 1', 'transformer'],
    ['BI-FUEL', 'generator'],
    ['INVERTER', 'ups'],
    ['DISJUNTOR GERAL', 'breaker'],
    ['BOMBA 2', 'load'],
    ['SOCKETS', 'load'],
  ])('%s', (s, type) => expect(hint(s)?.type).toBe(type));
  it('a supply fan is no supply', () => expect(hint('SUPPLY FAN')?.type).not.toBe('utility'));
});

it('finds the name of a bus in a line that says everything about it', () => {
  const s = 'MAIN LT PANEL (MLTP): 415 V, 3-ph 4-wire, 50 Hz, 800 A Al busbar, 25 kA for 1 s | Building MD 182 kVA, fault level 9.7 kA';
  expect(longBusLabel(s)).toEqual({ name: 'MAIN LT PANEL (MLTP)', tag: 'MLTP' });
  expect(read(s).rating).toMatchObject({ v: 415, a: 800, ka: 25, hz: 50 });
  expect(longBusLabel('SWITCHGEAR NOTES: PROVIDE 480 V METERING PER SPECIFICATION')).toBeNull();
});
