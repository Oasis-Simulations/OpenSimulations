import type { EquipmentUnit } from '@openline3d/scene-kit';
import { Rpp } from './model';
import { rppSpec } from './spec';

export const rpp: EquipmentUnit = { spec: rppSpec, Model: Rpp };
