/** What the display on a piece of equipment shows. `screens/` holds one design for each kind of display. */
import { volts } from '@openline3d/core';
import type { SessionState } from '@openline3d/session';
import { paintAts, readAts } from './screens/ats';
import { banksOf } from './screens/batteries';
import { drawBattery, readBattery, upsOf } from './screens/battery';
import { drawController, engineKnown, readController } from './screens/generator';
import { drawDry, drawBox, drawMachine, drawPdu, drawRpp, paint, readBox, readDry, readMachine, readPdu, readRpp } from './screens/machine';
import { batteryRows, lcd, meterRows, tripRows } from './screens/meters';
import { drawSts, readSts } from './screens/sts';
import { drawUps, readUps } from './screens/ups';

interface Display {
  /** every value that the drawing uses */
  shows: unknown;
  draw(g: CanvasRenderingContext2D, W: number, H: number): void;
}

/** A meter on the door is squarer than a relay or a trip unit. */
const isPanelMeter = (W: number, H: number) => W < 1.5 * H;

function displayOf(s: SessionState, id: string, kind: string): Display | null {
  const n = s.model.nodes.get(id);
  const view = s.views[id];
  if (!n || !view) return null;
  const { tag } = n;
  /** where a named connection comes from */
  const from = (port: string) => {
    const link = s.model.links.find((l) => l.b === `${id}#${port}`);
    return link ? (s.model.nodes.get(link.edge.from)?.tag ?? null) : null;
  };
  switch (n.node.type) {
    case 'generator': {
      const g = s.plant.state.generators[id];
      const r = !engineKnown(view) ? 'unknown' : g ? readController(g, view, n.vLoad || n.node.rating?.v || null, s.plant.fuelKnown(id)) : null;
      return { shows: r, draw: paint(r, tag, (c, W, H, x) => drawController(c, W, H, tag, x)) };
    }
    case 'ats': {
      const r = readAts(s, id);
      return { shows: r, draw: (g, W, H) => paintAts(g, W, H, r, tag) };
    }
    case 'sts': {
      const r = readSts(s, id, { tag, s1: from('s1'), s2: from('s2') });
      return { shows: r, draw: paint(r, tag, drawSts) };
    }
    case 'ups': {
      const level = n.node.rating?.vSecondary || n.node.rating?.v || n.vLine;
      const r = readUps(s, id, { tag, bypass: from('bypass'), volts: level > 0 ? volts(level) : null });
      return { shows: r, draw: paint(r, tag, drawUps) };
    }
    case 'battery': {
      const ups = upsOf(s.model, id);
      const r = readBattery(s, id, { tag, ups, path: (ups && banksOf(s.model, ups).find((b) => b.id === id)?.path) || [] });
      return { shows: r, draw: (g, W, H) => drawBattery(g, W, H, r) };
    }
    case 'pdu': {
      const r = readPdu(s, id);
      return { shows: r, draw: paint(r, tag, drawPdu) };
    }
    case 'load': {
      if (kind === 'load-box') {
        const r = readBox(s, id);
        return { shows: r, draw: paint(r, tag, drawBox) };
      }
      const r = readMachine(s, id);
      return { shows: r, draw: paint(r, tag, drawMachine) };
    }
  }
  if (kind === 'rpp') {
    const r = readRpp(s, id);
    return { shows: r, draw: paint(r, tag, drawRpp) };
  }
  if (kind === 'dry-transformer') {
    const r = readDry(s, id);
    return { shows: r, draw: paint(r, tag, drawDry) };
  }
  // medium-voltage gear has a station battery, so its relays and meters stay lit without a source
  const station = kind === 'mv-switchgear';
  const meter = meterRows(view, n, station);
  const unit = station ? batteryRows(view, n.vLoad || n.vLine) : tripRows(view, n.vLoad || n.vLine);
  return { shows: [meter, unit], draw: (g, W, H) => (isPanelMeter(W, H) ? lcd(meter, tag) : lcd(unit, station ? tag : ''))(g, W, H) };
}

/** Changes whenever something on the display changes. */
export const screenKey = (state: SessionState, id: string, kind: string): string => JSON.stringify(displayOf(state, id, kind)?.shows ?? null);

/** Paints an opaque display. Respects the transform of the caller, so it also works inside a texture atlas. */
export function paintDisplay(g: CanvasRenderingContext2D, width: number, height: number, state: SessionState, id: string, kind: string): void {
  g.save();
  const display = displayOf(state, id, kind);
  if (display) display.draw(g, width, height);
  else {
    g.fillStyle = '#000';
    g.fillRect(0, 0, width, height);
  }
  g.restore();
}
