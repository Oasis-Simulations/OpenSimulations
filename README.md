# OpenSimulations

Our goal is to simulate every kind of real-world equipment, both on its own and as part of a larger system.

## Our first project is OpenLine3D

Electrical one-line diagrams are a staple of construction and infrastructure projects. They show how power gets from the source to each piece of equipment. What's harder to see on paper is what happens when a breaker opens or a utility feed fails.

**OpenLine3D brings your one-line diagram to life.** Walk through the electrical room in 3D and open a breaker. The drawing and the room update together so you can see what loses power and what stays on.

Start with one of [four ready-to-run simulations](#four-ready-to-run-simulations) or [bring your own drawing](#bring-your-own-drawing).

<div align="center">

[**Try OpenLine3D in your browser**](https://opensource.oasissimulations.com/open-line-3d/) · [More open source from Oasis](https://opensource.oasissimulations.com)

[Quick start](#quick-start) · [What you can do](#what-you-can-do) · [Your own drawing](#bring-your-own-drawing) · [Equipment](#the-equipment) · [In your app](#put-it-in-your-own-app) · [Docs](#docs)

![A breaker is selected in the one-line of a data hall. The camera flies to it in the 3D room, the breaker opens, side A loses its power in both views, and the generator takes over.](docs/images/demo.webp)

</div>

## Quick start

You need Node 22.13 or newer, pnpm 12 and a browser with WebGL 2.

```sh
git clone https://github.com/Oasis-Simulations/OpenSimulations.git
cd OpenSimulations
corepack enable
pnpm install
pnpm dev        # http://localhost:5173
```

No account, no key and no server: a drawing that you open is read in your browser.

Then try this:

1. Click any tag in the drawing. The camera goes to that piece of equipment.
2. Open a breaker, or pick a scenario such as **Lose utility A**. Watch the generator start and the transfer switches move.
3. Press **Walk** and go through the room on foot.

## What you can do

| | |
| --- | --- |
| **Read a one-line faster** | Click a tag and stand in front of the equipment. Click the equipment and see where it is in the drawing. Find any tag by name. |
| **Ask "what if"** | Lose a utility, open or trip a breaker, rack it out, put a UPS on bypass, change a load. Generators start, transfer switches move, batteries run down, and every item says why it has power or not. |
| **Follow what happened** | A list of events with times, and a list of problems. Pause the clock, run it 5 or 20 times faster, or go back to the start. |
| **Walk through the room** | Orbit around it or walk through it at eye height. Show the tags, and the working space in front of each unit. |
| **Go through a procedure** | Play the steps that your site wrote, each at the right place in the room, before you stand in the real one. |
| **Open your own drawing** | PDF, DXF, CSV or JSON, or a scan with a key of your own. Correct what the reader got wrong, and build the room. |
| **Draw and edit** | Change a one-line or start a new one in the browser. Your drawings are kept there and are not uploaded. |
| **Use a real building** | Load an IFC or GLB model in place of the built room, and match its equipment to the tags of the one-line. |
| **Show a real system** | Feed it positions, states and lock counts over a WebSocket, server-sent events, an address that it reads every few seconds, or messages from your page. What nobody knows is shown as unknown, never as a guess. |
| **Export** | The document as JSON, the drawing as PDF or DXF, the room as IFC, GLB or a picture, and labelled pictures of the equipment to train a camera model. The import package also writes CSV. |
| **Embed it** | React components, an iframe with messages both ways, or the plain TypeScript engine without any 3D. See [below](#put-it-in-your-own-app). |

It is a good base for tools of your own, such as an interface for power studies or for planning an isolation: the equipment ids in the document tie your results to the drawing, the room and the simulated power path.

### Four ready-to-run simulations

Each example comes with a one-line diagram, a 3D room and scenarios you can run in your browser. The systems are fictional, and each fits in a single JSON file in [`samples/`](samples).

![Four rooms from above: a data hall with two power paths, an office building, an industrial plant with medium voltage, and a server room.](docs/images/samples.webp)

- [Data hall](https://opensource.oasissimulations.com/open-line-3d/?sample=data-hall-2n) — Cut power to one utility feed and watch the UPS keep the racks running while the generator starts.
- [Office building](https://opensource.oasissimulations.com/open-line-3d/?sample=commercial-service) — Simulate an outage and see which circuits come back on generator power.
- [Industrial plant](https://opensource.oasissimulations.com/open-line-3d/?sample=industrial-mv) — Take one 13.8 kV feed offline and watch the tie breaker close to restore power.
- [Server room](https://opensource.oasissimulations.com/open-line-3d/?sample=server-room) — Turn off one UPS and watch the static switch transfer the servers to the other.

### What the colours mean

| Colour | Word | In the model |
| --- | --- | --- |
| 🟥 Red | Live | A path of closed devices leads from a source to this point |
| 🟩 Green | De-energized | No source reaches this point |
| 🟧 Orange | Backfed | Live from its load side |
| ⬜ Grey | Unknown | Nobody knows. Treat it as live |

Red is closed and live, as in the power industry of North America. Colour never stands alone: a word or a shape is always beside it.

## Bring your own drawing

![The review page of the reader: the imported page in the middle, the symbols to add on the left, and a note that says to compare each item with the drawing.](docs/images/import.webp)

Open a vector PDF, a DXF, a CSV schedule or our JSON. The reader turns it into a one-line, asks about what it is not sure of on a review page, and then builds the room. On drawings that it had never seen it found about 3 of 4 symbols and 2 of 3 connections, so compare the result with your drawing and correct it there. [What it reads well, and what not](docs/IMPORTERS.md).

A scan or a photo works too, with a Claude API key of your own. Everything else needs no key and no AI service.

## The equipment

![Twenty-one of the units: transformers, a generator, switchgear, transfer switches, a UPS with its batteries, distribution units, panels, a motor control center, a chiller, an air handler, a pump and a row of racks.](docs/images/units.webp)

22 kinds of equipment. The handles move, the plates carry the names and ratings of your drawing, and the meters and displays read the plant. Each unit is built from the ratings on your drawing: its size, its cabinets, breakers and lamps, and the lists on its panels.

They are generic on purpose: typical sizes and arrangements, not a product that you can buy. Models of your own go into a [pack](docs/PACKS.md), which can stay private.

![Three pieces of generic low-voltage equipment along a wall: a generator lineup, a transfer switch and a switchboard with its breakers.](docs/images/room.webp)

## Put it in your own app

![The 2D view of an invented product on the left, our room on the right. The same open breaker is selected in both, with two locks reported.](docs/images/host-app.webp)

**You have drawings and a 2D view of your own.** Start with [examples/host-app](examples/host-app/README.md): an invented product with its own format. One function maps its drawing to [our document](docs/SCHEMA.md). The selection goes both ways, and positions and lock counts go in.

**React components**, for React 19:

```tsx
const result = parseOneLine(json);
if (!result.ok) throw new Error(result.issues[0].text);
const session = createSession(result.doc);

<SessionProvider session={session}>
  <SheetView />
  <RoomView />
</SessionProvider>
```

**An iframe**, for any page. This one works as it stands:

```html
<iframe
  src="https://opensource.oasissimulations.com/open-line-3d/?embed=1&sample=data-hall-2n"
  title="One-line and 3D room"
  style="width: 100%; height: 640px; border: 0"
></iframe>
```

`src=` opens a one-line of your own, `panes=` shows the drawing, the room or both, and `controls=` chooses the tools beside them. Your page can send the frame a document, live states or a selection, and the frame reports what a visitor selects and what changes. The **Embed** button in the studio writes the code for you. For your own drawings, host the studio yourself: `pnpm build` makes a static site for any web server.

**Without 3D.** [`core`](packages/core) checks a document and works out what has power and why. It has no page and runs in Node.

[Both ways in full](docs/EMBED.md): installing, the session, messages, states from your system. The packages are not on npm yet. You build them from this repository.

## How it works

```mermaid
flowchart LR
  A["Drawing<br/>PDF, DXF, CSV, JSON"] -->|import| B["Document<br/>one JSON file"]
  B -->|core| C["Live plant<br/>solver, sequences, time"]
  F["State of a real system"] -.->|feed| C
  C -->|session| D["One-line<br/>SVG"]
  C -->|session| E["Room<br/>three.js"]
  G["Building<br/>IFC, GLB"] -.->|bim| E
```

| Package | Job |
| --- | --- |
| [`core`](packages/core) | The document, the solver and the sequences of generators, transfer switches and UPS. No 3D, runs in Node |
| [`session`](packages/session) | One live store that every pane reads |
| [`layout`](packages/layout) | From the document to the 2D sheet and to the plan of the room |
| [`sheet`](packages/sheet) and [`viewer`](packages/viewer) | The one-line pane and the 3D pane |
| [`equipment`](packages/equipment) and [`scene-kit`](packages/scene-kit) | The equipment, and the materials, labels, screens and shapes that it is built from |
| [`import`](packages/import) and [`bim`](packages/bim) | Drawings and building models, in and out |

## Know the limits

This is a model and not a measurement. "De-energized" on the screen means that no source *in the model* reaches the item. It never proves that anything real is dead, so test for absence of voltage before you touch anything. [What the software says about live and dead](docs/SAFETY.md).

The room is worked out from the drawing: a possible room, not a survey of yours. A feed from a real system is read only, and the software never sends a command to equipment. For studies, switching and isolation, check the site data and use the methods and procedures that such work asks for.

## Docs

| | |
| --- | --- |
| [The document](docs/SCHEMA.md) | the JSON of a one-line |
| [Embedding](docs/EMBED.md) | components, iframe, live feed |
| [Reading drawings](docs/IMPORTERS.md) | formats, limits and what to expect |
| [Building models](docs/BIM.md) | IFC and GLB |
| [Room layout](docs/ROOM-LAYOUT.md) | how the room is arranged |
| [Equipment packs](docs/PACKS.md) | models of your own |
| [Live and dead](docs/SAFETY.md) | what each state means |

## Contributing

You do not need to write code. The most useful thing is a line from somebody who has stood in front of the real equipment: which unit, what is wrong, and how you know.

```sh
pnpm typecheck
pnpm test
pnpm gallery    # one unit at a time, http://localhost:5180
pnpm build      # the static site, in apps/studio/dist
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the set-up and the few rules.

## Licence

[MIT](LICENSE). The surface textures are CC0. A build carries the licences of everything it ships in `third-party-notices.txt`. More in [NOTICE](NOTICE).
