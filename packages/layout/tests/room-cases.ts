/** One-lines of many shapes, and a catalogue with awkward sizes, for the room tests. */
import { readFileSync } from 'node:fs';
import {
  buildModel,
  catalogOf,
  EQUIP_KINDS,
  parseOneLine,
  type Catalog,
  type Model,
  type OneLineInput,
  type ResolvedUnit,
  type UnitContext,
  type UnitPort,
  type UnitSpec,
} from '@openline3d/core';

type Node = OneLineInput['nodes'][number];
type Edge = OneLineInput['edges'][number];
type Asm = NonNullable<OneLineInput['assemblies']>[number];

export class Draft {
  nodes: Node[] = [];
  edges: Edge[] = [];
  assemblies: Asm[] = [];
  constructor(readonly id: string) {}
  node(id: string, type: Node['type'], rest: Omit<Node, 'id' | 'type'> = {}) {
    this.nodes.push({ id, type, ...rest });
    return id;
  }
  lineup(id: string, kind: Asm['kind'], v: number, a: number, side?: string) {
    this.assemblies.push({ id, kind, rating: { v, a }, ...(side ? { side } : {}) });
    this.node(`${id}-BUS`, 'bus', { in: id, tag: id, rating: { v, a }, ...(side ? { side } : {}) });
    return `${id}-BUS`;
  }
  breaker(id: string, into: string, a: number, role: Node['role'] = 'feeder', side?: string) {
    return this.node(id, 'breaker', { in: into, role, rating: { a }, ...(side ? { side } : {}) });
  }
  run(...ids: string[]) {
    for (let i = 1; i < ids.length; i++) {
      const [to, port] = ids[i]!.split(':') as [string, Edge['port']?];
      const from = ids[i - 1]!.split(':')[0]!;
      this.edges.push({ id: `${from}>${ids[i]}`, from, to, ...(port ? { port } : {}) });
    }
    return this;
  }
  doc(): OneLineInput {
    return { schema: 'open-line-3d/1', id: this.id, name: this.id, assemblies: this.assemblies, nodes: this.nodes, edges: this.edges };
  }
}

export function modelOf(doc: unknown): Model {
  const r = parseOneLine(doc);
  if (!r.ok) throw new Error(r.issues.map((i) => i.text).join('; '));
  return buildModel(r.doc);
}
export const sample = (id: string): OneLineInput => JSON.parse(readFileSync(new URL(`../../../samples/${id}.json`, import.meta.url), 'utf8')) as OneLineInput;

const LOADS = ['generic', 'pump', 'lighting', 'motor', 'ev-charger'] as const;

/** One service, one switchboard, and `n` loads behind panels of twelve. */
export function radial(n: number): OneLineInput {
  const s = new Draft(`radial-${n}`);
  s.node('UTIL', 'utility', { rating: { v: 12470 } });
  s.node('T1', 'transformer', { rating: { v: 12470, vSecondary: 480, kva: 1500 } });
  const bus = s.lineup('MSB', 'switchboard', 480, 2000);
  s.breaker('M1', 'MSB', 2000, 'main');
  s.run('UTIL', 'T1', 'M1', bus);
  for (let i = 0; i < n; i++) {
    const p = Math.floor(i / 12) + 1;
    if (i % 12 === 0) {
      s.breaker(`F${p}`, 'MSB', 225);
      s.node(`LP${p}`, 'panel', { rating: { v: 480, a: 225 } });
      s.run(bus, `F${p}`, `LP${p}`);
    }
    s.node(`L${i + 1}`, 'load', { load: LOADS[i % LOADS.length], rating: { v: 480, kw: 10 } });
    s.run(`LP${p}`, `L${i + 1}`);
  }
  return s.doc();
}

