# @openline3d/session

One live plant that the drawing and the room both read: switching, time, selection, procedures, and states from your own system. It never sends a command to real equipment.

```ts
import { parseOneLine } from '@openline3d/core';
import { createSession } from '@openline3d/session';
import oneLine from './one-line.json';

const result = parseOneLine(oneLine);
if (!result.ok) throw new Error(result.issues[0]!.text);
const session = createSession(result.doc);
session.subscribe((now, before) => {
  if (now.views !== before.views) console.log(now.views['52-M-A']?.position, now.views['52-M-A']?.tone);
});
session.getState().feed({ '52-M-A': { position: 'open', at: new Date().toISOString() } });
```

More: [The session in your app](../../docs/EMBED.md), [What it says about live and dead](../../docs/SAFETY.md). Part of [open-line-3d](../../README.md), which draws a live one-line and its electrical room.
