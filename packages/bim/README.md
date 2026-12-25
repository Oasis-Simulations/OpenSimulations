# @openline3d/bim

Opens a building model in IFC or GLB, finds the equipment of the one-line in it by tag, and writes the built room as IFC.

```ts
import { loadBuilding, matchTags } from '@openline3d/bim';
import type { Model } from '@openline3d/core';

/** `model` comes from `buildModel`, or from a session: `session.getState().model`. */
export async function open(file: File, model: Model) {
  const building = await loadBuilding(await file.arrayBuffer(), file.name);
  const { matches, missing } = matchTags(model, building.elements);
  console.log(building.notes, matches.length, missing);
  return building; // building.object is a three.js object. Call building.dispose() at the end
}
```

More: [Building models, and two lines for Vite](../../docs/BIM.md). Part of [open-line-3d](../../README.md), which draws a live one-line and its electrical room.
