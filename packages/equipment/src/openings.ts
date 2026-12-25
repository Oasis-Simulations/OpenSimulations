import * as T from 'three';
import { applyPerforationLod, applyPunched, cached } from '@openline3d/scene-kit';

const ROWS = 10;

/** Staggered round holes, black on white. `open` is the area of a hole in its cell. */
function holes(open: number): T.Texture {
  return cached(`equipment-holes-${open}`, () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const g = canvas.getContext('2d')!;
    const step = canvas.width / ROWS;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = '#000';
    for (let row = 0; row < ROWS; row++)
      for (let column = 0; column <= ROWS; column++) {
        g.beginPath();
        g.arc(step * (column + (row % 2 ? 0 : 0.5)), step * (row + 0.5), (step / 2) * Math.sqrt(open), 0, 2 * Math.PI);
        g.fill();
      }
    const texture = new T.CanvasTexture(canvas);
    texture.wrapS = texture.wrapT = T.RepeatWrapping;
    texture.anisotropy = 4;
    return texture;
  });
}

const done = new WeakSet<T.Material>();
/** Model files hold no cut-out patterns and no colour above white, so a finish names them and they are added once. */
export function finish(m: T.MeshStandardMaterial): void {
  if (done.has(m)) return;
  done.add(m);
  const { holes: open, punched, gain } = m.userData as { holes?: number[]; punched?: number; gain?: number };
  if (gain) m.color.multiplyScalar(gain);
  if (punched) applyPunched(m, punched);
  if (!open) return;
  const [share, x, y] = open as [number, number, number];
  m.alphaMap = holes(share);
  if (x !== 1 || y !== 1) {
    m.alphaMap = m.alphaMap.clone();
    m.alphaMap.repeat.set(x, y);
  }
  if (m.transparent) {
    // blended holes average out with distance, so what turns or glows behind them still shows
    m.depthWrite = true;
    m.forceSinglePass = true;
  } else applyPerforationLod(m, ROWS, share);
  m.needsUpdate = true;
}
