# Reading and writing one-lines

`@openline3d/import` reads a one-line from PDF, DXF, CSV, JSON or a picture. It writes PDF, DXF and CSV.

**Check every result.** The reader makes mistakes. A person has to compare every item and every connection with the drawing before the result is used for anything.

## What to expect

| Drawing | Symbols right | Connections right | Extra items |
| --- | --- | --- | --- |
| PDF, DXF or CSV written by this program | all, in the automated tests | all | none |
| **A drawing the reader has not seen before** | about 3 of 4 | about 7 of 10, and 1 in 5 of those points the wrong way | about 1 in 4 of what is shown |
| Three-line or wiring diagram | do not use it | do not use it | |
| Scan or photo | not read without a Claude API key | | |

The second row rests on 19 drawings, and they differ a lot: the best had every connection right, the worst 4 of 36.

## What helps, and what does not

Good: a PDF plotted from CAD, one page, letters as text, tags next to symbols, one heavy bus for each piece of gear.

Known weak spots:

- Symbols of one office. An unknown symbol becomes a load or a bus with low confidence, or is missed.
- Missed symbols. On the unseen drawings about 1 symbol in 4 was missing. An issue pointed near fewer than half of those. Compare with the drawing, not only with the issues.
- Ends of meter and relay wires on dense switchgear. They turn into loads that do not exist.
- Control wiring on the same sheet as the one-line.
- Details, elevations and floor plans on the same sheet. A panel schedule with the word SCHEDULE in its title is left out.
- Direction. When the source of the page is missed, a whole branch can point the wrong way. When no source is drawn, the reader starts at the main switchboard and marks every one of those connections.
- Letters drawn as lines. They are read by their shape, and digits can be wrong.
- Three-line drawings. The reader warns when it sees phase names on every line. It missed some, and one warning was wrong.
- A long wire that goes to another sheet ends here as a source or a load.

## What the reader decides by itself

**Direction.** It is decided at the end, for the whole net at once: from the sources outwards, by the shortest way, with voltage and the kind of each item. A generator comes second where there is a utility. Nothing feeds a utility or a generator: a connection that runs into one is turned, back to the next bus or to the free input of a transfer switch, and issue `source-turned` names it. Between two sources, and into a UPS, nobody can tell which end is wrong, so issue `source-fed` asks. The check screen does the same when a person changes a symbol to a source.

**Name against shape.** Two rings are a transformer in most offices and a generator in some. A tag that names a kind (GEN, XFMR, UPS, ATS, MCC, PNL and the like) wins over a shape that is used for more than one kind. A size that the kind does not have, such as kW on a transformer or two voltages on a generator, raises a question. In both cases issue `kind-doubt` asks, also for a CSV and a picture.

**No source.** An item that no utility and no generator reaches along the connections that were read is never sure, however clear its symbol is: a line was missed, or it is fed from another sheet. Issue `no-source-found` names it with everything behind it, and stands first. When the page shows no source at all, only the items at the head are marked. A generator behind a transfer switch with one input does not count: it stands by, and the normal source is what is missing. Where a transformer on that side ends without a symbol above its high side, the reader puts a utility there as a guess.

**Two sources.** Where two feeds meet on one bus and the drawing does not show both closed, one starts open, and issue `starts-open` names it. Two incomers never start closed on one bus unless the drawing says so. Check the normal positions.

**Interlocks.** A note or a sign such as `K1` or `KEY INTERLOCK` is read. When the devices and the number that may be closed are both clear, the document gets the interlock (`max-closed`). In every case an issue shows the words and names the devices: `interlock` when it was taken over, `interlock-unclear` when it was not.

**Tags.** The codes of CAD text are read first: `3%%C, 4W` is `3Ø, 4W`. Sizes, voltages, phases and wires, parts of a building and notes are never a tag, and a type such as `MCCB TP` is none either. A name that reads like a description or like several names is kept, marked, and named by issue `doubtful-tag`. An item without a tag gets a name from its place, for example `MCC-1/3`. Where there is no place to name it after, the reader makes a name and marks it: `T-2 (no tag)`. The mark goes when somebody types a name. Issue `no-tag` names both. A lineup without a name of its own takes the name of its one bus or its one board, and `LINEUP-1 (no tag)` otherwise. A code such as `600S` that a table of wire sizes explains, or that stands on a wire, goes to the conductors of that wire.

**Sizes, powers and cables beside a symbol.** `SIZE 1` is the size of a starter, and a breaker that has it beside it starts a motor. `MCP` on a breaker and `K40` on a fuse say what it is. `C-PDU-A1` is the cable to PDU-A1 when that name is on the page too, or when the size of a cable stands under it. A power such as `5.6 kW` or `7.5 HP` beside a starter goes to the one load behind it.

**Loads.** kVA, kW, amperes, power factor and hertz are kept apart. A number in kVA is never written as kW.

**Guesses.** Lines without a symbol, such as terminal strips, and shapes without a name, a size or a circuit are left out, and issue `loose-symbols` counts them. A guess that hangs on the circuit stays, with a confidence below 0.5.