/** Two sides with `n` UPS each, racks, cooling. */
export function twoN(n: number, sides: string[] = ['A', 'B']): OneLineInput {
  const s = new Draft(`two-n-${n}-${sides.length}`);
  for (const S of sides) {
    const side = { side: S };
    s.node(`UTIL-${S}`, 'utility', { ...side, rating: { v: 13800 } });
    s.node(`TX-${S}`, 'transformer', { ...side, rating: { v: 13800, vSecondary: 480, kva: 2500 } });
    const msb = s.lineup(`MSB-${S}`, 'lv-switchgear', 480, 4000, S);
    s.breaker(`M-${S}`, `MSB-${S}`, 4000, 'main', S);
    s.node(`GEN-${S}`, 'generator', { ...side, rating: { v: 480, kw: 2000 } });
    s.breaker(`G-${S}`, `MSB-${S}`, 3000, 'generator', S);
    s.run(`UTIL-${S}`, `TX-${S}`, `M-${S}`, msb).run(`GEN-${S}`, `G-${S}`, msb);
    const out = s.lineup(`UDB-${S}`, 'switchboard', 480, 3000, S);
    for (let i = 1; i <= n; i++) {
      s.breaker(`FU${i}-${S}`, `MSB-${S}`, 1200, 'feeder', S);
      s.node(`UPS${i}-${S}`, 'ups', { ...side, rating: { v: 480, kva: 750 } });
      s.node(`BAT${i}-${S}`, 'battery', { ...side });
      s.breaker(`UO${i}-${S}`, `UDB-${S}`, 1200, 'main', S);
      s.run(msb, `FU${i}-${S}`, `UPS${i}-${S}:input`).run(`BAT${i}-${S}`, `UPS${i}-${S}:dc`).run(`UPS${i}-${S}`, `UO${i}-${S}`, out);
      s.breaker(`FP${i}-${S}`, `UDB-${S}`, 400, 'feeder', S);
      s.node(`PDU${i}-${S}`, 'pdu', { ...side, rating: { v: 480, vSecondary: 415, kva: 300 } });
      s.node(`RPP${i}-${S}`, 'panel', { ...side, rating: { v: 415, a: 400 }, params: { rpp: true } });
      s.run(out, `FP${i}-${S}`, `PDU${i}-${S}`, `RPP${i}-${S}`);
      s.breaker(`FC${i}-${S}`, `MSB-${S}`, 100, 'feeder', S);
      s.node(`CRAH${i}-${S}`, 'load', { ...side, load: 'crah', rating: { v: 480, kw: 7.5 } });
      s.run(msb, `FC${i}-${S}`, `CRAH${i}-${S}`);
    }
    s.breaker(`FCH-${S}`, `MSB-${S}`, 600, 'feeder', S);
    s.node(`CH-${S}`, 'load', { ...side, load: 'chiller', rating: { v: 480, kw: 280 } });
    s.run(msb, `FCH-${S}`, `CH-${S}`);
  }
  for (let r = 1; r <= n * 2; r++) {
    s.node(`ROW${r}`, 'load', { load: 'rack-row', rating: { v: 415, kw: 120 }, params: { racks: 10 } });
    for (const S of sides) s.run(`RPP${Math.ceil(r / 2)}-${S}`, `ROW${r}`);
  }
  return s.doc();
}

export function mainTieMain(): OneLineInput {
  const s = new Draft('main-tie-main');
  s.assemblies.push({ id: 'SWGR', kind: 'lv-switchgear', rating: { v: 480, a: 3200 } });
  for (const k of ['1', '2']) {
    s.node(`U${k}`, 'utility', { side: k, rating: { v: 13800 } });
    s.node(`T${k}`, 'transformer', { side: k, rating: { v: 13800, vSecondary: 480, kva: 2500 }, params: { indoor: true } });
    s.breaker(`M${k}`, 'SWGR', 3200, 'main', k);
    s.node(`B${k}`, 'bus', { in: 'SWGR', side: k, rating: { v: 480, a: 3200 } });
    s.run(`U${k}`, `T${k}`, `M${k}`, `B${k}`);
    for (let i = 1; i <= 3; i++) {
      s.breaker(`F${k}${i}`, 'SWGR', 600, 'feeder', k);
      s.node(`P${k}${i}`, 'load', { side: k, load: 'motor', rating: { v: 480, kw: 90 } });
      s.run(`B${k}`, `F${k}${i}`, `P${k}${i}`);
    }
  }
  s.breaker('TIE', 'SWGR', 3200, 'tie');
  s.nodes.find((n) => n.id === 'TIE')!.normal = 'open';
  s.run('B1', 'TIE', 'B2');
  return s.doc();
}

/** Eight generators on a medium-voltage bus that feeds four buildings' worth of gear. */
export function campus(): OneLineInput {
  const s = new Draft('campus');
  const mv = s.lineup('GSW', 'paralleling-switchgear', 13800, 2000);
  for (let g = 1; g <= 8; g++) {
    s.node(`GEN-${g}`, 'generator', { rating: { v: 13800, kw: 2500 }, syncGroup: 'P' });
    s.breaker(`52G${g}`, 'GSW', 1200, 'generator');
    s.run(`GEN-${g}`, `52G${g}`, mv);
  }
  s.node('UTIL', 'utility', { rating: { v: 13800 } });
  s.breaker('52U', 'GSW', 2000, 'main');
  s.run('UTIL', '52U', mv);
  for (let b = 1; b <= 4; b++) {
    s.breaker(`52F${b}`, 'GSW', 1200);
    s.node(`TX${b}`, 'transformer', { rating: { v: 13800, vSecondary: 480, kva: 2000 } });
    const bus = s.lineup(`SB${b}`, 'switchboard', 480, 3000);
    s.breaker(`SM${b}`, `SB${b}`, 3000, 'main');
    s.run(mv, `52F${b}`, `TX${b}`, `SM${b}`, bus);
    for (let i = 1; i <= 5; i++) {
      s.breaker(`SF${b}${i}`, `SB${b}`, 400);
      s.node(`PNL${b}${i}`, 'panel', { rating: { v: 480, a: 400 } });
      s.node(`LD${b}${i}`, 'load', { load: i % 2 ? 'generic' : 'pump', rating: { v: 480, kw: 60 } });
      s.run(bus, `SF${b}${i}`, `PNL${b}${i}`, `LD${b}${i}`);
    }
  }
  return s.doc();
}

