# Equipment packs

The units in this repository are generic. A pack adds units, or puts a unit of a certain maker in the place of a generic one, without a change to the open equipment. A pack can stay private.

## A small pack

A unit is a pair: a `spec` without 3D that says how large it is and what can be clicked, and a `Model` that draws it. This one shows a GLB file for one transfer switch.

```tsx
import { useGLTF } from '@react-three/drei';
import { modelText, type UnitSpec } from '@openline3d/core';
import { Pick, type EquipmentPack, type UnitModelProps } from '@openline3d/scene-kit';

const W = 0.9, H = 2.1, D = 0.6; // metres: width, height, depth

const spec: UnitSpec = {
  kind: 'acme-ts400', // new and unique, never the name of an open unit
  title: 'Transfer switch',
  replaces: 'ats', // stands in for this open unit ...
  matches: (ctx) => /\bacme\b.*\bts-?400\b/i.test(modelText(ctx)), // ... when the document names this model
  siting: 'floor',
  rearAccess: false,
  clearance: { front: 1.07, rear: 0, side: 0, top: 0.3 },
  resolve: ({ ids }) => ({
    size: [W, H, D],
    parts: [{ id: ids[0]!, part: 'body', center: [0, H / 2, 0], size: [W, H, D] }],
    // where the conductors land
    ports: [
      { id: ids[0]!, end: 'line', at: [-0.2, H, 0], entry: 'top' },
      { id: ids[0]!, end: 'load', at: [0.2, H, 0], entry: 'top' },
    ],
  }),
  sources: [{ doc: 'Acme TS-400 data sheet', fact: 'Size of the enclosure', basis: 'verified' }],
};

function Model({ unit }: UnitModelProps) {
  const { scene } = useGLTF('/models/acme-ts400.glb');
  return (
    <Pick id={unit.ids[0]!}>
      <primitive object={scene.clone()} />
    </Pick>
  );
}

export const pack: EquipmentPack = { id: 'mine', name: 'Our equipment', units: [{ spec, Model }] };
```

The unit stands on the floor at the origin and faces +z. In `Model`, `useSession` from `@openline3d/session` gives the live state of the item, so that a handle or a lamp can follow it. When the state is unknown, show no position and no mode.

## Draw one from shapes

A unit does not need a model file. [`scene-kit`](../packages/scene-kit) has the steel, enamel and plastic, the printed plates, the lamps and the screens that the open units are built from, so a size from the document can change the whole cabinet. [`examples/custom-pack`](../examples/custom-pack) is a transfer switch made in this way, with a controller, two lamps and a crank that follow the plant.

## When a unit is used

- `replaces` without `matches`: takes the place of the open unit everywhere.
- `replaces` with `matches`: only where `matches` says so. `modelText(ctx)` gives the maker and model text of the item and its cabinet, which a person writes into the field `model` of the document.
- A product is made for certain ratings. Test them in `matches` as well, and answer no when the document does not give the rating.
- Neither: the unit stands in the gallery, and no document uses it.

The first match wins, in the order of the packs. Two units may not have the same kind.

## Use it

**In the studio**: add the pack to the list in `apps/studio/src/panes/extensions.ts`. **View** above the room then switches between the packs and the open units, and `&packs=0` in the address starts with the open units.

**In your own app**: give the room a registry, `<RoomView registry={createRegistry(openPack, pack)} />`. See [EMBED.md](EMBED.md).

## Keep a private pack private

What a browser loads can be read. A public build that contains a pack publishes its models, so host such a build behind a login.

A model of a named product carries rights that are not yours. Names and logos are trademarks, and drawings, manuals and screens belong to their maker. Ask before you publish one.
