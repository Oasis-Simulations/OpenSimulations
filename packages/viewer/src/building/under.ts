/** The building element a ray meets first, leaving out all that is not drawn. */
import * as THREE from 'three';
import type { Building, BuildingElement } from '@openline3d/bim';

const shown = (o: THREE.Object3D | null): boolean => !o || (o.visible && shown(o.parent));

export function elementUnder(building: Pick<Building, 'object' | 'elementAt'>, ray: THREE.Raycaster): BuildingElement | null {
  for (const hit of ray.intersectObject(building.object, true)) {
    if (!(hit.object instanceof THREE.Mesh) || !shown(hit.object)) continue;
    const material = hit.object.material as THREE.Material | THREE.Material[];
    const own = Array.isArray(material) ? material[hit.face?.materialIndex ?? 0] : material;
    if (!own?.visible) continue;
    // the storey is cut open from above: nobody can mean a roof that is not there to see
    const cut = own.clippingPlanes?.some((p) => p.distanceToPoint(hit.point) < 0);
    const element = building.elementAt(hit);
    // but the machines are drawn whole
    if (cut && !(element && (building.object.userData.whole as ReadonlySet<string> | undefined)?.has(element.id))) continue;
    if (element) return element;
  }
  return null;
}
