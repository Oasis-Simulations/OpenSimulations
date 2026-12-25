# @openline3d/equipment

The open equipment: switchgear, switchboards, transfer switches, UPS, generators, transformers, cooling and racks. Generic units in typical sizes. The handles, lamps and displays follow the live plant, and the plates carry the names and ratings of the document.

```ts
import { openPack } from '@openline3d/equipment';
import { createRegistry } from '@openline3d/scene-kit';

// a pack of your own comes after the open one: createRegistry(openPack, myPack)
export const registry = createRegistry(openPack);
for (const { spec } of openPack.units) console.log(spec.kind, spec.title, spec.sources.length);
```

A unit is a finished model. The one that is nearest to the document in kind, size and arrangement is used.

More: [Equipment packs](../../docs/PACKS.md). Part of [open-line-3d](../../README.md), which draws a live one-line and its electrical room.
