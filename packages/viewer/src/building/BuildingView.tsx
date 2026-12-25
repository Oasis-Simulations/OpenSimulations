/** A real building model in place of the built room, opened up from above at the storey in view. */
import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { BuildingElement } from '@openline3d/bim';
import { useView, type Place } from '../view';
import * as M from '../room/materials';
import { intoHaze, patch, sameLook } from '../room/patch';
import { HAZE } from '../room/Site';
import type { Space } from '../space/space';

/** What a building is made of, and what runs through it from room to room. All other elements that stand on a floor are equipment. */
const FABRIC =
  /^(IFC)?(WALL|CURTAINWALL|COLUMN|BEAM|MEMBER|PLATE|SLAB|ROOF|COVERING|DOOR|WINDOW|OPENING|STAIR|RAMP|RAILING|FOOTING|PILE|CHIMNEY|SPACE|ZONE|SITE|BUILDING$|BUILDINGSTOREY|GRID|ANNOTATION|GEOGRAPHIC|SHADINGDEVICE|REINFORC|TENDON|LIGHTFIXTURE|LAMP|\w*SEGMENT|\w*FITTING|\w*TERMINAL)/i;
/** Without a class, as in a GLB or a proxy, a thing of this size on the floor can be a machine. */
const MACHINE = { flat: 16, high: 8, low: 0.4 };
/**
 * The elements that are drawn whole when the storey is cut open: everything the one-line was matched
 * to, and the other machines of the storey, whether or not this one-line knows them.
 */
export function machinesOf(elements: readonly BuildingElement[], ground: number, matched: ReadonlySet<string>): BuildingElement[] {
  const known = new Map(elements.map((e) => [e.id, e]));
  const is = new Map<string, boolean>();
  const judge = (e: BuildingElement): boolean => {
    const had = is.get(e.id);
    if (had !== undefined) return had;
    // a file may name an element as a part of itself
    is.set(e.id, matched.has(e.id));
    const { size, center, type } = e;
    const foot = center[1] - size[1] / 2;
    const classed = /^IFC/i.test(type) && !/^IFC(BUILDINGELEMENTPROXY|BUILDINGELEMENTPART|ELEMENTASSEMBLY)/i.test(type);
    const [a, b] = [Math.max(size[0], size[2]), Math.min(size[0], size[2])];
    const parent = e.parent === undefined ? undefined : known.get(e.parent);
    const yes =
      matched.has(e.id) ||
      (!FABRIC.test(type) && !!parent && judge(parent)) ||
      (!FABRIC.test(type) &&
        // hung on a wall within reach, or on the floor; not under the ceiling and not on the storey above
        foot < ground + 1.9 &&
        center[1] + size[1] / 2 > ground &&
        (classed || (type !== 'Node' && a < MACHINE.flat && b > 0.15 && b < MACHINE.high && size[1] > MACHINE.low && size[1] < MACHINE.high)));
    is.set(e.id, yes);
    return yes;
  };
  return elements.filter(judge);
}

/**
 * Where the storey is cut open for the view from above: over the heads of the equipment, under the
 * structure of its ceiling. A cut right under the roof would leave beams, ducts and ceiling tiles in
 * the way, and a roof that slopes. Machines that are taller than the ceiling stay whole all the same,
 * see `machinesOf`: this height is for the walls.
 */
