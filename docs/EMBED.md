# Put it in another page

There are two ways. Use the iframe when you want the finished panes in any page. Use the React components when you build your own tool around them.

You have your own drawings and your own 2D view already? Start with [examples/host-app](../examples/host-app/README.md): a product with its own format beside our room, in about 240 lines. Its `src/map.ts` is the piece to copy.

## 1. An iframe

```html
<iframe
  id="plant"
  src="https://YOUR-HOST/?embed=1&amp;sample=data-hall-2n"
  title="Electrical one-line and 3D room"
  style="width: 100%; height: 640px; border: 0"
></iframe>
```

`YOUR-HOST` is where you serve the studio: `pnpm build` writes it to `apps/studio/dist`, and any web server can serve that folder, also from a subfolder. The **Embed** button in the studio writes this code for you.

To try it from this repository, `pnpm dev` serves the studio at `http://localhost:5173`. When that port is taken, choose another: `PORT=5300 pnpm dev`. The same works for the gallery of the equipment, `PORT=5301 pnpm gallery`.

### Address

| Parameter | Values | Without it |
| --- | --- | --- |
| `embed` | `1` | the full studio |
| `sample` | `data-hall-2n`, `commercial-service`, `industrial-mv`, `server-room` | `data-hall-2n` |
| `src` | address of a one-line in JSON, http or https, 10 MB at most | the sample |
| `panes` | `both`, `drawing`, `room` | `both` |
| `controls` | any of `item`, `room`, `clock`, `procedure`, with commas, or `none`. `item` is the panel of the selected item | `item,room` |
| `select` | id of an item to start at | nothing selected |
| `procedure` | id of a procedure in the document to start | none |
| `origin` | origin of the page that may talk to it, such as `https://tools.example.com`; repeat it for more than one | with `sample`: any page that frames it. With `src`: see below |

**The server of a `src` file must allow the studio to read it.** Its answer needs the header `Access-Control-Allow-Origin: https://YOUR-HOST`, or `*` for a file that anybody may read. Cookies are not sent. Encode the address: `encodeURIComponent('https://example.com/one-line.json')`.

The keys of the studio work while the frame has the focus, as far as they belong to something that the frame shows: F, H, V, M, L and U with the tools of the room, 1, 2 and 3 with both panes, N and B with `procedure`, P with `clock`.

### Who may read your drawing

Anybody can put your studio into a frame on their own page and write any address into it, also one with `src` and `origin`. So the address decides nothing here.

| What the frame shows | Who gets the messages, and may send some |
| --- | --- |
| a sample | the page around it. `origin` limits it to the pages that you name |
| a one-line from `src` | pages of the studio's own origin, and the origins that the host of the studio lists in the file below. `origin` can only make this smaller |
| a one-line that the page sent with `load` | the origin that sent it |

To let a page of another origin talk to a frame with `src`, put `openline.config.json` beside `index.html` of the studio, on the server that serves it:

```json
{ "embed": { "origins": ["https://tools.example.com"] } }
```

Each entry is one whole origin. There are no wildcards. The server has to send the file as `application/json`. The page reads it at every start, so a change needs no new build. A wrong entry lets nobody in, and the console of the browser names it.

**What this protects**: the names, tags and states in the messages. A foreign page gets none of them and cannot drive the frame.

**What it does not protect:**

- **The picture.** A foreign page can still show the frame to a person who can open the drawing, for example with a text of its own over it. Only a header from the server of the studio stops that: `Content-Security-Policy: frame-ancestors 'self' https://tools.example.com`. It has to be a header; a `meta` element in the page does nothing here. Set it whenever a drawing is not public.
- **The file.** Whoever can reach its address with a tool other than a browser can read it: a CORS header is a rule for browsers and no lock. Keep the file and the studio behind the same login or in the same network.
- **Other pages on the origin of the studio.** They count as the studio itself. Do not serve it from an origin that you share with strangers.

### Messages

Every message is a plain object with `openline3d: 1`.

The page sends:

| `type` | Fields | What it does |
| --- | --- | --- |
| `load` | `doc` | opens a one-line document |
| `feed` | `states`, optional `merge` | shows states from your system. `merge: true` keeps the items that are not named |
| `select` | `id`, or `null` | selects an item. The camera goes there |
| `startProcedure` | `id` | starts a procedure of the document |

The studio sends:

