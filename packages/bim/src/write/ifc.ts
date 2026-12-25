import { ASSEMBLY_NAMES, describe, TYPE_NAMES, type Model, type OneLineNode, type PlacedUnit, type OneLineRating as Rating, type RoomPlan, type V3 } from '@openline3d/core';
import { OWN_FRONT, OWN_SET } from '../own';
import { en, Lit, type Ref, Step, typed, type Value } from './step';
import { planWalls, WALL } from './walls';

/** IFC class, predefined type, and the text to use when the type is USERDEFINED. */
type Class = [ifc: string, type: string, own?: string];
const CLASS: Record<string, Class> = {
  'utility-service': ['IfcElectricDistributionBoard', 'USERDEFINED', 'UTILITYSERVICE'],
  'padmount-transformer': ['IfcTransformer', 'VOLTAGE'],
  'dry-transformer': ['IfcTransformer', 'VOLTAGE'],
  'mv-switchgear': ['IfcElectricDistributionBoard', 'USERDEFINED', 'SWITCHGEAR'],
  'lv-switchgear': ['IfcElectricDistributionBoard', 'USERDEFINED', 'SWITCHGEAR'],
  switchboard: ['IfcElectricDistributionBoard', 'SWITCHBOARD'],
  mcc: ['IfcElectricDistributionBoard', 'MOTORCONTROLCENTRE'],
  panelboard: ['IfcElectricDistributionBoard', 'DISTRIBUTIONBOARD'],
  disconnect: ['IfcSwitchingDevice', 'SWITCHDISCONNECTOR'],
  'bypass-cabinet': ['IfcElectricDistributionBoard', 'USERDEFINED', 'MAINTENANCEBYPASS'],
  generator: ['IfcElectricGenerator', 'ENGINEGENERATOR'],
  ats: ['IfcSwitchingDevice', 'USERDEFINED', 'AUTOMATICTRANSFERSWITCH'],
  sts: ['IfcSwitchingDevice', 'USERDEFINED', 'STATICTRANSFERSWITCH'],
  ups: ['IfcElectricFlowStorageDevice', 'UPS'],
  'battery-cabinet': ['IfcElectricFlowStorageDevice', 'BATTERY'],
  pdu: ['IfcElectricDistributionBoard', 'USERDEFINED', 'POWERDISTRIBUTIONUNIT'],
  rpp: ['IfcElectricDistributionBoard', 'USERDEFINED', 'REMOTEPOWERPANEL'],
  'rack-row': ['IfcCommunicationsAppliance', 'USERDEFINED', 'RACKROW'],
  crah: ['IfcUnitaryEquipment', 'AIRHANDLER'],
  chiller: ['IfcChiller', 'NOTDEFINED'],
  pump: ['IfcPump', 'NOTDEFINED'],
  'load-box': ['IfcElectricAppliance', 'USERDEFINED', 'LOAD'],
};
/** 0xRRGGBB of a body, by kind. Quiet colours that are close to the usual paint. */
const PAINT: Record<string, number> = {
  'padmount-transformer': 0x4c6a55,
  'dry-transformer': 0x8b9094,
  generator: 0xc9c4b4,
  ups: 0xd8dadb,
  'battery-cabinet': 0xd0d3d4,
  'rack-row': 0x2e3236,
  crah: 0xdadcdc,
  chiller: 0xb9c4c9,
  pump: 0x3f6d8c,
  'utility-service': 0x7f8a82,
};
const GREY = 0xb4b9bd;
const DARK = 0x565c62;

/** World (x right, y up, z towards the viewer) to IFC (z up). */
const p = ([x, y, z]: V3): V3 => [x, -z || 0, y];

/**
 * The built room as an IFC4 file, with the equipment tags on the elements. The same plan and
 * document always give the same bytes.
 */
