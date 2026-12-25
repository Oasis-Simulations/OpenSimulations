/** What a ray through a building that is cut open meets first. A cut hides, and the ray does not know that. */
import * as THREE from 'three';

export const firstSeen = (ray: THREE.Raycaster, object: THREE.Object3D, cuts: readonly THREE.Plane[]): THREE.Intersection | undefined =>
  ray.intersectObject(object, true).find((hit) => cuts.every((p) => p.distanceToPoint(hit.point) >= 0));
