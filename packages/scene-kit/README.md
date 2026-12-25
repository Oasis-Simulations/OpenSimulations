# @openline3d/scene-kit

What every 3D unit is built from: materials, geometry merged into few draw calls, printed labels, screens, motion, clicks, and the registry of equipment packs.

```tsx
import { ansi61, built, Parts, Pick, type UnitModelProps } from '@openline3d/scene-kit';

/** A plain gray cabinet that can be clicked. */
export function Cabinet({ unit }: UnitModelProps) {
  const [w, h, d] = unit.size;
  const parts = built(`cabinet|${w}|${h}|${d}`, (b) => b.box(ansi61(), w, h, d, [0, h / 2, 0]));
  return (
    <Pick id={unit.ids[0]!}>
      <Parts parts={parts} />
    </Pick>
  );
}
```

More: [Equipment packs](../../docs/PACKS.md). Part of [open-line-3d](../../README.md), which draws a live one-line and its electrical room.
