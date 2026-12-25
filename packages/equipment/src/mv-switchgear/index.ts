import type { EquipmentUnit } from '@openline3d/scene-kit';
import { MvSwitchgear } from './model';
import { mvSwitchgearSpec } from './spec';

export const mvSwitchgear: EquipmentUnit = { spec: mvSwitchgearSpec, Model: MvSwitchgear };
