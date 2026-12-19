/** Small marks that the drawing and its legend share. */
import { DOUBT_R, SHEET_TEXT, textWidth } from '@openline3d/layout';

/** Arrowheads along a line, pointing the way it runs. */
export function chevrons(pts: readonly (readonly [number, number])[], step: number, first = step / 2): string {
  let d = '';
  let next = first;
  let run = 0;
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1]!, pts[i]!];
    const len = Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]);
    if (!len) continue;
    const [ux, uy] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    for (; next <= run + len - 2; next += step) {
      const t = next - run;
      if (t < 2) continue;
      const [x, y] = [a[0] + ux * t, a[1] + uy * t];
      d += `M${x - 3 * ux - 4 * uy} ${y - 3 * uy + 4 * ux}L${x + 2 * ux} ${y + 2 * uy}L${x - 3 * ux + 4 * uy} ${y - 3 * uy - 4 * ux}`;
    }
    run += len;
  }
  return d;
}

/** What the reader of a drawing was not sure of and nobody has confirmed. Not a state, so it has no colour. */
export const Doubt = ({ x, y, title }: { x: number; y: number; title?: string }) => (
  <g className="ols-unread" aria-hidden="true" transform={`translate(${x} ${y})`}>
    {title && <title>{title}</title>}
    <circle r={DOUBT_R} />
    <text y={3.2}>?</text>
  </g>
);

const SIZE = SHEET_TEXT.header - 1;
/** Width of the mark on one line, and broken in two where that is all the room there is. */
export const OFF_W = [Math.ceil(textWidth('OFF NORMAL', SIZE)) + 8, Math.ceil(textWidth('NORMAL', SIZE)) + 8] as const;

/** Black on the sheet: a device that is not where the drawing wants it. Its corner is at 0,0. */
export function OffNormal({ narrow = false }: { narrow?: boolean }) {
  const w = OFF_W[narrow ? 1 : 0];
  return (
    <g className="ols-off">
      <rect width={w} height={narrow ? 22 : 13} rx={2} />
      <text x={w / 2} y={9.6}>
        {narrow ? 'OFF' : 'OFF NORMAL'}
      </text>
      {narrow && (
        <text x={w / 2} y={18.8}>
          NORMAL
        </text>
      )}
    </g>
  );
}
