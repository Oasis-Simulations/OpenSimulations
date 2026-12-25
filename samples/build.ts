/**
 * Writes the sample one-lines. They are invented plants, sized the way real ones are, and are
 * not drawings of any site. Run `pnpm samples` after a change; CI checks that the JSON is current.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildModel, parseOneLine, SCHEMA_ID, type ExpectState, type OneLineInput } from '../packages/core/src/index';

type Node = OneLineInput['nodes'][number];
type Edge = OneLineInput['edges'][number];
type Asm = NonNullable<OneLineInput['assemblies']>[number];

class Sheet {
  nodes: Node[] = [];
  edges: Edge[] = [];
  assemblies: Asm[] = [];
  node(id: string, type: Node['type'], rest: Omit<Node, 'id' | 'type'> = {}) {
    this.nodes.push({ id, type, ...rest });
    return id;
  }
  asm(id: string, kind: Asm['kind'], rest: Omit<Asm, 'id' | 'kind'> = {}) {
    this.assemblies.push({ id, kind, ...rest });
    return id;
  }
  /** Connect ids in order, supply first. `to:port` lands on a named input. */
  run(...ids: string[]) {
    for (let i = 1; i < ids.length; i++) this.link(ids[i - 1]!, ids[i]!);
    return this;
  }
  link(from: string, to: string, rest: Omit<Edge, 'id' | 'from' | 'to'> = {}) {
    const [node, port] = to.split(':') as [string, Edge['port']?];
    const src = from.split(':')[0]!;
    this.edges.push({ id: `${src}>${node}${port ? `:${port}` : ''}`, from: src, to: node, ...(port ? { port } : {}), ...rest });
    return this;
  }
  breaker(id: string, into: string, a: number, rest: Omit<Node, 'id' | 'type'> = {}) {
    const { rating, ...more } = rest;
    return this.node(id, 'breaker', { in: into, rating: { a, poles: 3, ...rating }, ...more });
  }
}

// ---------------------------------------------------------------- 1. 2N data hall

