import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { Instances, Instance } from './instances';
import type { KitMaterials } from './kitMaterials';
import * as P from './palette';
import { cableBundleTextures } from './materials';

type Vec3 = [number, number, number];

/** The same cable colour, but a tube with this material looks like many cables side by side.
 * Cached per base material, so every run shares one clone. */
const bundleCache = new WeakMap<THREE.Material, THREE.Material>();
export function bundleMaterial(base: THREE.Material): THREE.Material {
  const hit = bundleCache.get(base);
  if (hit) return hit;
  if (!(base instanceof THREE.MeshStandardMaterial)) return base;
  const { map, normalMap } = cableBundleTextures();
  const m = base.clone();
  m.map = map;
  m.normalMap = normalMap;
  m.normalScale = new THREE.Vector2(0.9, 0.9);
  m.roughness = Math.max(0.55, base.roughness);
  bundleCache.set(base, m);
  return m;
}

/**
 * What hangs above the equipment. A real room has a busy ceiling: ladder tray, wire basket, fiber
 * raceway, busway, lights and sprinkler pipe. Repeated parts are instanced, so a long run costs a
 * few draw calls.
 *
 * Every run lies along its own +x and is centred on `position`. `length` is in metres.
 */

/** A suspended linear light. `light` adds a real point light; leave it off for most fittings. */
export function LinearLight({
  mats,
  position,
  length = 2.4,
  rotation = [0, 0, 0],
  width = 0.16,
  light = false,
  intensity = 22,
  drop = 0.18,
}: {
  mats: KitMaterials;
  position: Vec3;
  length?: number;
  rotation?: Vec3;
  width?: number;
  light?: boolean;
  intensity?: number;
  drop?: number;
}) {
  return (
    <group position={position} rotation={rotation}>
      {/* hangers */}
      <mesh position={[-length / 2 + 0.15, -drop / 2, 0]} material={mats.steelDark}>
        <cylinderGeometry args={[0.008, 0.008, drop, 6]} />
      </mesh>
      <mesh position={[length / 2 - 0.15, -drop / 2, 0]} material={mats.steelDark}>
        <cylinderGeometry args={[0.008, 0.008, drop, 6]} />
      </mesh>
      {/* housing */}
      <mesh position={[0, -drop, 0]} material={mats.fixtureHousing}>
        <boxGeometry args={[length, 0.07, width]} />
      </mesh>
      {/* the lens is inset so that the housing shows around it */}
      <mesh position={[0, -drop - 0.036, 0]} material={mats.coolFixture}>
        <boxGeometry args={[length - 0.12, 0.03, width - 0.05]} />
      </mesh>
      {light ? <pointLight position={[0, -drop - 0.15, 0]} color={P.LIGHT_COOL} intensity={intensity} distance={9} decay={1.7} /> : null}
    </group>
  );
}

/** Ladder tray, with cable bundles when they are given. */
export function LadderRack({
  mats,
  position,
  length = 6,
  rotation = [0, 0, 0],
  width = 0.5,
  rungGap = 0.28,
  bundles = [],
}: {
  mats: KitMaterials;
  position: Vec3;
  length?: number;
  rotation?: Vec3;
  width?: number;
  rungGap?: number;
  /** cable bundles that lie in the tray */
  bundles?: { color: THREE.Material; y?: number; z?: number; radius?: number }[];
}) {
  const rungCount = Math.max(2, Math.floor(length / rungGap));
  const bandCount = Math.max(2, Math.floor(length / 0.7));
  return (
    <group position={position} rotation={rotation}>
      {/* side rails */}
      <mesh position={[0, 0, width / 2]} material={mats.ladderBlack}>
        <boxGeometry args={[length, 0.06, 0.03]} />
      </mesh>
      <mesh position={[0, 0, -width / 2]} material={mats.ladderBlack}>
        <boxGeometry args={[length, 0.06, 0.03]} />
      </mesh>
      {/* rungs */}
      <Instances limit={rungCount} material={mats.ladderBlack}>
        <boxGeometry args={[0.03, 0.03, width]} />
        {Array.from({ length: rungCount }, (_, i) => (
          <Instance key={i} position={[-length / 2 + (i + 0.5) * (length / rungCount), 0, 0]} />
        ))}
      </Instances>

      {bundles.map((b, bi) => (
        <group key={bi}>
          <mesh position={[0, b.y ?? 0.05, b.z ?? 0]} rotation={[0, 0, Math.PI / 2]} material={bundleMaterial(b.color)}>
            <cylinderGeometry args={[b.radius ?? 0.05, b.radius ?? 0.05, length, 16]} />
          </mesh>
          {/* cable ties */}
          <Instances limit={bandCount} material={mats.velcro}>
            <torusGeometry args={[(b.radius ?? 0.05) + 0.006, 0.008, 6, 12]} />
            {Array.from({ length: bandCount }, (_, i) => (
              <Instance key={i} position={[-length / 2 + (i + 0.5) * (length / bandCount), b.y ?? 0.05, b.z ?? 0]} rotation={[0, Math.PI / 2, 0]} />
            ))}
          </Instances>
        </group>
      ))}
    </group>
  );
}

