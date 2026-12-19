/** The buttons above the drawing and the row of items to add. */
import { memo, type PointerEvent } from 'react';
import { NODE_TYPES, type NodeType } from '@openline3d/core';
import type { Glyph } from '@openline3d/layout';
import { Icon } from '../SheetView';
import { SymbolArt } from '../symbols';

export interface ToolsProps {
  undo: (() => void) | null;
  redo: (() => void) | null;
  /** null when nothing is selected */
  remove: (() => void) | null;
  area: boolean;
  setArea(on: boolean): void;
  /** opacity of the imported page in percent, or null without one */
  opacity: number | null;
  setOpacity(v: number): void;
  palette: boolean;
  setPalette(open: boolean): void;
  adding: NodeType | null;
  /** choose what the next click on the drawing puts there */
  choose(t: NodeType | null): void;
  /** a press on a symbol, which may become a drag onto the drawing */
  grab(t: NodeType, e: PointerEvent): void;
  /** put it on the drawing at once, for a key press */
  place(t: NodeType): void;
}

export function Tools(p: ToolsProps) {
  return (
    <>
      <div className="ols-tools" role="toolbar" aria-label="Edit">
        <button type="button" className="ols-btn ols-add" aria-expanded={p.palette} onClick={() => p.setPalette(!p.palette)}>
          <Icon d="M8 3v10M3 8h10" /> Add
        </button>
        <Tool name="Undo" keys="Ctrl+Z" off={!p.undo} onClick={() => p.undo?.()} d="M6 3L2.5 6.5L6 10M2.5 6.5H10a3.5 3.5 0 0 1 0 7H7" />
        <Tool name="Redo" keys="Ctrl+Shift+Z" off={!p.redo} onClick={() => p.redo?.()} d="M10 3l3.5 3.5L10 10M13.5 6.5H6a3.5 3.5 0 0 0 0 7h3" />
        <Tool name="Delete" keys="Delete" off={!p.remove} onClick={() => p.remove?.()} d="M3 4.5h10M6.5 4.5V2.5h3v2M4.5 4.5l.5 9h6l.5 -9M7 7v4M9 7v4" />
        <Tool
          name="Select an area"
          keys="Shift and drag"
          on={p.area}
          onClick={() => p.setArea(!p.area)}
          d="M2.5 5V2.5H5M11 2.5h2.5V5M13.5 11v2.5H11M5 13.5H2.5V11M7 2.5h2M7 13.5h2M2.5 7v2M13.5 7v2"
        />
        {p.opacity !== null && (
          <label className="ols-page" title="How much of the imported page shows through">
            <span>Imported page</span>
            <input type="range" min={0} max={100} step={5} value={p.opacity} aria-valuetext={`${p.opacity} percent`} onChange={(e) => p.setOpacity(Number(e.target.value))} />
          </label>
        )}
      </div>
      <div className="ols-palette" data-open={p.palette || undefined} role="group" aria-label="Add an item">
        {NODE_TYPES.map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={p.adding === t}
            onPointerDown={(e) => p.grab(t, e)}
            // Enter and Space send a click without a pointer: put it on the sheet at once
            onClick={(e) => {
              if (e.detail === 0) return p.place(t);
              p.choose(p.adding === t ? null : t);
            }}
          >
            <PaletteArt type={t} />
            <span>{SHORT[t]}</span>
          </button>
        ))}
      </div>
    </>
  );
}

function Tool({ name, keys, d, off, on, onClick }: { name: string; keys: string; d: string; off?: boolean; on?: boolean; onClick(): void }) {
  return (
    <button type="button" className="ols-tool" aria-label={name} title={`${name} (${keys})`} disabled={off} aria-pressed={on} onClick={onClick}>
      <Icon d={d} />
    </button>
  );
}

const SHORT: Readonly<Record<NodeType, string>> = {
  utility: 'Utility',
  generator: 'Generator',
  transformer: 'Transf.',
  bus: 'Bus',
  breaker: 'Breaker',
  switch: 'Switch',
  fuse: 'Fuse',
  ats: 'ATS',
  sts: 'STS',
  ups: 'UPS',
  battery: 'Battery',
  pdu: 'PDU',
  panel: 'Panel',
  load: 'Load',
};
export const PaletteArt = memo(function PaletteArt({ type }: { type: NodeType }) {
  const wide = type === 'ups' ? 128 : type === 'ats' || type === 'sts' ? 76 : 56;
  const [hw, hh] = type === 'ups' ? [60, 35] : type === 'panel' ? [22, 12] : type === 'bus' ? [26, 3] : [12, 12];
  const ins =
    type === 'ats' ? [tap('normal', -20), tap('emergency', 20)] : type === 'sts' ? [tap('s1', -20), tap('s2', 20)] : type === 'ups' ? [tap('input', -30), tap('bypass', 30)] : [];
  return (
    <svg viewBox={`${-wide / 2} ${-wide / 2} ${wide} ${wide}`} width="30" height="30" aria-hidden="true" className="ols-art">
      <g className="ols-line-live ols-load-live">
        <SymbolArt symbol={type as Glyph} dir="down" hw={hw} hh={hh} position="closed" ins={ins} source={type === 'sts' ? 's1' : 'normal'} upsMode="inverter" />
      </g>
    </svg>
  );
});
const tap = (port: string, at: number) => ({ port, at, tone: 'ols-e-live' });
