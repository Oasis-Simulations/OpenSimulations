/** The open equipment pack: generic units, no maker's name on any of them. */
import type { EquipmentPack } from '@openline3d/scene-kit';
import { utilityService } from './utility-service';
import { padmountTransformer } from './padmount-transformer';
import { dryTransformer } from './dry-transformer';
import { mvSwitchgear } from './mv-switchgear';
import { lvSwitchgear } from './lv-switchgear';
import { switchboard } from './switchboard';
import { mcc } from './mcc';
import { panelboard } from './panelboard';
import { disconnect } from './disconnect';
import { bypassCabinet } from './bypass-cabinet';
import { generator } from './generator';
import { ats } from './ats';
import { sts } from './sts';
import { ups } from './ups';
import { batteryCabinet } from './battery-cabinet';
import { pdu } from './pdu';
import { rpp } from './rpp';
import { rackRow } from './rack-row';
import { crah } from './crah';
import { chiller } from './chiller';
import { pump } from './pump';
import { loadBox } from './load-box';

export const openPack: EquipmentPack = {
  id: 'open',
  name: 'Open equipment',
  units: [
    utilityService,
    padmountTransformer,
    dryTransformer,
    mvSwitchgear,
    lvSwitchgear,
    switchboard,
    mcc,
    panelboard,
    disconnect,
    bypassCabinet,
    generator,
    ats,
    sts,
    ups,
    batteryCabinet,
    pdu,
    rpp,
    rackRow,
    crah,
    chiller,
    pump,
    loadBox,
  ],
};
