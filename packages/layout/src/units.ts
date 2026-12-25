/** Which cabinets a one-line needs: every node ends up in exactly one unit. */
import { byTag, MV_LIMIT, SWITCHING, terminalNode, type DeviceRole, type EquipKind, type Model, type OneLineNode, type UnitContext } from '@openline3d/core';

const ROLES: DeviceRole[] = ['main', 'generator', 'tie', 'isolation', 'bypass', 'feeder', 'battery'];

export interface UnitRequest {
  /** stable key: the assembly id or the primary node id */
  key: string;
  base: EquipKind;
  tag: string;
  ctx: UnitContext;
}

/**
 * Everything in a unit is listed by role and tag, not in the order of the document: the same
 * one-line saved in another order must give the same sections in the same places.
 */
export function listUnits(source: Model): UnitRequest[] {
  const model = settled(source);
  const out: UnitRequest[] = [];
  const taken = new Set<string>();
  const tag = (id: string) => model.nodes.get(id)!.tag;
  const role = (id: string) => ROLES.indexOf(model.nodes.get(id)!.role ?? 'feeder');
  const inOrder = (ids: string[]) => [...ids].sort((a, b) => role(a) - role(b) || byTag(tag(a), tag(b)) || (a < b ? -1 : 1));
  const type = (id: string) => model.nodes.get(id)!.node.type;
  const loose = (id: string) => SWITCHING.has(type(id)) && !model.nodes.get(id)!.assembly && !taken.has(id);
  const add = (key: string, base: EquipKind, ids: string[], assembly?: UnitContext['assembly']) => {
    ids.forEach((id) => taken.add(id));
    out.push({ key, base, tag: assembly?.tag ?? model.nodes.get(ids[0]!)!.tag, ctx: { model, ids, assembly } });
  };

  for (const a of model.assemblies.values()) {
    const buses = inOrder(a.buses);
    const devices = inOrder(a.devices);
    const listed = new Set([...buses, ...devices]);
    // other nodes the document puts inside the lineup, such as a transfer switch or a transformer
    const others = [...model.nodes.values()].filter(({ node }) => node.in === a.id && !listed.has(node.id)).map(({ node }) => node.id);
    const ids = [...listed, ...inOrder(others)];
    if (!ids.length) continue;
    const base: EquipKind = a.kind === 'paralleling-switchgear' ? (a.volts > MV_LIMIT ? 'mv-switchgear' : 'lv-switchgear') : a.kind;
    add(a.id, base, ids, { ...a, buses, devices });
  }
  const neighbours = (id: string) => [...new Set([...model.incoming.get(id)!.map((e) => e.from), ...model.outgoing.get(id)!.map((e) => e.to)])];
  // breakers that come mounted on their equipment; one between two such units is mounted on neither
  const carries = (id: string) => (type(id) === 'generator' || type(id) === 'battery') && !model.nodes.get(id)!.assembly;
  const mounted = (id: string) => inOrder(neighbours(id).filter((d) => loose(d) && neighbours(d).filter(carries).length === 1));
  for (const { node } of model.nodes.values()) {
    if (taken.has(node.id)) continue;
    if (node.type === 'generator') add(node.id, 'generator', [node.id, ...mounted(node.id)]);
    else if (node.type === 'battery') add(node.id, 'battery-cabinet', [node.id, ...mounted(node.id)]);
  }
  for (const { node } of model.nodes.values()) {
    if (taken.has(node.id) || SWITCHING.has(node.type)) continue;
    add(node.id, kindOf(model, node), [node.id]);
  }
  for (const { node } of model.nodes.values()) if (!taken.has(node.id)) add(node.id, 'disconnect', [node.id]);
  return out.sort((a, b) => depth(model, a) - depth(model, b) || byTag(a.tag, b.tag) || (a.key < b.key ? -1 : 1));
}

/** The place of a terminal among the inputs of its node: feed A is the first, whichever feed the document names first. */
export function inputIndex(model: Model, terminal: string): number {
  const id = terminalNode(terminal);
  const feed = /#feed(\w+)$/.exec(terminal)?.[1];
  if (feed) return feed === 'A' ? 0 : feed === 'B' ? 1 : Math.max(0, Number(feed) - 1 || 0);
  return Math.max(0, model.terminals.get(id)!.indexOf(terminal));
}

/** The model with the connections of every node in the order of the terminals they land on. */
function settled(model: Model): Model {
  const lands = new Map(model.links.map((l) => [l.edge.id, inputIndex(model, l.b)]));
  const sort = (map: Model['incoming'], end: 'from' | 'to') =>
    new Map(
      [...map].map(([id, edges]) => [
        id,
        [...edges].sort((a, b) => lands.get(a.id)! - lands.get(b.id)! || byTag(model.nodes.get(a[end])!.tag, model.nodes.get(b[end])!.tag) || (a.id < b.id ? -1 : 1)),
      ]),
    );
  return { ...model, incoming: sort(model.incoming, 'from'), outgoing: sort(model.outgoing, 'to') };
}

const depth = (m: Model, u: UnitRequest) => Math.min(...u.ctx.ids.map((id) => m.nodes.get(id)!.depth));

function kindOf(model: Model, n: OneLineNode): EquipKind {
  const info = model.nodes.get(n.id)!;
  switch (n.type) {
    case 'utility':
      return 'utility-service';
    case 'transformer':
      return n.params?.indoor === true || info.vLine <= MV_LIMIT ? 'dry-transformer' : 'padmount-transformer';
    case 'ats':
      return 'ats';
    case 'sts':
      return 'sts';
    case 'ups':
      return 'ups';
    case 'pdu':
      return 'pdu';
    case 'panel':
      return n.params?.rpp === true || model.incoming.get(n.id)!.some((e) => model.nodes.get(e.from)!.node.type === 'pdu') ? 'rpp' : 'panelboard';
    case 'load':
      switch (n.load) {
        case 'rack-row':
          return 'rack-row';
        case 'crah':
          return 'crah';
        case 'chiller':
          return 'chiller';
        case 'pump':
        case 'motor':
          return 'pump';
        default:
          return 'load-box';
      }
    default:
      return 'load-box';
  }
}