function dataHall(): OneLineInput {
  const s = new Sheet();
  for (const S of ['A', 'B'] as const) {
    const side = { side: S };
    const t = (x: string) => `${x}-${S}`;
    s.node(t('UTIL'), 'utility', { ...side, name: `Utility feeder ${S}`, rating: { v: 13800, ka: 25 } });
    s.node(t('XFMR'), 'transformer', { ...side, name: 'Pad-mounted transformer', rating: { v: 13800, vSecondary: 480, kva: 2500, zPct: 5.75 } });

    s.asm(t('MSB'), 'lv-switchgear', { ...side, name: `Main switchgear ${S}`, rating: { v: 480, a: 4000, ka: 65 } });
    s.breaker(t('52-M'), t('MSB'), 4000, { role: 'main' });
    s.node(t('MSB-BUS'), 'bus', { in: t('MSB'), tag: t('MSB'), rating: { v: 480, a: 4000, ka: 65 } });
    s.breaker(t('52-F1'), t('MSB'), 2000, { role: 'feeder', name: `To ${t('ATS1')}, critical load` });
    s.breaker(t('52-F2'), t('MSB'), 1200, { role: 'feeder', name: `To ${t('ATS2')}, cooling load` });
    s.breaker(t('52-F3'), t('MSB'), 800, { role: 'feeder', normal: 'open', name: 'Spare' });
    s.run(t('UTIL'), t('XFMR'), t('52-M'), t('MSB-BUS'));
    s.link(t('MSB-BUS'), t('52-F1')).link(t('MSB-BUS'), t('52-F2')).link(t('MSB-BUS'), t('52-F3'));

    s.node(t('GEN'), 'generator', { ...side, name: 'Standby diesel generator', rating: { v: 480, kw: 2000, kva: 2500, pf: 0.8 } });
    s.asm(t('GSB'), 'switchboard', { ...side, name: `Generator switchboard ${S}`, rating: { v: 480, a: 3000, ka: 65 } });
    s.breaker(t('52-G'), t('GSB'), 3000, { role: 'generator' });
    s.node(t('GSB-BUS'), 'bus', { in: t('GSB'), tag: t('GSB'), rating: { v: 480, a: 3000, ka: 65 } });
    s.breaker(t('52-G1'), t('GSB'), 2000, { role: 'feeder', name: `To ${t('ATS1')}` });
    s.breaker(t('52-G2'), t('GSB'), 1200, { role: 'feeder', name: `To ${t('ATS2')}` });
    s.run(t('GEN'), t('52-G'), t('GSB-BUS'), t('52-G1'), `${t('ATS1')}:emergency`);
    s.run(t('GSB-BUS'), t('52-G2'), `${t('ATS2')}:emergency`);

    s.node(t('ATS1'), 'ats', { ...side, name: 'Transfer switch, critical load', rating: { v: 480, a: 2000, poles: 4 } });
    s.node(t('ATS2'), 'ats', { ...side, name: 'Transfer switch, cooling load', rating: { v: 480, a: 1200, poles: 4 } });
    s.run(t('52-F1'), `${t('ATS1')}:normal`).run(t('52-F2'), `${t('ATS2')}:normal`);

    s.asm(t('USB'), 'switchboard', { ...side, name: `UPS input switchboard ${S}`, rating: { v: 480, a: 2000, ka: 65 } });
    s.breaker(t('UIM'), t('USB'), 2000, { role: 'main' });
    s.node(t('USB-BUS'), 'bus', { in: t('USB'), tag: t('USB'), rating: { v: 480, a: 2000, ka: 65 } });
    s.breaker(t('UIB'), t('USB'), 1200, { role: 'feeder', name: 'UPS input' });
    s.breaker(t('SBB'), t('USB'), 1200, { role: 'feeder', name: 'UPS static bypass input' });
    s.breaker(t('MBF'), t('USB'), 1200, { role: 'feeder', name: 'Maintenance bypass feeder' });
    s.run(t('ATS1'), t('UIM'), t('USB-BUS'), t('UIB'), `${t('UPS')}:input`);
    s.run(t('USB-BUS'), t('SBB'), `${t('UPS')}:bypass`);

    s.node(t('UPS'), 'ups', { ...side, name: 'Double-conversion UPS', rating: { v: 480, kva: 750, kw: 750 }, params: { runtimeMin: 5 } });
    s.node(t('BAT'), 'battery', { ...side, name: 'Battery cabinets, 5 minutes at full load', params: { cabinets: 4 } });
    s.node(t('BCB'), 'breaker', { ...side, role: 'battery', name: 'Battery breaker', rating: { a: 1600 } });
    s.run(t('BAT'), t('BCB'), `${t('UPS')}:dc`);

    s.asm(t('MBC'), 'bypass-cabinet', { ...side, name: `Maintenance bypass and UPS output ${S}`, rating: { v: 480, a: 1200, ka: 65 } });
    s.breaker(t('MIB'), t('MBC'), 1200, { role: 'isolation', name: 'UPS output isolation' });
    s.breaker(t('MBB'), t('MBC'), 1200, { role: 'bypass', normal: 'open', name: 'Maintenance bypass' });
    s.node(t('UDB'), 'bus', { in: t('MBC'), tag: t('UDB'), rating: { v: 480, a: 1200, ka: 65 } });
    s.breaker(t('52-P1'), t('MBC'), 400, { role: 'feeder', name: `To ${t('PDU1')}` });
    s.breaker(t('52-P2'), t('MBC'), 400, { role: 'feeder', name: `To ${t('PDU2')}` });
    s.run(t('UPS'), t('MIB'), t('UDB')).run(t('MBF'), t('MBB'), t('UDB')).run(t('USB-BUS'), t('MBF'));

    for (const k of [1, 2]) {
      s.node(t(`PDU${k}`), 'pdu', { ...side, name: 'Power distribution unit', rating: { v: 480, vSecondary: 415, kva: 300 } });
      s.node(t(`RPP${k}`), 'panel', { ...side, name: 'Remote power panel', rating: { v: 415, a: 400 }, params: { rpp: true } });
      s.run(t('UDB'), t(`52-P${k}`), t(`PDU${k}`), t(`RPP${k}`));
      for (const r of k === 1 ? [1, 2] : [3, 4]) s.link(t(`RPP${k}`), `ROW${r}:feed${S}`);
    }

    s.asm(t('MDP'), 'switchboard', { ...side, name: `Cooling switchboard ${S}`, rating: { v: 480, a: 1200, ka: 65 } });
    s.breaker(t('MDM'), t('MDP'), 1200, { role: 'main' });
    s.node(t('MDP-BUS'), 'bus', { in: t('MDP'), tag: t('MDP'), rating: { v: 480, a: 1200, ka: 65 } });
    s.run(t('ATS2'), t('MDM'), t('MDP-BUS'));
    const cool: [string, 'chiller' | 'pump' | 'crah', number, number, string][] = [
      ['CH', 'chiller', 280, 600, 'Water-cooled chiller'],
      ['CHWP', 'pump', 37, 100, 'Chilled water pump'],
      ['CRAH1', 'crah', 7.5, 30, 'Computer room air handler'],
      ['CRAH2', 'crah', 7.5, 30, 'Computer room air handler'],
    ];
    cool.forEach(([x, load, kw, a, name], i) => {
      s.breaker(t(`MD${i + 1}`), t('MDP'), a, { role: 'feeder', name: `To ${t(x)}` });
      s.node(t(x), 'load', { ...side, load, name, rating: { v: 480, kw } });
      s.run(t('MDP-BUS'), t(`MD${i + 1}`), t(x));
    });
  }
  for (const r of [1, 2, 3, 4]) s.node(`ROW${r}`, 'load', { load: 'rack-row', name: `Rack row ${r}, two cords per server`, rating: { v: 415, kw: 105 }, params: { racks: 10 } });

  type Expect = { id: string; state: ExpectState };
  const step = (id: string, target: string, title: string, note?: string, expect?: Expect, ...also: Expect[]) => ({
    id,
    target,
    title,
    ...(note ? { note } : {}),
    ...(expect ? { expect } : {}),
    ...(also.length ? { also } : {}),
  });
  return {
    schema: SCHEMA_ID,
    id: 'data-hall-2n',
    name: 'Data hall, 2N power',
    description: 'Two complete power paths, A and B. Every rack row has a cord on each. Either path can carry the full load.',
    drawing: { number: 'E-601', revision: '0', by: 'Sample drawing', notes: ['Invented plant for demonstration. Not a drawing of any site.'] },
    origin: { kind: 'sample' },
    assemblies: s.assemblies,
    nodes: s.nodes,
    edges: s.edges,
    procedures: [
      {
        id: 'walk-a',
        title: 'Follow the A path from utility to rack',
        source: 'Sample tour',
        steps: [
          step('1', 'XFMR-A', 'Utility power arrives at 13.8 kV', 'The pad-mounted transformer brings it down to 480 V.', { id: 'XFMR-A', state: 'energized' }),
          step('2', '52-M-A', 'Main breaker of switchgear A', 'Everything on the A path hangs on this breaker in normal operation.', { id: '52-M-A', state: 'closed' }),
          step('3', 'ATS1-A', 'Transfer switch for the critical load', 'It picks utility while utility is good, and calls for the generator when it is not.', {
            id: 'ATS1-A',
            state: 'on-normal',
          }),
          step('4', 'UPS-A', 'UPS A', 'It carries the racks from its batteries while the generator starts.', { id: 'UPS-A', state: 'energized' }),
          step('5', 'PDU1-A', 'Power distribution unit', 'Transforms 480 V to 415 V for the racks.', { id: 'PDU1-A', state: 'energized' }),
          step('6', 'ROW1', 'Rack row 1', 'One cord from RPP1-A, one from RPP1-B.', { id: 'ROW1', state: 'energized' }),
        ],
      },
      {
        id: 'ups-a-mbp',
        title: 'UPS A to maintenance bypass',
        source: 'Example only. Use your own approved method of procedure.',
        steps: [
          step('1', 'UPS-A', 'Look at the UPS and confirm that it carries the load', undefined, { id: 'UPS-A', state: 'on-inverter' }),
          step('2', 'SBB-A', 'Static bypass input is closed', undefined, { id: 'SBB-A', state: 'closed' }),
          step('3', 'UPS-A', 'Set the UPS to static bypass', 'Select UPS-A and press "Set to bypass" in the panel below the drawing.', { id: 'UPS-A', state: 'on-bypass' }),
          step('4', 'MBF-A', 'Bypass feeder is closed', undefined, { id: 'MBF-A', state: 'closed' }),
          step('5', 'MBB-A', 'Close the maintenance bypass breaker', undefined, { id: 'MBB-A', state: 'closed' }, { id: 'UPS-A', state: 'on-bypass' }),
          step('6', 'MIB-A', 'Open the UPS output isolation breaker', undefined, { id: 'MIB-A', state: 'open' }, { id: 'MBB-A', state: 'closed' }),
          step(
            '7',
            'UDB-A',
            'The output bus is still live, now through the bypass',
            undefined,
            { id: 'UDB-A', state: 'energized' },
            { id: 'MBB-A', state: 'closed' },
            { id: 'MIB-A', state: 'open' },
          ),
        ],
      },
    ],
  };
}

