import type { EquipmentUnit } from '@openline3d/scene-kit';
import { Pump } from './model';
import { pumpSpec } from './spec';

export const pump: EquipmentUnit = { spec: pumpSpec, Model: Pump };
