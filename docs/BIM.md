# Building models

`@openline3d/bim` opens an IFC or GLB file, finds the equipment of the one-line in it by tag, and writes the built room as IFC.

## Get a file out of Revit

Send an IFC file. It keeps names, tags, levels and the kind of each element. Steps checked against the Revit 2026 and 2027 help [1][2][3], not in Revit itself.

1. Give each piece of equipment its tag from the one-line. Put it in **Mark**. For panels, **Panel Name** also works.
2. Open a 3D view that shows only what you need: electrical rooms, the equipment, and the walls and doors around it. A smaller file loads faster.
3. Click **File > Export > IFC**.
4. Click **Browse**, choose a folder, type a name and click **Save**.
5. At **Current selected setup**, choose **IFC4 Reference View** or **IFC 2x3 Coordination View 2.0**. Both work here.
6. Click **Modify setup** and check these options:
   - **General > File type**: IFC. Not zipped and not XML.
   - **Additional Content > Export only elements visible in view**: on. Things that are only cropped or hidden for the moment do not count: cropped elements still go into the file, and elements under temporary hide do not.
   - **Additional Content > Linked files**: if the equipment is in a linked model, choose **Export in same IFCProject**. The other way is to open the linked model and export that one.
   - Up to Revit 2026, **Property Sets > Export Revit property sets**: on. This is what carries Mark and Panel Name.
   - In Revit 2027 the property sets are chosen on **General > Parameter Mapping**. Click the button next to the list and see that the Revit property sets, with Mark and Panel Name, are among those exported.
7. Click **Export**.
8. Open the file here and click a panel. Its tag should be in the list of texts. If not, go back to step 6.

Revit exports only levels that are marked as a **Building Story**. If a level is missing, check that box in the properties of the level.

We found no GLB export in the Revit help. If you need GLB, use an add-in, and choose one that writes the element name or the Mark into the file.

## Get a file out of Navisworks

The Navisworks 2026 and 2027 help lists exports to NWD, DWF, KML and FBX, but not to IFC or GLB [4]. There are two ways.

**Best: go back to the source.** Ask whoever made the model for an IFC file from their own program. Tags and levels are more likely to survive.

**Otherwise: FBX, then GLB.**

1. Hide everything you do not need.
2. Click **Output > Export Scene > FBX** [5].
3. Leave the polygon limit off, or parts will be missing. Turn off **Lights** and **Cameras**. At **Convert Units To**, choose metres. Click **OK** and save.
4. Open Blender, a free 3D program. Delete the start objects. Click **File > Import > FBX** and choose the file.
5. Click **File > Export > glTF 2.0** [6]. Choose the format **glTF Binary (.glb)**. Turn on **Include > Custom Properties**. Leave compression off.

A GLB file has no equipment classes. The tag must be in the name of an object, or in its custom properties. Check one or two objects in Blender before you export. We have not run this route on a real Navisworks project.

## What is read

| From | IFC | GLB |
| --- | --- | --- |
| Name and tag | Name, Tag, ObjectType, type name | node name |
| Properties | Mark, Panel Name, Equipment Tag, Asset Tag, Reference, Comments and similar. The full list is in `src/load/tag-texts.ts` | `extras` with the same names |
| Kind | IFC class | none |
| Level | building storeys | parent nodes named like a level |
| Colour | surface styles. A plain colour when there is none | materials. Pictures are kept on small models |

`Panel` and `Supply From` are not read. They name the panel that feeds an element, not the element.

Spaces, openings, annotations, grids and ports are not drawn. GLB files with Draco compression are refused with a message. Links from a GLB to other files are ignored, so a model never causes a request to another server.

Some GLB exporters write screen colours where the format asks for linear ones. Such a model looks pale.

## Use it

```ts
import { anchorsOf, loadBuilding, matchTags, writeIfc } from '@openline3d/bim';

const stop = new AbortController();
const building = await loadBuilding(await file.arrayBuffer(), file.name, {
  signal: stop.signal,
  onProgress: (done, text) => show(done, text),
});
scene.add(building.object);

const result = matchTags(model, building.elements);
const anchors = anchorsOf(building, result.matches, plan);
```

**Errors.** `loadBuilding` throws a `BuildingError` whose message can be shown to the user, or the abort reason. `building.notes` says what was left out, guessed or moved. Show it.

**Worker and wasm under Vite.** IFC files are read in a worker. Vite puts the worker and `web-ifc.wasm` into the build by itself, also when the app is served from a subfolder. Nothing has to be copied. A host that installs the packages adds this to its Vite config. Without the first line the development server does not find the workers, without the second `vite build` stops:

```ts
optimizeDeps: { exclude: ['@openline3d/bim', '@openline3d/import'] },
worker: { format: 'es' },
```

With another bundler, serve `web-ifc.wasm` yourself and pass its folder as `wasmPath`. web-ifc builds functions from text, so under a content security policy the worker script needs `script-src 'self' 'unsafe-eval'`.

**Frame.** Metres, +y up. A model with survey coordinates is moved to the origin. `building.offset` is what was taken off.

**Matching.** Every match has a score and a reason in words. `candidates` holds other likely elements, `missing` the units with none. Pass the matches a person has chosen as the third argument of `matchTags`. They stay, and the rest is worked out around them. Treat a match as a proposal until someone has confirmed it.

**Devices in a lineup.** A breaker matches the element of its lineup. When a `RoomPlan` is given to `anchorsOf`, each breaker gets its own compartment box. The compartments come from our generic lineup, scaled to the element, so they may not be where the real ones are.