export function sectionHeight(space: Pick<Space, 'ground' | 'bounds' | 'roofAt'>, machines: readonly Pick<BuildingElement, 'center' | 'size'>[]): number {
  const { ground, bounds: b } = space;
  const roof = space.roofAt((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2, ground + 0.5);
  const tops = machines.filter((t) => t.center[1] > ground && t.center[1] < roof).map((t) => t.center[1] + t.size[1] / 2);
  return Math.min(roof - 0.05, Math.max(ground + 2.3, ...tops.filter((y) => y < roof).map((y) => y + 0.12)));
}

/** The section plane passes by the elements that `Building.keepWhole` named. */
function sparesMachines<M extends THREE.Material>(m: M): M {
  return patch(m, 'whole', (s) => {
    s.vertexShader = s.vertexShader.replace('void main() {', 'attribute float aWhole;\nvarying float vWhole;\nvoid main() {\n  vWhole = aWhole;');
    s.fragmentShader = s.fragmentShader
      .replace('void main() {', 'varying float vWhole;\nvoid main() {')
      .replace('#include <clipping_planes_fragment>', 'if (vWhole < 0.5) {\n#include <clipping_planes_fragment>\n}');
  });
}

export function BuildingView({ place }: { place: Place }) {
  const view = useView();
  const gl = useThree((s) => s.gl);
  const building = place.building!;
  const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e4), []);
  const lid = useMemo(() => ({ value: 0 }), []);
  const land = useMemo(() => {
    const [a, b] = [building.bounds.min, building.bounds.max];
    const m = sameLook(M.grass());
    // the file gets the building and not the field that we put around it
    m.userData.screenOnly = true;
    return intoHaze(m, { x: (a[0] + b[0]) / 2, z: (a[2] + b[2]) / 2, r: Math.hypot(b[0] - a[0], b[2] - a[2]) / 2 + 3 }, HAZE, lid);
  }, [building, lid]);
  useEffect(() => () => land.dispose(), [land]);
  const machines = useMemo(() => machinesOf(building.elements, place.space.ground, new Set(place.targets.map((t) => t.host))), [building, place]);
  const section = useMemo(() => sectionHeight(place.space, [...place.targets, ...machines]), [place, machines]);
  useEffect(() => {
    const ids = building.keepWhole ? machines.map((e) => e.id) : [];
    building.keepWhole?.(ids);
    building.object.userData.whole = new Set(ids);
  }, [building, machines]);
  useEffect(() => {
    const was = gl.localClippingEnabled;
    gl.localClippingEnabled = true;
    const seen = new Map<THREE.Material, Pick<THREE.Material, 'clippingPlanes' | 'side' | 'clipShadows' | 'onBeforeCompile' | 'customProgramCacheKey'>>();
    building.object.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = m.receiveShadow = true;
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        if (seen.has(mat)) continue;
        const { clippingPlanes, side, clipShadows, onBeforeCompile, customProgramCacheKey } = mat;
        seen.set(mat, { clippingPlanes, side, clipShadows, onBeforeCompile, customProgramCacheKey });
        sparesMachines(mat);
        mat.clippingPlanes = [plane];
        // a roof that is cut away must not keep its shadow on the floor
        mat.clipShadows = true;
        // a cut wall shows its inside, not a hole
        mat.side = THREE.DoubleSide;
        mat.needsUpdate = true;
      }
    });
    view.shadows = true;
    view.wake();
    return () => {
      gl.localClippingEnabled = was;
      for (const [mat, old] of seen) {
        Object.assign(mat, old);
        mat.needsUpdate = true;
      }
    };
  }, [building, gl, plane, view]);
  useFrame((_, dt) => {
    const { rig } = view;
    const top = building.bounds.max[1] + 0.5;
    const want = rig.high ? Math.min(top, section) : top;
    if (plane.constant > 1e3) plane.constant = want;
    if (Math.abs(plane.constant - want) < 0.005) {
      if (plane.constant !== want) view.shadows = true;
      plane.constant = want;
    } else {
      plane.constant = THREE.MathUtils.damp(plane.constant, want, 5, Math.min(dt, 0.1));
      view.shadows = true;
      view.wake(100);
    }
    rig.lid = rig.high ? 0 : 1;
    lid.value = rig.lid;
  });
  return (
    <group name="building">
      <primitive object={building.object} dispose={null} />
      <mesh material={land} rotation-x={-Math.PI / 2} position={[0, building.bounds.min[1] - 0.06, 0]} receiveShadow>
        <planeGeometry args={[1400, 1400]} />
      </mesh>
    </group>
  );
}
