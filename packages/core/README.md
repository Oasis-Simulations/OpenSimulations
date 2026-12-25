# @openline3d/core

Checks the JSON of an electrical one-line, and works out what has power and why. Generators, transfer switches, UPS and batteries run in time. No page and no 3D: it also runs in Node.

```ts
import { buildModel, parseOneLine, Plant } from '@openline3d/core';

const result = parseOneLine({
  schema: 'open-line-3d/1',
  id: 'small',
  name: 'Small service',
  nodes: [
    { id: 'U', type: 'utility', tag: 'UTIL', rating: { v: 480 } },
    { id: 'M', type: 'breaker', tag: 'MAIN' },
    { id: 'P', type: 'panel', tag: 'LP-1' },
  ],
  edges: [
    { id: 'a', from: 'U', to: 'M' },
    { id: 'b', from: 'M', to: 'P' },
  ],
});
if (!result.ok) throw new Error(result.issues[0]!.text);
const plant = new Plant(buildModel(result.doc));
plant.apply({ cmd: 'switch.set', id: 'M', to: 'open' });
console.log(plant.solution.nodes.P);
```

More: [The document](../../docs/SCHEMA.md). Part of [open-line-3d](../../README.md), which draws a live one-line and its electrical room.
