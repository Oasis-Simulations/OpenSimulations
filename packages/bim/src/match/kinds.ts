import type { AssemblyInfo, NodeInfo, V3 } from '@openline3d/core';
import type { BuildingElement } from '../types';
import type { Kind } from './tags';

export function kindOfUnit(x: { assembly?: AssemblyInfo; node?: NodeInfo }): Kind {
  if (x.assembly) return 'board';
  const n = x.node!.node;
  switch (n.type) {
    case 'utility':
      return 'utility';
    case 'transformer':
      return 'transformer';
    case 'generator':
      return 'generator';
    case 'ups':
    case 'battery':
      return 'storage';
    case 'load':
      switch (n.load) {
        case 'rack-row':
          return 'rack';
        case 'crah':
        case 'chiller':
          return 'cooling';
        case 'pump':
        case 'motor':
          return 'pump';
        default:
          return 'load';
      }
    default:
      return 'board';
  }
}
export const KIND_WORDS: Record<Kind, string> = {
  board: 'a switchboard, panel or switch',
  transformer: 'a transformer',
  generator: 'a generator',
  storage: 'a UPS or battery',
  cooling: 'cooling equipment',
  pump: 'a pump or motor',
  rack: 'racks',
  utility: 'the utility service',
  load: 'a load',
};

/**
 * What the building model says the element is. `other`: something that is no equipment at all.
 * `null`: the file does not say.
 */
export function kindOfElement(e: BuildingElement): Kind | 'other' | null {
  const type = e.type;
  if (
    /Door|Window|Wall|Slab|Roof|Floor|Ceiling|Stair|Ramp|Railing|Column|Beam|Member|Plate|Covering|Footing|Pile|Space|Room|Site|Geographic|Topograph|Vegetation|Planting|Parking|Reinforc|Fastener|Truss|Framing/i.test(
      type,
    )
  )
    return 'other';
  if (
    /Pipe|Duct|AirTerminal|Valve|Damper|Cable|Conduit|Junction|Outlet|Light|Lamp|Sanitary|Plumbing|FireSuppression|Sprinkler|Sensor|Alarm|Actuator|WasteTerminal|DiffuserS|Insulation/i.test(
      type,
    )
  )
    return 'other';
  if (/Transformer/i.test(type)) return 'transformer';
  if (/ElectricDistribution|SwitchingDevice|ProtectiveDevice|Switchboard|Switchgear|Panelboard/i.test(type)) return 'board';
  if (/ElectricGenerator/i.test(type)) return 'generator';
  if (/FlowStorage/i.test(type)) return 'storage';
  if (/Chiller|Unitary|CoolingTower|Condenser|Evaporator|Coil|AirToAir/i.test(type)) return 'cooling';
  if (/Pump|Motor|Fan|Compressor/i.test(type)) return 'pump';
  // broad classes and proxies: the family name often says more
  const text = e.texts.join(' ');
  if (/\btransformers?\b|\bxfmr\b/i.test(text)) return 'transformer';
  if (/\bgenerator\b|\bgenset\b/i.test(text)) return 'generator';
  if (/\b(switchboard|switchgear|panelboard|distribution board)\b/i.test(text)) return 'board';
  if (/\bchiller\b|\bcrah\b|\bcrac\b|air handl/i.test(text)) return 'cooling';
  if (/\bpump\b/i.test(text)) return 'pump';
  return null;
}

/** 1 when the element can be this kind of unit, less when that is unlikely. */
export function agreement(unit: Kind, e: BuildingElement): { factor: number; text: string } {
  const k = kindOfElement(e);
  if (k === 'other') return { factor: 0.25, text: '' };
  if (k === null || unit === 'load' || unit === 'utility') return { factor: 0.98, text: '' };
  if (k === unit) return { factor: 1, text: ` The model also says it is ${KIND_WORDS[unit]}.` };
  // modellers often use a neighbouring class, so a clear tag still wins
  return { factor: 0.8, text: ` But the model says it is ${KIND_WORDS[k]}, not ${KIND_WORDS[unit]}.` };
}

const LEAST: Partial<Record<Kind, number>> = { board: 0.2, transformer: 0.3, generator: 0.8, storage: 0.3, cooling: 0.4, rack: 0.5 };
/** A tag symbol or a whole floor can carry the text too, but is not the unit. */
export function sizeCheck(unit: Kind, size: V3): { factor: number; text: string } {
  const most = Math.max(...size);
  if (most > 40) return { factor: 0.4, text: ` But it is ${Math.round(most)} m long, which is too large.` };
  if (most < (LEAST[unit] ?? 0.1)) return { factor: 0.6, text: ` But it is only ${Math.round(most * 100)} cm large.` };
  return { factor: 1, text: '' };
}
