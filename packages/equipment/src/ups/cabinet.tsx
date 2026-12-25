import type { ComponentType } from 'react';
import { Parts, Pick, type Part, type UnitModelProps, type V3 } from '@openline3d/scene-kit';

/** The whole of a cabinet that stands for one item: its fixed parts and `Live`, which follows the plant. A click on either selects the item. */
export function cabinetOf<P extends Record<string, unknown>>(
  { unit }: UnitModelProps,
  body: (p: P, size: V3) => readonly Part[],
  Live: ComponentType<{ id: string; p: P; size: V3 }>,
) {
  const id = unit.ids[0]!;
  const p = unit.props as P;
  return (
    <Pick id={id}>
      <Parts parts={body(p, unit.size)} />
      <Live id={id} p={p} size={unit.size} />
    </Pick>
  );
}