export function writeIfc(plan: RoomPlan, model: Model): string {
  const { doc } = model;
  const s = new Step(doc.id);

  const point = (v: readonly number[]) => s.share('IfcCartesianPoint', v as Value);
  const dir = (v: readonly number[]) => s.share('IfcDirection', v as Value);
  const axis = (at: readonly number[], z?: readonly number[], x?: readonly number[]) => s.share('IfcAxis2Placement3D', point(at), z ? dir(z) : null, x ? dir(x) : null);
  const flat = s.share('IfcAxis2Placement2D', point([0, 0]), null);
  const world = axis([0, 0, 0]);

  // ---------------------------------------------------------------- project
  const units = [
    ['LENGTHUNIT', 'METRE'],
    ['AREAUNIT', 'SQUARE_METRE'],
    ['VOLUMEUNIT', 'CUBIC_METRE'],
    ['PLANEANGLEUNIT', 'RADIAN'],
    ['ELECTRICCURRENTUNIT', 'AMPERE'],
    ['ELECTRICVOLTAGEUNIT', 'VOLT'],
    ['POWERUNIT', 'WATT'],
    ['FREQUENCYUNIT', 'HERTZ'],
  ].map(([kind, name]) => s.add('IfcSIUnit', new Lit('*'), en(kind!), null, en(name!)));
  const context = s.add('IfcGeometricRepresentationContext', null, 'Model', new Lit('3'), 1e-5, world, null);
  const star = new Lit('*');
  const body = s.add('IfcGeometricRepresentationSubContext', 'Body', 'Model', star, star, star, star, context, null, en('MODEL_VIEW'), null);
  const project = s.add(
    'IfcProject',
    s.guid('project'),
    null,
    label(doc.name),
    doc.description ? clip(doc.description, 1000) : null,
    null,
    null,
    null,
    [context],
    s.add('IfcUnitAssignment', units),
  );

  const place = (parent: Ref | null, at: Ref) => s.add('IfcLocalPlacement', parent, at);
  const sitePlace = place(null, world);
  const site = s.add('IfcSite', s.guid('site'), null, 'Site', null, null, sitePlace, null, null, en('ELEMENT'), null, null, null, null, null);
  const buildingPlace = place(sitePlace, world);
  const building = s.add('IfcBuilding', s.guid('building'), null, label(doc.name), null, null, buildingPlace, null, null, en('ELEMENT'), null, null, null);
  const level = plan.rooms.length ? Math.min(...plan.rooms.map((r) => r.floorY)) : 0;
  const storeyPlace = place(buildingPlace, axis([0, 0, level]));
  const storey = s.add('IfcBuildingStorey', s.guid('storey'), null, 'Ground level', null, null, storeyPlace, null, null, en('ELEMENT'), level);
  const tree = (name: string, whole: Ref, parts: Ref[]) => parts.length && s.add('IfcRelAggregates', s.guid(name), null, null, null, whole, parts);
  tree('project/site', project, [site]);
  tree('site/building', site, [building]);
  tree('building/storey', building, [storey]);

  // ---------------------------------------------------------------- shapes
  const styled = (item: Ref, rgb: number, clear = 0) => {
    const c = s.share('IfcColourRgb', null, ((rgb >> 16) & 255) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255);
    const look = s.share('IfcSurfaceStyleRendering', c, clear, null, null, null, null, null, null, en('NOTDEFINED'));
    s.add('IfcStyledItem', item, [s.share('IfcSurfaceStyle', null, en('BOTH'), [look])], null);
    return item;
  };
  /** A box in the frame of its element: middle and size, with y up as in the plan. */
  const box = (center: V3, size: V3) => {
    const [cx, cy, cz] = p(center);
    const profile = s.share('IfcRectangleProfileDef', en('AREA'), null, flat, size[0], size[2]);
    return s.add('IfcExtrudedAreaSolid', profile, axis([cx, cy, cz - size[1] / 2]), dir([0, 0, 1]), size[1]);
  };
  const shape = (items: Ref[]) => s.add('IfcProductDefinitionShape', null, null, [s.add('IfcShapeRepresentation', body, 'Body', 'SweptSolid', items)]);
  /** `at` is in world coordinates; the storey carries the floor height. */
  const stand = (at: V3, rotY = 0, parent = storeyPlace, base = level) => {
    const [x, y, z] = p(at);
    return place(parent, rotY ? axis([x, y, z - base], [0, 0, 1], [round(Math.cos(rotY)), round(Math.sin(rotY)), 0]) : axis([x, y, z - base]));
  };
  const contents: Ref[] = [];

  const facts = (name: string, set: string, of: Ref, values: [string, Value][]) => {
    const kept = values.filter(([, v]) => v !== null && v !== undefined);
    const seen = new Set<string>();
    const props = kept.flatMap(([k, v]) => {
      if (seen.has(k)) return [];
      seen.add(k);
      return [s.add('IfcPropertySingleValue', clip(k, 255), null, v, null)];
    });
    if (!props.length) return;
    const ps = s.add('IfcPropertySet', s.guid(`${name}/${set}`), null, set, null, props);
    s.add('IfcRelDefinesByProperties', s.guid(`${name}/${set}/rel`), null, null, null, [of], ps);
  };

  // ---------------------------------------------------------------- rooms
  const spaces = new Map<string, Ref>();
  for (const r of plan.rooms) {
    const [x0, z0, x1, z1] = r.rect;
    const [w, d] = [x1 - x0, z1 - z0];
    if (w <= 0 || d <= 0) continue;
    const mid: V3 = [(x0 + x1) / 2, r.floorY, (z0 + z1) / 2];
    const h = r.outdoor || r.ceilingY <= r.floorY ? 3 : r.ceilingY - r.floorY;
    const at = stand(mid);
    const space = s.add(
      'IfcSpace',
      s.guid(`room/${r.id}`),
      null,
      label(r.name),
      null,
      r.use,
      at,
      shape([box([0, h / 2, 0], [w, h, d])]),
      label(r.name),
      en('ELEMENT'),
      en(r.outdoor ? 'EXTERNAL' : 'INTERNAL'),
      null,
    );
    spaces.set(r.id, space);
    const t = r.outdoor ? 0.15 : 0.2;
    const slab = box([0, -t / 2, 0], [w, t, d]);
    contents.push(
      s.add(
        'IfcSlab',
        s.guid(`floor/${r.id}`),
        null,
        label(`${r.name}, ${r.outdoor ? 'ground' : 'floor'}`),
        null,
        null,
        stand(mid),
        shape([styled(slab, r.outdoor ? 0x9a9d98 : 0xb3b5b3)]),
        null,
        en(r.outdoor ? 'BASESLAB' : 'FLOOR'),
      ),
    );
  }
  tree('storey/rooms', storey, [...spaces.values()]);

  planWalls(plan).forEach((w) => {
    const name = `wall/${w.along}/${w.c.toFixed(3)}/${w.a0.toFixed(3)}/${w.y0}`;
    const [len, h] = [w.a1 - w.a0, w.y1 - w.y0];
    if (len <= 0.01 || h <= 0) return;
    const mid = (w.a0 + w.a1) / 2;
    const at: V3 = w.along === 'x' ? [mid, w.y0, w.c] : [w.c, w.y0, mid];
    // a wall along z is the same wall, turned a quarter
    const rot = w.along === 'x' ? 0 : -Math.PI / 2;
    const wallPlace = stand(at, rot);
    const names = w.rooms.map((id) => plan.rooms.find((r) => r.id === id)?.name ?? id);
    const wall = s.add(
      'IfcWall',
      s.guid(name),
      null,
      label(names.length > 1 ? `Wall, ${names.join(' to ')}` : `Outer wall, ${names[0]}`),
      null,
      null,
      wallPlace,
      shape([styled(box([0, h / 2, 0], [len, h, WALL]), 0xd9dad6)]),
      null,
      en('SOLIDWALL'),
    );
    contents.push(wall);
    w.doors.forEach((d) => {
      const a = (w.along === 'x' ? d.at[0] : d.at[1]) - mid;
      const key = `door/${d.along}/${d.at.map((v) => v.toFixed(3)).join('/')}`;
      const floor = Math.max(...d.between.map((id) => plan.rooms.find((r) => r.id === id && !r.outdoor)?.floorY ?? w.y0)) - w.y0;
      const dh = Math.min(d.height, h - floor - 0.05);
      const openPlace = place(wallPlace, axis(p([a, floor, 0])));
      // the hole goes a little under the floor line, so that no sliver of wall is left there
      const opening = s.add(
        'IfcOpeningElement',
        s.guid(`${key}/opening`),
        null,
        'Door opening',
        null,
        null,
        openPlace,
        shape([box([0, dh / 2 - 0.005, 0], [d.width, dh + 0.01, WALL + 0.1])]),
        null,
        en('OPENING'),
      );
      s.add('IfcRelVoidsElement', s.guid(`${key}/void`), null, null, null, wall, opening);
      const two = d.width > 1.3;
      const f = 0.05;
      const leaf = (d.width - 2 * f - (two ? 0.006 : 0)) / (two ? 2 : 1);
      const items = [
        ...[-1, 1].map((k) => styled(box([k * (d.width / 2 - f / 2), dh / 2, 0], [f, dh, WALL + 0.02]), DARK)),
        styled(box([0, dh - f / 2, 0], [d.width - 2 * f, f, WALL + 0.02]), DARK),
        ...(two ? [-1, 1] : [0]).map((k) => styled(box([k * (leaf / 2 + 0.003), (dh - f) / 2, 0], [leaf, dh - f, 0.045]), 0x8d959b)),
      ];
      const door = s.add(
        'IfcDoor',
        s.guid(key),
        null,
        d.exit ? 'Exit door' : 'Door',
        null,
        null,
        place(openPlace, world),
        shape(items),
        null,
        dh,
        d.width,
        en('DOOR'),
        en(two ? 'DOUBLE_DOOR_SINGLE_SWING' : 'SINGLE_SWING_LEFT'),
        null,
      );
      s.add('IfcRelFillsElement', s.guid(`${key}/fill`), null, null, null, opening, door);
      contents.push(door);
    });
  });

  // ---------------------------------------------------------------- equipment
  const inRoom = new Map<string, Ref[]>();
  for (const u of plan.units) {
    const [ifc, type, own] = classOf(u, model);
    const info = describe(model, u.assembly ?? u.ids[0] ?? '');
    const paint = PAINT[u.kind] ?? GREY;
    const items = boxesOf(u).map((b) => styled(box(b.center, b.size), b.use === 'body' ? paint : b.use === 'door' ? lighter(paint) : DARK));
    const el = s.add(
      ifc,
      s.guid(`unit/${u.key}`),
      null,
      label(u.tag),
      info ? clip([info.title, ...info.ratings].join(', '), 1000) : null,
      own ?? null,
      stand(u.pos, u.rotY),
      shape(items),
      label(u.tag),
      en(type),
    );
    contents.push(el);
    const list = inRoom.get(u.room);
    if (list) list.push(el);
    else inRoom.set(u.room, [el]);

    const a = u.assembly ? model.assemblies.get(u.assembly) : undefined;
    const n = model.nodes.get(u.ids[0] ?? '');
    const r = a?.rating ?? n?.node.rating;
    const side = a?.side ?? n?.side;
    const text = (v?: string | null) => (v ? typed('IfcLabel', clip(v, 255)) : null);
    facts(`unit/${u.key}`, OWN_SET, el, [
      ['Tag', text(u.tag)],
      ['Id', typed('IfcIdentifier', clip(u.key, 255))],
      ['Kind', text(a ? ASSEMBLY_NAMES[a.kind] : n ? TYPE_NAMES[n.node.type] : u.kind)],
      ['Name', text(a?.name ?? n?.node.name)],
      ['Side', text(side)],
      ['Room', text(plan.rooms.find((x) => x.id === u.room)?.name)],
      ['Model', text(a?.model ?? n?.node.model)],
      ...ratings(r),
      // the reader trusts this instead of guessing the front from the free space around the unit
      ['Front', typed('IfcLabel', OWN_FRONT)],
      ['NodeIds', typed('IfcText', u.ids.join(', '))],
    ]);
    const built = u.ids.flatMap((id) => {
      const d = model.nodes.get(id);
      return !d || d.node.type === 'bus' || (!a && id === u.ids[0]) ? [] : [{ id, tag: d.tag }];
    });
    const devices = built.map(({ id, tag }): [string, Value] => {
      const about = describe(model, id)!;
      // two properties of one set cannot have the same name
      const twice = built.some((x) => x.id !== id && x.tag === tag);
      return [twice ? `${tag} (${id})` : tag, typed('IfcText', [about.title, ...about.ratings].join(', '))];
    });
    facts(`unit/${u.key}`, 'OpenLine_Devices', el, devices);
  }
  for (const [room, list] of inRoom) {
    const space = spaces.get(room);
    if (space) s.add('IfcRelReferencedInSpatialStructure', s.guid(`room/${room}/equipment`), null, null, null, list, space);
  }

  // ---------------------------------------------------------------- pathways
  /** A straight piece from one point to the next. `w` across, `h` up. */
  const run = (a: V3, b: V3, w: number, h: number, round_: boolean): Ref | null => {
    const [pa, pb] = [p(a), p(b)];
    const d = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]] as const;
    const len = Math.hypot(...d);
    if (len < 1e-3) return null;
    const z = d.map((v) => round(v / len));
    const profile = round_ ? s.share('IfcCircleProfileDef', en('AREA'), null, flat, w / 2) : s.share('IfcRectangleProfileDef', en('AREA'), null, flat, w, h);
    const steep = Math.hypot(z[0]!, z[1]!) < 1e-3;
    const x = steep ? [1, 0, 0] : [z[1]! / Math.hypot(z[0]!, z[1]!), -z[0]! / Math.hypot(z[0]!, z[1]!), 0].map(round);
    return s.add('IfcExtrudedAreaSolid', profile, axis(pa, z, x), dir([0, 0, 1]), len);
  };
  const origin = () => stand([0, 0, 0]);
  plan.trays.forEach((t, i) => {
    const solid = run(t.a, t.b, t.width, 0.1, false);
    if (solid)
      contents.push(
        s.add('IfcCableCarrierSegment', s.guid(`tray/${i}`), null, `Cable tray ${i + 1}`, null, null, origin(), shape([styled(solid, 0xa9afb3)]), null, en('CABLELADDERSEGMENT')),
      );
  });
  for (const r of plan.routes) {
    if (r.kind === 'internal') continue;
    const e = model.edges.get(r.edge);
    const bus = r.kind === 'busway';
    const size = bus ? 0.16 : r.kind === 'underground' ? 0.11 : 0.05;
    const solids = r.pts.slice(1).flatMap((b, i) => run(r.pts[i]!, b, size, bus ? 0.13 : size, !bus) ?? []);
    if (!solids.length) continue;
    const tag = (id?: string) => (id ? (model.nodes.get(id)?.tag ?? id) : '?');
    const el = s.add(
      'IfcCableSegment',
      s.guid(`route/${r.edge}`),
      null,
      label(e ? `${bus ? 'Busway' : 'Cable'} from ${tag(e.from)} to ${tag(e.to)}` : r.edge),
      null,
      null,
      origin(),
      shape(solids.map((x) => styled(x, bus ? 0x8b9298 : 0x24272a))),
      null,
      en(bus ? 'BUSBARSEGMENT' : 'CABLESEGMENT'),
    );
    contents.push(el);
    facts(`route/${r.edge}`, 'OpenLine_Connection', el, [
      ['Id', typed('IfcIdentifier', clip(r.edge, 255))],
      ['From', e ? typed('IfcLabel', tag(e.from)) : null],
      ['To', e ? typed('IfcLabel', tag(e.to)) : null],
      ['Conductors', e?.conductors ? typed('IfcLabel', e.conductors) : null],
      ['Pathway', typed('IfcLabel', r.kind)],
    ]);
  }
  if (contents.length) s.add('IfcRelContainedInSpatialStructure', s.guid('storey/contents'), null, null, null, contents, storey);

  const date = /^\d{4}-\d{2}-\d{2}/.exec(doc.drawing?.date ?? '')?.[0] ?? '2000-01-01';
  return s.file(`${doc.id}.ifc`, `${date}T00:00:00`);
}

