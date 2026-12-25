# @openline3d/sheet

The one-line as a drawing in SVG that shows the live state, with zoom, selection and the keyboard, and an editor for a drawing that was read from a file.

```tsx
import { useMemo } from 'react';
import { parseOneLine } from '@openline3d/core';
import { createSession, SessionProvider } from '@openline3d/session';
import { SheetView } from '@openline3d/sheet';
import '@openline3d/sheet/sheet.css';
import oneLine from './one-line.json';

export function Drawing() {
  const session = useMemo(() => {
    const result = parseOneLine(oneLine);
    if (!result.ok) throw new Error(result.issues[0]!.text);
    return createSession(result.doc);
  }, []);
  return (
    <SessionProvider session={session}>
      <SheetView style={{ height: 600 }} />
    </SessionProvider>
  );
}
```

More: [Installing, props and sizes](../../docs/EMBED.md). Part of [open-line-3d](../../README.md), which draws a live one-line and its electrical room.
