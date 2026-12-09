/** Plain engineering text for ratings and readings. */
import type { Model } from './model';
import type { OneLineNode } from './schema';

const trim = (v: number, d: number) => String(Number(v.toFixed(d)));

export function volts(v: number): string {
  return v >= 1000 ? `${trim(v / 1000, 2)} kV` : `${trim(v, 0)} V`;
}
/** Both voltages of a transformer as its plate prints them: "13.8 kV - 480 V", or only the one that the document has. */
export function voltsPair(high: number, low: number): string {
  return [high, low]
    .filter((v) => v > 0)
    .map(volts)
    .join(' - ');
}
export function amps(a: number): string {
  return `${Math.round(a).toLocaleString('en-US')} A`;
}
export function kw(p: number): string {
  return p >= 1000 ? `${trim(p / 1000, 3)} MW` : `${trim(p, p < 1 ? 2 : p < 100 ? 1 : 0)} kW`;
}
export function kva(s: number): string {
  return s >= 1000 ? `${trim(s / 1000, 2)} MVA` : `${trim(s, 1)} kVA`;
}

/** Rating lines the way a one-line prints them, most important first. */
export function ratingLines(n: OneLineNode): string[] {
  const r = n.rating;
  if (!r) return [];
  const out: string[] = [];
  if (n.type === 'transformer') {
    if (r.kva) out.push(kva(r.kva));
    if (r.v && r.vSecondary) out.push(`${volts(r.v)} - ${volts(r.vSecondary)}`);
    if (r.zPct) out.push(`${trim(r.zPct, 2)}% Z`);
    return out;
  }
  if (n.type === 'breaker' || n.type === 'switch' || n.type === 'fuse') {
    if (r.a) out.push(r.frameA && r.frameA !== r.a ? `${r.frameA}AF/${r.a}AT` : `${r.a} A`);
    if (r.poles) out.push(`${r.poles}P`);
    return out;
  }
  if (r.kw && n.type !== 'pdu') out.push(kw(r.kw));
  if (r.kva && !(r.kw && n.type === 'ups')) out.push(kva(r.kva));
  if (r.a) out.push(amps(r.a));
  if (r.v) out.push(volts(r.v));
  if (r.ka) out.push(`${trim(r.ka, 1)} kA`);
  return out;
}

export const TYPE_NAMES: Record<OneLineNode['type'], string> = {
  utility: 'Utility service',
  generator: 'Generator',
  transformer: 'Transformer',
  bus: 'Bus',
  breaker: 'Circuit breaker',
  switch: 'Disconnect switch',
  fuse: 'Fuse',
  ats: 'Automatic transfer switch',
  sts: 'Static transfer switch',
  ups: 'UPS',
  battery: 'Battery',
  pdu: 'Power distribution unit',
  panel: 'Panelboard',
  load: 'Load',
};

export const ASSEMBLY_NAMES = {
  'mv-switchgear': 'Medium-voltage switchgear',
  'lv-switchgear': 'Low-voltage switchgear',
  switchboard: 'Switchboard',
  'paralleling-switchgear': 'Paralleling switchgear',
  panelboard: 'Panelboard',
  mcc: 'Motor control center',
  'bypass-cabinet': 'Maintenance bypass cabinet',
} as const;

export function describe(model: Model, id: string): { tag: string; title: string; ratings: string[] } | null {
  const n = model.nodes.get(id);
  if (n) return { tag: n.tag, title: n.node.name ?? TYPE_NAMES[n.node.type], ratings: ratingLines(n.node) };
  const a = model.assemblies.get(id);
  if (a)
    return {
      tag: a.tag,
      title: ASSEMBLY_NAMES[a.kind],
      ratings: [a.rating?.a && amps(a.rating.a), a.volts && volts(a.volts), a.rating?.ka && `${a.rating.ka} kA`].filter((x): x is string => !!x),
    };
  return null;
}
