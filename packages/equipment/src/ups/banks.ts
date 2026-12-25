import type { Model } from '@openline3d/core';
import type { SessionState } from '@openline3d/session';
import { banksOf as allBanks, type Bank } from '../shared/critical/banks';

/** Batteries drawn behind the DC connection of a UPS, once for every way to them. Empty when the battery is inside the UPS. */
export const banksOf = (model: Model, ups: string): readonly Bank[] => allBanks(model).get(ups) ?? [];

/** The same batteries, each of them once, with the breakers on every way to it: two ways to one battery are not two batteries. */
export function waysOf(model: Model, ups: string): Map<string, Bank['path'][]> {
  const out = new Map<string, Bank['path'][]>();
  for (const { id, path } of banksOf(model, ups)) out.set(id, [...(out.get(id) ?? []), path]);
  return out;
}

/** The plant fills the battery of this UPS now. It does not with a supply that comes out of another battery. */
export const fills = (s: SessionState, ups: string): boolean => !!s.plant.electrical().chargeKw?.[ups];
