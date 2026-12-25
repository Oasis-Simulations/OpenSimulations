import { useMemo } from 'react';
import type { Cell, Model, PlacedUnit } from '@openline3d/core';
import { blackPlastic, brushedSteel, darkSteel, type UnitModelProps } from '@openline3d/scene-kit';
import { useSession } from '@openline3d/session';
import { deviceRating, fedFrom } from '../shared/lineup/arrange';
import { lampBezels, lamps, mvFlags, MV_FLAGS, mvWindow, MV_VIEW, relayLamps } from '../shared/lineup/breaker';
import { controlSwitch, legend, METER, namePlate, relay, relayDisplay, testBlock } from '../shared/lineup/instruments';
import { LineupView, unitDeps, type Built } from '../shared/lineup/live';
import { Maker } from '../shared/lineup/maker';
import { print, RELAY } from '../shared/lineup/prints';
import { cover, door, louvres } from '../shared/lineup/steel';
import { MV_CONTROLS, mvSpots } from '../shared/lineup/touch';

const DARK = '#17191c';

export function MvSwitchgear({ unit }: UnitModelProps) {
  const model = useSession((s) => s.model);
  const deps = useMemo(() => unitDeps(unit), [unit]);
  return <LineupView unit={unit} make={() => make(unit, model)} deps={deps} />;
}

