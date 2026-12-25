import type { EquipmentUnit } from '@openline3d/scene-kit';
import { Ats } from './model';
import { atsSpec } from './spec';

export const ats: EquipmentUnit = { spec: atsSpec, Model: Ats };