// ---------------------------------------------------------------- 2. commercial building

function commercial(): OneLineInput {
  const s = new Sheet();
  s.node('UTIL', 'utility', { name: 'Utility service', rating: { v: 12470, ka: 12 } });
  s.node('T-1', 'transformer', { name: 'Utility pad-mounted transformer', rating: { v: 12470, vSecondary: 480, kva: 1000, zPct: 5.75 } });
  s.asm('MSB', 'switchboard', { name: 'Main switchboard', rating: { v: 480, a: 1600, ka: 65 } });
  s.breaker('M1', 'MSB', 1600, { role: 'main' });
  s.node('MSB-BUS', 'bus', { in: 'MSB', tag: 'MSB', rating: { v: 480, a: 1600, ka: 65 } });
  s.run('UTIL', 'T-1', 'M1', 'MSB-BUS');
  const feeders: [string, number, string][] = [
    ['F1', 400, 'Mechanical panel'],
    ['F2', 225, 'Lighting panel'],
    ['F3', 200, 'Receptacle transformer'],
    ['F4', 100, 'Emergency transfer switch, normal side'],
    ['F7', 250, 'Standby transfer switch, normal side'],
    ['F5', 200, 'Vehicle chargers'],
    ['F6', 200, 'Spare'],
  ];
  for (const [id, a, name] of feeders) {
    s.breaker(id, 'MSB', a, { role: 'feeder', name, ...(id === 'F6' ? { normal: 'open' as const } : {}) });
    s.link('MSB-BUS', id);
  }
  s.node('MP-1', 'panel', { name: 'Mechanical panel', rating: { v: 480, a: 400 } });
  s.node('RTU-1', 'load', { load: 'generic', name: 'Rooftop unit 1', rating: { v: 480, kw: 45 }, params: { where: 'roof' } });
  s.node('RTU-2', 'load', { load: 'generic', name: 'Rooftop unit 2', rating: { v: 480, kw: 45 }, params: { where: 'roof' } });
  s.node('HWP-1', 'load', { load: 'pump', name: 'Hot water pump', rating: { v: 480, kw: 11 } });
  s.run('F1', 'MP-1', 'RTU-1').run('MP-1', 'RTU-2').run('MP-1', 'HWP-1');
  s.node('HP-1', 'panel', { name: 'Lighting panel', rating: { v: 480, a: 225 } });
  s.node('LTG', 'load', { load: 'lighting', name: 'House lighting, 277 V', rating: { v: 480, kw: 60 } });
  s.run('F2', 'HP-1', 'LTG');
  s.node('T-2', 'transformer', { name: 'Dry-type transformer', rating: { v: 480, vSecondary: 208, kva: 112.5, zPct: 4.5 } });
  s.node('LP-1', 'panel', { name: 'Receptacle panel', rating: { v: 208, a: 400 } });
  s.node('RCPT', 'load', { load: 'generic', name: 'Receptacles and small equipment', rating: { v: 208, kw: 55 } });
  s.run('F3', 'T-2', 'LP-1', 'RCPT');
  s.node('EV-1', 'load', { load: 'ev-charger', name: 'Vehicle chargers', rating: { v: 480, kw: 100 } });
  s.run('F5', 'EV-1');
  s.node('GEN-1', 'generator', { name: 'Standby diesel generator', rating: { v: 480, kw: 200, kva: 250, pf: 0.8 } });
  // emergency lighting has a transfer switch and a panel of its own; elevator and ejector stand by on another
  s.node('GCB-1', 'breaker', { role: 'generator', name: 'Generator breaker, emergency', rating: { a: 100, poles: 3 } });
  s.node('GCB-2', 'breaker', { role: 'generator', name: 'Generator breaker, standby', rating: { a: 250, poles: 3 } });
  s.node('ATS-1', 'ats', { name: 'Emergency transfer switch', rating: { v: 480, a: 100, poles: 4 } });
  s.node('ATS-2', 'ats', { name: 'Standby transfer switch', rating: { v: 480, a: 260, poles: 4 } });
  s.run('GEN-1', 'GCB-1', 'ATS-1:emergency').run('F4', 'ATS-1:normal');
  s.run('GEN-1', 'GCB-2', 'ATS-2:emergency').run('F7', 'ATS-2:normal');
  s.node('EP-1', 'panel', { name: 'Emergency panel', rating: { v: 480, a: 100 } });
  s.node('ELTG', 'load', { load: 'lighting', name: 'Exit and egress lighting', rating: { v: 480, kw: 12 } });
  s.run('ATS-1', 'EP-1', 'ELTG');
  s.asm('SP-1', 'panelboard', { name: 'Standby panel', rating: { v: 480, a: 250, ka: 35 } });
  s.breaker('SPM', 'SP-1', 250, { role: 'main' });
  s.node('SP-1-BUS', 'bus', { in: 'SP-1', tag: 'SP-1', rating: { v: 480, a: 250, ka: 35 } });
  s.breaker('S1', 'SP-1', 100, { role: 'feeder', name: 'To ELV-1' });
  s.breaker('S2', 'SP-1', 20, { role: 'feeder', name: 'To SEP-1' });
  s.breaker('S3', 'SP-1', 60, { role: 'feeder', normal: 'open', name: 'Spare' });
  s.node('ELV-1', 'load', { load: 'elevator', name: 'Elevator', rating: { v: 480, kw: 30 } });
  s.node('SEP-1', 'load', { load: 'pump', name: 'Sewage ejector pump', rating: { v: 480, kw: 7.5 } });
  s.run('ATS-2', 'SPM', 'SP-1-BUS', 'S1', 'ELV-1').run('SP-1-BUS', 'S2', 'SEP-1').link('SP-1-BUS', 'S3');
  return {
    schema: SCHEMA_ID,
    id: 'commercial-service',
    name: 'Office building, 480 V service',
    description:
      'One utility service, one switchboard, a generator behind two transfer switches, one for emergency lighting and one for standby loads, and a 208 V panel behind a dry-type transformer.',
    drawing: { number: 'E-001', revision: '0', by: 'Sample drawing', notes: ['Invented building for demonstration. Not a drawing of any site.'] },
    origin: { kind: 'sample' },
    assemblies: s.assemblies,
    nodes: s.nodes,
    edges: s.edges,
    procedures: [
      {
        id: 'service-walk',
        title: 'Walk the service from the street to the last panel',
        source: 'Sample tour',
        steps: [
          { id: '1', target: 'T-1', title: 'Utility transformer', note: '12.47 kV in, 480 V out.', expect: { id: 'T-1', state: 'energized' } },
          { id: '2', target: 'M1', title: 'Main breaker of the switchboard', expect: { id: 'M1', state: 'closed' } },
          {
            id: '3',
            target: 'ATS-1',
            title: 'Emergency transfer switch',
            note: 'Its load side feeds nothing but the emergency lighting panel.',
            expect: { id: 'ATS-1', state: 'on-normal' },
          },
          { id: '4', target: 'GEN-1', title: 'Generator', note: 'It stands still until a transfer switch calls for it.', expect: { id: 'GEN-1', state: 'dead' } },
          { id: '5', target: 'LP-1', title: 'Receptacle panel, 208 V', expect: { id: 'LP-1', state: 'energized' } },
        ],
      },
    ],
  };
}

