import type { Model, SheetLayout } from '@openline3d/core';
import { autoLayout } from './sheet/auto';
import { drawnLayout, hasPositions } from './sheet/drawing';

export { glyphOf, groupTitle, HALF, ownTag, symbolOf, systemText, voltageText, windingsOf, type Glyph, type Winding } from './sheet/symbols';
export { junctions, labelBox, TEXT as SHEET_TEXT, textWidth, titleSpot, wrap } from './sheet/text';
export { glyphsOf, LIVE_WORDS, OFF_NORMAL, paperOf, uncheckedWords, type Ink, type LineTone, type Paper, type PaperOptions } from './sheet/paper';
export { FAR_PX, farBaseline, farBox, farLabels, farTags, inkOf, LINEUP, OPEN_WORD, READ, type FarLabels, type FarTag } from './sheet/far';
export { CABLE, cableNotes, cableText, DOUBT_R, doubtSpots, type CableNote, type CableNotes, type DoubtSpot } from './sheet/notes';
export { drawingScale, drawnLayout, hasPositions, withPositions, type DrawingOptions } from './sheet/drawing';

/** Lay the one-line out as a drawing. Uses the positions in the document when every node has one. */
export function layoutSheet(model: Model): SheetLayout {
  return hasPositions(model) ? drawnLayout(model) : autoLayout(model);
}
