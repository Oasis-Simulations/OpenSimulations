import { useMemo } from 'react';
import type { Model, PlacedUnit } from '@openline3d/core';
import { ansi61, brushedSteel, darkSteel, fitText, SANS, seamFrame, type UnitModelProps } from '@openline3d/scene-kit';
import { useSession } from '@openline3d/session';
import { deviceRating, fedFrom } from '../shared/lineup/arrange';
import { tripDisplay } from '../shared/lineup/instruments';
import { LineupView, unitDeps, type Built } from '../shared/lineup/live';
import { Maker } from '../shared/lineup/maker';
import { branchCase, branchLive, mccbCase, mccbLive } from '../shared/lineup/mccb';
import { hasDisplay } from '../shared/lineup/mounting';
import { print } from '../shared/lineup/prints';
import type { Draw } from '../shared/lineup/sheet';
import { cover, DOOR, GAP, grille, leaf, louvres, screw } from '../shared/lineup/steel';
import { conduit } from '../shared/steelwork';
import { slotSpots, type PanelProps } from './spec';

export function Panelboard({ unit }: UnitModelProps) {
  const model = useSession((s) => s.model);
  const deps = useMemo(() => unitDeps(unit), [unit]);
  return <LineupView unit={unit} make={() => make(unit, model)} deps={deps} />;
}

/** Height of the vented piece at each end of a distribution panel. */
const VENT = 0.115;

type Row = readonly [string, string, string];
/** Circuit directory: a card in a clear holder. Only what the document says, in document order. */
const directory =
  (title: string, rows: readonly Row[]): Draw =>
  (g, W, H) => {
    g.fillStyle = '#f6f5ee';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#1b1e21';
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    const head = Math.min(H * 0.14, W * 0.1);
    fitText(g, `${title}   CIRCUIT DIRECTORY`, W * 0.05, head * 0.55, W * 0.9, head * 0.52, 800, SANS);
    const lines = Math.max(rows.length, 8);
    const lh = (H - head - H * 0.03) / lines;
    g.strokeStyle = '#a9aca8';
    g.lineWidth = Math.max(1, H * 0.003);
    for (let i = 0; i <= lines; i++) {
      const y = head + lh * i;
      g.beginPath();
      g.moveTo(W * 0.04, y);
      g.lineTo(W * 0.96, y);
      g.stroke();
      const r = rows[i];
      if (!r) continue;
      const px = Math.min(lh * 0.58, W * 0.05);
      const cy = y + lh * 0.54;
      g.textAlign = 'left';
      fitText(g, r[0], W * 0.05, cy, W * 0.24, px, 800, SANS);
      fitText(g, r[1], W * 0.31, cy, W * 0.46, px, 500, SANS);
      g.textAlign = 'right';
      fitText(g, r[2], W * 0.95, cy, W * 0.16, px, 500, SANS);
    }
  };

