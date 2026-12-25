import { useMemo } from 'react';
import type { Cell, Model, PlacedUnit } from '@openline3d/core';
import type { UnitModelProps } from '@openline3d/scene-kit';
import { useSession } from '@openline3d/session';
import { deviceRating, fedFrom, inch } from '../shared/lineup/arrange';
import { largeBreaker } from '../shared/lineup/boardParts';
import { handleLive, handlePlate, motorDisplay, MOTOR_LCD, pilotLamps, pilots, PILOT_W } from '../shared/lineup/bucket';
import { legend, namePlate, tripDisplay } from '../shared/lineup/instruments';
import { LineupView, unitDeps, type Built } from '../shared/lineup/live';
import { Maker } from '../shared/lineup/maker';
import { print } from '../shared/lineup/prints';
import { cover, door, hinges, latch, leaf, louvres } from '../shared/lineup/steel';
import { bucketSpots } from '../shared/lineup/touch';
import { WIREWAY } from './spec';

export function Mcc({ unit }: UnitModelProps) {
  const model = useSession((s) => s.model);
  const deps = useMemo(() => unitDeps(unit), [unit]);
  return <LineupView unit={unit} make={() => make(unit, model)} deps={deps} />;
}

function make(unit: PlacedUnit, model: Model): Built {
  const m = new Maker(unit, model);
  const { b, tags, zf, p, h } = m;
  const foot = p.foot as number;

  /** One plug-in unit: handle at the left, plate at the top, pilot devices below it. */
  const bucket = (c: Cell, l: number, r: number) => {
    const id = c.id!;
    const n = m.node(id);
    const starter = p.faces[id] === 'bucket';
    leaf(b, l, r, c.y0, c.y1, zf);
    hinges(b, l + 0.008, c.y0, c.y1, zf);
    for (const y of c.y1 - c.y0 > 0.25 ? [c.y0 + 0.035, c.y1 - 0.035] : [(c.y0 + c.y1) / 2]) latch(b, r - 0.026, y, zf);
    const { plate, handle } = bucketSpots(c, [l, r]);
    const { x: hx, y: hy } = handle;
    m.at(hx, hy, handlePlate);
    m.live(id, hx, hy, handleLive);
    m.lockAt(id, hx + 0.075, hy - 0.08);
    const kw = model.outgoing.get(id)!.reduce((s, e) => s + (model.nodes.get(e.to)!.node.rating?.kw ?? 0), 0);
    const last = [deviceRating(n.node), starter && kw ? `${kw} kW` : '', n.role === 'main' && fedFrom(model, id) ? `FED FROM ${fedFrom(model, id)}` : '']
      .filter(Boolean)
      .join('   ');
    m.devicePlate(id, plate.x, plate.y, plate.w, plate.h, last);
    const px = plate.x - plate.w / 2;
    const sx = px + 0.047;
    const sy = c.y1 - 0.128;
    if (starter || (c.frameA ?? 0) >= 400) {
      const key = m.show(tripDisplay(id, model), MOTOR_LCD.w, MOTOR_LCD.h);
      m.at(sx, sy, (q) => motorDisplay(q, m.screens, key));
      legend(b, tags, starter ? 'MOTOR PROTECTION' : 'TRIP UNIT', 0.088, 0.011, [sx, sy - 0.042, zf]);
    }
    if (starter) {
      const lx = Math.min(px + 0.014, r - 0.02 - PILOT_W);
      m.at(lx, c.y1 - 0.235, pilots);
      m.live(id, lx, c.y1 - 0.235, pilotLamps);
      print(b, 'arc', [r - 0.085, sy - 0.004, zf + 0.001], 0.07);
    }
    if (c.y1 - c.y0 > 0.55) louvres(b, (l + r) / 2, c.y0 + 0.09, (r - l) * 0.5, 4, zf);
  };

  m.sections.forEach((s, i) => {
    const [l, r] = m.edges(i);
    m.frame(i, m.depthOf(i) * 0.6, true);
    // horizontal wireways
    leaf(b, l, r, h - p.topBand, h, zf);
    for (const x of [l + 0.03, r - 0.03]) latch(b, x, h - p.topBand + 0.04, zf);
    cover(b, l, r, p.base, p.base + foot, zf);
    m.rearSheets(i, false);
    const wide = s.cells.some((c) => c.id && p.faces[c.id] === 'fixed');
    const e = wide ? r : r - WIREWAY;
    const y0 = s.cells[s.cells.length - 1]!.y0;
    const y1 = s.cells[0]!.y1;
    if (!wide) {
      // the door of the vertical wireway opens to the right
      leaf(b, e, r, y0, y1, zf);
      hinges(b, r - 0.006, y0, y1, zf);
      for (const f of [0.12, 0.88]) latch(b, e + 0.022, y0 + (y1 - y0) * f, zf);
    }
    s.cells.forEach((c) => {
      const cx = (l + e) / 2;
      const my = (c.y0 + c.y1) / 2;
      if (c.id && p.faces[c.id] === 'fixed') largeBreaker(m, i, c);
      else if (c.id && p.faces[c.id] !== 'other') bucket(c, l, e);
      else if (c.id) {
        door(b, l, e, c.y0, c.y1, zf);
        m.devicePlate(c.id, cx, c.y1 - 0.07, 0.3, 0.07, '');
      } else if (c.use === 'cable') {
        cover(b, l, e, c.y0, c.y1, zf);
        const from = p.buses[0] ? fedFrom(model, p.buses[0].id) : null;
        namePlate(b, tags, ['INCOMING LINE', from ? `FED FROM ${from}` : ''], 0.26, 0.05, [cx, c.y1 - 0.05, zf]);
        print(b, 'danger', [cx, my - 0.03, zf + 0.001], Math.min(0.2, (c.y1 - c.y0 - 0.13) * 1.4));
      } else if (c.use === 'instrument') {
        door(b, l, e, c.y0, c.y1, zf);
        print(b, 'two-sources', [cx, my, zf + 0.001], 0.2);
      } else if (c.use === 'metering') {
        const own = s.cells.find((x) => x.id && x.role !== 'feeder')?.id ?? p.buses.find((q) => q.x0 < cx && q.x1 > cx)?.id ?? unit.ids[0]!;
        door(b, l, e, c.y0, c.y1, zf);
        m.meterAt(own, cx, my - 0.012);
        legend(b, tags, 'POWER METER', 0.1, 0.014, [cx, my + 0.08, zf]);
      } else {
        // free space is closed with doors of standard height
        const count = Math.max(1, Math.round((c.y1 - c.y0) / inch(12)));
        const step = (c.y1 - c.y0) / count;
        for (let k = 0; k < count; k++) {
          const a = c.y0 + k * step;
          leaf(b, l, e, a, a + step, zf);
          latch(b, e - 0.026, a + step / 2, zf);
          legend(b, tags, 'SPACE', 0.05, 0.013, [cx, a + step - 0.035, zf]);
        }
      }
    });
  });
  const first = m.sections[0]!;
  m.title('MOTOR CONTROL CENTER', p.xs[0]! + first.width / 2, h - p.topBand * 0.42, Math.min(0.42, first.width * 0.8), 0.1);
  m.busPlates(h - p.topBand * 0.42);
  m.ends([]);
  return m.done();
}