| `type` | Fields | When |
| --- | --- | --- |
| `ready` | `document`, `items`, `procedures` | after the start and after each `load`. `items` lists the ids of all devices and lineups |
| `selected` | `id`, `tag` | the selection changed, by a click or by your message. After a `load` both are `null` |
| `stateChanged` | `items`: id to `{ tag, tone, position, lineState, loadState, line, load, from, lockCount }` | once with every item after `ready`, then only with items that changed, at most 10 times a second |
| `error` | `text` | a message of yours was wrong and nothing was changed, or a part of a feed was left out and the text names it |

| Field | Values |
| --- | --- |
| `tone` | the state in one word: `live`, `dead`, `split` (one side or some parts live), `backfeed` (live from the load side) or `unknown` |
| `position` | `open`, `closed`, `tripped`, `racked-out`, `unknown` when the feed does not know it now, or `null` for an item without a position |
| `lineState`, `loadState` | each side: `live`, `dead` or `unknown` |
| `line`, `load` | the same as true or false. **False only when that side is `dead`**. A side that nobody knows says `true` |
| `from` | `model` or `feed` |
| `lockCount` | locks that the feed reports |

A lineup is an item too, under the id of its assembly. It has no position of its own, and both of its sides say whether anything in it is live: `live` when something is, `unknown` when nothing is live for certain and something is not known, `dead` when all of it is.

`dead` means that no source in the model reaches the item. It is not a statement that it is safe to touch. `unknown` is never `dead`: show it as a state of its own.

Wait for `ready` before you send anything.

### A whole page to copy

Save it, set `STUDIO`, and open it from a web server.

```html
<!doctype html>
<meta charset="utf-8" />
<title>Plant</title>
<p>
  <button id="go">Go to 52-M-A</button>
  <button id="feed">Send a state</button>
  <output id="said">Loading</output>
</p>
<iframe id="plant" title="Electrical one-line and 3D room" style="width: 100%; height: 640px; border: 0"></iframe>
<script type="module">
  const STUDIO = 'http://localhost:5173/';
  const frame = document.getElementById('plant');
  const said = document.getElementById('said');
  const studioOrigin = new URL(STUDIO).origin;

  // name this page, so that no other page can drive the frame
  frame.src = `${STUDIO}?embed=1&sample=data-hall-2n&origin=${encodeURIComponent(location.origin)}`;

  const send = (message) => frame.contentWindow.postMessage({ openline3d: 1, ...message }, studioOrigin);

  addEventListener('message', (event) => {
    if (event.source !== frame.contentWindow || event.origin !== studioOrigin) return;
    const m = event.data;
    if (m?.openline3d !== 1) return;
    if (m.type === 'ready') said.textContent = `${m.document.name}, ${m.items.length} items`;
    if (m.type === 'selected') said.textContent = m.tag ? `Selected ${m.tag}` : 'Nothing selected';
    if (m.type === 'stateChanged') console.log('changed', m.items);
    if (m.type === 'error') said.textContent = m.text;
  });

  document.getElementById('go').onclick = () => send({ type: 'select', id: '52-M-A' });
  document.getElementById('feed').onclick = () =>
    send({ type: 'feed', merge: true, states: { '52-M-A': { position: 'open', at: new Date().toISOString() } } });
</script>
```

### States from your system

`states` has one entry for each item id. Every field is optional.

```json
{
  "52-M-A": {
    "state": "energized",
    "position": "closed",
    "lockCount": 1,
    "label": "ZONE 4",
    "color": "#2368c4",
    "at": "2026-01-15T09:30:00Z"
  }
}
```

| Field | Values | For |
| --- | --- | --- |
| `state` | `energized`, `dead`, `unknown`. `live` and `de-energized`, in any spelling, are read as well. `on` and `off` are refused: `off` can mean an open breaker or no voltage | every device, bus, source and load |
| `position` | `open`, `closed`, `tripped`, `racked-out`. The model follows it | breakers, switches, fuses |
| `lockCount` | a whole number. Shown as it is ("2 locks reported") and never worked out | every device, and a lineup under the id of its assembly |
| `label` | 24 characters at most. A reference, such as `ZONE 4` or `JOB 4711`, stands beside the tag everywhere. Any other text stands only in the panel of the item, in quotation marks. A text about safety or energy, such as `LOTO complete`, is refused | the same |
| `color` | a hex colour or a CSS colour name, not one that looks like the red, green or orange of a state | the same |
| `at` | time of the reading, ISO 8601 with a zone | |

