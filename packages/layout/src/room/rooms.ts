/** Which rooms and yards the units need, and which unit goes where. */
import { byTag, MV_LIMIT, type RoomUse } from '@openline3d/core';
import { hallShapes } from './hall';
import { wantsDouble } from './doors';
import { doubleEnded, walkOrder, type Flow, type Item } from './items';
import type { PlanNote } from './notes';
import { atBay, bayShape, roofItems, roofShapes } from './open';
import { rowShapes, yardShapes } from './rows';
import type { Shape } from './shape';

export type Job = 'mv' | 'elec' | 'ups' | 'battery' | 'hall' | 'mech' | 'general' | 'utility' | 'generator' | 'roof' | 'parking';

export interface RoomDraft {
  id: string;
  use: RoomUse;
  job: Job;
  name: string;
  side: string | null;
  outdoor: boolean;
  items: Item[];
  shapes: Shape[];
  /** source end of the room at the east instead of the west */
  mirror: boolean;
  /** place in the order west to east */
  order: number;
}

const USE: Record<Job, RoomUse> = {
  mv: 'mv-room',
  elec: 'electrical-room',
  ups: 'ups-room',
  battery: 'battery-room',
  hall: 'data-hall',
  mech: 'mechanical',
  general: 'general',
  utility: 'utility-yard',
  generator: 'generator-yard',
  roof: 'general',
  parking: 'general',
};
const NAME: Record<Job, string> = {
  mv: 'Medium-voltage room',
  elec: 'Electrical room',
  ups: 'UPS and battery room',
  battery: 'Battery room',
  hall: 'Data hall',
  mech: 'Mechanical room',
  general: 'Load area',
  utility: 'Utility yard',
  generator: 'Generator yard',
  roof: 'Roof',
  parking: 'Parking',
};
const JOB_ORDER: Job[] = ['mv', 'elec', 'ups', 'battery', 'hall', 'mech', 'general', 'utility', 'generator', 'roof', 'parking'];
/** These ids belong to the corridors, which come later. */
const CORRIDOR = /^corridor(-\d+)?$/;
/** Wall units one room can take before its walls get too long. */
const WALL_UNITS = 24;

