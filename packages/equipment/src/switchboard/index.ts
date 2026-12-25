import type { EquipmentUnit } from '@openline3d/scene-kit';
import { Switchboard } from './model';
import { switchboardSpec } from './spec';

export const switchboard: EquipmentUnit = { spec: switchboardSpec, Model: Switchboard };
