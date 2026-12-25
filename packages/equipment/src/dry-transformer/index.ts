import type { EquipmentUnit } from '@openline3d/scene-kit';
import { DryTransformer } from './model';
import { dryTransformerSpec } from './spec';

export const dryTransformer: EquipmentUnit = { spec: dryTransformerSpec, Model: DryTransformer };
