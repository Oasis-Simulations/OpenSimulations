# open-line-3d

Turn an electrical one-line into a live diagram and an interactive 3D room. Select a breaker in the drawing to find its cabinet, change its simulated position, then watch the power paths, load and event log change together.

## Run locally

Use Node.js 22.13 or later and pnpm 12.21.0. From the repository root, run

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open the local URL printed by Vite in a browser with WebGL 2. To check the types, run the test suites or build the static site, use `pnpm typecheck`, `pnpm test` or `pnpm build`. Use `pnpm preview` to serve a completed build locally.

## Try the data hall

1. Select **Data hall, 2N power**. The drawing has two utility feeds and two standby systems.
2. Click **Lose utility A** with the clock running. Watch the generator start and the switches transfer. Inspect **Events** to see the sequence.
3. Reset the simulation and use **Find** to select `52-M-A`. The inspector and the room follow the same selection. Try **Open** and compare the current and load.
4. Use **Walk** to explore the room. Return to **Overview** for the full layout.

## Use a drawing

Import a JSON one-line, a vector PDF, a DXF drawing or a CSV equipment schedule. The reader runs in the browser. Scanned pages need a vector drawing or a schedule. Inspect the import report, check the symbols and connections against the drawing, then choose **Build room**. Use **Edit** to revise the drawing.

Export JSON to keep the document before leaving the page. PDF, DXF and CSV exports are also available. Exports use the initial document settings. The clock, operator actions and event history belong to the current session.

## Limits

The examples are invented. The room uses generic shapes and inferred positions. It does not represent a surveyed building. The simulation estimates connectivity and loads. It cannot measure voltage, establish equipment condition or determine whether real work can proceed. Do not use it for switching instructions, isolation decisions or engineering studies.

See [LICENSE](LICENSE) for the project license and [third-party notices](public/third-party-notices.txt) for the bundled libraries and fonts.