// ---------------------------------------------------------------- 3. industrial, medium voltage

function industrial(): OneLineInput {
  const s = new Sheet();
  s.asm('MVS', 'mv-switchgear', { name: 'Medium-voltage switchgear', rating: { v: 13800, a: 1200, ka: 25 } });
  for (const k of [1, 2]) {
    s.node(`UTIL-${k}`, 'utility', { side: String(k), name: `Utility line ${k}`, rating: { v: 13800, ka: 20 } });
    s.breaker(`52-M${k}`, 'MVS', 1200, { role: 'main', side: String(k) });
    s.node(`MVS-BUS${k}`, 'bus', { in: 'MVS', tag: `MVS bus ${k}`, side: String(k), rating: { v: 13800, a: 1200, ka: 25 } });
    s.breaker(`52-F${k}1`, 'MVS', 1200, { role: 'feeder', side: String(k), name: `To TX-${k}` });
    s.breaker(`52-F${k}2`, 'MVS', 1200, { role: 'feeder', side: String(k), normal: 'open', name: 'Spare' });
    s.run(`UTIL-${k}`, `52-M${k}`, `MVS-BUS${k}`, `52-F${k}1`, `TX-${k}`).link(`MVS-BUS${k}`, `52-F${k}2`);
    s.node(`TX-${k}`, 'transformer', {
      side: String(k),
      name: 'Substation transformer, cast coil',
      rating: { v: 13800, vSecondary: 480, kva: 1500, zPct: 5.75 },
      params: { indoor: true },
    });
  }
  s.breaker('52-T', 'MVS', 1200, { role: 'tie', normal: 'open' });
  s.run('MVS-BUS1', '52-T', 'MVS-BUS2');
  s.asm('USS', 'lv-switchgear', { name: 'Unit substation switchgear', rating: { v: 480, a: 2000, ka: 65 } });
  const load: Record<number, [string, 'pump' | 'motor' | 'chiller', number, number, string][]> = {
    1: [
      ['P-101', 'pump', 75, 200, 'Process water pump'],
      ['P-102', 'pump', 75, 200, 'Process water pump'],
      ['CMP-1', 'motor', 110, 300, 'Air compressor'],
    ],
    2: [
      ['P-201', 'pump', 75, 200, 'Cooling water pump'],
      ['P-202', 'pump', 75, 200, 'Cooling water pump'],
      ['FAN-1', 'motor', 55, 150, 'Exhaust fan'],
    ],
  };
  for (const k of [1, 2]) {
    s.breaker(`LM${k}`, 'USS', 2000, { role: 'main', side: String(k) });
    s.node(`USS-BUS${k}`, 'bus', { in: 'USS', tag: `USS bus ${k}`, side: String(k), rating: { v: 480, a: 2000, ka: 65 } });
    s.breaker(`LF${k}1`, 'USS', 800, { role: 'feeder', side: String(k), name: `To MCC-${k}` });
    s.breaker(`LF${k}2`, 'USS', 800, { role: 'feeder', side: String(k), name: k === 1 ? 'To chiller' : 'To load bank', ...(k === 2 ? { normal: 'open' as const } : {}) });
    s.run(`TX-${k}`, `LM${k}`, `USS-BUS${k}`, `LF${k}1`, `MCC-${k}-BUS`).run(`USS-BUS${k}`, `LF${k}2`);
    s.asm(`MCC-${k}`, 'mcc', { side: String(k), name: `Motor control center ${k}`, rating: { v: 480, a: 800, ka: 65 } });
    s.node(`MCC-${k}-BUS`, 'bus', { in: `MCC-${k}`, tag: `MCC-${k}`, rating: { v: 480, a: 800, ka: 65 } });
    load[k]!.forEach(([id, kind, kw, a, name], i) => {
      s.breaker(`MC${k}${i + 1}`, `MCC-${k}`, a, { role: 'feeder', name: `Starter for ${id}`, params: { starter: true } });
      s.node(id, 'load', { side: String(k), load: kind, name, rating: { v: 480, kw } });
      s.run(`MCC-${k}-BUS`, `MC${k}${i + 1}`, id);
    });
  }
  s.breaker('LT', 'USS', 2000, { role: 'tie', normal: 'open' });
  s.run('USS-BUS1', 'LT', 'USS-BUS2');
  s.node('CH-1', 'load', { side: '1', load: 'chiller', name: 'Process chiller', rating: { v: 480, kw: 260 } });
  s.node('LB-1', 'load', { side: '2', load: 'load-bank', name: 'Load bank', rating: { v: 480, kw: 400 } });
  s.run('LF12', 'CH-1').run('LF22', 'LB-1');
  return {
    schema: SCHEMA_ID,
    id: 'industrial-mv',
    name: 'Process plant, 13.8 kV with two utility lines',
    description: 'Two utility lines on one medium-voltage lineup with a tie, two substation transformers, and a 480 V lineup with its own tie.',
    drawing: {
      number: 'E-101',
      revision: '0',
      by: 'Sample drawing',
      notes: [
        'Invented plant for demonstration. Not a drawing of any site.',
        '52-M1, 52-M2 and 52-T are interlocked: two of three may be closed.',
        'LM1, LM2 and LT are interlocked: two of three may be closed.',
      ],
    },
    origin: { kind: 'sample' },
    assemblies: s.assemblies,
    nodes: s.nodes,
    edges: s.edges,
    interlocks: [
      { id: 'K1', kind: 'max-closed', max: 2, ids: ['52-M1', '52-M2', '52-T'], name: 'MV key interlock' },
      { id: 'K2', kind: 'max-closed', max: 2, ids: ['LM1', 'LM2', 'LT'], name: 'LV key interlock' },
    ],
    automation: [{ id: 'MTM-MV', kind: 'main-tie-main', mains: ['52-M1', '52-M2'], tie: '52-T', delayS: 2, returnS: 10 }],
    procedures: [
      {
        id: 'mtm-walk',
        title: 'Lose utility line 1 and watch the tie close',
        source: 'Sample tour',
        steps: [
          { id: '1', target: '52-M1', title: 'Main 1 carries bus 1', expect: { id: '52-M1', state: 'closed' } },
          { id: '2', target: '52-T', title: 'The tie is open', expect: { id: '52-T', state: 'open' } },
          {
            id: '3',
            target: 'UTIL-1',
            title: 'Switch utility line 1 off',
            note: 'Select UTIL-1 and press "Switch the utility off" in the panel below the drawing.',
            expect: { id: 'UTIL-1', state: 'dead' },
          },
          { id: '4', target: '52-M1', title: 'Main 1 opens after the time delay', expect: { id: '52-M1', state: 'open' } },
          {
            id: '5',
            target: '52-T',
            title: 'The tie closes and bus 1 comes back from line 2',
            expect: { id: '52-T', state: 'closed' },
            also: [{ id: 'MVS-BUS1', state: 'energized' }],
          },
          {
            id: '6',
            target: 'MVS',
            title: 'The line side of main 1 is de-energized, the bus side is live',
            expect: { id: 'MVS-BUS1', state: 'energized' },
            also: [
              { id: '52-M1', state: 'open' },
              { id: 'UTIL-1', state: 'dead' },
            ],
          },
        ],
      },
    ],
  };
}

