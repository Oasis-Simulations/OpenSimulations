import type { EquipmentUnit } from '@openline3d/scene-kit';
import { Chiller } from './model';
import { chillerSpec } from './spec';

export const chiller: EquipmentUnit = { spec: chillerSpec, Model: Chiller };