/** Galvanized wire-basket tray. The cross wires are flat bars, which look the same from the floor. */
export function WireBasketTray({
  mats,
  position,
  length = 6,
  rotation = [0, 0, 0],
  width = 0.4,
  depth = 0.08,
}: {
  mats: KitMaterials;
  position: Vec3;
  length?: number;
  rotation?: Vec3;
  width?: number;
  depth?: number;
}) {
  const crossCount = Math.max(4, Math.floor(length / 0.1));
  return (
    <group position={position} rotation={rotation}>
      {/* top longitudinal edge wires */}
      <mesh position={[0, 0, width / 2]} rotation={[0, 0, Math.PI / 2]} material={mats.galv}>
        <cylinderGeometry args={[0.012, 0.012, length, 6]} />
      </mesh>
      <mesh position={[0, 0, -width / 2]} rotation={[0, 0, Math.PI / 2]} material={mats.galv}>
        <cylinderGeometry args={[0.012, 0.012, length, 6]} />
      </mesh>
      {/* bottom longitudinal wires */}
      <mesh position={[0, -depth, width / 4]} rotation={[0, 0, Math.PI / 2]} material={mats.galv}>
        <cylinderGeometry args={[0.008, 0.008, length, 6]} />
      </mesh>
      <mesh position={[0, -depth, -width / 4]} rotation={[0, 0, Math.PI / 2]} material={mats.galv}>
        <cylinderGeometry args={[0.008, 0.008, length, 6]} />
      </mesh>
      {/* cross wires */}
      <Instances limit={crossCount} material={mats.galv}>
        <boxGeometry args={[0.012, depth, width]} />
        {Array.from({ length: crossCount }, (_, i) => (
          <Instance key={i} position={[-length / 2 + (i + 0.5) * (length / crossCount), -depth / 2, 0]} />
        ))}
      </Instances>
    </group>
  );
}

/** Yellow fiber raceway, with drops where the fiber leaves it. */
export function FiberRaceway({
  mats,
  position,
  length = 6,
  rotation = [0, 0, 0],
  size = 0.14,
  downspouts = [],
}: {
  mats: KitMaterials;
  position: Vec3;
  length?: number;
  rotation?: Vec3;
  size?: number;
  /** where a drop leaves the raceway, along its own x, and how long it is */
  downspouts?: { at: number; drop?: number }[];
}) {
  return (
    <group position={position} rotation={rotation}>
      <mesh material={mats.fiberYellow}>
        <boxGeometry args={[length, size, size]} />
      </mesh>
      {/* hinged-cover seam line */}
      <mesh position={[0, size / 2 + 0.001, 0]} material={mats.fiberYellow}>
        <boxGeometry args={[length, 0.006, size * 0.7]} />
      </mesh>
      {downspouts.map((d, i) => (
        <mesh key={i} position={[d.at, -(d.drop ?? 0.5) / 2, 0]} material={mats.fiberYellow}>
          <boxGeometry args={[size, d.drop ?? 0.5, size]} />
        </mesh>
      ))}
    </group>
  );
}

