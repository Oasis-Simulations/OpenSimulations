/** The samples are the first drawings a stranger checks. Their ratings have to be ones that an engineer would accept. */
import { describe, expect, it } from 'vitest';
import { MV_LIMIT, SWITCHING, type OneLineNode } from '../src/index';
import { plant, sample, SAMPLES } from './helpers';

/** NEC 2023, Table 240.6(A), standard ampere ratings for fuses and inverse time circuit breakers */
const STANDARD = [
  15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100, 110, 125, 150, 175, 200, 225, 250, 300, 350, 400, 450, 500, 600, 700, 800, 1000, 1200, 1600, 2000, 2500, 3000, 4000, 5000,
  6000,
];

describe.each(SAMPLES)('the ratings of %s', (id) => {
  const m = sample(id);
  const a = (n: OneLineNode) => n.rating?.a ?? 0;
  const devices = [...m.nodes.values()].filter((n) => SWITCHING.has(n.node.type));

  it('are standard sizes', () => {
    expect(devices.filter((n) => n.vLine <= MV_LIMIT && !STANDARD.includes(a(n.node))).map((n) => `${n.tag} ${a(n.node)} A`)).toEqual([]);
  });
  it('do not pass the bus, the panel or the transfer switch that they are on', () => {
    const wrong: string[] = [];
    for (const n of devices) {
      const near = [...m.incoming.get(n.node.id)!.map((e) => e.from), ...m.outgoing.get(n.node.id)!.map((e) => e.to)].map((x) => m.nodes.get(x)!);
      for (const x of near)
        if (['bus', 'panel', 'ats', 'sts'].includes(x.node.type) && a(x.node) && a(n.node) > a(x.node)) wrong.push(`${n.tag} ${a(n.node)} A on ${x.tag} ${a(x.node)} A`);
      for (const g of [n.assembly && m.assemblies.get(n.assembly)?.rating]) if (g && g.a && a(n.node) > g.a) wrong.push(`${n.tag} is larger than its lineup`);
    }
    expect(wrong).toEqual([]);
  });
  it('protect a transformer within the limits of NEC 450.3, 250 percent before it and 125 percent behind it, or the next standard size', () => {
    const next = (x: number) => STANDARD.find((s) => s >= x) ?? x;
    for (const n of m.nodes.values()) {
      const { kva } = n.node.rating ?? {};
      if (n.node.type !== 'transformer' || !kva) continue;
      const full = (v: number) => (kva * 1000) / (Math.sqrt(3) * v);
      const before = m.nodes.get(m.incoming.get(n.node.id)![0]!.from)!.node;
      const behind = m.nodes.get(m.outgoing.get(n.node.id)![0]!.to)!.node;
      if (n.vLine <= MV_LIMIT) expect(a(before), `${before.id} before ${n.tag}`).toBeLessThanOrEqual(2.5 * full(n.vLine));
      expect(a(behind), `${behind.id} behind ${n.tag}`).toBeLessThanOrEqual(next(1.25 * full(n.vLoad)));
      expect(a(behind), `${behind.id} behind ${n.tag}`).toBeGreaterThanOrEqual(full(n.vLoad) * 0.99);
    }
  });
  it('carry their load with a quarter to spare, whichever single supply or breaker is out', () => {
    const over = new Set<string>();
    const outages = [null, ...m.doc.nodes.filter((n) => n.type === 'utility' || (n.type === 'breaker' && n.normal !== 'open')).map((n) => n.id)];
    for (const x of outages) {
      const p = plant(id);
      if (x) p.apply(m.nodes.get(x)!.node.type === 'utility' ? { cmd: 'utility.set', id: x, on: false } : { cmd: 'switch.set', id: x, to: 'open' });
      for (let i = 0; i < 60; i++) p.step(1);
      for (const n of m.nodes.values()) {
        const amps = p.solution.nodes[n.node.id]!.amps;
        if (n.node.type !== 'battery' && n.role !== 'battery' && n.role !== 'generator' && a(n.node) && amps > 0.8 * a(n.node))
          over.add(`${n.tag} carries ${Math.round(amps)} A of ${a(n.node)} A without ${x ?? 'nothing'}`);
      }
    }
    expect([...over]).toEqual([]);
  });
  it('need no remark, and name the lineup of every device in one', () => {
    expect(m.issues).toEqual([]);
  });
});
