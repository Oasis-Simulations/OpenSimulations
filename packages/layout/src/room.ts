/**
 * The room compiler: a one-line in, a building with placed gear, doors, working space and
 * conductors out. The rules and their sources are in docs/ROOM-LAYOUT.md.
 *
 * The same one-line always gives the same plan, whatever the order of its nodes and connections,
 * and the state of the devices is not an input.
 */
import type { Catalog, ClearZone, Model, PlacedUnit, PlanRoom, RoomPlan } from '@openline3d/core';
import { compose, ROOF } from './room/building';
import { isLarge, placeDoors, wideGear } from './room/doors';
import { flowOf, frontNeed, makeItems, rearNeed, toWorld } from './room/items';
import { assumptions, type PlanNote } from './room/notes';
import { DECK, OVER } from './room/open';
import { draftRooms, type RoomDraft } from './room/rooms';
import { placeRoutes } from './room/routes';
import { r3, workingWidth } from './room/rules';
import type { Laid, Spot } from './room/shape';
import { placeStart } from './room/start';

export { WALL } from './room/rules';
export { planSvg, type PlanSvgOptions } from './room/svg';
export { isLot, isRoof } from './room/open';
export type { PlanNote } from './room/notes';

/** A room plan with its notes under stable names, warnings first. */
export type BuiltRoom = Omit<RoomPlan, 'notes'> & { notes: PlanNote[] };

const LOW_CEILING = 3.6;
const HIGH_CEILING = 6;

/** Build the room around the one-line: rooms, units, working space, routes. */
export function compileRoom(model: Model, catalog: Catalog): BuiltRoom {
  const items = makeItems(model, catalog);
  const flow = flowOf(model, items);
  const { rooms: drafts, sides, notes } = draftRooms(items, flow);
  const building = compose(drafts, flow);

  // the middle of the building is the middle of the world
  const all = [...building.sites.map((s) => s.rect), ...building.corridors.map((c) => c.rect)];
  const frame = building.shell ?? extent(all);
  const ox = -(frame[0] + frame[2]) / 2;
  const oz = -(frame[1] + frame[3]) / 2;
  const move = (r: [number, number, number, number]): [number, number, number, number] => [r3(r[0] + ox), r3(r[1] + oz), r3(r[2] + ox), r3(r[3] + oz)];
  for (const s of building.sites) s.rect = move(s.rect);
  for (const c of building.corridors) c.rect = move(c.rect);
  if (building.shell) building.shell = move(building.shell);

  const units: PlacedUnit[] = [];
  const clear: ClearZone[] = [];
  const laid = new Map<string, Laid>();
  const doorsAt = new Map<string, number[]>();
  for (const s of building.sites) {
    const [x0, z0, x1, z1] = s.rect;
    const l = s.shape.lay(x1 - x0, z1 - z0, s.draft.mirror);
    laid.set(s.draft.id, l);
    doorsAt.set(
      s.draft.id,
      l.doorsAt.map((x) => x0 + x),
    );
    for (const p of l.spots) {
      const at = { ...p, x: r3(x0 + p.x), z: r3(z0 + p.z) };
      units.push(placed(at, s.draft));
      clear.push(...zones(at));
    }
  }
  units.sort((a, b) => (a.key < b.key ? -1 : 1));
  clear.sort((a, b) => (a.unit === b.unit ? (a.face < b.face ? -1 : 1) : a.unit < b.unit ? -1 : 1));

  const doors = placeDoors(building, units, doorsAt, notes);
  const height = (top: number) => {
    const least = Math.max(LOW_CEILING, top + 0.45);
    const of = (d: RoomDraft) => Math.max(least, Math.max(...d.items.map((it) => it.h + Math.max(0.3, it.spec.clearance.top))) + 0.3, d.job === 'mech' ? 4.2 : 0);
    return { least, of };
  };
  const inside = building.sites.filter((s) => !s.draft.outdoor);
  // the roof lies on the highest ceiling, and that one follows from the pathways below it
  const { routes, trays, top, deck } = placeRoutes({
    model,
    building,
    units,
    laid,
    doors,
    deckAt: (top) => r3(up(Math.max(...inside.map((s) => height(top).of(s.draft)))) + OVER + DECK),
  });
  const over = new Set(building.sites.filter((s) => s.band === ROOF).map((s) => s.draft.id));
  for (const u of units) if (over.has(u.room)) u.pos[1] = deck;

  const ceiling = height(top);
  const rooms: PlanRoom[] = building.sites.map((s) => {
    const need = ceiling.of(s.draft);
    if (!s.draft.outdoor && need > HIGH_CEILING)
      notes.push({
        id: 'high-ceiling',
        severity: 'info',
        text: `${s.draft.name} needs a ceiling of ${need.toFixed(1)} m for its tallest unit and the pathways above it.`,
        units: [],
      });
    return {
      id: s.draft.id,
      use: s.draft.use,
      name: s.draft.name,
      ...(s.draft.side ? { side: s.draft.side } : {}),
      rect: s.rect,
      floorY: s.band === ROOF ? deck : 0,
      ceilingY: s.draft.outdoor ? 0 : up(need),
      outdoor: s.draft.outdoor,
    };
  });
  for (const c of building.corridors)
    rooms.push({
      id: c.id,
      use: 'corridor',
      name: c.id === 'corridor' ? 'Corridor' : `Corridor ${c.id.slice(9)}`,
      rect: c.rect,
      floorY: 0,
      ceilingY: up(ceiling.least),
      outdoor: false,
    });

  const short = new Set(notes.filter((n) => n.id === 'one-entrance' || n.id === 'no-door').flatMap((n) => n.units));
  const twoWays = inside
    .filter(isLarge)
    .flatMap((s) => s.draft.items.filter(wideGear))
    .filter((it) => !short.has(it.key));

  const box = extent(rooms.map((r) => r.rect));
  return {
    rooms,
    doors,
    units,
    clear,
    routes,
    trays,
    bounds: [r3(box[0] - 3), r3(box[1] - 3), r3(box[2] + 3), r3(box[3] + 3)],
    start: placeStart(building, units, doors),
    notes: inOrder([...notes, ...assumptions(items, drafts, sides, twoWays, flow)]),
  };
}

