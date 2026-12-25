import type { Session } from '@openline3d/session';
import { readUps } from '../src/ups/read';
import type { UpsReading } from '../src/ups/screen';
import { upsSpec, type UpsProps } from '../src/ups/spec';

/** What the display of the UPS X shows now. */
export const shown = (s: Session) => readUps(s.getState(), 'X', upsSpec.resolve({ model: s.getState().model, ids: ['X'] }).props as UpsProps);
/** The same, where the test knows that there is a reading. */
export const ups = (s: Session): UpsReading => {
  const r = shown(s);
  if (!r || r === 'unknown') throw new Error(String(r));
  return r;
};
