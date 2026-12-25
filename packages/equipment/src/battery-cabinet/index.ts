import type { EquipmentUnit } from '@openline3d/scene-kit';
import { BatteryCabinet } from './model';
import { batteryCabinetSpec } from './spec';

export const batteryCabinet: EquipmentUnit = { spec: batteryCabinetSpec, Model: BatteryCabinet };
