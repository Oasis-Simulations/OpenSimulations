import type { EquipmentUnit } from '@openline3d/scene-kit';
import { Mcc } from './model';
import { mccSpec } from './spec';

export const mcc: EquipmentUnit = { spec: mccSpec, Model: Mcc };