// ---------------------------------------------------------------- 4. server room

function serverRoom(): OneLineInput {
  const s = new Sheet();
  s.node('UTIL', 'utility', { name: 'Building service', rating: { v: 480, ka: 22 } });
  s.asm('DP-1', 'switchboard', { name: 'Distribution board', rating: { v: 480, a: 800, ka: 35 } });
  s.breaker('DM', 'DP-1', 800, { role: 'main' });
  s.node('DP-1-BUS', 'bus', { in: 'DP-1', tag: 'DP-1', rating: { v: 480, a: 800, ka: 35 } });
  s.breaker('D1', 'DP-1', 400, { role: 'feeder', name: 'Transfer switch, normal side' });
  s.breaker('D2', 'DP-1', 200, { role: 'feeder', normal: 'open', name: 'Spare' });
  s.run('UTIL', 'DM', 'DP-1-BUS', 'D1', 'ATS-1:normal').link('DP-1-BUS', 'D2');
  s.node('GEN-1', 'generator', { name: 'Standby diesel generator', rating: { v: 480, kw: 250, kva: 312.5, pf: 0.8 } });
  s.node('GCB', 'breaker', { role: 'generator', name: 'Generator output breaker', rating: { a: 400, poles: 3 } });
  s.node('ATS-1', 'ats', { name: 'Automatic transfer switch', rating: { v: 480, a: 400, poles: 4 } });
  s.run('GEN-1', 'GCB', 'ATS-1:emergency');
  s.asm('EP-1', 'switchboard', { name: 'Critical and cooling board', rating: { v: 480, a: 400, ka: 35 } });
  s.breaker('EM', 'EP-1', 400, { role: 'main' });
  s.node('EP-1-BUS', 'bus', { in: 'EP-1', tag: 'EP-1', rating: { v: 480, a: 400, ka: 35 } });
  s.run('ATS-1', 'EM', 'EP-1-BUS');
  for (const k of [1, 2]) {
    s.breaker(`E${k}`, 'EP-1', 150, { role: 'feeder', name: `To UPS-${k}` });
    s.node(`UPS-${k}`, 'ups', { name: 'Double-conversion UPS, battery inside', rating: { v: 480, kva: 80, kw: 80 }, params: { runtimeMin: 8 } });
    s.run('EP-1-BUS', `E${k}`, `UPS-${k}:input`).link(`UPS-${k}`, `STS-1:s${k}`);
    s.breaker(`E${k + 2}`, 'EP-1', 20, { role: 'feeder', name: `To CRAH-${k}` });
    s.node(`CRAH-${k}`, 'load', { load: 'crah', name: 'Computer room air handler', rating: { v: 480, kw: 6 } });
    s.run('EP-1-BUS', `E${k + 2}`, `CRAH-${k}`);
  }
  s.breaker('E5', 'EP-1', 60, { role: 'feeder', name: 'To roof condenser' });
  s.node('DS-1', 'switch', { name: 'Condenser disconnect', rating: { a: 60, poles: 3 } });
  s.node('CU-1', 'load', { load: 'generic', name: 'Roof condenser', rating: { v: 480, kw: 22 }, params: { where: 'roof' } });
  s.run('EP-1-BUS', 'E5', 'DS-1', 'CU-1');
  s.node('STS-1', 'sts', { name: 'Static transfer switch', rating: { v: 480, a: 150, poles: 3 } });
  s.node('PDU-1', 'pdu', { name: 'Power distribution unit', rating: { v: 480, vSecondary: 208, kva: 100 } });
  s.node('RPP-1', 'panel', { name: 'Remote power panel', rating: { v: 208, a: 225 }, params: { rpp: true } });
  s.node('ROW-1', 'load', { load: 'rack-row', name: 'Rack row, one cord per server', rating: { v: 208, kw: 55 }, params: { racks: 6 } });
  s.run('STS-1', 'PDU-1', 'RPP-1', 'ROW-1');
  return {
    schema: SCHEMA_ID,
    id: 'server-room',
    name: 'Server room, two UPS and a static switch',
    description: 'Servers with one power cord. A static transfer switch picks between two UPS, so either one can fail or be serviced.',
    drawing: { number: 'E-201', revision: '0', by: 'Sample drawing', notes: ['Invented room for demonstration. Not a drawing of any site.'] },
    origin: { kind: 'sample' },
    assemblies: s.assemblies,
    nodes: s.nodes,
    edges: s.edges,
    procedures: [
      {
        id: 'sts-walk',
        title: 'Move the servers to UPS 2',
        source: 'Example only. Use your own approved method of procedure.',
        steps: [
          { id: '1', target: 'UPS-1', title: 'UPS 1 carries the servers', expect: { id: 'UPS-1', state: 'energized' }, also: [{ id: 'STS-1', state: 'on-source-1' }] },
          { id: '2', target: 'UPS-2', title: 'UPS 2 is running and ready', expect: { id: 'UPS-2', state: 'energized' } },
          {
            id: '3',
            target: 'STS-1',
            title: 'Transfer to source 2',
            note: 'Select STS-1 and press "Transfer to source 2" in the panel below the drawing.',
            expect: { id: 'STS-1', state: 'on-source-2' },
          },
          {
            id: '4',
            target: 'E1',
            title: 'Open the feeder of UPS 1',
            note: 'UPS 1 now runs down on its own battery.',
            expect: { id: 'E1', state: 'open' },
            also: [{ id: 'STS-1', state: 'on-source-2' }],
          },
          {
            id: '5',
            target: 'ROW-1',
            title: 'The servers never lost power',
            expect: { id: 'ROW-1', state: 'energized' },
            also: [
              { id: 'STS-1', state: 'on-source-2' },
              { id: 'E1', state: 'open' },
            ],
          },
        ],
      },
    ],
  };
}