export function lonely(type: Node['type'], rest: Omit<Node, 'id' | 'type'> = {}): OneLineInput {
  const s = new Draft(`only-${type}`);
  s.node('X-1', type, rest);
  return s.doc();
}

export function loose(): OneLineInput {
  const s = new Draft('disconnected');
  s.node('UTIL', 'utility');
  s.node('TX', 'transformer', { rating: { v: 12470, vSecondary: 208, kva: 300 } });
  s.run('UTIL', 'TX');
  s.node('PANEL', 'panel');
  s.node('ATS', 'ats', { rating: { a: 400 } });
  s.node('LOAD', 'load');
  s.node('STS', 'sts');
  s.node('SW', 'switch');
  s.node('BAT', 'battery');
  return s.doc();
}

export function noSource(): OneLineInput {
  const s = new Draft('no-source');
  const bus = s.lineup('MSB', 'switchboard', 480, 1600);
  s.breaker('F1', 'MSB', 400);
  s.breaker('F2', 'MSB', 400);
  s.node('MCP', 'panel', { rating: { v: 480, a: 400 } });
  s.node('CH', 'load', { load: 'chiller' });
  s.run(bus, 'F1', 'MCP').run(bus, 'F2', 'CH');
  return s.doc();
}

/** A normal and an emergency lineup, with transfer switches between them and the branches. */
export function hospital(): OneLineInput {
  const s = new Draft('hospital');
  s.node('UTIL', 'utility', { rating: { v: 12470 } });
  s.node('T-1', 'transformer', { rating: { v: 12470, vSecondary: 480, kva: 2000 } });
  const n = s.lineup('MSB', 'switchboard', 480, 3000);
  s.breaker('MSB-M', 'MSB', 3000, 'main');
  s.run('UTIL', 'T-1', 'MSB-M', n);
  const e = s.lineup('EMSB', 'paralleling-switchgear', 480, 2000);
  for (const g of ['1', '2']) {
    s.node(`GEN-${g}`, 'generator', { rating: { v: 480, kw: 750 }, syncGroup: 'P' });
    s.breaker(`EG-${g}`, 'EMSB', 1200, 'generator');
    s.run(`GEN-${g}`, `EG-${g}`, e);
  }
  for (const [b, a] of [
    ['LS', 150],
    ['CR', 400],
    ['EQ', 800],
  ] as const) {
    s.breaker(`N-${b}`, 'MSB', a);
    s.breaker(`E-${b}`, 'EMSB', a);
    s.node(`ATS-${b}`, 'ats', { rating: { v: 480, a } });
    s.node(`${b}P`, 'panel', { rating: { v: 480, a } });
    s.run(n, `N-${b}`, `ATS-${b}:normal`).run(e, `E-${b}`, `ATS-${b}:emergency`).run(`ATS-${b}`, `${b}P`);
  }
  return s.doc();
}

/** A small plant for 50 Hz. Nothing in the document names the country. */
export function european(): OneLineInput {
  const s = new Draft('european');
  s.node('NET', 'utility', { rating: { v: 20000, hz: 50 } });
  s.node('TR1', 'transformer', { rating: { v: 20000, vSecondary: 400, kva: 1600 } });
  const bus = s.lineup('NSHV', 'lv-switchgear', 400, 2500);
  s.breaker('Q0', 'NSHV', 2500, 'main');
  s.run('NET', 'TR1', 'Q0', bus);
  for (let i = 1; i <= 3; i++) {
    s.breaker(`Q${i}`, 'NSHV', 250);
    s.node(`M${i}`, 'load', { load: 'motor', rating: { v: 400, kw: 90 } });
    s.run(bus, `Q${i}`, `M${i}`);
  }
  return s.doc();
}

/** The drawing names the rooms, one of them with an outdoor unit in it. */
export function named(): OneLineInput {
  const doc = radial(9);
  const put = (id: string, room: string) => (doc.nodes.find((n) => n.id === id)!.room = room);
  put('LP1', 'Boiler room');
  put('L1', 'Boiler room');
  put('L2', 'boiler  room');
  put('L3', 'Roof plant');
  put('T1', 'Vault');
  put('L4', 'Vault');
  put('UTIL', 'Vault');
  doc.assemblies![0]!.room = 'Main electrical';
  return { ...doc, id: 'named-rooms' };
}

