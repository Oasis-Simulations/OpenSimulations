import type { EquipmentPack } from '@openline3d/scene-kit';
import { acmeTs400 } from './acme-ts400';

/** Pass it to createRegistry after the open pack: createRegistry(openPack, acmePack). */
export const acmePack: EquipmentPack = {
  id: 'acme',
  name: 'Acme (invented)',
  units: [acmeTs400],
};
