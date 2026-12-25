/**
 * Small shared parts as React components: engraved plates, printed labels, ANSI Z535 signs,
 * instanced studs. For fixed labels prefer `labels.ts`, which merges into the unit's batch.
 */
import { useEffect, useMemo } from 'react';
import * as T from 'three';
import { bevel } from './bevel';
import { drawPlate, drawSign, type SignWord } from './faces';
import { faceMaterial, printTexture } from './print';

type Vec3 = [number, number, number];
function useLitTexture(tex: T.Texture, opts: { roughness?: number; metalness?: number } = {}) {
  const mat = useMemo(() => faceMaterial(tex, opts), [tex, opts.roughness, opts.metalness]);
  useEffect(
    () => () => {
      tex.dispose();
      mat.dispose();
    },
    [tex, mat],
  );
  return mat;
}
/** The plain body behind a face. */
function useBacking(color: string, roughness: number) {
  const mat = useMemo(() => new T.MeshStandardMaterial({ color, roughness }), [color, roughness]);
  useEffect(() => () => mat.dispose(), [mat]);
  return mat;
}

/**
 * An engraved laminated plate (lamacoid): `bg` face, `fg` letters, a thin
 * bevelled body. Lines: the first is the big code, the rest the description.
 */
export function Plate({
  lines,
  w,
  h,
  position,
  rotation,
  bg = '#f2f2ee',
  fg = '#15181b',
  d = 0.0025,
  first = 0.5,
  align = 'center',
}: {
  lines: readonly string[];
  w: number;
  h: number;
  position: Vec3;
  rotation?: Vec3;
  bg?: string;
  fg?: string;
  d?: number;
  /** Share of the plate height the first line takes. */
  first?: number;
  align?: 'center' | 'left';
}) {
  const key = JSON.stringify([lines, w, h, bg, fg, first, align]);
  const tex = useMemo(() => printTexture(w, h, drawPlate(lines, h, bg, fg, first, align)), [key]);
  const face = useLitTexture(tex, { roughness: 0.42 });
  const edge = useBacking(bg, 0.5);
  return (
    <group position={position} rotation={rotation}>
      <mesh geometry={bevel(w, h, d, 0.0012)} material={edge} position={[0, 0, d / 2]} />
      <mesh material={face} position={[0, 0, d + 0.0003]}>
        <planeGeometry args={[w, h]} />
      </mesh>
    </group>
  );
}

/**
 * A printed self-adhesive label or sign face: any drawing on one lit
 * texture (one draw call), on a thin backing.
 */
export function Printed({
  w,
  h,
  position,
  rotation,
  draw,
  k,
  d = 0.0015,
  backing = '#f4f3ee',
}: {
  w: number;
  h: number;
  position: Vec3;
  rotation?: Vec3;
  draw: (g: CanvasRenderingContext2D, W: number, H: number) => void;
  /** Redraw key (the text it shows). */
  k: string;
  d?: number;
  backing?: string;
}) {
  const tex = useMemo(() => printTexture(w, h, draw), [k, w, h]);
  const face = useLitTexture(tex);
  const edge = useBacking(backing, 0.6);
  return (
    <group position={position} rotation={rotation}>
      {d > 0 && (
        <mesh material={edge} position={[0, 0, d / 2]}>
          <boxGeometry args={[w, h, d]} />
        </mesh>
      )}
      <mesh material={face} position={[0, 0, d + 0.0003]}>
        <planeGeometry args={[w, h]} />
      </mesh>
    </group>
  );
}

/** ANSI Z535 header sign (DANGER / WARNING / NOTICE) with up to four lines of body text. */
export function SafetySign({ word, lines, w, h, position, rotation }: { word: SignWord; lines: readonly string[]; w: number; h: number; position: Vec3; rotation?: Vec3 }) {
  return <Printed w={w} h={h} position={position} rotation={rotation} k={JSON.stringify([word, lines])} draw={drawSign(word, lines)} />;
}

/** Instanced small parts: hinge barrels, bolt heads, screws. One draw call per material. */
export function Studs({ points, geometry, material, rotation }: { points: readonly Vec3[]; geometry: T.BufferGeometry; material: T.Material; rotation?: Vec3 }) {
  const mesh = useMemo(() => {
    const m = new T.InstancedMesh(geometry, material, points.length);
    const o = new T.Object3D();
    points.forEach((p, i) => {
      o.position.set(...p);
      if (rotation) o.rotation.set(...rotation);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
    return m;
  }, [points, geometry, material, rotation]);
  useEffect(() => () => mesh.dispose(), [mesh]);
  return <primitive object={mesh} />;
}
