/**
 * The diagram printed on the front of the cabinet, laid out from the model: what is above a bus
 * feeds it, what is below is fed by it, a device between two buses ties them.
 */
import type { Model } from '@openline3d/core';
import { fitText, SANS } from '@openline3d/scene-kit';
import type { Draw } from '../shared/lineup/sheet';
import { shortTag } from '../ups/head';

export interface Mimic {
  lines: { a: [number, number]; b: [number, number]; w: number; color: string }[];
  /** middle and side length of each breaker symbol */
  symbols: { id: string; x: number; y: number; s: number; color: string }[];
  labels: { text: string; x: number; y: number; w: number; h: number; turn?: boolean; bold?: boolean; left?: boolean }[];
}
const LINE = '#1f4e96';
const BYPASS = '#b9520e';

/** Metres, origin at the middle of the plate, y up. */
export function mimic(model: Model, ids: readonly string[], W: number, H: number): Mimic {
  const inHere = new Set(ids);
  const tagOf = (id: string, most?: number) => shortTag(model.nodes.get(id)!.tag, most);
  const isBus = (id: string) => model.nodes.get(id)!.node.type === 'bus';
  const next = (id: string, dir: 'incoming' | 'outgoing') => model[dir].get(id)!.map((e) => (dir === 'incoming' ? e.from : e.to));
  const buses = ids.filter(isBus);
  const devices = ids.filter((id) => !isBus(id));

  /** nearest bus in a direction, and how many devices lie between */
  const nearest = (id: string, dir: 'incoming' | 'outgoing') => {
    let level = [id];
    const seen = new Set(level);
    for (let n = 0; level.length; n++) {
      const after = level.flatMap((x) => next(x, dir)).filter((x) => inHere.has(x) && !seen.has(x));
      const bus = after.find(isBus);
      if (bus) return { bus, n };
      after.forEach((x) => seen.add(x));
      level = after;
    }
    return null;
  };
  interface Place {
    id: string;
    level: number;
    /** devices of one path share a column */
    column: string;
  }
  const bands = new Map<string | null, { up: Place[]; down: Place[] }>();
  for (const b of [...buses, ...(buses.length ? [] : [null])]) bands.set(b, { up: [], down: [] });
  const ties: { id: string; a: string; b: string }[] = [];
  for (const id of devices) {
    const below = nearest(id, 'outgoing');
    const above = nearest(id, 'incoming');
    if (below && above && below.bus !== above.bus) ties.push({ id, a: above.bus, b: below.bus });
    else if (below) bands.get(below.bus)!.up.push({ id, level: below.n, column: id });
    else if (above) bands.get(above.bus)!.down.push({ id, level: above.n, column: id });
    else (bands.get(null) ?? bands.get(buses[0]!)!).up.push({ id, level: 0, column: id });
  }
  for (const { up, down } of bands.values())
    for (const [side, dir] of [
      [up, 'outgoing'],
      [down, 'incoming'],
    ] as const) {
      side.sort((p, q) => p.level - q.level);
      const taken = new Set<string>();
      for (const p of side) {
        const to = side.find((q) => q.level < p.level && next(p.id, dir).includes(q.id));
        if (to && !taken.has(to.id)) {
          taken.add(to.id);
          p.column = to.column;
        }
      }
    }

  const out: Mimic = { lines: [], symbols: [], labels: [] };
  const gap = ties.length ? 0.07 : 0;
  const list = [...bands.entries()];
  const count = (b: { up: Place[]; down: Place[] }) => Math.max(1, new Set(b.up.map((p) => p.column)).size, new Set(b.down.map((p) => p.column)).size);
  const total = list.reduce((s, [, b]) => s + count(b), 0);
  const usable = W - 0.03 - gap * (list.length - 1);
  const busY = list.some(([, b]) => b.down.length) ? H * 0.02 : -H * 0.3;
  const bar = new Map<string | null, [number, number]>();
  let x = -W / 2 + 0.015;
  for (const [bus, band] of list) {
    const bw = (usable * count(band)) / total;
    // past the outermost line, however many there are
    const margin = bw * Math.min(0.06, 0.25 / count(band));
    bar.set(bus, [x + margin, x + bw - margin]);
    const at = new Map<string, [number, number]>();
    for (const side of ['up', 'down'] as const) {
      const places = band[side];
      const columns = [...new Set(places.map((p) => p.column))].sort((a, b) => ids.indexOf(a) - ids.indexOf(b));
      const pitch = bw / Math.max(1, columns.length);
      const levels = Math.max(0, ...places.map((p) => p.level)) + 1;
      const s = side === 'up' ? 1 : -1;
      const reach = (side === 'up' ? H / 2 - busY : busY + H / 2) - 0.045;
      const size = Math.min(0.036, pitch * 0.42, (reach / levels) * 0.4);
      const narrow = pitch < 0.072;
      for (const p of places) {
        const px = x + pitch * (columns.indexOf(p.column) + 0.5);
        const py = busY + s * reach * ((p.level + 0.5) / levels) * 0.92;
        at.set(p.id, [px, py]);
        const info = model.nodes.get(p.id)!;
        const color = info.role === 'bypass' ? BYPASS : LINE;
        out.symbols.push({ id: p.id, x: px, y: py, s: size, color });
        // toward the bus, or toward the next device on the way there
        const dir = side === 'up' ? 'outgoing' : 'incoming';
        const to = next(p.id, dir).find((q) => at.has(q) || q === bus);
        const target: [number, number] = to && to !== bus ? at.get(to)! : [px, busY];
        if (bus !== null || (to && to !== bus)) {
          if (target[0] !== px) {
            const my = (py + target[1]) / 2;
            out.lines.push(
              { a: [px, py], b: [px, my], w: 0.0045, color },
              { a: [px, my], b: [target[0], my], w: 0.0045, color },
              { a: [target[0], my], b: target, w: 0.0045, color },
            );
          } else out.lines.push({ a: [px, py], b: target, w: 0.0045, color });
        }
        if (narrow) out.labels.push({ text: tagOf(p.id, 14), x: px + size / 2 + pitch * 0.2, y: py, w: reach * 0.5, h: Math.min(0.013, pitch * 0.36), turn: true, bold: true });
        else out.labels.push({ text: tagOf(p.id, 14), x: px + size / 2 + 0.006, y: py, w: pitch / 2 - size / 2 - 0.008, h: 0.018, bold: true, left: true });
        // the far end goes to equipment outside the cabinet
        const far = side === 'up' ? 'incoming' : 'outgoing';
        for (const [d, sign] of [[far, s], ...(bus === null ? ([['outgoing', -1]] as const) : [])] as const) {
          const names = next(p.id, d).filter((q) => !inHere.has(q));
          if (!names.length) continue;
          const end = sign * (H / 2 - (narrow ? 0.05 : 0.032));
          out.lines.push({ a: [px, py], b: [px, end], w: 0.0045, color });
          const text = `${d === 'incoming' ? 'FROM' : 'TO'} ${names.map((q) => tagOf(q)).join(', ')}`;
          if (narrow) out.labels.push({ text, x: px, y: end + sign * 0.022, w: 0.044, h: Math.min(0.012, pitch * 0.45), turn: true });
          else out.labels.push({ text, x: px, y: end + sign * 0.013, w: pitch * 0.94, h: 0.0165 });
        }
      }
    }
    if (bus !== null) {
      const [a, b] = bar.get(bus)!;
      out.lines.push({ a: [a, busY], b: [b, busY], w: 0.011, color: LINE });
      // between the end of the bus and the first line that comes down on it
      const lines = new Set(band.up.map((p) => p.column)).size;
      out.labels.push({
        text: tagOf(bus, 14),
        x: a,
        y: busY + 0.02,
        w: Math.min(0.12, lines ? Math.max(0.03, bw / lines / 2 - margin - 0.006) : (b - a) * 0.42),
        h: 0.015,
        bold: true,
        left: true,
      });
      const feeds = next(bus, 'incoming').filter((q) => !inHere.has(q));
      if (feeds.length) {
        out.lines.push({ a: [a + 0.01, busY], b: [a + 0.01, H / 2 - 0.032], w: 0.0045, color: LINE });
        out.labels.push({ text: `FROM ${feeds.map((q) => tagOf(q)).join(', ')}`, x: a, y: H / 2 - 0.019, w: (b - a) * 0.8, h: 0.0165, left: true });
      }
    }
    x += bw + gap;
  }
  ties.forEach((t, i) => {
    const a = bar.get(t.a)!;
    const b = bar.get(t.b)!;
    const [l, r] = a[0] < b[0] ? [a, b] : [b, a];
    // more than one tie: one above the other
    const y = busY + i * 0.045;
    const cx = (l[1] + r[0]) / 2;
    for (const [p, q] of [
      [l[1] - (i ? 0.01 * i : 0), cx],
      [r[0] + (i ? 0.01 * i : 0), cx],
    ] as const) {
      out.lines.push({ a: [p, y], b: [q, y], w: 0.0045, color: LINE });
      if (i) out.lines.push({ a: [p, busY], b: [p, y], w: 0.0045, color: LINE });
    }
    out.symbols.push({ id: t.id, x: cx, y, s: 0.026, color: LINE });
    out.labels.push({ text: tagOf(t.id, 14), x: cx, y: y + 0.023, w: gap + 0.04, h: 0.013, bold: true });
  });
  return out;
}

