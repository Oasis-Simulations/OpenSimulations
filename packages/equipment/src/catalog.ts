/** The specs without the 3D models. The room compiler and its tests read this; it needs no three.js. */
import { catalogOf, type Catalog } from '@openline3d/core';
import { utilityServiceSpec } from './utility-service/spec';
import { padmountTransformerSpec } from './padmount-transformer/spec';
import { dryTransformerSpec } from './dry-transformer/spec';
import { mvSwitchgearSpec } from './mv-switchgear/spec';
import { lvSwitchgearSpec } from './lv-switchgear/spec';
import { switchboardSpec } from './switchboard/spec';
import { mccSpec } from './mcc/spec';
import { panelboardSpec } from './panelboard/spec';
import { disconnectSpec } from './disconnect/spec';
import { bypassCabinetSpec } from './bypass-cabinet/spec';
import { generatorSpec } from './generator/spec';
import { atsSpec } from './ats/spec';
import { stsSpec } from './sts/spec';
import { upsSpec } from './ups/spec';
import { batteryCabinetSpec } from './battery-cabinet/spec';
import { pduSpec } from './pdu/spec';
import { rppSpec } from './rpp/spec';
import { rackRowSpec } from './rack-row/spec';
import { crahSpec } from './crah/spec';
import { chillerSpec } from './chiller/spec';
import { pumpSpec } from './pump/spec';
import { loadBoxSpec } from './load-box/spec';

export const openCatalog: Catalog = catalogOf([
  utilityServiceSpec,
  padmountTransformerSpec,
  dryTransformerSpec,
  mvSwitchgearSpec,
  lvSwitchgearSpec,
  switchboardSpec,
  mccSpec,
  panelboardSpec,
  disconnectSpec,
  bypassCabinetSpec,
  generatorSpec,
  atsSpec,
  stsSpec,
  upsSpec,
  batteryCabinetSpec,
  pduSpec,
  rppSpec,
  rackRowSpec,
  crahSpec,
  chillerSpec,
  pumpSpec,
  loadBoxSpec,
]);
