import type { EquipmentUnit } from '@openline3d/scene-kit';
import { BypassCabinet } from './model';
import { bypassCabinetSpec } from './spec';

export const bypassCabinet: EquipmentUnit = { spec: bypassCabinetSpec, Model: BypassCabinet };