- **Send a change when it happens**, and not only at the next round. What comes and goes between two messages leaves no trace: when a supply is lost for eight seconds and your next message is ten seconds later, a transfer switch on site may stand on its generator while the model shows it on its normal source. Nothing here can find that out.
- **Send readings again** before they are 30 seconds old, even when nothing changed. An old position is only the last one known. What depends on it turns to unknown, in both directions, so a tie that may have closed is never drawn as open. When messages stop for more than 5 seconds and the next one brings another value, the model takes it that the change may have come at any moment of that time.
- **Give every reading its time in `at`.** The newest time counts, for each field by itself. A message that comes late, behind a newer one, changes nothing. A reading without `at` counts as true when it arrives. An `at` that lies later than the arrival counts as the arrival, so a clock that runs ahead does no harm. A clock that is set back does: its readings count as late until it has caught up.
- **Send every position that you have.** A breaker that no message names stays as it is drawn, or as somebody last operated it in the model. If it stands otherwise on site, the model is wrong and cannot tell.
- **The first message puts every automatic device in doubt**, because the model does not know what the site did before. Items behind transfer switches, generators and UPS are unknown until those have certainly settled: about 90 seconds on the samples when the feed tells every breaker, about 25 seconds more for each transfer switch behind another one, and longer behind a UPS that has no input. Some things never settle by themselves, such as a transfer switch in manual. `plant.waits()` says the seconds and names those. The same comes after a gap, a `load` or a restart of the page. [SAFETY.md](SAFETY.md) has the times.
- **A feed of positions or states runs the model in real time.** The visitor cannot pause it or run it faster until the feed ends.
- **A message replaces the one before**, and what it leaves out ages to unknown. With `merge: true` only the fields that you name change. `null` takes a field back, and `null` for an item gives it back to the model. An empty message without `merge` ends the feed, and the positions go back to what they were before it.
- **When the feed and the model disagree**, the item is shown live, and Problems says who says what.
- One wrong field refuses the whole message. An id that the one-line does not have is left out, and an `error` names it. A connection (the id of an edge) takes no state. The limits are 5,000 items and 2 million characters.

The studio itself can also listen to a WebSocket, to server-sent events or to an address that it reads every few seconds. Each message there is this same object. See **Live feed** in the panel below the panes.

## 2. React

The panes are React components that share one session.

The packages are not on npm yet. You build them from this repository, and your app installs the files. Start with an app that has TypeScript and React, for example from `npm create vite@latest my-app -- --template react-ts`, in a folder beside this one.

```sh
# in this repository
node tools/build/packages.mjs --pack ../my-app/vendor
cp samples/data-hall-2n.json ../my-app/src/one-line.json
```

```sh
# in your app, with npm
npm install ./vendor/*.tgz react@19 react-dom@19 three@0.185 @react-three/fiber@9 @types/three@0.185
mkdir -p public && cp -R node_modules/@openline3d/scene-kit/assets/textures public/textures
```

```sh
# in your app, with pnpm
cat vendor/pnpm-overrides.yaml >> pnpm-workspace.yaml
pnpm add ./vendor/*.tgz react@19 react-dom@19 three@0.185 @react-three/fiber@9 @types/three@0.185
mkdir -p public && cp -R node_modules/@openline3d/scene-kit/assets/textures public/textures
```

All nine files are needed, because the packages need each other. Name the version of `three`: without it you get a newer one, which the effects do not take. pnpm looks for the packages in the registry unless the first line tells it where they are. If your `pnpm-workspace.yaml` has a list `overrides` already, add the nine lines to that list by hand. On Windows, run these lines in Git Bash.

| Your app brings | Versions | Why |
| --- | --- | --- |
| `react`, `react-dom` | 19.0 to 19.3 | React 18 does not work: the 3D pane needs React Three Fiber 9, which needs React 19 |
| `three` | 0.180 to 0.185 | the effects stop at 0.185 |
| `@react-three/fiber` | 9.4 or a newer 9. React 19.3 needs 9.8 or newer | |
| `@types/react`, `@types/three` | of the same versions | only with TypeScript, with `moduleResolution` set to `bundler` and `skipLibCheck` to `true`: the types of `pdfjs-dist` and `three-stdlib` have errors of their own |

