import type { EquipmentUnit } from '@openline3d/scene-kit';
import { Disconnect } from './model';
import { disconnectSpec } from './spec';

export const disconnect: EquipmentUnit = { spec: disconnectSpec, Model: Disconnect };