**Buildings.** The floor lines of a riser diagram are no buses, whatever their weight.

**Spares.** `SPARE` at the bare end of a wire is no load. The word goes to the breaker.

**Other systems.** Fire alarm, telephone and control parts that touch no power are left out, and issue `other-system` names them.

## How doubt is shown

Every item and connection from a drawing has a `confidence` from 0 to 1. Every item also has the words it was read from (`source.text`) and its place on the page (`source.box`).

- Below 0.5: a guess.
- 0.5 to 0.7: the symbol or its tag was not clear.
- Above 0.7: the usual symbol with a tag. It can still be wrong.

Confidence is a rule of thumb, not a measured chance. Each unclear item has an issue that says why. These issues point at what was probably missed:

| Issue | Meaning |
| --- | --- |
| `no-source-found` | no source reaches the item along the connections that were read |
| `dead-end` | a device has a wire on one side only |
| `missed-text` | a name or a size on the page belongs to no item. The issue names the nearest item |
| `missed-symbol` | a symbol was seen next to the item and left out, because no wire was found on it |
| `mixed-feeders` | wires of several feeders run together on the page |
| `not-connected` | an item without any connection |
| `unplaced-tags` | tags on the page that found no symbol |

On a new drawing, about 3 or 4 in 10 mistakes carry no warning. Compare the whole page with the drawing, not only the places that an issue names.

### A page that is no one-line

The reader finds something on every page: the doors of a floor plan are arcs, and a table is a set of straight bars. So it also looks at the words of the page. When hardly any of them belong to electrical equipment, issue `no-one-line` comes first in the list and says what the page looks like: a plan, a diagram of another trade, a table, a page of text, or nothing it knows. The studio asks then, before the check, whether this is the right sheet. A person can go on with it.

The rule keeps silent in doubt. None of 76 one-lines and power risers was marked by mistake, and about half of the other sheets were recognised. A title with the words one-line or single-line always wins.

### The check screen

It asks in steps, not reading by reading. First come the steps that the whole room hangs on: sources, a name against its shape, places that no source reaches, transfer switches and the items that feed most of the plant. An item behind such a place is not asked until the place is answered, by a line that a person draws or by "fed from another sheet", which adds a source with a mark. After that the item is as certain as its own symbol, which `alone` in the result keeps.

Then come the readings that look alike: the same symbol, about the same size, the same doubt. They stand side by side, 12 at a time, each cut from the page. One button confirms those that are shown, and one that is taken out comes back alone. Connections are asked by the bus they start from. "Leave the rest as not checked" builds the room at any time, and the marks stay.

On a sheet with about 350 items and connections, 250 to 340 open readings came down to about 20 steps.

An answer can open new steps, because what waited behind it is asked then.

Remarks that would read the same name the place as well: `No power is given for P-1 (fed from MCC-2)`.

### After the check

The room is built with the arrangement of the page. Paper is large and mostly empty, so its empty strips are taken out: the order from left to right and from top to bottom stays, and so does what stands in one line. The studio says so. Only when the names still cannot be read on the first view, and a new arrangement makes them at least 1.3 times as large, it uses the new one. On a sheet with more than about 60 items the names stay small until somebody zooms in.

### Mistakes that carry no mark

The check screen asks about every item and connection with a confidence below 0.8 and about what an issue names. About 1 mistake in 5 still has no mark. Most of these are symbols that were missed without a trace and the connections to them. Compare the whole page.

## PDF

Lines, curves, filled shapes and positioned text are read on your machine. Nothing is sent anywhere. In a set, the words on each page decide which pages are tried and in what order. The title counts more than the number of lines: a page further down the list opens only when the one before it holds next to nothing and the other a lot. The result names the page and up to seven others. `pdfPages(data)` lists all pages for a page picker, and `page` in the options picks one.

A page that is only a picture is reported as a scan.

## DXF

ASCII and binary files. Read: LINE, LWPOLYLINE, POLYLINE, CIRCLE, ARC, ELLIPSE, SPLINE, SOLID, solid HATCH, TEXT, MTEXT, INSERT with ATTRIB, blocks in blocks, layers that are off or frozen, line types and widths.

A block becomes a symbol when its name, or an attribute `TYPE`, says what it is, for example `BREAKER`, `XFMR` or `ATS`. Attributes such as `TAG`, `VOLTAGE`, `AMPS`, `KVA`, `DESC`, `LINEUP` and `ROOM` are used. All other blocks are taken apart and read like a PDF.

DWG is not read. Save it as DXF first.

## CSV

One row for each item. `csvTemplate()` gives a file to start from.