export const drawMimic =
  (m: Mimic, W: number, H: number): Draw =>
  (g, pw, ph) => {
    const k = pw / W;
    const X = (x: number) => (x + W / 2) * k;
    const Y = (y: number) => (H / 2 - y) * k;
    g.fillStyle = '#eceded';
    g.fillRect(0, 0, pw, ph);
    g.strokeStyle = '#5a6064';
    g.lineWidth = k * 0.001;
    g.strokeRect(k * 0.003, k * 0.003, pw - k * 0.006, ph - k * 0.006);
    g.lineCap = 'butt';
    for (const l of m.lines) {
      g.strokeStyle = l.color;
      g.lineWidth = l.w * k;
      g.beginPath();
      g.moveTo(X(l.a[0]), Y(l.a[1]));
      g.lineTo(X(l.b[0]), Y(l.b[1]));
      g.stroke();
    }
    for (const s of m.symbols) {
      g.fillStyle = '#ffffff';
      g.strokeStyle = s.color;
      g.lineWidth = Math.min(0.0025, s.s * 0.12) * k;
      g.fillRect(X(s.x - s.s / 2), Y(s.y + s.s / 2), s.s * k, s.s * k);
      g.strokeRect(X(s.x - s.s / 2), Y(s.y + s.s / 2), s.s * k, s.s * k);
    }
    g.fillStyle = '#15181b';
    g.textBaseline = 'middle';
    for (const t of m.labels) {
      g.save();
      g.translate(X(t.x), Y(t.y));
      if (t.turn) g.rotate(-Math.PI / 2);
      g.textAlign = t.left ? 'left' : 'center';
      fitText(g, t.text, 0, 0, t.w * k, t.h * k, t.bold ? 800 : 600, SANS);
      g.restore();
    }
  };
