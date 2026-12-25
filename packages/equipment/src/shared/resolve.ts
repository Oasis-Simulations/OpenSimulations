import type { PartBox, ResolvedUnit, UnitContext, UnitPort, V3 } from '@openline3d/core';

/** Inches to metres, for dimensions taken from drawings and data sheets. */
export const inch = (v: number) => v * 0.0254;

/**
 * A plain cabinet: the primary node is the body, any other node is a strip of equal width across
 * the front. Good enough for a unit whose real arrangement is not modelled yet.
 */
export function plainCabinet(ctx: UnitContext, size: V3, entry: 'top' | 'bottom' = 'top'): ResolvedUnit {
  const [w, h, d] = size;
  const parts: PartBox[] = [];
  const body = ctx.assembly?.id ?? ctx.ids[0]!;
  parts.push({ id: body, part: 'body', center: [0, h / 2, 0], size });
  const rest = ctx.ids.filter((id) => id !== body);
  rest.forEach((id, i) => {
    const cw = w / rest.length;
    parts.push({ id, part: 'cell', center: [-w / 2 + cw * (i + 0.5), h * 0.55, d / 2], size: [cw * 0.86, h * 0.5, 0.04] });
  });
  const slot = w / ctx.ids.length;
  // both ports stay in the strip of their device, apart from those of the next one
  const dx = Math.min(0.08, slot / 4);
  const ports: UnitPort[] = ctx.ids.flatMap((id, i) => {
    const x = -w / 2 + slot * (i + 0.5);
    const y = entry === 'top' ? h : 0;
    return [
      { id, end: 'line', at: [x - dx, y, -d * 0.2], entry },
      { id, end: 'load', at: [x + dx, y, -d * 0.2], entry },
    ] satisfies UnitPort[];
  });
  return { size, parts, ports };
}