/** With `onRoof` false everything stays below, whatever the drawing says. */
export function draftRooms(items: Item[], flow: Flow, onRoof = true): { rooms: RoomDraft[]; sides: string[]; notes: PlanNote[] } {
  const notes: PlanNote[] = [];
  const count = (base: string, side?: string | null) => items.filter((it) => it.req.base === base && (side === undefined || it.side === side)).length;
  const racks = count('rack-row');
  const chillers = count('chiller');
  const pumps = count('pump');
  const hallThere = racks > 0;

  const roof = onRoof ? roofItems(items, flow) : new Set<string>();

  const jobOf = (it: Item): Job => {
    if (roof.has(it.key)) return 'roof';
    if (atBay(it)) return 'parking';
    if (it.outdoor) return it.req.base === 'generator' ? 'generator' : 'utility';
    switch (it.req.base) {
      case 'mv-switchgear':
        return 'mv';
      case 'disconnect':
      case 'ats':
      case 'sts':
        if (it.req.base === 'sts' && hallThere && !it.side) return 'hall';
        return it.volts > MV_LIMIT ? 'mv' : 'elec';
      case 'ups':
      case 'battery-cabinet':
        return count('ups', it.side) >= 2 || (it.req.base === 'battery-cabinet' && !count('ups') && count('battery-cabinet') > 1) ? 'ups' : 'elec';
      case 'pdu':
      case 'rpp':
      case 'rack-row':
        return hallThere ? 'hall' : 'elec';
      case 'crah':
        return hallThere ? 'hall' : 'mech';
      case 'chiller':
        return 'mech';
      case 'pump':
        return chillers || pumps >= 3 ? 'mech' : 'general';
      case 'load-box':
        return 'general';
      // an outdoor kind that a pack made fit for indoors
      case 'generator':
        return 'mech';
      case 'utility-service':
      case 'padmount-transformer':
        return 'mv';
      default:
        return 'elec';
    }
  };
  const job = new Map(items.map((it) => [it.key, jobOf(it)]));
  const has = (j: Job) => [...job.values()].includes(j);
  const withJob = (j: Job) => items.filter((it) => job.get(it.key) === j);
  // a few loose loads do not need a room of their own
  const loose = withJob('general');
  if (loose.length && loose.every((it) => it.req.base === 'pump')) loose.forEach((it) => job.set(it.key, 'mech'));
  else if (loose.length <= 3) {
    const to: Job | null = has('mech') ? 'mech' : has('elec') && loose.every((it) => it.wall) ? 'elec' : null;
    if (to) loose.forEach((it) => job.set(it.key, to));
  }

  // ------------------------------------------------ A and B apart, when the plant is really two systems
  const elec = withJob('elec');
  const sides = [...new Set(elec.map((it) => it.side).filter((s): s is string => !!s))].sort(byTag);
  const shared = elec.filter((it) => it.sides.length > 1);
  const apart = sides.length > 1 && !shared.length && sides.every((s) => elec.filter((it) => it.side === s && !it.wall).length >= 2);
  if (sides.length > 1 && !apart)
    notes.push({
      id: 'shared-room',
      severity: 'info',
      text: shared.length
        ? `${shared[0]!.tag} holds more than one side in one lineup, so the sides share an electrical room.`
        : 'The sides share an electrical room: at least one of them has too little gear for a room of its own.',
      units: shared.map((it) => it.key),
    });
  const mvApart = apart && withJob('mv').every((it) => it.side);
  const splits: Record<Job, boolean> = {
    mv: mvApart,
    elec: apart,
    ups: apart,
    battery: apart,
    hall: false,
    mech: false,
    general: false,
    utility: apart,
    generator: apart,
    roof: false,
    parking: false,
  };

  // ------------------------------------------------ group: the room named on the drawing comes first
  interface Group {
    job: Job;
    side: string | null;
    text: string | null;
    items: Item[];
  }
  const groups = new Map<string, Group>();
  const textKey = (t: string) => t.toLowerCase().replace(/\s+/g, ' ');
  for (const it of items) {
    const j = job.get(it.key)!;
    const side = splits[j] ? it.side : null;
    const text = j === 'roof' ? null : it.roomText;
    const k = text ? `room:${textKey(text)}` : `${j}:${side ?? ''}`;
    const g = groups.get(k) ?? groups.set(k, { job: j, side, text, items: [] }).get(k)!;
    g.items.push(it);
  }
  for (const g of [...groups.values()]) {
    if (!g.text) continue;
    // the pole line and a utility transformer stay outside whatever the text says
    const poles = g.items.filter((it) => it.req.base === 'utility-service');
    if (poles.length && poles.length < g.items.length) {
      g.items = g.items.filter((it) => it.req.base !== 'utility-service');
      const home = groups.get('utility:') ?? groups.set('utility:', { job: 'utility', side: null, text: null, items: [] }).get('utility:')!;
      home.items.push(...poles);
      notes.push({ id: 'utility-outdoors', severity: 'info', text: `The utility service is drawn outdoors, not in ${g.text}.`, units: poles.map((it) => it.key) });
    }
    const jobs = g.items.map((it) => job.get(it.key)!);
    const inside = g.items.some((it) => !it.outdoor);
    const pool = inside ? jobs.filter((_, i) => !g.items[i]!.outdoor) : jobs;
    const top = JOB_ORDER.map((j) => [j, pool.filter((x) => x === j).length] as const).sort((a, b) => b[1] - a[1] || JOB_ORDER.indexOf(a[0]) - JOB_ORDER.indexOf(b[0]))[0]![0];
    g.job = top;
    const s = [...new Set(g.items.map((it) => it.side))];
    g.side = s.length === 1 ? s[0]! : null;
    if (inside && g.items.some((it) => it.outdoor))
      notes.push({
        id: 'outdoor-gear-indoors',
        severity: 'warning',
        text: `${g.text} holds outdoor equipment indoors, because the drawing puts it there. Check air, exhaust and fire separation.`,
        units: g.items.filter((it) => it.outdoor).map((it) => it.key),
      });
  }

  const rooms: RoomDraft[] = [];
  const ids = new Set<string>();
  const half = sides.length / 2;
  const rank = (s: string | null) => (s === null ? half - 0.5 : sides.indexOf(s) < 0 ? half - 0.5 : sides.indexOf(s) + (sides.indexOf(s) >= half ? 1 : 0));
  const add = (g: Group, list: Item[], suffix: string) => {
    const outdoor = g.job === 'roof' || g.job === 'parking' || list.every((it) => it.outdoor);
    const base = g.text ?? (g.side ? `${NAME[g.job]} ${g.side}` : g.items.some((it) => it.sides.length) && splits[g.job] ? `${NAME[g.job]}, common` : NAME[g.job]);
    const name = `${base}${suffix}`;
    let id =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'room';
    if (CORRIDOR.test(id)) id = `room-${id}`;
    while (ids.has(id)) id += '-2';
    ids.add(id);
    const mirror = apart && g.side !== null && sides.indexOf(g.side) >= half;
    const place = JOB_ORDER.indexOf(g.job);
    rooms.push({
      id,
      use: USE[g.job],
      job: g.job,
      name,
      side: g.side,
      outdoor,
      items: list,
      shapes: shapesOf(g.job, list, outdoor, flow, sides),
      mirror,
      order: rank(g.side) * 100 + (mirror ? 50 - place : place),
    });
  };
  for (const [, g] of [...groups].sort((a, b) => JOB_ORDER.indexOf(a[1].job) - JOB_ORDER.indexOf(b[1].job) || (a[0] < b[0] ? -1 : 1))) {
    const wall = walkOrder(g.items, flow, true).filter((it) => it.wall);
    if (g.job === 'hall' || g.job === 'roof' || wall.length <= WALL_UNITS || g.items.every((it) => it.outdoor)) {
      add(g, g.items, '');
      continue;
    }
    // too many wall units for one room: the first ones stay with the floor gear, the rest get rooms of their own
    const floor = g.items.filter((it) => !it.wall);
    const parts = Math.ceil(wall.length / WALL_UNITS);
    for (let i = 0; i < parts; i++) {
      const a = Math.floor((wall.length * i) / parts);
      const b = Math.floor((wall.length * (i + 1)) / parts);
      add(g, [...(i ? [] : floor), ...wall.slice(a, b)], i ? ` ${i + 1}` : '');
    }
    notes.push({
      id: 'wall-units-split',
      severity: 'info',
      text: `${NAME[g.job]}: ${wall.length} wall units are too many for one room, so they are spread over ${parts} rooms.`,
      units: [],
    });
  }
  // a room that the drawing names can hold both sides after all
  const own = apart ? sides.filter((s) => rooms.some((r) => r.job === 'elec' && r.side === s)) : [];
  return { rooms: rooms.sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1)), sides: own.length > 1 ? own : [], notes };
}