/** Phases and wires where a drawing prints them: at each service, transformer and bus. */
function systems(doc: OneLineInput): OneLineInput {
  for (const n of doc.nodes) {
    if (!n.rating?.v || !['utility', 'generator', 'transformer', 'bus'].includes(n.type)) continue;
    n.rating = { ...n.rating, phases: 3, wires: n.rating.v > 1000 && n.type !== 'transformer' ? 3 : 4 };
  }
  return doc;
}

const check = process.argv.includes('--check');
let stale = 0;
for (const doc of [dataHall(), commercial(), industrial(), serverRoom()].map(systems)) {
  const parsed = parseOneLine(doc);
  if (!parsed.ok) throw new Error(`${doc.id}: ${parsed.issues.map((i) => i.text).join('; ')}`);
  const m = buildModel(parsed.doc);
  for (const i of m.issues) console.log(`${doc.id}: ${i.severity} ${i.text}`);
  const file = fileURLToPath(new URL(`./${doc.id}.json`, import.meta.url));
  const text = `${JSON.stringify(doc, null, 2)}\n`;
  if (check) {
    if (readFileSync(file, 'utf8') !== text) {
      stale++;
      console.error(`${doc.id}.json is out of date. Run pnpm samples.`);
    }
  } else writeFileSync(file, text);
  console.log(`${doc.id}: ${doc.nodes.length} nodes, ${doc.edges.length} connections, ${doc.assemblies!.length} assemblies`);
}
if (stale) process.exit(1);
