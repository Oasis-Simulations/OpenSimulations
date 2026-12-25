import type { Model, PlacedUnit, V3 } from '@openline3d/core';
import { files } from '../catalog';

export interface OpenEnd {
  at: V3;
  dir: V3;
  r: number;
  skin: 'bare' | 'foam' | 'jacket';
}

export function openEnds(model: Model, unit: Pick<PlacedUnit, 'kind' | 'ids' | 'size'>): OpenEnd[] {
  if (!model.nodes.has(unit.ids[0]!)) return [];
  for (const asset of files.values()) {
    if (asset.kind === unit.kind && asset.shape.size.every((n, i) => Math.abs(n - unit.size[i]!) < 0.002)) return asset.ends;
  }
  return [];
}
