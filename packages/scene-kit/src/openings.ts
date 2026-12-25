import * as THREE from 'three';
import type { Batch, V3 } from './batch';
import { cached, once, tiled } from './cache';
import { applyPerforationLod, applyPunched, applySeam } from './shading';

/** A grid of dark dots on grey: the cheap look of perforated steel, for a face that needs no real
 * holes. Use `perforatedSteel` when the inside has to show through. */
export function perforatedMetalTexture(repeat = 3): THREE.Texture {
  return cached(`perf-${repeat}`, () => {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#9aa5b3';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#20262f';
    const step = size / 8;
    for (let y = step / 2; y < size; y += step) {
      for (let x = step / 2; x < size; x += step) {
        ctx.beginPath();
        ctx.arc(x, y, step * 0.28, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat, repeat);
    return tex;
  });
}

/** Round holes in staggered rows as an alpha map: white is steel, black is a hole. The caller sets
 * `.repeat` so that the holes stay round and have a real pitch. Pair it with
 * `applyPerforationLod`, or a far door shimmers and then vanishes. */
export function rackDoorPerfTexture(holesPerTile = 10, openFraction = 0.62): THREE.Texture {
  return cached(`door-perf-${holesPerTile}-${openFraction}`, () => {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    // steel web = opaque
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
    // round holes = transparent (staggered rows, like real perforated steel)
    ctx.fillStyle = '#000000';
    const step = size / holesPerTile;
    const r = step * 0.5 * Math.sqrt(openFraction);
    for (let row = 0; row < holesPerTile; row++) {
      const y = step * (row + 0.5);
      const offset = row % 2 ? step * 0.5 : 0;
      for (let col = -1; col <= holesPerTile; col++) {
        const x = step * col + offset + step * 0.5;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    // Modest anisotropy: enough to keep near holes crisp, low enough that the
    // grazing-angle far doors mip cleanly to a solid plane (avoids the
    // crescent streaking heavy aniso produces on binary alpha).
    tex.anisotropy = 4;
    return tex;
  });
}

/**
 * Perforated door steel: real round cut-outs (alpha test) at 10.5 mm pitch,
 * faded with distance so that far doors do not shimmer. One material per repeat.
 */
export function perforatedSteel(w: number, h: number, color = '#2e3235'): THREE.MeshStandardMaterial {
  const pitch = 0.0105 * 10;
  const rx = Math.max(1, Math.round(w / pitch)),
    ry = Math.max(1, Math.round(h / pitch));
  return once(`perf-${rx}x${ry}-${color}`, () =>
    applyPerforationLod(
      new THREE.MeshStandardMaterial({
        color,
        roughness: 0.48,
        metalness: 0.34,
        envMapIntensity: 0.8,
        alphaMap: tiled(rackDoorPerfTexture(10, 0.5), rx, ry),
        alphaTest: 0.5,
        side: THREE.DoubleSide,
      }),
      10,
      0.5,
    ),
  );
}

let filterTex: THREE.Texture | null = null;
/** Pleated air filter media behind a door mesh: dark charcoal with vertical pleats. */
export function filterMedia(): THREE.MeshStandardMaterial {
  return once('filter', () => {
    if (!filterTex) {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 8;
      const g = c.getContext('2d')!;
      for (let x = 0; x < 64; x++) {
        const k = 0.5 + 0.5 * Math.cos((x / 64) * Math.PI * 2);
        const v = Math.round(18 + k * 22);
        g.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
        g.fillRect(x, 0, 1, 8);
      }
      filterTex = new THREE.CanvasTexture(c);
      filterTex.colorSpace = THREE.SRGBColorSpace;
      filterTex.wrapS = filterTex.wrapT = THREE.RepeatWrapping;
      filterTex.repeat.set(40, 1);
    }
    return new THREE.MeshStandardMaterial({ map: filterTex, roughness: 0.95, metalness: 0 });
  });
}

/** The same paint with a change to its shader. `clone` does not copy the shader patch of the paint, so it is handed on. */
function repaint(paint: THREE.MeshStandardMaterial, change: (m: THREE.MeshStandardMaterial) => void): THREE.MeshStandardMaterial {
  const m = paint.clone();
  m.onBeforeCompile = paint.onBeforeCompile;
  m.customProgramCacheKey = paint.customProgramCacheKey;
  change(m);
  return m;
}
const OPEN = 0.62;
/** Sheet steel in the colour of `paint` with square punched openings. Use it through `punchedField`. */
const punched = (paint: THREE.MeshStandardMaterial) => once(`punched-${paint.uuid}`, () => repaint(paint, (m) => applyPunched(m, OPEN)));
const seam = (paint: THREE.MeshStandardMaterial) =>
  once(`seam-${paint.uuid}`, () =>
    repaint(paint, (m) => {
      applySeam(m);
      Object.assign(m, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
      // a line for the picture on the screen: a file with the real shapes does not want it
      m.userData.screenOnly = true;
    }),
  );

/** A vent of punched openings on a flat sheet, facing +z. The pattern has whole openings only. */
export function punchedField(b: Batch, paint: THREE.MeshStandardMaterial, w: number, h: number, pos: V3, pitch = 0.016) {
  const nx = Math.max(1, Math.floor(w / pitch));
  const ny = Math.max(1, Math.floor(h / pitch));
  const g = new THREE.PlaneGeometry(nx * pitch, ny * pitch);
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * nx, uv.getY(i) * ny);
  b.add(g, punched(paint), pos);
}

/** Width of the strip that a seam is drawn on, on each side of the gap. */
const BAND = 0.02;
/**
 * The seams round a flat leaf, facing +z, in its own paint. `w` and `h` reach to the middle of the
 * gap, `half` is half its width. Two leaves side by side draw one half of the line each; the sheet
 * round an opening draws its half with `outside`. `printed`: a scored line without a gap behind it,
 * which is drawn close by as well.
 */
export function seamFrame(b: Batch, paint: THREE.MeshStandardMaterial, w: number, h: number, pos: V3, half: number, { outside = false, printed = false } = {}) {
  const t = outside ? -BAND : Math.min(BAND, w / 2, h / 2);
  const [x, y] = [w / 2, h / 2];
  // the shader reads the sign as `printed`
  const line = printed ? -half : half;
  const p: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const outer = [-x, -y, x, -y, x, y, -x, y];
  const inner = [-x + t, -y + t, x - t, -y + t, x - t, y - t, -x + t, y - t];
  // four strips that meet at 45 degrees, so that no strip paints over the line of its neighbour
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const n = p.length / 3;
    p.push(outer[2 * i]!, outer[2 * i + 1]!, 0, outer[2 * j]!, outer[2 * j + 1]!, 0, inner[2 * j]!, inner[2 * j + 1]!, 0, inner[2 * i]!, inner[2 * i + 1]!, 0);
    uv.push(0, line, 0, line, Math.abs(t), line, Math.abs(t), line);
    index.push(...(outside ? [n, n + 2, n + 1, n, n + 3, n + 2] : [n, n + 1, n + 2, n, n + 2, n + 3]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(
      Array.from({ length: p.length }, (_, i) => (i % 3 === 2 ? 1 : 0)),
      3,
    ),
  );
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  b.add(g, seam(paint), pos);
}
