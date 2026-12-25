import type { EquipmentUnit } from '@openline3d/scene-kit';
import { RackRow } from './model';
import { rackRowSpec } from './spec';

export const rackRow: EquipmentUnit = { spec: rackRowSpec, Model: RackRow };