/** A ceiling in steps of 5 cm. */
const up = (v: number) => Math.ceil(v * 20 - 1e-6) / 20;
const inOrder = (notes: PlanNote[]) => [...notes].sort((a, b) => Number(a.severity === 'info') - Number(b.severity === 'info'));

const extent = (rs: [number, number, number, number][]): [number, number, number, number] => [
  Math.min(...rs.map((r) => r[0])),
  Math.min(...rs.map((r) => r[1])),
  Math.max(...rs.map((r) => r[2])),
  Math.max(...rs.map((r) => r[3])),
];

function placed(s: Spot, room: RoomDraft): PlacedUnit {
  const { item: it } = s;
  // -90 degrees rather than 270, so that a viewer turns the short way
  const rotY = s.quarter === 3 ? -Math.PI / 2 : (s.quarter * Math.PI) / 2;
  return {
    ...it.res,
    key: it.key,
    kind: it.spec.kind,
    ids: it.req.ctx.ids,
    ...(it.req.ctx.assembly ? { assembly: it.req.ctx.assembly.id } : {}),
    tag: it.tag,
    pos: [s.x, 0, s.z],
    rotY,
    room: room.id,
    siting: it.spec.siting,
  };
}

function zones(s: Spot): ClearZone[] {
  const it = s.item;
  const half = workingWidth(it.volts, it.w) / 2;
  const zone = (face: 'front' | 'rear', depth: number, rule: string): ClearZone => {
    const sign = face === 'front' ? 1 : -1;
    const w = face === 'front' ? half : it.w / 2;
    const a = toWorld([-w, 0, (sign * it.d) / 2], s.x, s.z, s.quarter);
    const b = toWorld([w, 0, sign * (it.d / 2 + depth)], s.x, s.z, s.quarter);
    return { unit: it.key, face, depth: r3(depth), rule, rect: [r3(Math.min(a[0], b[0])), r3(Math.min(a[2], b[2])), r3(Math.max(a[0], b[0])), r3(Math.max(a[2], b[2]))] };
  };
  const front = frontNeed(it, s.front);
  const out = [zone('front', front.depth, front.rule)];
  if (s.rear) {
    const rear = rearNeed(it, s.rear);
    out.push(zone('rear', rear.depth, rear.rule));
  }
  return out;
}
