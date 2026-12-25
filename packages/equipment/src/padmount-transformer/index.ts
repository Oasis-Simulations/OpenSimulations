import type { EquipmentUnit } from '@openline3d/scene-kit';
import { PadmountTransformer } from './model';
import { padmountTransformerSpec } from './spec';

export const padmountTransformer: EquipmentUnit = { spec: padmountTransformerSpec, Model: PadmountTransformer };
