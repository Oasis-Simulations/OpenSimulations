# The one-line document

A one-line is a JSON file. A person can write it, an importer can produce it, and every part of this project reads it. The shape is defined in `packages/core/src/schema.ts`. The tables below describe the same fields.

`parseOneLine(value)` checks a document. It never throws: it returns the document, or a list of what is wrong, up to 20 mistakes at once. It checks the shape, that every id is used once, and that every id that is named exists. A field that is not in these tables is an error, so a typing mistake does not pass in silence:

```text
Item LP-M: "ratting" is not a field of this format. Did you mean "rating"?
Connection C1 ends at LPM, which is not in the document.
```

A document has 2,000 nodes and 4,000 connections at the most. A larger plant belongs on several drawings.

## The smallest useful document

<!-- example:OneLineSchema -->
```json
{
  "schema": "open-line-3d/1",
  "id": "small-shop",
  "name": "Small shop",
  "assemblies": [{ "id": "DP1", "kind": "panelboard", "rating": { "v": 480, "a": 400 } }],
  "nodes": [
    { "id": "UTIL", "type": "utility", "rating": { "v": 480 } },
    { "id": "DP1-M", "type": "breaker", "role": "main", "in": "DP1", "rating": { "a": 400 } },
    { "id": "DP1-BUS", "type": "bus", "in": "DP1", "rating": { "a": 400 } },
    { "id": "DP1-1", "type": "breaker", "role": "feeder", "in": "DP1", "rating": { "a": 100 } },
    { "id": "P-1", "type": "load", "load": "pump", "rating": { "kw": 30 } }
  ],
  "edges": [
    { "id": "E1", "from": "UTIL", "to": "DP1-M" },
    { "id": "E2", "from": "DP1-M", "to": "DP1-BUS" },
    { "id": "E3", "from": "DP1-BUS", "to": "DP1-1" },
    { "id": "E4", "from": "DP1-1", "to": "P-1", "conductors": "3#3 + 1#8 G" }
  ]
}
```

## Three things to know

1. **Direction.** A connection runs `from` the supply side `to` the load side in normal operation. The solver uses that to tell a normal feed from a backfeed. Power can still flow the other way.
2. **Assemblies.** A lineup, a board or a panel is an assembly. Its breakers and buses are nodes with `in` set to the id of the assembly. The room then shows one piece of equipment. What the `rating` of an assembly says about `ka`, `phases` and `wires` holds for every bus and device in it that says nothing else, and its `v` holds for its buses. A node without `in` stands on its own: a tie breaker between two lineups of the document gets an enclosure of its own, whatever it is connected to. Only a bus that no assembly holds gets a cabinet made for it, together with its devices, and the list of problems says that this was assumed.
3. **Leave out what you do not know.** A missing rating is shown as missing. Do not fill in a guess.

## Document

