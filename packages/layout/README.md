# @openline3d/layout

Gives every item of a one-line a place: on a drawing sheet, and in a room with walls, doors, working space, trays and cables. Plain data, no 3D: it also runs in Node.

```ts
import { buildModel, parseOneLine } from '@openline3d/core';
import { openPack } from '@openline3d/equipment';
import { compileRoom, layoutSheet } from '@openline3d/layout';
import { createRegistry } from '@openline3d/scene-kit';
import oneLine from './one-line.json';

const result = parseOneLine(oneLine);
if (!result.ok) throw new Error(result.issues[0]!.text);
const model = buildModel(result.doc);
const sheet = layoutSheet(model);
const room = compileRoom(model, createRegistry(openPack).catalog);
console.log(sheet.w, sheet.h, room.units.length, room.notes);
```

More: [How a room is laid out](../../docs/ROOM-LAYOUT.md). Part of [open-line-3d](../../README.md), which draws a live one-line and its electrical room.
