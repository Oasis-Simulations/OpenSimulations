import type { EquipmentUnit } from '@openline3d/scene-kit';
import { LvSwitchgear } from './model';
import { lvSwitchgearSpec } from './spec';

export const lvSwitchgear: EquipmentUnit = { spec: lvSwitchgearSpec, Model: LvSwitchgear };
