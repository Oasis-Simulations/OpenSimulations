import type { EquipmentUnit } from '@openline3d/scene-kit';
import { Generator } from './model';
import { generatorSpec } from './spec';

export const generator: EquipmentUnit = { spec: generatorSpec, Model: Generator };
