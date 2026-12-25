import type { EquipmentUnit } from '@openline3d/scene-kit';
import { Pdu } from './model';
import { pduSpec } from './spec';

export const pdu: EquipmentUnit = { spec: pduSpec, Model: Pdu };
