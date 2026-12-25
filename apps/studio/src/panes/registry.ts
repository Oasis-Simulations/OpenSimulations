import { openPack } from '@openline3d/equipment';
import { createRegistry, type Registry } from '@openline3d/scene-kit';
import { packs } from './extensions';
import { ALL_PACKS, OPEN_UNITS, packChoice } from '../app/ui';

export { packs };

const made = new Map<string, Registry>();
/** The same choice gives the same registry, because the room is built again for a new one. */
export function registryFor(choice: string): Registry {
  let r = made.get(choice);
  if (!r) {
    const used = choice === OPEN_UNITS ? [] : choice === ALL_PACKS ? packs : packs.filter((p) => packChoice(p) === choice);
    r = createRegistry(openPack, ...used);
    made.set(choice, r);
  }
  return r;
}
