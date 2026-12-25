# A product with its own drawings, and our room beside it

You have a 2D product already: your own format, your own ids, your own view. This page shows how little it takes to put the live room next to it. The company and the plant are invented.

```sh
pnpm install
pnpm --filter @openline3d/example-host-app dev     # http://localhost:5191
```

| File | What it is |
| --- | --- |
| `src/company.ts` | the product as it was: its types and one small drawing. Nothing of ours |
| `src/CompanyView.tsx` | its 2D view. Nothing of ours |
| **`src/map.ts`** | **the piece to copy**: `toOneLine` turns the drawing into our document, `toStates` turns readings into states |
| `src/main.tsx` | both views side by side: one session, the selection in both directions, the readings in one |

Try it:

- Click a breaker on the left. The room goes there. Click a cabinet on the right. The drawing marks what is in it.
- **Report it open** changes the reading in the product. The room follows, and everything behind that breaker with it.
- **Cut the link to the control system** and wait ten seconds. The room does not go on showing the last positions as if they were true. It turns them, and everything that depends on them, to unknown.

What to know when you copy it:

- Keep your own ids as ids. Then you need no table between the two sides.
- A breaker in a cabinet names it with `in`. Without that, each breaker stands in the room by itself.
- Connections run from the supply to the load.
- Leave out what you do not know. Nothing in the room depends on a guess of yours.
- This example copies the surface textures by pointing Vite at a folder of this repository. In your product, copy that folder once: see [docs/EMBED.md](../../docs/EMBED.md).
