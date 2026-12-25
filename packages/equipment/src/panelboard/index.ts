import type { EquipmentUnit } from '@openline3d/scene-kit';
import { Panelboard } from './model';
import { panelboardSpec } from './spec';

export const panelboard: EquipmentUnit = { spec: panelboardSpec, Model: Panelboard };