<!-- schema:document -->
| Field | Needed | Type | Meaning |
| --- | --- | --- | --- |
| `schema` | yes | `"open-line-3d/1"` |  |
| `id` | yes | text, up to 64 characters |  |
| `name` | yes | text, up to 160 characters |  |
| `description` | no | text, up to 2000 characters |  |
| `hz` | no | `50` or `60`; `60` when left out |  |
| `drawing` | no | object |  |
| `drawing.number` | no | text, up to 64 characters |  |
| `drawing.revision` | no | text, up to 32 characters |  |
| `drawing.date` | no | text, up to 32 characters |  |
| `drawing.by` | no | text, up to 120 characters |  |
| `drawing.notes` | no | list of text, up to 400 characters |  |
| `origin` | no | object |  |
| `origin.kind` | yes | `sample`, `import`, `manual` |  |
| `origin.file` | no | text, up to 260 characters |  |
| `origin.tool` | no | text, up to 120 characters |  |
| `origin.reviewed` | no | `true` or `false` |  |
| `assemblies` | no | list of [assembly](#assembly); `[]` when left out |  |
| `nodes` | yes | list of [node](#node), at least 1 |  |
| `edges` | yes | list of [connection](#connection) |  |
| `interlocks` | no | list of [interlock](#interlock); `[]` when left out |  |
| `automation` | no | list of [automation](#automation); `[]` when left out |  |
| `procedures` | no | list of [procedure](#procedure); `[]` when left out |  |
<!-- /schema -->

`drawing` is what the title block of the 2D sheet shows. `origin.reviewed` is `false` after an import until a person has looked through it.

## Node

One piece of equipment, or one device in a lineup.

<!-- schema:node -->
| Field | Needed | Type | Meaning |
| --- | --- | --- | --- |
| `id` | yes | text, up to 64 characters |  |
| `type` | yes | `utility`, `generator`, `transformer`, `bus`, `breaker`, `switch`, `fuse`, `ats`, `sts`, `ups`, `battery`, `pdu`, `panel`, `load` |  |
| `tag` | no | text, up to 64 characters | equipment tag as printed on the drawing; defaults to the id |
| `name` | no | text, up to 120 characters |  |
| `side` | no | text, up to 12 characters | redundancy side or system: "A", "B", "N1" |
| `rating` | no | [rating](#rating) |  |
| `role` | no | `main`, `tie`, `feeder`, `generator`, `bypass`, `isolation`, `battery` |  |
| `normal` | no | `open`, `closed` | normal position of a switching device |
| `in` | no | text, up to 64 characters | the assembly (lineup) this node is built into. A device without it is never put into an assembly of the document. |
| `load` | no | `rack-row`, `crah`, `chiller`, `pump`, `motor`, `lighting`, `elevator`, `ev-charger`, `load-bank`, `generic` | kind of load, for a `load` node |
| `model` | no | text, up to 120 characters | free text: maker and model. The viewer matches an equipment pack on it. |
| `room` | no | text, up to 64 characters | room name or id from the drawing |
| `syncGroup` | no | text, up to 64 characters | generators or sources with the same group may run in parallel |
| `pos` | no | object | position on the drawing sheet, in sheet units (any scale) |
| `pos.x` | yes | number |  |
| `pos.y` | yes | number |  |
| `bar` | no | object | a bus drawn as a bar: its half length in sheet units and its direction |
| `bar.half` | yes | number above 0 |  |
| `bar.dir` | yes | `h`, `v` |  |
| `params` | no | object: name to number or text or `true` or `false` |  |
| `source` | no | object | where an importer found this node, and how sure it is (0..1) |
| `source.page` | no | whole number above 0 |  |
| `source.box` | no | list of exactly 4: number |  |
| `source.text` | no | text |  |
| `source.confidence` | no | number from 0 up to 1 |  |
<!-- /schema -->

A transfer switch with its two inputs told apart by the ports of its connections:

<!-- example:NodeSchema -->
```json
{ "id": "ATS-1", "type": "ats", "tag": "ATS-LS1", "name": "Life safety", "rating": { "v": 480, "a": 260, "poles": 4 }, "room": "Emergency electrical room" }
```

## Rating

Units are volts, amperes, kVA, kW, kA, hertz and percent. All of them are optional.

<!-- schema:rating -->
| Field | Needed | Type | Meaning |
| --- | --- | --- | --- |
| `v` | no | number above 0 | nominal line-to-line voltage (primary voltage on a transformer). A load between one line and the neutral has the voltage it sees, such as 120 on 208Y/120 V. |
| `vSecondary` | no | number above 0 | secondary line-to-line voltage of a transformer, or output voltage of a UPS or PDU |
| `a` | no | number above 0 |  |
| `frameA` | no | number above 0 | frame size of a breaker when it differs from the trip rating |
| `kva` | no | number above 0 |  |
| `kw` | no | number above 0 |  |
| `ka` | no | number above 0 | short-circuit rating in kA. On an assembly it holds for every bus and device in it that says nothing else. |
| `hz` | no | number above 0 |  |
| `pf` | no | number above 0 up to 1 |  |
| `phases` | no | `1` or `3` | on an assembly it holds for every bus and device in it that says nothing else |
| `wires` | no | `2` or `3` or `4` | conductors of the system, the neutral counted and the ground not: 4 for 208Y/120 V. On an assembly it holds as `phases` does. |
| `poles` | no | whole number from 1 up to 4 |  |
| `zPct` | no | number above 0 | transformer impedance in percent |
<!-- /schema -->

<!-- example:Rating -->
```json
{ "v": 13800, "vSecondary": 480, "kva": 2500, "zPct": 5.75 }
```

## Connection

<!-- schema:edge -->
| Field | Needed | Type | Meaning |
| --- | --- | --- | --- |
| `id` | yes | text, up to 64 characters | a file may leave it out: the reader then takes `from>to` |
| `from` | yes | text, up to 64 characters |  |
| `to` | yes | text, up to 64 characters |  |
| `port` | no | `normal`, `emergency`, `s1`, `s2`, `input`, `bypass`, `dc`, `feedA`, `feedB` |  |
| `kind` | no | `cable`, `busway`, `bus` |  |
| `conductors` | no | text, up to 200 characters | conductor text from the drawing, for example "4 sets 4#600 kcmil" |
| `lengthM` | no | number above 0 |  |
| `confidence` | no | number from 0 up to 1 |  |
<!-- /schema -->

Name the `port` when the node at the `to` end has more than one input: `normal` and `emergency` on an automatic transfer switch, `s1` and `s2` on a static one, `input`, `bypass` and `dc` on a UPS, `feedA` and `feedB` on a load with two cords.

<!-- example:EdgeSchema -->
```json
{ "id": "E7", "from": "EDP-4", "to": "ATS-1", "port": "emergency", "kind": "cable", "conductors": "4#300 kcmil + 1#4 G", "lengthM": 42 }
```

## Assembly

<!-- schema:assembly -->
| Field | Needed | Type | Meaning |
| --- | --- | --- | --- |
| `id` | yes | text, up to 64 characters |  |
| `kind` | yes | `mv-switchgear`, `lv-switchgear`, `switchboard`, `paralleling-switchgear`, `panelboard`, `mcc`, `bypass-cabinet` |  |
| `tag` | no | text, up to 64 characters |  |
| `name` | no | text, up to 120 characters |  |
| `side` | no | text, up to 12 characters |  |
| `rating` | no | [rating](#rating) |  |
| `model` | no | text, up to 120 characters |  |
| `room` | no | text, up to 64 characters |  |
| `arcFlash` | no | object | from the site's own arc flash study. Never filled in by this software. |
| `arcFlash.boundaryM` | no | number above 0 |  |
| `arcFlash.incidentCal` | no | number above 0 |  |
| `arcFlash.study` | yes | text, up to 200 characters |  |
<!-- /schema -->

`arcFlash` holds values of the site's own study, copied by a person, with the name of the study. This software never works them out. See [SAFETY.md](SAFETY.md).

<!-- example:AssemblySchema -->
```json
{ "id": "MSB-A", "kind": "lv-switchgear", "tag": "MSB-A", "side": "A", "rating": { "v": 480, "a": 4000, "ka": 65 }, "room": "Electrical room A" }
```

## Interlock

A key interlock: at most `max` of the named devices can be closed at a time. The model refuses the closing that would break the rule.

<!-- schema:interlock -->
| Field | Needed | Type | Meaning |
| --- | --- | --- | --- |
| `id` | yes | text, up to 64 characters |  |
| `kind` | yes | `"max-closed"` |  |
| `max` | yes | whole number from 0 |  |
| `ids` | yes | list of text, up to 64 characters, at least 2 |  |
| `name` | no | text, up to 120 characters |  |
<!-- /schema -->

<!-- example:InterlockSchema -->
```json
{ "id": "K1", "kind": "max-closed", "max": 2, "ids": ["M1", "M2", "TIE"], "name": "Two of three" }
```

## Automation

A main-tie-main transfer. When the source of one main is lost for `delayS` seconds, that main opens and the tie closes. After the source has been back for `returnS` seconds, it goes back.

<!-- schema:automation -->
| Field | Needed | Type | Meaning |
| --- | --- | --- | --- |
| `id` | yes | text, up to 64 characters |  |
| `kind` | yes | `"main-tie-main"` |  |
| `mains` | yes | list of exactly 2: text, up to 64 characters |  |
| `tie` | yes | text, up to 64 characters |  |
| `delayS` | no | number from 0; `2` when left out |  |
| `returnS` | no | number from 0; `10` when left out |  |
<!-- /schema -->

<!-- example:AutomationSchema -->
```json
{ "id": "MTM", "kind": "main-tie-main", "mains": ["M1", "M2"], "tie": "TIE", "delayS": 2, "returnS": 10 }
```

## Procedure

Steps that a person wrote. The player walks to each target and compares the model with `expect`. It reports what it sees and decides nothing.

<!-- schema:procedure -->
| Field | Needed | Type | Meaning |
| --- | --- | --- | --- |
| `id` | yes | text, up to 64 characters |  |
| `title` | yes | text, up to 160 characters |  |
| `source` | no | text, up to 200 characters |  |
| `steps` | yes | list of [step](#step), at least 1 |  |
<!-- /schema -->

<!-- example:ProcedureSchema -->
```json
{
  "id": "xfer",
  "title": "Transfer test of ATS-1",
  "source": "Site procedure EP-14, revision 3",
  "steps": [{ "id": "1", "target": "ATS-1", "title": "Read the position on the controller", "expect": { "id": "ATS-1", "state": "energized" } }]
}
```

## Step

<!-- schema:step -->
| Field | Needed | Type | Meaning |
| --- | --- | --- | --- |
| `id` | yes | text, up to 64 characters |  |
| `target` | yes | text, up to 64 characters | node or assembly to stand in front of |
| `title` | yes | text, up to 160 characters |  |
| `note` | no | text, up to 800 characters |  |
| `expect` | no | object | what the model should show at this step; the player compares and reports, it never decides |
| `expect.id` | yes | text, up to 64 characters |  |
| `expect.state` | yes | `energized`, `dead`, `open`, `closed`, `on-inverter`, `on-bypass`, `on-battery`, `on-normal`, `on-emergency`, `on-source-1`, `on-source-2` |  |
| `also` | no | list of object, at least 1 | what else the model should show at this step; the step is met when all of it is |
<!-- /schema -->

`dead` here means that no source in the model reaches the item. It is not a measurement.

## A new version

The value of `schema` names the version. A change that old documents survive (a new optional field) keeps it. A change that they do not survive needs a new value and a step in `parseOneLine` that reads the old one.