/** Overhead busway with tap-off boxes. */
export function Busway({
  mats,
  position,
  length = 6,
  rotation = [0, 0, 0],
  taps = [],
}: {
  mats: KitMaterials;
  position: Vec3;
  length?: number;
  rotation?: Vec3;
  /** where the tap-off boxes are, along the busway's own x */
  taps?: number[];
}) {
  return (
    <group position={position} rotation={rotation}>
      <mesh material={mats.gearGrayDark}>
        <boxGeometry args={[length, 0.14, 0.11]} />
      </mesh>
      {/* bottom slot */}
      <mesh position={[0, -0.072, 0]} material={mats.chassis}>
        <boxGeometry args={[length, 0.02, 0.04]} />
      </mesh>
      {taps.map((tx, i) => (
        <group key={i} position={[tx, 0, 0]}>
          <mesh position={[0, -0.16, 0.02]} material={mats.gearGrayDark}>
            <boxGeometry args={[0.16, 0.2, 0.16]} />
          </mesh>
          {/* cable to the load below */}
          <mesh position={[0, -0.45, 0.02]} material={mats.chassis}>
            <cylinderGeometry args={[0.02, 0.02, 0.4, 8]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** One conduit with its couplings. */
export function ConduitRun({
  mats,
  position,
  length = 2,
  rotation = [0, 0, 0],
  radius = 0.028,
  couplings = true,
}: {
  mats: KitMaterials;
  position: Vec3;
  length?: number;
  rotation?: Vec3;
  radius?: number;
  couplings?: boolean;
}) {
  const couplingCount = couplings ? Math.max(1, Math.floor(length / 1.2)) : 0;
  return (
    <group position={position} rotation={rotation}>
      <mesh rotation={[0, 0, Math.PI / 2]} material={mats.conduit}>
        <cylinderGeometry args={[radius, radius, length, 10]} />
      </mesh>
      {couplingCount > 0 ? (
        <Instances limit={couplingCount} material={mats.conduit}>
          <cylinderGeometry args={[radius * 1.35, radius * 1.35, 0.05, 10]} />
          {Array.from({ length: couplingCount }, (_, i) => (
            <Instance key={i} position={[-length / 2 + (i + 1) * (length / (couplingCount + 1)), 0, 0]} rotation={[0, 0, Math.PI / 2]} />
          ))}
        </Instances>
      ) : null}
    </group>
  );
}

/** Parallel conduits that drop from a strut into a pull box. All conduits are one draw call. */
export function ConduitBank({
  mats,
  position,
  rotation = [0, 0, 0],
  count = 5,
  spacing = 0.12,
  length = 1.6,
  radius = 0.022,
  pullBox = true,
}: {
  mats: KitMaterials;
  position: Vec3;
  rotation?: Vec3;
  count?: number;
  spacing?: number;
  length?: number;
  radius?: number;
  pullBox?: boolean;
}) {
  const total = (count - 1) * spacing;
  return (
    <group position={position} rotation={rotation}>
      {/* the conduits run down, along -y */}
      <Instances limit={count} material={mats.conduit}>
        <cylinderGeometry args={[radius, radius, length, 8]} />
        {Array.from({ length: count }, (_, i) => (
          <Instance key={i} position={[-total / 2 + i * spacing, -length / 2, 0]} />
        ))}
      </Instances>
      {/* strut */}
      <mesh position={[0, 0.02, -0.02]} material={mats.galv}>
        <boxGeometry args={[total + 0.16, 0.04, 0.04]} />
      </mesh>
      {pullBox ? (
        <mesh position={[0, -length - 0.12, 0.01]} material={mats.gearGrayDark}>
          <boxGeometry args={[total + 0.2, 0.24, 0.1]} />
        </mesh>
      ) : null}
    </group>
  );
}

/** Sprinkler pipe with pendant heads. */
export function SprinklerRun({
  mats,
  position,
  length = 6,
  rotation = [0, 0, 0],
  radius = 0.035,
  heads = 4,
}: {
  mats: KitMaterials;
  position: Vec3;
  length?: number;
  rotation?: Vec3;
  radius?: number;
  heads?: number;
}) {
  return (
    <group position={position} rotation={rotation}>
      <mesh rotation={[0, 0, Math.PI / 2]} material={mats.fireRed}>
        <cylinderGeometry args={[radius, radius, length, 12]} />
      </mesh>
      <Instances limit={heads} material={mats.fireRed}>
        <cylinderGeometry args={[0.014, 0.02, 0.12, 8]} />
        {Array.from({ length: heads }, (_, i) => (
          <Instance key={i} position={[-length / 2 + (i + 0.5) * (length / heads), -0.08, 0]} />
        ))}
      </Instances>
      {/* pendant deflectors */}
      <Instances limit={heads} material={mats.brass}>
        <cylinderGeometry args={[0.03, 0.03, 0.012, 10]} />
        {Array.from({ length: heads }, (_, i) => (
          <Instance key={i} position={[-length / 2 + (i + 0.5) * (length / heads), -0.15, 0]} />
        ))}
      </Instances>
    </group>
  );
}

/** A cable that hangs between two points. */
export function CableDrop({ from, to, sag = 0.4, radius = 0.02, color = P.CABLE_BLACK }: { from: Vec3; to: Vec3; sag?: number; radius?: number; color?: string }) {
  const geo = useMemo(() => {
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    mid.y -= sag;
    const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
    return new THREE.TubeGeometry(curve, 16, radius, 8, false);
  }, [from, to, sag, radius]);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <mesh geometry={geo}>
      <meshStandardMaterial color={color} roughness={0.6} />
    </mesh>
  );
}
