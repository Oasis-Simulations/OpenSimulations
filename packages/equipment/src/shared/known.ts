/**
 * What a cabinet may show when a live feed does not know something. A lamp or a number that guesses is
 * worse than none, so lamps turn plain gray, flags say NOT KNOWN and displays say that they have no data.
 */
import { once } from '@openline3d/scene-kit';
import * as THREE from 'three';

export { supplyOf } from './lineup/readings';
export const NOT_KNOWN = 'NOT KNOWN';
/** Ground and ink of a flag that cannot tell the position. No state colour comes near it. */
export const UNKNOWN_FLAG = { bg: '#7d858c', fg: '#101214' } as const;
/** A lens that is neither lit nor dark. */
export const unknownLens = () => once('lens-not-known', () => new THREE.MeshStandardMaterial({ color: '#7d858c', roughness: 0.6 }));
