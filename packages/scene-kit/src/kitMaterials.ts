import { useMemo } from 'react';
import * as THREE from 'three';
import {
  useConcreteFloorTextures,
  useSealedConcreteTextures,
  useMetalDetailTextures,
  perforatedMetalTexture,
  hazardStripeTexture,
  blockWallMaterial,
  powderCoatNormalTexture,
  wearRoughnessTexture,
  brushedMetalTextures,
  moldedGrainNormalTexture,
  tiled,
} from './materials';
import { applyWorldUv } from './shading';
import * as P from './palette';

/**
 * The materials of the room around the equipment: floors, walls, steel, conduit, cable, lights.
 * One hook gives one set, so every room shows the same steel and the same concrete. Colours come
 * from `palette.ts` and textures from `assets/textures`.
 *
 * Lamps are black with an emissive colour, so that a bloom effect picks up the lens and not the
 * housing around it.
 */
export type KitMaterials = ReturnType<typeof useKitMaterials>;

function std(opts: THREE.MeshStandardMaterialParameters) {
  return new THREE.MeshStandardMaterial(opts);
}
function emissive(color: string, intensity: number) {
  return new THREE.MeshStandardMaterial({ color: '#000000', emissive: color, emissiveIntensity: intensity });
}

export function useKitMaterials() {
  const floorTex = useConcreteFloorTextures(7, 7);
  const sealedTex = useSealedConcreteTextures(5, 5);
  const detail = useMetalDetailTextures(1.4, 2.6); // sheet-metal panel seams + satin wear
  const perf = useMemo(() => perforatedMetalTexture(3), []);
  const hazard = useMemo(() => hazardStripeTexture(8), []);
  const peel = useMemo(() => powderCoatNormalTexture(), []);
  const wear = useMemo(() => wearRoughnessTexture(), []);
  const brushed = useMemo(() => brushedMetalTextures(), []);
  const grain = useMemo(() => tiled(moldedGrainNormalTexture(), 4, 4), []);

  return useMemo(() => {
    // The scale stays small: the relief is there to break up a reflection, not to be seen.
    const gearDetail = {
      normalMap: peel,
      normalScale: new THREE.Vector2(0.014, 0.014),
    };
    // Orange peel repeats every 0.14 m and handled wear every 1.1 m. The wear map averages about
    // 0.87, so the base roughness is raised to keep the sheen that the caller asked for.
    const coated = (o: THREE.MeshStandardMaterialParameters) =>
      applyWorldUv(std({ ...o, roughnessMap: wear, roughness: Math.min(1, (o.roughness ?? 0.5) / 0.87) }), 0.14, 'peel', 1.1);
    const metalDetail = {
      normalMap: detail.normalMap,
      roughnessMap: detail.roughnessMap,
      normalScale: new THREE.Vector2(0.4, 0.4),
    };
    return {
      // Sealed slab. A low roughness lets the light fittings streak faintly across the floor, which
      // gives the eye its depth.
      floorStaging: std({
        normalMap: sealedTex.normalMap,
        normalScale: new THREE.Vector2(0.1, 0.1),
        roughnessMap: sealedTex.roughnessMap,
        color: '#879092',
        roughness: 0.4,
        metalness: 0.06,
        envMapIntensity: 0.62,
      }),
      floorElectrical: std({
        normalMap: sealedTex.normalMap,
        normalScale: new THREE.Vector2(0.1, 0.1),
        roughnessMap: sealedTex.roughnessMap,
        color: '#7a8488',
        roughness: 0.4,
        metalness: 0.06,
        envMapIntensity: 0.62,
      }),
      housekeepingPad: std({ ...floorTex, color: P.HOUSEKEEPING_PAD, roughness: 0.95 }),
      // Painted concrete block at true size on any wall box (world UV).
      wall: blockWallMaterial(P.WALL_GRAY),
      wallDark: blockWallMaterial(P.WALL_GRAY_DARK),
      ceiling: std({ color: P.CEILING_DARK, roughness: 0.95 }),

      // Structural steel, conduit and tray
      steel: std({ color: P.STEEL, roughness: 0.44, metalness: 0.8, ...metalDetail, envMapIntensity: 0.85 }),
      steelDark: std({ color: P.STEEL_DARK, roughness: 0.52, metalness: 0.62, ...metalDetail, envMapIntensity: 0.7 }),
      chassis: std({ color: P.CHASSIS_BLACK, roughness: 0.48, metalness: 0.52, envMapIntensity: 0.6 }),
      ladderBlack: std({ color: P.LADDER_BLACK, roughness: 0.55, metalness: 0.6, envMapIntensity: 0.55 }),
      galv: std({ color: P.GALV_SILVER, roughness: 0.42, metalness: 0.88, ...metalDetail, envMapIntensity: 1.0 }),
      // Zinc-plated rail. Softer than `galv`, which turns into a white bar under a lamp close by.
      railZinc: std({ color: '#7d848c', roughness: 0.55, metalness: 0.6, ...metalDetail, normalScale: new THREE.Vector2(0.25, 0.25), envMapIntensity: 0.5 }),
      conduit: std({ color: P.GALV_SILVER, roughness: 0.4, metalness: 0.9, ...metalDetail, envMapIntensity: 1.0 }),

      // Painted equipment bodies
      gearGray: coated({ color: P.EQUIPMENT_GRAY, roughness: 0.5, metalness: 0.28, ...gearDetail, envMapIntensity: 0.6 }),
      gearGrayDark: coated({ color: P.EQUIPMENT_GRAY_DARK, roughness: 0.54, metalness: 0.28, ...gearDetail, envMapIntensity: 0.55 }),
      gearGrayLight: coated({ color: P.EQUIPMENT_GRAY_LIGHT, roughness: 0.48, metalness: 0.28, ...gearDetail, envMapIntensity: 0.65 }),
      gearCream: coated({ color: P.GEAR_CREAM, roughness: 0.55, metalness: 0.12, ...gearDetail, envMapIntensity: 0.5 }),
      gearFascia: std({ color: P.GEAR_FASCIA, roughness: 0.42, metalness: 0.38, envMapIntensity: 0.5 }),
      perforated: std({ color: P.EQUIPMENT_GRAY_DARK, roughness: 0.6, metalness: 0.5, roughnessMap: perf }),

      // Conductors
      copper: std({ color: P.COPPER, roughness: 0.32, metalness: 0.9 }),
      copperBright: std({ color: P.COPPER_BRIGHT, roughness: 0.3, metalness: 0.92 }),

      // Safety surfaces
      hazardStripe: std({
        map: hazard,
        emissiveMap: hazard,
        emissive: P.HAZARD_YELLOW,
        emissiveIntensity: 0.35,
        roughness: 0.85,
      }),
      fiberYellow: std({ color: P.FIBER_YELLOW, roughness: 0.5, metalness: 0.1 }),
      fireRed: std({ color: P.FIRE_RED, roughness: 0.45, metalness: 0.3 }),
      fireRedBright: std({ color: P.FIRE_RED_BRIGHT, roughness: 0.4, metalness: 0.2 }),

      // Print / paper
      paper: std({ color: P.PAPER, roughness: 0.8, metalness: 0.0 }),
      // White powder coat: a little metalness gives it a satin sheen.
      labelWhite: coated({ color: P.LABEL_WHITE, roughness: 0.58, metalness: 0.14, ...gearDetail, envMapIntensity: 0.5 }),
      // Label stock seen from above, under a ceiling light. `labelWhite` glares there.
      labelStock: std({ color: '#8a8d8a', roughness: 0.9, metalness: 0.0, envMapIntensity: 0.2 }),
      nameplate: std({ color: P.NAMEPLATE_BLACK, roughness: 0.4, metalness: 0.1 }),

      // Locks, for a count that another system reports
      lockRed: std({ color: P.LOCK_RED, roughness: 0.4, metalness: 0.3 }),
      lockBlue: std({ color: P.LOCK_BLUE, roughness: 0.4, metalness: 0.3 }),
      lockLaminated: std({ color: P.LOCK_LAMINATED, roughness: 0.35, metalness: 0.8 }),
      brass: std({ color: P.LOCK_BRASS, roughness: 0.35, metalness: 0.85 }),

      // Lamps and lit digits
      greenEmissive: emissive(P.LED_GREEN, 4),
      amberEmissive: emissive(P.LED_AMBER, 4.5),
      redEmissive: emissive(P.LED_RED, 5),
      blueEmissive: emissive(P.LED_BLUE, 3.6),
      meterDigits: emissive(P.METER_GREEN, 3),
      // Linear light fitting: a dark housing and a bright lens
      fixtureHousing: std({ color: '#0e1218', roughness: 0.5, metalness: 0.4, emissive: '#18202c', emissiveIntensity: 0.06 }),
      coolFixture: emissive(P.LIGHT_COOL, 1.7),

      // Brushed stainless (cart tops, kick plates, bench edging, handles).
      brushedSteel: std({
        color: '#b9bec4',
        roughness: 0.36,
        metalness: 0.9,
        roughnessMap: brushed.roughnessMap,
        normalMap: brushed.normalMap,
        normalScale: new THREE.Vector2(0.25, 0.25),
        envMapIntensity: 0.95,
      }),
      // Molded plastic with a fine grain
      moldedBlack: std({ color: '#1c1f24', roughness: 0.72, metalness: 0.02, normalMap: grain, normalScale: new THREE.Vector2(0.22, 0.22), envMapIntensity: 0.45 }),
      moldedSlate: std({ color: '#3a4a55', roughness: 0.7, metalness: 0.02, normalMap: grain, normalScale: new THREE.Vector2(0.22, 0.22), envMapIntensity: 0.45 }),
      moldedOrange: std({ color: '#d2611f', roughness: 0.66, metalness: 0.02, normalMap: grain, normalScale: new THREE.Vector2(0.2, 0.2), envMapIntensity: 0.4 }),
      rubberBlack: std({ color: '#121417', roughness: 0.92, metalness: 0 }),

      // Cabling
      cableBlue: std({ color: P.CABLE_BLUE, roughness: 0.6 }),
      cableRed: std({ color: P.CABLE_RED, roughness: 0.6 }),
      cableBlack: std({ color: P.CABLE_BLACK, roughness: 0.65 }),
      velcro: std({ color: P.VELCRO_BAND, roughness: 0.8 }),
    };
  }, [floorTex, sealedTex, detail, perf, hazard, peel, wear, brushed, grain]);
}
