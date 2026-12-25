import type { EquipmentPack } from '@openline3d/scene-kit';
import { openCatalog } from './catalog';
import { Model } from './Model';

export const openPack: EquipmentPack = {
  id: 'open',
  name: 'Open equipment',
  units: Object.values(openCatalog).map((spec) => ({ spec, Model })),
};
