/**
 * Hides parts of a merged mesh with the unit they belong to. Which units are not drawn now is one row
 * of a small texture; each vertex knows the units it needs.
 */
import * as THREE from 'three';
import type { Of } from '../space/holds';
import { patch } from './patch';

export class Gone {
  readonly map: { value: THREE.DataTexture };
  private readonly row = new Map<string, number>();
  private readonly data: Uint8Array<ArrayBuffer>;
  constructor(units: readonly { key: string }[]) {
    this.data = new Uint8Array(Math.max(1, units.length));
    units.forEach((u, i) => this.row.set(u.key, i));
    const t = new THREE.DataTexture(this.data, this.data.length, 1, THREE.RedFormat, THREE.UnsignedByteType);
    t.unpackAlignment = 1;
    t.minFilter = t.magFilter = THREE.NearestFilter;
    t.needsUpdate = true;
    this.map = { value: t };
  }
  /** what goes into `aOf` */
  code([a, b]: Of): [number, number] {
    const of = (k: string | null) => (k === null ? -1 : (this.row.get(k) ?? -1));
    return [of(a), of(b)];
  }
  write(gone: ReadonlySet<string>): void {
    for (const [key, i] of this.row) this.data[i] = gone.has(key) ? 255 : 0;
    this.map.value.needsUpdate = true;
  }
  dispose(): void {
    this.map.value.dispose();
  }
}

export const GONE_HEAD = `uniform sampler2D uGone;
attribute vec2 aOf;
bool isGone() {
  return (aOf.x > -0.5 && texelFetch(uGone, ivec2(int(aOf.x + 0.5), 0), 0).r > 0.5) || (aOf.y > -0.5 && texelFetch(uGone, ivec2(int(aOf.y + 0.5), 0), 0).r > 0.5);
}`;
/** The geometry must carry `aOf`. */
export function goesWith<M extends THREE.Material>(m: M, gone: Gone): M {
  return patch(m, 'gone', (s) => {
    s.uniforms.uGone = gone.map;
    s.vertexShader = s.vertexShader
      .replace('void main() {', `${GONE_HEAD}\nvoid main() {`)
      .replace('#include <project_vertex>', 'if (isGone()) transformed = vec3(0.0);\n#include <project_vertex>');
  });
}
