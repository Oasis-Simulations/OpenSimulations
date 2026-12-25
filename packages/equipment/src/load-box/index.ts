import type { EquipmentUnit } from '@openline3d/scene-kit';
import { LoadBox } from './model';
import { loadBoxSpec } from './spec';

export const loadBox: EquipmentUnit = { spec: loadBoxSpec, Model: LoadBox };
