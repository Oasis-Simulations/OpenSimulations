/** Rooms and sessions for the tests, made anew on every call. */
import { parseOneLine } from '@openline3d/core';
import { openCatalog } from '@openline3d/equipment/catalog.ts';
import { compileRoom } from '@openline3d/layout';
import { createSession, type Session } from '@openline3d/session';
import { modelOf, sample } from '../../layout/tests/room-cases';
import { spaceOf } from '../src/space/space';
import { targetsOf } from '../src/space/targets';

export const compiled = (doc: unknown) => {
  const model = modelOf(doc);
  return { model, plan: compileRoom(model, openCatalog) };
};
export const placeOf = (doc: unknown) => {
  const { model, plan } = compiled(doc);
  return { model, plan, space: spaceOf(plan), all: targetsOf(plan) };
};
export function open(name: string): Session {
  const doc = parseOneLine(sample(name));
  if (!doc.ok) throw new Error(`${name} is not valid`);
  return createSession(doc.doc);
}