function classOf(u: PlacedUnit, model: Model): Class {
  const n: OneLineNode | undefined = model.nodes.get(u.ids[0] ?? '')?.node;
  if (n?.type === 'load' && n.load === 'motor') return ['IfcElectricMotor', 'NOTDEFINED'];
  if (n?.type === 'load' && u.kind === 'load-box' && n.load) return ['IfcElectricAppliance', 'USERDEFINED', n.load.toUpperCase().replace(/[^A-Z]/g, '')];
  return CLASS[u.kind] ?? ['IfcBuildingElementProxy', 'USERDEFINED', u.kind.toUpperCase()];
}

export interface UnitBox {
  center: V3;
  size: V3;
  use: 'body' | 'door' | 'part';
}
/** Compartment doors are this thick. The body behind them ends as much earlier, so the size stays exact. */
const DOOR = 0.006;

/** The body of a unit, its compartment doors, and the parts that stand out of it. In the unit's own frame. */
export function boxesOf(u: PlacedUnit): UnitBox[] {
  const ok = (b: { center: V3; size: V3 }) => b.size.every((v) => Number.isFinite(v) && v > 1e-4) && b.center.every(Number.isFinite);
  const parts = u.parts.filter(ok);
  const bodies: UnitBox[] = parts.filter((x) => x.part === 'body').map((x) => ({ center: x.center, size: x.size, use: 'body' }));
  if (!bodies.length) bodies.push({ center: [0, u.size[1] / 2, 0], size: u.size, use: 'body' });
  const inside = (b: { center: V3; size: V3 }) => bodies.some((k) => [0, 1, 2].every((i) => Math.abs(b.center[i]! - k.center[i]!) + b.size[i]! / 2 <= k.size[i]! / 2 + 1e-3));
  const out: UnitBox[] = parts.filter((x) => x.part !== 'body' && !inside(x)).map((x) => ({ center: x.center, size: x.size, use: x.part === 'cell' ? 'door' : 'part' }));

  const body = bodies[0]!;
  if (bodies.length > 1 || body.size[2] < 0.05) return [...bodies, ...out];
  const front = body.center[2] + body.size[2] / 2;
  const doors = parts
    .filter(
      (x) =>
        /^(cell|bus)$|compartment/.test(x.part) && inside(x) && (x.normal?.[2] ?? 1) > 0.9 && front - (x.center[2] + x.size[2] / 2) < 0.08 && x.size[0] > 0.03 && x.size[1] > 0.03,
    )
    .map((x): UnitBox => ({ center: [x.center[0], x.center[1], front - DOOR / 2], size: [x.size[0] - 0.01, x.size[1] - 0.01, DOOR], use: 'door' }));
  if (!doors.length) return [body, ...out];
  return [{ ...body, center: [body.center[0], body.center[1], body.center[2] - DOOR / 2], size: [body.size[0], body.size[1], body.size[2] - DOOR] }, ...doors, ...out];
}
/** A little closer to white. */
const lighter = (rgb: number) => [16, 8, 0].reduce((n, k) => n | (Math.round(((rgb >> k) & 255) * 0.72 + 255 * 0.28) << k), 0);

function ratings(r: Rating | undefined): [string, Value][] {
  if (!r) return [];
  const m = (type: string, v: number | undefined, k = 1) => (v === undefined ? null : typed(type, v * k));
  return [
    ['RatedVoltage', m('IfcElectricVoltageMeasure', r.v)],
    ['SecondaryVoltage', m('IfcElectricVoltageMeasure', r.vSecondary)],
    ['RatedCurrent', m('IfcElectricCurrentMeasure', r.a)],
    ['FrameCurrent', m('IfcElectricCurrentMeasure', r.frameA)],
    ['ShortCircuitCurrent', m('IfcElectricCurrentMeasure', r.ka, 1000)],
    ['RatedPower', m('IfcPowerMeasure', r.kw, 1000)],
    ['ApparentPowerKVA', m('IfcReal', r.kva)],
    ['PowerFactor', m('IfcReal', r.pf)],
    ['ImpedancePercent', m('IfcReal', r.zPct)],
    ['Frequency', m('IfcFrequencyMeasure', r.hz)],
  ];
}

const round = (v: number) => Math.round(v * 1e9) / 1e9 || 0;
const clip = (v: string, n: number) => (v.length > n ? v.slice(0, n) : v);
const label = (v: string) => clip(v, 255);
