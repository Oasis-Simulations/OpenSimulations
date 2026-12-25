import { catalogOf, EQUIP_KINDS, SWITCHING, type EquipKind, type NodeType, type ResolvedUnit, type UnitContext, type UnitSpec, type V3 } from '@openline3d/core';
import assets from './assets.json';
import families from './families.json';
import type { OpenEnd } from './shared/openEnds';

export interface Asset {
  file: string;
  kind: EquipKind;
  type: string;
  slots: NodeType[];
  ids: string[];
  original: string;
  rating: number;
  uses: [string, string, string[]][];
  shape: ResolvedUnit;
  ends: OpenEnd[];
}

export interface Placement {
  file: string;
  slots: (string | null)[];
  x: number;
}

const library = assets as unknown as Asset[];
export const files = new Map(library.map((a) => [a.file, a]));
const sameKind = (a: NodeType, b: NodeType) => a === b || (SWITCHING.has(a) && SWITCHING.has(b));

function choose(kind: EquipKind, ctx: UnitContext, remaining: string[]) {
  const first = ctx.model.nodes.get(remaining[0]!)!;
  const type = first.node.load ?? first.node.type;
  const rating = first.rating.kw ?? first.rating.kva ?? first.rating.a;
  const options = library.filter((a) => a.kind === kind);
  const example = options.find(
    (a) =>
      a.type === type &&
      a.uses.some(
        ([doc, key, ids]) =>
          doc === ctx.model.doc.id &&
          key === (ctx.assembly?.id ?? remaining[0]) &&
          ids.length === remaining.length &&
          ids.every((id, i) => id === remaining[i] && sameKind(a.slots[i]!, ctx.model.nodes.get(id)!.node.type)),
      ),
  );
  if (example) return { asset: example, slots: remaining.slice() };
  // Use the most compatible available enclosure. Reserve one slot per actual device.
  const slots = (a: Asset) => {
    const queue = remaining.slice();
    return a.slots.map((t) => {
      const index = queue.findIndex((id) => sameKind(t, ctx.model.nodes.get(id)!.node.type));
      return index < 0 ? null : queue.splice(index, 1)[0]!;
    });
  };
  const score = (a: Asset) => {
    const matched = slots(a).filter(Boolean).length;
    const error = rating && a.rating ? Math.abs(Math.log(rating / a.rating)) : 0;
    return (a.type === type ? 0 : 5) + error + (a.ids.length - matched) * 10 - matched * 100;
  };
  const asset = options.sort((a, b) => score(a) - score(b))[0]!;
  return { asset, slots: slots(asset) };
}

function resolve(kind: EquipKind, ctx: UnitContext): ResolvedUnit {
  const items: { asset: Asset; slots: (string | null)[] }[] = [];
  let rest = ctx.ids.slice();
  while (rest.length) {
    const item = choose(kind, ctx, rest);
    if (!item.slots.some(Boolean)) {
      const node = ctx.model.nodes.get(rest[0]!)!.node;
      const extra = SWITCHING.has(node.type)
        ? 'disconnect'
        : node.type === 'panel'
          ? 'panelboard'
          : node.type === 'load'
            ? 'load-box'
            : node.type === 'bus'
              ? 'switchboard'
              : node.type === 'battery'
                ? 'battery-cabinet'
                : node.type === 'utility'
                  ? 'utility-service'
                  : node.type === 'transformer'
                    ? 'dry-transformer'
                    : (node.type as EquipKind);
      items.push(choose(extra, ctx, [node.id]));
      rest.shift();
    } else {
      items.push(item);
      rest = rest.filter((id) => !item.slots.includes(id));
    }
  }
  const first = items[0]!.asset.shape;
  const size: V3 = [0, 0, 0];
  for (const {
    asset: { shape },
  } of items) {
    size[0] += shape.size[0];
    size[1] = Math.max(size[1], shape.size[1]);
    size[2] = Math.max(size[2], shape.size[2]);
  }
  const placements: Placement[] = [];
  const result: ResolvedUnit = { ...first, size, parts: [], ports: [], sections: undefined, props: { placements } };
  let left = -size[0] / 2;
  for (const { asset, slots } of items) {
    const { shape } = asset;
    const x = left + shape.size[0] / 2;
    left += shape.size[0];
    placements.push({ file: asset.file, slots, x });
    const move = (v: V3): V3 => [v[0] + x, v[1], v[2]];
    const idOf = (id: string) => (asset.ids.includes(id) ? slots[asset.ids.indexOf(id)] : (ctx.assembly?.id ?? ctx.ids[0]));
    for (const part of shape.parts) {
      const id = idOf(part.id);
      if (id) result.parts.push({ ...part, id, center: move(part.center) });
    }
    for (const port of shape.ports) {
      const id = idOf(port.id);
      if (id) result.ports.push({ ...port, id, at: move(port.at) });
    }
    for (const section of shape.sections ?? []) {
      const sections = (result.sections ??= []);
      sections.push({
        ...section,
        n: sections.length + 1,
        cells: section.cells.map((cell) => {
          if (!cell.id) return { ...cell };
          const id = idOf(cell.id);
          return id ? { ...cell, id } : { id: null, use: 'blank', y0: cell.y0, y1: cell.y1 };
        }),
      });
    }
  }
  return result;
}

export const openCatalog = catalogOf(
  EQUIP_KINDS.map(
    (kind): UnitSpec => ({
      ...(families[kind] as Pick<UnitSpec, 'title' | 'siting' | 'clearance' | 'rearAccess'>),
      kind,
      sources: [],
      resolve: (ctx) => resolve(kind, ctx),
    }),
  ),
);
