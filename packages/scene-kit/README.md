# @openline3d/scene-kit

What the 3D panes share: the registry of equipment packs, materials and floors, printed text, model files, and the clicks on a unit.

```ts
import { createRegistry, type EquipmentPack } from '@openline3d/scene-kit';
import { openPack } from '@openline3d/equipment';

export const withMine = (mine: EquipmentPack) => createRegistry(openPack, mine);
```

More: [Equipment packs](../../docs/PACKS.md). Part of [open-line-3d](../../README.md), which draws a live one-line and its electrical room.