function shapesOf(job: Job, items: Item[], outdoor: boolean, flow: Flow, sides: string[]): Shape[] {
  if (job === 'roof') return roofShapes(walkOrder(items, flow, true));
  if (job === 'parking') return [bayShape(walkOrder(items, flow, true))];
  if (outdoor) {
    const poles = walkOrder(
      items.filter((it) => it.req.base === 'utility-service'),
      flow,
      true,
    );
    const rest = walkOrder(
      items.filter((it) => it.req.base !== 'utility-service'),
      flow,
      true,
    );
    return yardShapes([poles, rest].filter((r) => r.length));
  }
  if (job === 'hall' || items.some((it) => it.req.base === 'rack-row')) {
    const all = [...new Set(items.map((it) => it.side).filter((s): s is string => !!s))].sort(byTag);
    const list = sides.length > 1 ? sides : all.length > 1 ? all : [];
    const at = (it: Item) => (it.side && list.includes(it.side) ? Number(list.indexOf(it.side) >= list.length / 2) : null);
    return hallShapes(walkOrder(items, flow, true), at);
  }
  const ordered = doubleEnded(walkOrder(items, flow, job === 'mech' || job === 'general'), flow);
  const blocks = ordered.filter((b) => !b[0]!.wall);
  const floor = blocks.flat();
  // gear too deep for a single door needs a double door and a free way behind it
  const move = wantsDouble(floor);
  return rowShapes(
    blocks,
    ordered.flat().filter((it) => it.wall),
    move,
  );
}