The packages take these from your app, so there is one copy of each. They are JavaScript modules with types. `node tools/build/consumer.mjs --as-written npm`, or `pnpm`, runs the lines above in an empty Vite app outside this repository and opens the example below in a browser. Without `--as-written` it tries single versions: it passed with the newest and with the oldest of this table. Other bundlers were not tried.

```tsx
import { useEffect, useMemo, useRef } from 'react';
import { parseOneLine } from '@openline3d/core';
import { createSession, SessionProvider, startClock, useNode, useSession } from '@openline3d/session';
import { SheetView } from '@openline3d/sheet';
import '@openline3d/sheet/sheet.css';
import { RoomView, type RoomViewHandle } from '@openline3d/viewer';
import oneLine from './one-line.json';

function Selected() {
  const id = useSession((s) => s.selected);
  const item = useNode(id);
  return <p>{item ? `${item.tag}: ${item.tone}, ${item.amps} A` : 'Click an item'}</p>;
}

export function Plant() {
  const session = useMemo(() => {
    const result = parseOneLine(oneLine);
    if (!result.ok) throw new Error(result.issues[0]!.text);
    return createSession(result.doc);
  }, []);
  const room = useRef<RoomViewHandle>(null);

  // one clock for each session: it runs the generators, the transfer switches and the batteries
  useEffect(() => startClock(session), [session]);

  return (
    <SessionProvider session={session}>
      <Selected />
      <button onClick={() => session.getState().apply({ cmd: 'utility.set', id: 'UTIL-A', on: false })}>Lose utility A</button>
      <button onClick={() => room.current?.overview()}>See the whole plant</button>
      <div style={{ display: 'flex', height: 600 }}>
        <div style={{ position: 'relative', flex: '0 0 42%' }}>
          <SheetView style={{ position: 'absolute', inset: 0 }} />
        </div>
        <div style={{ position: 'relative', flex: 1 }}>
          <RoomView ref={room} style={{ position: 'absolute', inset: 0 }} />
        </div>
      </div>
    </SessionProvider>
  );
}
```

- **Styles of the drawing.** Import `@openline3d/sheet/sheet.css` once, as above. A production build can leave it out otherwise, and the drawing is then a black box.
- **Size.** Both panes fill the box that you give them. A box without a height shows nothing.
- **Surfaces.** The room reads its texture files from `/textures/`. For another place, call `setAssetBase('/my/folder/')` from `@openline3d/scene-kit` once before the first render: it then reads `/my/folder/textures/`. A missing file is drawn as a plain colour.
- **A document must be checked.** `createSession` takes `result.doc` of `parseOneLine`, never raw JSON. When `result.ok` is false, `result.issues` says what is wrong and with which item.
- **Render `RoomView` in the browser only.** `core` and `layout` also run in Node.

### The session

`createSession(doc)` returns a small store. `session.getState()` reads it and `session.subscribe((now, before) => ...)` follows it. In a component, `useSession((s) => ...)` and `useNode(id)` do both.

| Field | What it is |
| --- | --- |
| `selected`, `select(id)` | the id of a device, a lineup or a connection, or `null`. The room goes there. An id that does not exist is ignored |
| `views[id]` | one device: `tone`, `position`, `positionKnown`, `lineState`, `loadState`, `kw`, `amps`, `lockCount`, `conflict`. `kwKnown`, `loadKnown` and `ampsKnown`: when false, show no number. `kwKnown` is about `kw`, the power that goes through the item. It is false where a load without a power hangs on it, or where nobody knows which way the power takes. 0 with `kwKnown` true means that it certainly carries nothing. `loadBackfed`: the device is open and its load side is live from behind. `closeRefused`: why an interlock keeps it from closing now, or `null` |
| `groups[id]` | one lineup as a whole, by the id of its assembly: `tone`, `live` of `total` sides, `unknown`, `lockCount`. Take the state of a lineup from here and never from one of its buses |
| `edges[id]` | one connection |
| `solution.findings` | what is wrong or worth knowing, in plain sentences |
| `apply(command)` | switch something in the model. The answer is `{ ok, reason }`: show the reason when the plant refuses |
| `feed(states, merge?, now?)` | states from your system, in the shape above. `now` is the time in milliseconds against which `at` is read, the clock of the computer without it. The answer is `{ ok, error, unknownIds, ignored }`. Look at it: ids that the one-line does not have are left out |
| `plant` | the plant itself. `chargeKnown(id)` and `fuelKnown(id)`: when false, show no charge of that UPS or battery and no fuel of that generator. `batteryMinutes(id)` is the time left on battery, or `null` when nobody can say, and `batteryAssumed(id)` is true when it stands on an assumed battery because the document has no `runtimeMin` or no rating in kW: then show no time, or say that it is a typical one. `waits()`: how long the doubt lasts, and what no time ends |
| `paced` | true while a feed tells positions or states. The model then runs in real time, and `setRunning` and `setSpeed` do nothing |
| `takeAsIs()` | ends all doubt: from then on every device stands where the model has it. Only a person who knows the site may decide that |
| `load(doc)`, `reset()` | open another document, go back to normal. While a feed runs, everything is in doubt again after a `reset()` |
| `refused`, `events` | the last refused command, and what has happened |

