import type { Catalog, EquipKind, UnitContext, UnitSpec } from './contracts';

/** The unit to draw for `base`: a pack unit that replaces it and matches, else the open unit. */
export function pickUnit(catalog: Catalog, base: EquipKind, ctx: UnitContext): UnitSpec {
  for (const s of Object.values(catalog)) if (s.replaces === base && (!s.matches || s.matches(ctx))) return s;
  const s = catalog[base];
  if (!s) throw new Error(`The catalogue has no unit of kind ${base}`);
  return s;
}
export function catalogOf(specs: readonly UnitSpec[]): Catalog {
  const out: Record<string, UnitSpec> = {};
  for (const s of specs) {
    if (out[s.kind]) throw new Error(`Two units use the kind ${s.kind}`);
    out[s.kind] = s;
  }
  return out;
}
/** Maker and model text of what a unit stands for, for `matches`. */
export function modelText(ctx: UnitContext): string {
  return [ctx.assembly?.model, ...ctx.ids.map((id) => ctx.model.nodes.get(id)?.node.model)].filter(Boolean).join(' ');
}