function make(unit: PlacedUnit, model: Model): Built {
  const m = new Maker(unit, model);
  const { b, tags, zf, d } = m;
  const p = unit.props as PanelProps;
  const what = 'PANELBOARD';

  p.boxes.forEach((q, i) => {
    const w = q.x1 - q.x0;
    const h = q.y1 - q.y0;
    const cx = (q.x0 + q.x1) / 2;
    const cy = (q.y0 + q.y1) / 2;
    // the box on the wall, with a seam behind the trim. Lighting panels have a bare galvanized box.
    b.bevel(w < 0.7 ? conduit() : ansi61(), w - 0.006, h - 0.006, d - DOOR - 0.003, 0.004, [cx, cy, -(DOOR + 0.003) / 2], undefined, true);
    b.box(darkSteel(), w - 0.014, h - 0.014, 0.002, [cx, cy, zf - DOOR - 0.0012]);
    // knockouts for conduit at the head
    for (const s of [-1, 0, 1]) b.cyl(darkSteel(), 0.021, 0.021, 0.0006, 24, [cx + s * w * 0.27, q.y1 - 0.0024, -d * 0.2]);
    const tw = Math.min(0.4, w * 0.74);
    const inside = p.slots.filter((s) => s.x0 >= q.x0 - 1e-6 && s.x1 <= q.x1 + 1e-6);

    if (p.style === 'door') {
      // trim round a door
      const mx = Math.min(0.062, w * 0.13);
      const foot = p.vented ? 0.21 : 0.06;
      const head = p.vented ? 0.21 : 0.145;
      const [dx0, dx1, dy0, dy1] = [q.x0 + mx, q.x1 - mx, q.y0 + foot, q.y1 - head];
      for (const [x0, x1, y0, y1] of [
        [q.x0, q.x1, dy1, q.y1],
        [q.x0, q.x1, q.y0, dy0],
        [q.x0, dx0, dy0, dy1],
        [dx1, q.x1, dy0, dy1],
      ] as const)
        b.box(ansi61(), x1 - x0, y1 - y0, DOOR, [(x0 + x1) / 2, (y0 + y1) / 2, zf - DOOR / 2], undefined, true);
      // the small fronts clamp to the box from inside, the vented ones are screwed on
      if (p.vented) for (const x of [q.x0 + 0.018, q.x1 - 0.018]) for (let k = 0; k < 4; k++) screw(b, x, q.y0 + 0.03 + ((h - 0.06) * k) / 3, zf, 0.0055);
      b.bevel(ansi61(), dx1 - dx0 - 2 * GAP, dy1 - dy0 - 2 * GAP, DOOR, 0.003, [cx, (dy0 + dy1) / 2, zf - DOOR / 2]);
      // the door inside the seam, the trim outside it
      seamFrame(b, ansi61(), dx1 - dx0, dy1 - dy0, [cx, (dy0 + dy1) / 2, zf + 0.0004], GAP);
      seamFrame(b, ansi61(), dx1 - dx0, dy1 - dy0, [cx, (dy0 + dy1) / 2, zf + 0.0004], GAP, { outside: true });
      if (p.vented) for (const y of [q.y1 - 0.105, q.y0 + 0.105]) for (const s of [-1, 1]) louvres(b, cx + s * w * 0.155, y, w * 0.28, 6, zf, 0.021);
      // flush lock: a small plate with the key cylinder above and a finger lift below. The hinges are inside.
      const ly = (dy0 + dy1) / 2;
      const lx = dx1 - 0.026;
      b.box(darkSteel(), 0.027, 0.065, 0.001, [lx, ly, zf + 0.002]);
      b.bevel(conduit(), 0.024, 0.062, 0.0035, 0.0012, [lx, ly, zf + 0.0035]);
      b.cyl(conduit(), 0.0085, 0.0085, 0.002, 24, [lx, ly + 0.016, zf + 0.0062], [Math.PI / 2, 0, 0]);
      b.box(darkSteel(), 0.0075, 0.0018, 0.0006, [lx, ly + 0.016, zf + 0.0076]);
      b.box(darkSteel(), 0.015, 0.018, 0.0006, [lx, ly - 0.015, zf + 0.0056]);
      const ty = p.vented ? dy1 - 0.075 : q.y1 - 0.075;
      m.title(what, cx, ty, p.vented ? tw * 0.94 : tw, 0.088);
      // the directory in its holder
      const rows: Row[] = unit.ids.flatMap((id) =>
        model.outgoing.get(id)!.map((e): Row => {
          const n = m.node(e.to);
          return [n.tag, n.node.name ?? '', n.node.rating?.kw ? `${n.node.rating.kw} kW` : n.node.rating?.a ? `${n.node.rating.a} A` : ''];
        }),
      );
      const dw = Math.min(0.24, dx1 - dx0 - 0.14);
      const dh = Math.min(dw * 1.25, (dy1 - dy0) * 0.44);
      const gx = dx0 + 0.035 + dw / 2;
      const gy = (p.vented ? ty - 0.044 : dy1) - 0.05 - dh / 2;
      b.box(brushedSteel(), dw + 0.014, dh + 0.014, 0.002, [gx, gy, zf + 0.0026]);
      tags.put(b, 'directory', dw, dh, directory(unit.tag, rows), [gx, gy, zf + 0.0047]);
      print(b, 'arc', [gx, dy0 + 0.09, zf + 0.0026], 0.115);
      return;
    }

    // breakers in view: head and foot covers, gutter covers, a plate for each row
    const top = Math.max(...inside.map((s) => s.y1));
    const low = Math.min(...inside.map((s) => s.y0));
    const gx0 = Math.min(...inside.map((s) => s.x0));
    const g = gx0 - q.x0;
    const x0 = q.x0 + g;
    const x1 = q.x1 - g;
    if (q.space) {
      // a distribution panel: covers of full height at both sides, a vent at each end of the middle column
      const [s0, s1] = q.space;
      cover(b, q.x0, x0, q.y0, q.y1, zf);
      cover(b, x1, q.x1, q.y0, q.y1, zf);
      const vent = (y0: number) => {
        m.filler(x0, x1, y0, y0 + VENT);
        const fw = (x1 - x0 - 0.09) / 3;
        for (const k of [-1, 0, 1]) grille(b, cx + k * (fw + 0.012), y0 + VENT / 2, fw, VENT - 0.035, zf);
      };
      vent(q.y1 - VENT);
      vent(q.y0);
      m.filler(x0, x1, s1, q.y1 - VENT);
      m.filler(x0, x1, q.y0 + VENT, s0);
      if (i === 0) m.title(what, cx, (s1 + q.y1 - VENT) / 2, tw, 0.1);
      print(b, 'arc', [cx, (s0 + q.y0 + VENT) / 2, zf + 0.001], 0.15);
      // blank covers on the free mounting space
      const n = Math.round((low - s0) / 0.1524);
      for (let k = 0; k < n; k++) m.filler(x0, x1, s0 + ((low - s0) * k) / n, s0 + ((low - s0) * (k + 1)) / n);
      if (!n && low - s0 > 0.004) m.filler(x0, x1, s0, low);
    } else {
      cover(b, q.x0, q.x1, top, q.y1, zf);
      cover(b, q.x0, q.x1, q.y0, low, zf);
      cover(b, q.x0, x0, low, top, zf);
      cover(b, x1, q.x1, low, top, zf);
      if (i === 0) m.title(what, cx, q.y1 - Math.min(0.085, (q.y1 - top) / 2), tw, Math.min(0.1, (q.y1 - top) * 0.7));
      if (low - q.y0 > 0.12) print(b, 'arc', [cx, (q.y0 + low) / 2, zf + 0.001], Math.min(0.15, (low - q.y0) * 0.9));
    }
    const branches = inside.filter((s) => s.look === 'branch');
    if (branches.length) {
      // the dead front of the branch breakers is one plate
      const y1 = Math.max(...branches.map((s) => s.y1));
      leaf(b, x0, x1, low, y1, zf);
    }
    const halves = inside.filter((s) => s.look === 'half');
    for (const s of halves) {
      leaf(b, s.x0, s.x1, s.y0, s.y1, zf);
      if (s.side < 0 && !halves.some((t) => t.side > 0 && t.y0 === s.y0)) m.filler(s.x1, x1, s.y0, s.y1);
    }
    for (const s of inside) {
      const n = m.node(s.id);
      const spots = slotSpots(s);
      const y = (s.y0 + s.y1) / 2;
      const rating = deviceRating(n.node);
      if (!spots) {
        cover(b, s.x0, s.x1, s.y0, s.y1, zf);
        m.devicePlate(s.id, (s.x0 + s.x1) / 2, y, 0.3, 0.08, rating);
        continue;
      }
      const { plate, handle } = spots;
      const bx = handle.x;
      if (s.look === 'branch') {
        const inner = s.side < 0 ? 1 : -1;
        m.at(bx, y, (c) => branchCase(c, s.poles, inner, tags, n));
        m.live(s.id, bx, y, (c, v) => branchLive(c, v, inner));
        if (s.y1 - s.y0 > 0.06) m.devicePlate(s.id, plate.x, y, plate.w, plate.h, rating);
        else m.smallPlate(n.tag, plate.x, y, plate.w, plate.h);
        continue;
      }
      if (s.look === 'full') leaf(b, s.x0, s.x1, s.y0, s.y1, zf);
      // on is toward the bus in the middle
      const shape = { frame: s.frame, flat: true, flip: bx < cx };
      const screen = hasDisplay(s.frame) ? m.show(tripDisplay(s.id, model), 0.056, 0.032) : null;
      m.at(bx, y, (c) => mccbCase(c, shape, tags, n, m.screens, screen));
      m.live(s.id, bx, y, (c, v) => mccbLive(c, v, shape));
      const from = n.role === 'main' ? fedFrom(model, s.id) : null;
      m.devicePlate(s.id, plate.x, y, plate.w, plate.h, [rating, from && plate.w > 0.2 ? `FED FROM ${from}` : ''].filter(Boolean).join('   '));
      m.lockAt(s.id, plate.x, s.y0 + 0.03);
    }
  });
  return m.done();
}