function make(unit: PlacedUnit, model: Model): Built {
  const m = new Maker(unit, model);
  const { b, tags, zf, p, h, d } = m;
  const controlsAbove = p.controlsAbove as boolean;
  const speaksFor = p.speaksFor as Record<string, string>;
  /** the switch that takes a tie out of automatic transfer */
  const transfer = (x: number, y: number) => {
    m.at(x, y, (q) => controlSwitch(q, 0.6));
    legend(b, tags, 'AUTOMATIC TRANSFER', 0.14, 0.014, [x, y + 0.055, zf]);
    legend(b, tags, 'MANUAL    AUTO', 0.11, 0.013, [x, y - 0.055, zf]);
  };

  /** Relay, test switches, lamps and control switch of one breaker, round (x, y). They run on the station battery, not on the bus. */
  const controls = (id: string, x: number, y: number) => {
    const key = m.show(relayDisplay(id, model), RELAY.sw, RELAY.sh);
    const rx = x - 0.19;
    m.at(rx, y, (q) => relay(q, m.screens, key));
    m.live(id, rx, y, relayLamps);
    const tx = x + 0.04;
    for (const [dy, t] of [
      [0.075, 'CT TEST'],
      [-0.045, 'VT TEST'],
    ] as const) {
      m.at(tx, y + dy, (q) => testBlock(q, 0.13));
      legend(b, tags, t, 0.07, 0.013, [tx, y + dy + 0.038, zf]);
    }
    const sx = x + 0.22;
    lampBezels(b, sx, y + 0.09, zf, 0.06);
    m.live(id, sx, y + 0.09, (q, v) => lamps(q, v, 0, 0, 0, 0.06, true));
    legend(b, tags, 'TRIP    CLOSE', 0.08, 0.012, [sx, y + 0.006, zf]);
    m.live(id, sx, y - 0.045, (q, v) => controlSwitch(q, v.on > 0.5 ? -(v.on - 0.5) * 1.4 : (0.5 - v.on) * 1.4));
  };
  /** Window, racking port and plate of one breaker. */
  const breaker = (id: string, c: Cell, l: number, r: number) => {
    const n = m.node(id);
    const cx = (l + r) / 2;
    const tall = c.y1 - c.y0;
    const from = n.role === 'main' || n.role === 'generator' ? fedFrom(model, id) : null;
    const { plate } = mvSpots(c, [l, r], undefined);
    m.devicePlate(id, plate.x, plate.y, plate.w, plate.h, [deviceRating(n.node), from ? `FED FROM ${from}` : ''].filter(Boolean).join('   '));
    if (!controlsAbove) controls(id, cx, c.y1 - MV_CONTROLS);
    const wy = c.y0 + (controlsAbove ? tall * 0.5 : 0.35);
    const wx = cx - 0.09;
    m.at(wx, wy, mvWindow);
    m.live(id, wx, wy, mvFlags);
    for (const [t, dx] of MV_FLAGS) legend(b, tags, t, 0.08, 0.011, [wx + dx, wy + 0.028, zf + 0.002], DARK, '#e6eaec');
    legend(b, tags, 'RACKING PORT', 0.09, 0.012, [wx + MV_VIEW.rack, wy + 0.046, zf]);
    m.lockAt(id, wx + MV_VIEW.rack, wy - 0.085);
    print(b, 'danger-hv', [l + 0.13, c.y0 + 0.13, zf + 0.001], 0.17);
    louvres(b, cx + 0.12, c.y0 + 0.075, (r - l) * 0.42, 3, zf);
  };

  m.sections.forEach((s, i) => {
    const [l, r] = m.edges(i);
    const cx = (l + r) / 2;
    m.frame(i, 0.58);
    cover(b, l, r, h - p.topBand, h, zf);
    const own = speaksFor[i] ?? s.cells.find((c) => c.id)?.id;
    s.cells.forEach((c) => {
      const my = (c.y0 + c.y1) / 2;
      door(b, l, r, c.y0, c.y1, zf);
      // clamp bolts beside the latch, as on every high-voltage door
      for (const y of [c.y0 + 0.12, c.y1 - 0.12]) b.cyl(brushedSteel(), 0.009, 0.01, 0.01, 6, [r - 0.036, y, zf + 0.005], [Math.PI / 2, 0, 0]);
      if (c.id) {
        if (p.faces[c.id] === 'vacuum') breaker(c.id, c, l, r);
        else {
          m.devicePlate(c.id, cx, c.y1 - 0.1, 0.4, 0.085, '');
          print(b, 'danger-hv', [cx, my, zf + 0.001], 0.24);
        }
        return;
      }
      if (c.use === 'blank' || !own) {
        legend(b, tags, 'BLANK', 0.08, 0.02, [cx, c.y1 - 0.09, zf]);
        louvres(b, cx, c.y0 + 0.09, (r - l) * 0.5, 4, zf);
        return;
      }
      if (c.use === 'bus') {
        // no breaker can stand here: the bus of the tie crosses over behind this door
        namePlate(b, tags, ['BUS TRANSITION', `TIE ${m.node(own).tag}`], 0.4, 0.06, [cx, c.y1 - 0.065, zf]);
        print(b, 'danger-hv', [cx, my, zf + 0.001], 0.24);
        return;
      }
      const tie = s.use === 'tie';
      const title = c.use === 'metering' ? 'METERING AND VOLTAGE TRANSFORMERS' : tie ? 'TIE CONTROL' : 'CONTROL';
      namePlate(b, tags, [title], 0.4, 0.04, [cx, c.y1 - 0.055, zf]);
      const y = c.y1 - 0.3;
      if (controlsAbove) controls(own, cx, y);
      if (c.use === 'metering') {
        const mx = controlsAbove ? cx - 0.19 : cx - 0.12;
        const at = controlsAbove ? y - 0.27 : y;
        m.meterAt(own, mx, at, true);
        legend(b, tags, 'POWER METER', 0.1, 0.014, [mx, at + METER.h / 2 + 0.018, zf]);
        if (!controlsAbove) {
          m.at(cx + 0.14, y, (q) => testBlock(q, 0.15));
          legend(b, tags, 'VT TEST', 0.07, 0.013, [cx + 0.14, y + 0.04, zf]);
          // the drawer with the voltage transformers and its pull
          b.box(darkSteel(), r - l - 0.14, 0.003, 0.002, [cx, c.y0 + 0.44, zf + 0.0012]);
          b.bevel(blackPlastic(), 0.16, 0.02, 0.026, 0.005, [cx, c.y0 + 0.33, zf + 0.013]);
          legend(b, tags, 'VOLTAGE TRANSFORMER DRAWER', 0.24, 0.016, [cx, c.y0 + 0.38, zf]);
        }
      } else if (tie) {
        if (m.auto.has(own)) transfer(cx, controlsAbove ? y - 0.27 : y);
        if (!controlsAbove) print(b, 'two-sources', [cx, c.y0 + 0.3, zf + 0.001], 0.2);
      }
      if (!controlsAbove) print(b, 'arc', [l + 0.1, c.y0 + 0.08, zf + 0.001]);
    });
    m.rearDoors(i, true);
    // windows for an infrared camera, over the cable landings
    m.rear(d, () => {
      for (const f of [0.3, 0.72]) {
        const y = p.base + (h - p.base) * f;
        b.cyl(brushedSteel(), 0.052, 0.054, 0.01, 32, [-cx, y, 0.005], [Math.PI / 2, 0, 0]);
        b.cyl(blackPlastic(), 0.04, 0.04, 0.002, 32, [-cx, y, 0.0112], [Math.PI / 2, 0, 0]);
        legend(b, tags, 'INFRARED WINDOW', 0.12, 0.014, [-cx, y - 0.07, 0], DARK, '#ffffff');
      }
    });
  });
  const first = m.sections[0]!;
  m.title('METAL-CLAD', p.xs[0]! + first.width / 2, h - p.topBand / 2, Math.min(0.5, first.width * 0.72), 0.078);
  m.busPlates(h - p.topBand / 2, 0.28, 0.05);
  m.ends([0.62, 1.38, d - 0.72]);
  return m.done();
}
