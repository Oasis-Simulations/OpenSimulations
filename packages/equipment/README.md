# @openline3d/equipment

The open equipment: switchgear, switchboards, transfer switches, UPS, generators, transformers, cooling and racks. Generic units in typical sizes, each with the list of documents that it rests on. The handles, lamps and displays follow the live plant, and the plates carry the names and ratings of the document.

```ts
import { openPack } from '@openline3d/equipment';
import { createRegistry } from '@openline3d/scene-kit';

// a pack of your own comes after the open one: createRegistry(openPack, myPack)
export const registry = createRegistry(openPack);
for (const { spec } of openPack.units) console.log(spec.kind, spec.title, spec.sources.length);
```

Each unit is a `spec` without 3D, which works out its size, its parts and the places where the conductors land, and a `Model` that draws it from those numbers.

More: [Equipment packs](../../docs/PACKS.md). Part of [open-line-3d](../../README.md), which draws a live one-line and its electrical room.
