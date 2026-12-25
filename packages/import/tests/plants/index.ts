/** Invented plants that no sample shows. The one-lines are those of the sheet tests, under the names that a person would give them. */
import { parseOneLine, type OneLine } from '@openline3d/core';
import { document } from '../../../layout/tests/sheet-rules';

export const PLANTS = [
  ['reserve-ups', 'block-redundant', 'Block redundant hall, 3 plus 1'],
  ['fifty-hertz', 'fifty-hertz', 'Low-voltage plant, 50 Hz'],
  ['charging-site', 'chargers', 'Highway charging site'],
  ['two-generators', 'three-transfer-switches', 'Hospital, emergency power'],
  ['one-panel', 'small-panel', 'Small workshop'],
  ['double-ended', 'two-substations', 'Quarry, 34.5 kV service'],
] as const;

export function plant(id: (typeof PLANTS)[number][0]): OneLine {
  const [, file, name] = PLANTS.find((p) => p[0] === id)!;
  const r = parseOneLine({ ...document(file), id, name });
  if (!r.ok) throw new Error('bad plant');
  return r.doc;
}
