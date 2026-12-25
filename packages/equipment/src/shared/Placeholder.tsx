import { ansi61, built, darkSteel, Parts, Pick, type UnitModelProps } from '@openline3d/scene-kit';

/** Stand-in for a unit that has no model yet: right size, plain steel. A finished unit never uses it. */
export function Placeholder({ unit }: UnitModelProps) {
  const [w, h, d] = unit.size;
  const parts = built(`placeholder|${w}|${h}|${d}`, (b) => {
    b.box(darkSteel(), w, 0.08, d, [0, 0.04, 0]);
    b.bevel(ansi61(), w, h - 0.08, d, 0.006, [0, 0.08 + (h - 0.08) / 2, 0], undefined, true);
  });
  return (
    <Pick id={unit.assembly ?? unit.ids[0]!}>
      <Parts parts={parts} />
    </Pick>
  );
}
