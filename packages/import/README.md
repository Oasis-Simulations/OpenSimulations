# @openline3d/import

Reads one-lines from PDF, DXF and CSV, and writes them. It makes mistakes and does not notice all of them, so a person has to compare every item with the drawing.

```ts
import { importFile } from '@openline3d/import';

/** For the `change` event of `<input type="file">`. */
export async function read(input: HTMLInputElement) {
  const file = input.files?.[0];
  if (!file) return null;
  const { doc, issues, notes } = await importFile({ name: file.name, data: await file.arrayBuffer() });
  console.log(notes, issues);
  return doc;
}
```

More: [How well it reads, with numbers](../../docs/IMPORTERS.md), [Two lines for Vite](../../docs/EMBED.md). Part of [open-line-3d](../../README.md), which draws a live one-line and its electrical room.
