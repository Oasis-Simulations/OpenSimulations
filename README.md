# open-line-3d

Turn an electrical one-line into a live diagram and an interactive 3D room. Select a breaker in the drawing to find its cabinet, change its simulated position, then watch the power paths, load and event log change together.

A one-line drawing is a simplified map of an electrical system. It shows how sources, switches and loads connect. The room gives those symbols a physical counterpart. For example, you can follow a rack back to its supply, simulate the loss of a utility feed and see which loads transfer to backup power.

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

Import a JSON one-line, a vector PDF, a DXF drawing or a CSV equipment schedule. The reader and simulator run in your browser. No LLM, API key or hosted service is required. The app assembles a new room from a library of equipment models and simulates the connections in your document. Drawing conventions vary, and some symbols or connections may need manual correction. For scanned pages, supply a vector drawing or a schedule. Inspect the import report, check the symbols and connections against the drawing, then choose **Build room**. Use **Edit** to revise the drawing.

Export JSON to keep the document before leaving the page. PDF, DXF and CSV exports are also available. Exports use the initial document settings. The clock, operator actions and event history belong to the current session.

## What you can build with it

Use the diagram, room and event log together to explain a system, walk through a failure, or review assumptions with an engineer. If a load stays on after a simulated outage, trace its other supply and compare that path with the drawing.

You can also build an interface for engineering studies or isolation planning on top of the simulator. For example, use the equipment IDs in the exported JSON to link a breaker to results from a validated study tool. Show those results alongside the simulated power path so a reviewer can see which equipment and assumptions they refer to.

### Where verification matters

The examples are fictional. Room positions are inferred, and readings describe the simulated system. A drawing can omit a connection, and a real switch can be in a different position. A device shown without power on screen does not establish that it is safe to touch.

For engineering studies, verify the site data and use analysis methods suited to the study. Real switching and isolation decisions require qualified personnel, approved site procedures and field verification. The simulator alone cannot issue switching instructions, establish isolation or certify a study.

See [LICENSE](LICENSE) for the project license and [third-party notices](public/third-party-notices.txt) for the bundled libraries and fonts.
