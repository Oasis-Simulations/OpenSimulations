# @openline3d/viewer

The electrical room in 3D: orbit and walk, tags, live state on the equipment and along the conductors, a building model around it, pictures and GLB out of it.

```tsx
import { useMemo } from 'react';
import { parseOneLine } from '@openline3d/core';
import { createSession, SessionProvider } from '@openline3d/session';
import { RoomView } from '@openline3d/viewer';
import oneLine from './one-line.json';

export function Room() {
  const session = useMemo(() => {
    const result = parseOneLine(oneLine);
    if (!result.ok) throw new Error(result.issues[0]!.text);
    return createSession(result.doc);
  }, []);
  return (
    <SessionProvider session={session}>
      <RoomView style={{ height: 600 }} />
    </SessionProvider>
  );
}
```

More: [Installing, props and textures](../../docs/EMBED.md). Part of [open-line-3d](../../README.md), which draws a live one-line and its electrical room.
