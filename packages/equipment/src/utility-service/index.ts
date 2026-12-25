import type { EquipmentUnit } from '@openline3d/scene-kit';
import { UtilityService } from './model';
import { utilityServiceSpec } from './spec';

export const utilityService: EquipmentUnit = { spec: utilityServiceSpec, Model: UtilityService };