```ts
// follow the selection of the panes in your own page
const stop = session.subscribe((now, before) => {
  if (now.selected !== before.selected) myTable.highlight(now.selected);
});
```

**States over a network.** `parseFeed(text)` checks a message, `takeReadings` keeps the newest reading of each field of each item, and `applyAge` marks the old ones and says since when they may be wrong. All three are in `@openline3d/session`. Call `applyAge` and `feed` with every message and once a second, so that a reading turns old in time. `feed` does not look for old readings by itself: if you call it without `applyAge`, send `stale: true` with a position that is too old, as the example app does.

**The clock.** `startClock(session)` follows the real time, also when the browser holds back the timers of a hidden page. While `paced` is true, do not call `advance` yourself, or only in real time: a model that runs ahead of the site takes a device for settled before it is. The store publishes at least once in each second of the model while a value changes, and not at all when nothing does.

### The drawing

`SheetView` takes these beside `className` and `style`. All are optional.

| Prop | What it does |
| --- | --- |
| `operate` | the selected breaker or switch gets a button to open or close it. A click on the drawing alone only selects |
| `onOperate(id, to)` | called instead of the command to the model, with `open`, `closed`, `reset` or `rack-in`. `commandOf(id, to)` of the same package makes the command for `apply` |
| `controls`, `motion` | the zoom buttons, the marks that run along live wires. Both are on by default |

### The room

`RoomView` takes these beside `className` and `style`. All are optional.

| Prop | What it does |
| --- | --- |
| `mode`, `onMode` | `orbit` or `walk` |
| `labels`, `clearances` | tags over the equipment, working space marked on the floor |
| `quality` | `auto`, `high`, `medium`, `low` |
| `paused` | the last picture stays and nothing is drawn. The room rests by itself when it is hidden or scrolled away |
| `onReady()` | the room is there |
| `onOperate(id)` | the visitor clicked the handle or a button of the selected device. The room changes nothing itself: call `apply` |
| `onError(error, where)` | a texture or a unit could not be loaded, or the graphics card was lost. The room goes on where it can, so log it |
| `registry` | other equipment: `createRegistry(openPack, myPack)`, see [PACKS.md](PACKS.md) |
| `plan` | a room that you compiled yourself with `compileRoom` from `@openline3d/layout`. Its `notes` say what was assumed and what could not be met |
| `building` | a real building in place of the built room: load it with `loadBuilding`, match it with `matchTags`, and pass `{ building, anchors: anchorsOf(building, matches) }`. See [BIM.md](BIM.md) |

Its `ref` has `flyTo(id)`, `overview()`, `home()`, `pose()`, `setPose()`, `screenshot()`, `exportGlb()` and `exportLabels()`.

### Files

`@openline3d/import` reads PDF, DXF and CSV, `@openline3d/bim` reads IFC and GLB. Both use workers, and Vite needs two lines for them. Without `exclude` the development server does not find the workers. Without `format` the build stops, because the worker of the PDF reader loads parts of itself later.

```ts
export default defineConfig({
  plugins: [react()],
  optimizeDeps: { exclude: ['@openline3d/bim', '@openline3d/import'] },
  worker: { format: 'es' },
});
```

### Licences

The packages are MIT. What they need has licences of its own: MIT for most, MPL-2.0 for the IFC reader, Apache-2.0 for the PDF reader. A build of the studio carries the whole list as `third-party-notices.txt`. If you ship an app with these packages, it needs such a list too.