**Picking and hiding.** `building.elementAt(hit)` gives the element of a raycast hit. `building.setVisible(ids, false)` hides elements, for example to draw a detailed unit in place of a plain box. `building.keepWhole(ids)` names the elements that a section passes by: the viewer cuts the walls and ceilings and never a machine.

**Clean up.** Call `building.dispose()`. The memory of the reader is already free when loading ends.

### Limits

| Option | Default | What happens |
| --- | --- | --- |
| `maxBytes` | 512 MB | larger files are refused |
| `maxTriangles` | 8 million | the rest is drawn as plain boxes, with a note |
| `stallMs` | 90 seconds | an IFC file that makes no progress is given up. Browser only |

A GLB file can ask for far more than it holds, so its own numbers are checked against the bytes before anything is built. These limits are fixed, in `GLB_LIMITS`, and the message names the number:

| What in a GLB | Limit | What happens |
| --- | --- | --- |
| Description (JSON) | 128 MB, 100 brackets deep | refused |
| Entries of one list | 400,000 | refused |
| Parts inside parts | 300 deep | refused |
| Numbers in all lists of points | 400 million | refused |
| Corners after every shape is placed | 120 million | refused |
| One surface picture | 70 megapixels | left out, a plain colour takes its place |

Damaged lines in an IFC file are taken out before web-ifc reads them, because it can run on for ever on a damaged line. In the browser, `stallMs` also ends a reader that still hangs. In Node there is no such guard, so run files from strangers in a process you can stop.

## The IFC we write

`writeIfc(plan, model)` returns an IFC4 file as text. The same input gives the same bytes.

- Rooms, floors, walls with door openings, doors, trays, cables and busway.
- One element per unit, with a fitting IFC class, the tag as Name and Tag, and boxes for the body and its compartments.
- `OpenLine_Equipment`: tag, kind, side, room, ratings and the direction of the front. When this program opens such a file again it takes the front from there. In other files it works the front out from the shape and the room. `OpenLine_Devices`: the breakers in a lineup. `OpenLine_Connection`: from, to and conductors of a cable.

There is no roof or ceiling, and equipment is drawn as boxes. A unit that stands on the roof, such as a rooftop unit, therefore hangs in the air at the height of the roof when you open such a file. The room is a layout made from the one-line. It is not a survey of a real site.

`npx tsx samples/build-ifc.ts` writes `data-hall-2n.ifc`, `commercial-service.ifc` and `server-room.ifc` in `samples/files` again. `--check` only compares them.

## Try it

Start the gallery and open `/bim.html?file=data-hall-2n.ifc&sample=data-hall-2n`, or drop a file on the page.

## Tested with

The files are not in this repository. Times are for Node on one workstation.

| File | Version | Size | Elements | Draw calls | Time |
| --- | --- | --- | --- | --- | --- |
| Clinic, electrical (buildingSMART community, CC BY 4.0) | IFC2X3 | 6.8 MB | 2,118 | 5 | 1.3 s |
| Duplex, electrical (same source) | IFC2X3 | 1.6 MB | 103 | 5 | 0.1 s |
| Duplex, MEP (same source) | IFC2X3 | 17.9 MB | 926 | 3 | 0.8 s |
| DigitalHub, heating and ventilation (RWTH Aachen E3D, MIT) | IFC4 | 20.9 MB | 1,795 | 3 | 1.7 s |
| Tower (web-ifc test files, MPL 2.0) | IFC2X3 | 72.9 MB | 11,298 | 52 | 6.7 s |

Three more files show how well tags are matched. The one-line was made by us from the tags in the file, written the way a drawing would write them, plus tags that are not in the file. So this tests the matching of spellings, not a real pair of drawing and model.

| File | Version | Size | Elements | Tags found | Absent tags matched by mistake |
| --- | --- | --- | --- | --- | --- |
| University campus building, electrical | IFC2X3 | 7.5 MB | 783 | 25 of 25 | 0 of 8 |
| Office building, electrical | IFC2X3 | 6.5 MB | 887 | 8 of 9 | 0 of 8 |
| Office building, all trades merged | IFC2X3 | 155 MB | 12,744 | 19 of 19 | 0 of 10 |

The one missed was `LP-L1` for a panel that the file calls `L1`. The two transformers of the office building carry no tag in the file, so nothing can match them. A house in the older IFC2X2 format was refused with a message.

## Sources

1. Export a Model to IFC, Revit 2027: https://help.autodesk.com/cloudhelp/2027/ENU/Revit-DocumentPresent/files/GUID-14037C31-EBAD-41A8-9099-E6DD65BB626E.htm
2. IFC Export Setup Options, Revit 2026: https://help.autodesk.com/cloudhelp/2026/ENU/Revit-DocumentPresent/files/GUID-E029E3AD-1639-4446-A935-C9796BC34C95.htm
3. The same for Revit 2027, General tab: https://help.autodesk.com/cloudhelp/2027/ENU/Revit-DocumentPresent/files/GUID-D2B8FD04-13B5-4A99-88CB-42F02ED3D363.htm
4. Export Files, Navisworks 2027: https://help.autodesk.com/cloudhelp/2027/ENU/Navisworks/files/GUID-D5C6FD65-DB82-431C-AC21-8A11335E9FC9.htm
5. Autodesk FBX Format, Navisworks 2027: https://help.autodesk.com/cloudhelp/2027/ENU/Navisworks/files/GUID-524B9C78-AE50-435C-97F3-4C8D6A20E409.htm
6. glTF 2.0, Blender manual source: https://github.com/KhronosGroup/glTF-Blender-IO/blob/main/docs/blender_docs/scene_gltf2.rst