| Column | Also understood | Notes |
| --- | --- | --- |
| Tag | Equipment, Equip. No., ID, Mark, Panel | required. A second row with the same tag is a second feed |
| Type | Kind, Category, Equipment type | `breaker`, `transformer`, `panel`, `ATS`, `motor` and so on. Guessed from tag and name when empty, and said so |
| Fed from | From, Source, Fed by, Supply, Parent | more than one: `MSB:normal; GEN-1:emergency` |
| Second source | Emergency source, Alternate source | |
| Voltage, Secondary voltage | Volts, kV, Primary, Secondary | `480Y/277V`, `13.8 kV`, `480` |
| Rating | Amps, Size, Trip, Bus rating | `400 A`, `1500 kVA`, `50 HP`, `800AF/600AT` |
| kVA, kW, HP, kAIC, %Z, Poles, Frame, Phases, Wires | MVA, MW, AIC, SCCR, Impedance | plain numbers |
| Power factor | PF, cos phi | |
| Hz | Frequency | `50` or `60`. Written only when the document names it or runs at 50 |
| System Hz | | the frequency of the whole plant. The export writes it only when items run at another frequency than the plant |
| Starter | | `yes` for a motor feeder with contactor and overload relay |
| Interlock | | `K1 (1 of 2)` at each device of the group: at most 1 of the 2 may be closed |
| Normal position | | `open` or `closed` |
| Breaker, Breaker size | Feeder breaker, OCPD | puts a breaker between the source and the item |
| Lineup, Room | Assembly, Gear, Section, Location, Area | |
| Conductors | Feeder, Cable, Wire size | `2 sets 4#500 kcmil, 1#1/0 G` |
| Description | Name, Service, Remarks | |

Comma, semicolon, tab and bar all work as separators. Lines above the heading are skipped. Columns that are not used are named in the issues.

A second table for connections may follow after an empty row, with the columns From, To, Port and Conductors.

## Pictures

Without a key, a picture is refused with a message that says so. With your own Claude API key in `apiKey`, the picture is sent from your browser or from Node straight to the Claude API, and the answer goes through the same grammar and checks as a PDF.

**This path has not run against the real service yet.** The tests check the request, the reading of the answer and the errors with answers written by hand. There is no measured accuracy, so compare every item.

Before you use it:

- The drawing leaves your machine. The service may keep requests for up to 30 days, unless your organization has another agreement. Ask before you send a client's drawing.
- The key is used for the one call. The package does not store it, log it or put it in a message. A key in a browser can be read by every script on that page.
- A large picture goes as one full view and up to six close views, about 34,000 input tokens plus the answer. The service bills the owner of the key.
- The call allows the service to fall back to another model when the first one declines. The notes name the model that answered.
- In Node there is no canvas, so the file is sent whole and small letters can be lost.
- A model can invent items and sound sure. Confidence from a picture never goes above 0.85.

## Writing files

`exportPdf(doc, layout)` writes one vector page with border, title block and real text. `exportDxf(doc, layout)` writes R12 ASCII with a block and attributes for each device. `exportCsv(doc)` writes the schedule. `layout` comes from `layoutSheet` in `@openline3d/layout`.

The four samples are in `samples/files` in all three formats. After a change, run `npx tsx packages/import/tools/sample-files.ts`. The round trip of PDF, DXF and CSV is tested item by item and connection by connection, with ratings, normal positions, phases, wires, interlocks and starters, and in PDF and DXF the notes.

Not everything comes back. No format carries the run time of a UPS, the number of battery cabinets and racks, or the place of a load. A PDF also loses the description and role of an item, power factor, the poles of a transfer switch, the kVA of a UPS and the kind of some loads. Keep the JSON document as the original.

## The page behind the result

In a browser, the result has `underlay`: the page as a picture, with `w` and `h` in the units of `pos` and `source.box`. `underlay(data, page)` makes it alone. The address is an object URL. Call `URL.revokeObjectURL` when it is no longer shown. In Node there is no underlay.

The underlay of a DXF is a plain drawing: thin lines, no fills and no dashes. Its letters are measured as Helvetica, and a paragraph breaks at the width of its column. Another font in the file can need a little more or less room.

## Limits

| What | Limit |
| --- | --- |
| File | 80 MB |
| Pages searched when none is named | 150 |
| Lines on a page, entities in a DXF | 400,000 |
| Words on a page | 60,000 |
| Drawing commands on a PDF page | 1,500,000, of these 600,000 paths |
| Group codes in a DXF | 12,000,000 |
| Shapes on a page that look like symbols | 12,000 |
| Rows and columns in a schedule | 5,000 and 500 |
| Picture | 120 megapixels |
| Time | 90 seconds, 15 minutes for a picture |
| Items and connections in the result | 2,000 and 4,000 |

All of them are in `src/limits.ts`. A file over a limit is refused with an `ImportError` whose message has the number. The limits count what is really in the file, not what the file says about itself.

In a browser the reading runs in a worker. `signal` stops it at once, also in the middle of a page, and so does the time limit. In Node there is no worker: the reader looks at the clock and at `signal` while it works, so run files from strangers in a process you can stop. A host that builds with Vite needs `worker: { format: 'es' }` and `optimizeDeps: { exclude: ['@openline3d/import'] }`.

Links and scripts in a file are never followed or run. Text from a file is stripped of control characters and angle brackets.
