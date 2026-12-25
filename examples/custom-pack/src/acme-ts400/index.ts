import type { EquipmentUnit } from '@openline3d/scene-kit';
import { AcmeTs400 } from './model';
import { acmeTs400Spec } from './spec';

export const acmeTs400: EquipmentUnit = { spec: acmeTs400Spec, Model: AcmeTs400 };
