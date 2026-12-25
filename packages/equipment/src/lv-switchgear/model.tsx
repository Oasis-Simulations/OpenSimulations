import { useMemo } from 'react';
import type { Model, PlacedUnit } from '@openline3d/core';
import type { UnitModelProps } from '@openline3d/scene-kit';
import { useSession } from '@openline3d/session';
import { deviceRating, fedFrom } from '../shared/lineup/arrange';
import { acb, acbBezel, lampBezels, lamps, ratingTile } from '../shared/lineup/breaker';
import { controlSwitch, legend, METER, testBlock, tripDisplay } from '../shared/lineup/instruments';
import { LineupView, unitDeps, type Built } from '../shared/lineup/live';
import { Maker } from '../shared/lineup/maker';
import { print } from '../shared/lineup/prints';
import { cover, door, louvres } from '../shared/lineup/steel';
import { LV_STRIP as STRIP, lvSpots } from '../shared/lineup/touch';

export function LvSwitchgear({ unit }: UnitModelProps) {
  const model = useSession((s) => s.model);
  const deps = useMemo(() => unitDeps(unit), [unit]);
  return <LineupView unit={unit} make={() => make(unit, model)} deps={deps} />;
}

function make(unit: PlacedUnit, model: Model): Built {
  const m = new Maker(unit, model);
  const { b, tags, zf, p, h, d } = m;
  const roofY = h - p.topBand;

  m.sections.forEach((s, i) => {
    const [l, r] = m.edges(i);
    const cx = (l + r) / 2;
    m.frame(i);
    cover(b, l, r, roofY, h, zf);
    const heavy = s.cells.some((c) => (c.frameA ?? 0) >= 4000);
    s.cells.forEach((c, k) => {
      const my = (c.y0 + c.y1) / 2;
      if (c.id && p.faces[c.id] === 'drawout') {
        const id = c.id;
        const n = m.node(id);
        const top = c.y1 - STRIP;
        const { plate, handle } = lvSpots(c, [l, r]);
        const { x: bx, y } = handle;
        const lx = r - 0.115;
        const ly = c.y1 - STRIP / 2 + 0.008;
        cover(b, l, r, top, c.y1, zf);
        door(b, l, r, c.y0, top, zf);
        m.at(bx, y, acbBezel);
        const from = n.role === 'main' || n.role === 'generator' ? fedFrom(model, id) : null;
        m.devicePlate(id, plate.x, plate.y, plate.w, plate.h, [deviceRating(n.node), from ? `FED FROM ${from}` : ''].filter(Boolean).join('   '));
        lampBezels(b, lx, ly, zf, 0.056);
        const rate = ratingTile(tags, n);
        const trip = m.show(tripDisplay(id, model), 0.074, 0.042);
        m.lockAt(id, r - 0.036, y - 0.13);
        if (s.width > 0.7) louvres(b, r - 0.1, y - 0.14, 0.11, 4, zf);
        m.live(id, bx, y, (q, v) => acb(q, v, tags, rate, m.screens, trip));
        m.live(id, lx, ly, (q, v) => lamps(q, v, 0, 0, 0, 0.056));
        return;
      }
      door(b, l, r, c.y0, c.y1, zf);
      if (c.id) {
        m.devicePlate(c.id, cx, c.y1 - 0.08, 0.3, 0.07, '');
      } else if (c.use === 'metering') {
        const main = s.cells.find((x) => x.id && x.role !== 'feeder')?.id ?? p.buses[0]?.id ?? unit.ids[0]!;
        m.meterAt(main, cx, my + 0.04);
        legend(b, tags, 'POWER METER', 0.1, 0.014, [cx, my + 0.057 + METER.h / 2, zf]);
        m.at(cx, c.y0 + 0.095, testBlock);
        legend(b, tags, 'CT AND VT TEST BLOCK', 0.13, 0.013, [cx, c.y0 + 0.139, zf]);
        print(b, 'arc', [l + 0.085, c.y1 - 0.065, zf + 0.001]);
      } else if (c.use === 'instrument') {
        const tie = s.cells.find((x) => x.role === 'tie')?.id;
        if (tie && m.auto.has(tie)) {
          m.at(cx, my + 0.02, (q) => controlSwitch(q, 0.6));
          legend(b, tags, 'TRANSFER CONTROL', 0.12, 0.014, [cx, my + 0.075, zf]);
        }
        print(b, 'two-sources', [l + 0.105, c.y1 - 0.065, zf + 0.001]);
        legend(b, tags, 'INSTRUMENT COMPARTMENT', 0.17, 0.014, [cx, c.y0 + 0.05, zf]);
      } else {
        legend(b, tags, 'BLANK', 0.05, 0.013, [cx, c.y1 - 0.05, zf]);
        if (heavy) for (const y of [my + 0.05, my - 0.13]) louvres(b, cx, y, s.width * 0.6, 5, zf);
        if (k === 0) print(b, 'arc', [l + 0.085, c.y1 - 0.065, zf + 0.001]);
      }
    });
    legend(b, tags, `SECTION ${s.n}`, 0.09, 0.014, [l + 0.09, p.base * 0.5, zf - 0.018]);
    m.rearDoors(i);
  });

  const first = m.sections[0]!;
  m.title('SWITCHGEAR', p.xs[0]! + first.width / 2, h - p.topBand / 2, Math.min(0.42, first.width * 0.72));
  m.busPlates(h - p.topBand / 2);
  m.ends([0.47, d - 0.62]);
  return m.done();
}
