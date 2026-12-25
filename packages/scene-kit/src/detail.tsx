/**
 * Small shared parts as React components: engraved plates, printed labels, ANSI Z535 signs,
 * instanced studs. For fixed labels prefer `labels.ts`, which merges into the unit's batch.
 */
import { useEffect, useMemo } from 'react';
import * as T from 'three';
import { bevel } from './bevel';
import { fitText, printTexture, roundRect, SANS } from './print';

type Vec3 = [number, number, number];
function useLitTexture(tex: T.Texture, opts: { roughness?: number; metalness?: number } = {}) {
  const mat = useMemo(
    () =>
      new T.MeshStandardMaterial({
        map: tex,
        roughness: opts.roughness ?? 0.55,
        metalness: opts.metalness ?? 0,
        envMapIntensity: 0.55,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    [tex, opts.roughness, opts.metalness],
  );
  useEffect(
    () => () => {
      tex.dispose();
      mat.dispose();
    },
    [tex, mat],
  );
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
  const key = `${lines.join('|')}|${w}|${h}|${bg}|${fg}|${first}|${align}`;
  const tex = useMemo(
    () =>
      printTexture(w, h, (g, W, H) => {
        g.fillStyle = bg;
        g.fillRect(0, 0, W, H);
        // Engraved border line, 1.5 mm in.
        const m = Math.max(2, Math.round((0.0015 / h) * H));
        g.strokeStyle = fg;
        g.globalAlpha = 0.85;
        g.lineWidth = Math.max(1.5, H * 0.018);
        roundRect(g, m, m, W - 2 * m, H - 2 * m, H * 0.06);
        g.stroke();
        g.globalAlpha = 1;
        g.fillStyle = fg;
        g.textBaseline = 'middle';
        g.textAlign = align;
        const pad = W * 0.05,
          x = align === 'center' ? W / 2 : pad;
        const rest = lines.length - 1;
        if (!rest) {
          fitText(g, lines[0]!, x, H / 2, W - 2 * pad, H * 0.56);
          return;
        }
        const h1 = H * first,
          h2 = (H - h1 - H * 0.08) / rest;
        fitText(g, lines[0]!, x, H * 0.06 + h1 / 2, W - 2 * pad, h1 * 0.78);
        lines.slice(1).forEach((l, i) => fitText(g, l, x, H * 0.06 + h1 + h2 * (i + 0.5), W - 2 * pad, h2 * 0.74, 600));
      }),
    [key],
  );
  const face = useLitTexture(tex, { roughness: 0.42 });
  const edge = useMemo(() => new T.MeshStandardMaterial({ color: bg, roughness: 0.5 }), [bg]);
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
  const edge = useMemo(() => new T.MeshStandardMaterial({ color: backing, roughness: 0.6 }), [backing]);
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
export function SafetySign({
  word,
  lines,
  w,
  h,
  position,
  rotation,
}: {
  word: 'DANGER' | 'WARNING' | 'NOTICE' | 'CAUTION';
  lines: readonly string[];
  w: number;
  h: number;
  position: Vec3;
  rotation?: Vec3;
}) {
  const head = word === 'DANGER' ? '#c8102e' : word === 'WARNING' ? '#f26b1d' : word === 'CAUTION' ? '#f5c400' : '#0a5aa8';
  const ink = word === 'CAUTION' ? '#111' : '#fff';
  return (
    <Printed
      w={w}
      h={h}
      position={position}
      rotation={rotation}
      k={`${word}|${lines.join('|')}`}
      draw={(g, W, H) => {
        g.fillStyle = '#ffffff';
        g.fillRect(0, 0, W, H);
        const band = H * 0.3;
        g.fillStyle = '#111';
        g.fillRect(0, 0, W, band);
        g.fillStyle = head;
        roundRect(g, W * 0.03, band * 0.14, W * 0.94, band * 0.72, band * 0.12);
        g.fill();
        g.fillStyle = ink;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        // Safety alert symbol before the word.
        const sx = W * 0.5 - band * (word.length * 0.19) - band * 0.4,
          sy = band * 0.5,
          s = band * 0.26;
        if (word !== 'NOTICE') {
          g.beginPath();
          g.moveTo(sx, sy - s);
          g.lineTo(sx + s * 1.1, sy + s * 0.85);
          g.lineTo(sx - s * 1.1, sy + s * 0.85);
          g.closePath();
          g.fill();
          g.fillStyle = head;
          g.font = `900 ${s * 1.2}px ${SANS}`;
          g.fillText('!', sx, sy + s * 0.2);
          g.fillStyle = ink;
        }
        fitText(g, word, W / 2 + (word === 'NOTICE' ? 0 : band * 0.25), band * 0.52, W * 0.7, band * 0.5, 900);
        g.fillStyle = '#111';
        const lh = (H - band) / (lines.length + 0.6);
        lines.forEach((l, i) => fitText(g, l, W / 2, band + lh * (i + 0.8), W * 0.9, lh * 0.62, i === 0 ? 800 : 600));
        g.strokeStyle = '#111';
        g.lineWidth = H * 0.012;
        g.strokeRect(0, 0, W, H);
      }}
    />
  );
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