/** About 400 nodes: a big 2N plant with a tail of small loads. */
export function big(): OneLineInput {
  const doc = twoN(12);
  for (let p = 1; p <= 14; p++) {
    doc.nodes.push({ id: `HP${p}`, type: 'panel', rating: { v: 480, a: 225 }, side: p % 2 ? 'A' : 'B' });
    doc.edges.push({ id: `>HP${p}`, from: `MSB-${p % 2 ? 'A' : 'B'}-BUS`, to: `HP${p}` });
    for (let i = 1; i <= 10; i++) {
      doc.nodes.push({ id: `Z${p}-${i}`, type: 'load', load: 'generic', rating: { v: 480, kw: 5 } });
      doc.edges.push({ id: `>Z${p}-${i}`, from: `HP${p}`, to: `Z${p}-${i}` });
    }
  }
  return { ...doc, id: 'big' };
}

export const CASES: [string, () => OneLineInput][] = [
  ['data-hall-2n', () => sample('data-hall-2n')],
  ['commercial-service', () => sample('commercial-service')],
  ['industrial-mv', () => sample('industrial-mv')],
  ['server-room', () => sample('server-room')],
  ...[1, 2, 3, 5, 8, 13, 24, 25, 40, 60].map((n): [string, () => OneLineInput] => [`radial ${n}`, () => radial(n)]),
  ...[1, 2, 3, 4, 5, 6].map((n): [string, () => OneLineInput] => [`2N with ${n} UPS`, () => twoN(n)]),
  ['three sides', () => twoN(2, ['A', 'B', 'C'])],
  ['four sides', () => twoN(1, ['A', 'B', 'C', 'D'])],
  ['main-tie-main', mainTieMain],
  ['campus', campus],
  ['one panel', () => lonely('panel')],
  ['one utility', () => lonely('utility')],
  ['one generator', () => lonely('generator', { rating: { v: 480, kw: 500 } })],
  ['one rack row', () => lonely('load', { load: 'rack-row' })],
  ['one UPS', () => lonely('ups')],
  ['disconnected', loose],
  ['no source', noSource],
  ['hospital', hospital],
  ['european', european],
  ['named rooms', named],
  ['big', big],
];

// ------------------------------------------------------------------ a catalogue of odd sizes

/** Sizes that change from unit to unit, bottom entry on some, and rear access on others. */
export function oddCatalog(seed: number): Catalog {
  const wall = new Set(['panelboard', 'disconnect', 'load-box']);
  const outdoor = new Set(['utility-service', 'padmount-transformer', 'generator']);
  const hash = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7 + seed * 101);
  const spec = (kind: string): UnitSpec => {
    const rear = kind.includes('switchgear') || (seed % 2 === 1 && kind === 'switchboard');
    const bottom = outdoor.has(kind) || (seed % 3 === 2 && ['pdu', 'crah', 'ups', 'mcc'].includes(kind));
    return {
      kind,
      title: kind,
      siting: outdoor.has(kind) ? 'outdoor' : wall.has(kind) ? 'wall' : 'floor',
      clearance: { front: 0.8 + (hash(kind) % 5) * 0.3, rear: rear ? 0.9 : (hash(kind) % 3) * 0.2, side: (hash(`${kind}s`) % 4) * 0.25, top: 0.4 },
      rearAccess: rear,
      sources: [],
      resolve(ctx: UnitContext): ResolvedUnit {
        const h = hash(ctx.ids[0]!);
        const f = (lo: number, hi: number, k: number) => Math.round((lo + ((h >>> k) % 100) * ((hi - lo) / 100)) * 1000) / 1000;
        const size: [number, number, number] = wall.has(kind)
          ? [f(0.25, 1.1, 0), f(0.6, 2.1, 3), f(0.12, 0.35, 5)]
          : outdoor.has(kind)
            ? [f(1.5, 9, 0), f(1.8, 4, 3), f(1.2, 4, 5)]
            : [f(0.6, 7, 0) * (rear ? 1.5 : 1), f(1, 2.6, 3), f(0.5, 2.2, 5)];
        const [w, hh, d] = size;
        const ports = ctx.ids.flatMap((id, i): UnitPort[] => {
          const x = -w / 2 + (w * (i + 0.5)) / ctx.ids.length;
          const y = bottom ? 0 : hh;
          const entry = bottom ? 'bottom' : 'top';
          return [
            { id, end: 'line', at: [x - w * 0.02, y, -d * 0.2], entry },
            { id, end: 'load', at: [x + w * 0.02, y, d * 0.1], entry },
          ];
        });
        return { size, parts: [{ id: ctx.ids[0]!, part: 'body', center: [0, hh / 2, 0], size }], ports };
      },
    };
  };
  return catalogOf(EQUIP_KINDS.map(spec));
}
