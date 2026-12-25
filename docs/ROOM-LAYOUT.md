# How the room is laid out

`compileRoom(model, catalog)` in `packages/layout/src/room.ts` turns any one-line into a `RoomPlan`: rooms, doors, placed units, working space, conductor routes and cable trays. `planSvg(plan)` draws that plan as a dimensioned floor plan.

The same one-line always gives the same plan. The order of nodes, connections and lineups in the file does not matter, and neither does the state of the devices. One thing in the file order does carry meaning: when two feeds into a load name no port, the first one is feed A.

This is a believable first layout for looking, teaching and talking. It is not a design. Someone licensed has to check a real room against the code edition and the local rules in force. What the plan assumed, and what it could not meet, is listed in `plan.notes`.

## Conventions

- World units are metres, y is up, and the middle of the building is at the origin. North on the plan is -z.
- Room rectangles share edges. Walls are 0.2 m thick (`WALL`) and centred on those edges, so the clear floor of a room is its rectangle less 0.1 m on each side. Wall-mounted units touch that inner face.
- `floorY` is 0 everywhere. `use` says which room is a data hall.
- Yards have `outdoor: true` and are drawn with a fence.

## Working space

All rules here are US rules. When a document gives 50 Hz or a voltage that US systems do not use, the room is laid out the same way and the plan carries a warning that says so. No other national code is built in.

Front depth is the larger of the table value and what the catalogue unit asks for. The voltage to ground is the line-to-line voltage divided by the square root of 3, for a solidly grounded wye system. A unit without a known voltage gets the space of a 480 V system.

Condition 2 is live gear facing a grounded surface. Concrete, brick and tile walls count as grounded, so this is what gear facing a wall gets. Condition 3 is live gear facing live gear, and applies when any unit in the row opposite has live parts.

NEC Table 110.26(A)(1), depth in front of gear up to 1000 V:

| Volts to ground | Condition 2 | Condition 3 |
| --- | --- | --- |
| 0 to 150 | 3 ft (0.92 m) | 3 ft (0.92 m) |
| 151 to 600 | 3 ft 6 in (1.07 m) | 4 ft (1.22 m) |
| 601 to 1000 | 4 ft (1.22 m) | 5 ft (1.52 m) |

NEC Table 110.34(A), above 1000 V:

| Volts to ground | Condition 2 | Condition 3 |
| --- | --- | --- |
| 1001 to 2500 | 4 ft (1.22 m) | 5 ft (1.52 m) |
| 2501 to 9000 | 5 ft (1.52 m) | 6 ft (1.83 m) |
| 9001 to 25,000 | 6 ft (1.83 m) | 9 ft (2.74 m) |
| 25,001 to 75,000 | 8 ft (2.44 m) | 10 ft (3.05 m) |
| above 75,000 | 10 ft (3.05 m) | 12 ft (3.66 m) |

Depths are worked out from the foot values, because the rounded metric ones in the code are a little smaller. The project draws the line between the tables at 1000 V line to line, which never gives less space, so the third row above is not reached.

Every zone in `plan.clear` carries its rule in words, such as "NEC 110.26(A)(1), 277 V to ground, condition 3: 4 ft (1.22 m)". Other rules used:

| Rule | Value | Source |
| --- | --- | --- |
| Width of the working space | the unit, at least 762 mm; at least 914 mm above 1000 V | NEC 110.26(A)(2), 29 CFR 1910.303(g)(1)(i)(B) and (h)(3) |
| Headroom | 1.98 m; ceilings are 3.6 m or higher and trays hang above every unit | NEC 110.26(A)(3), 29 CFR 1910.303(g)(1)(vi) |
| Dedicated space above gear | 1.83 m or up to the structure; only electrical pathways of this plan are placed there | NEC 110.26(E), 29 CFR 1910.303(g)(1)(vii) |
| Two entrances | gear of 1200 A or more and over 1.83 m wide, one at each end | NEC 110.26(C)(2), 29 CFR 1910.303(g)(1)(iv) |
| Two entrances above 1000 V | gear over 1.83 m wide | NEC 110.33(A)(1), 29 CFR 1910.303(h)(4) |
| Doors open out, with panic hardware | gear of 800 A or more within 7.6 m of the door; stated as a note | NEC 110.26(C)(3) |
| Two exits from a large plant room | rooms over 93 m2 | IBC 1006.2.2.2 |

Working spaces may overlap each other. Nothing may stand in one.

What a unit itself asks for at its back and its sides (`clearance.rear` and `clearance.side`) is kept for every kind and in every place:

| Unit | Behind it | Beside it |
| --- | --- | --- |
| Rear access | a full working space | a way in of 0.92 m |
| Other floor gear | `rear`, at least 0.05 m; back to back it is kept as well | the larger `side` of the two neighbours, at least 0.15 m |
| On a wall | `rear`; 0 means flat on the wall | the larger `side` of the two neighbours, at least 0.2 m |

At the end of a run the wall counts as a neighbour. A unit that stands flat on a wall says 0 because its source says so.

## Which rooms there are

| Room | Holds |
| --- | --- |
| Utility yard | service pole or switch, pad-mounted transformers |
| Generator yard | generators |
| Roof | connections of rooftop units, and the disconnects that feed nothing else |
| Parking bays | vehicle chargers on a post |
| Medium-voltage room | gear above 1000 V |
| Electrical room | switchgear, switchboards, transfer switches, dry-type transformers, panels |
| UPS and battery room | made when a side has two UPS or more; a single UPS stays in the electrical room |
| Data hall | rack rows, PDUs, RPPs, air handlers |
| Mechanical room | chillers, and pumps when there is a chiller or at least three pumps |
| Load area | all other loads; up to three small ones join another room |

- Text in `room` on a node or a lineup comes first: units with the same text share a room with that name. A utility pole stays outdoors whatever the text says. Outdoor gear that the text puts indoors gives a warning.
- A and B get electrical rooms of their own, with a wall between them and no door in it, when each side has at least two floor-standing units and no lineup holds both sides. Otherwise they share a room and a note says why.
- `where: "roof"` in the params of a load or a disconnect puts it on a strip along the back of the roof, at least 0.55 m from the edge (typical). The strip belongs to the open: it has no door and no fence. A whole machine or a lineup with this mark stays below, because the plan knows nothing about the structure, and a note says so. Units that do not fit on the building stay below as well, also with a note.
- A charger stands at a parking bay of 2.75 by 5.3 m with a wheel stop (typical), without a fence.
- More than 24 wall units are spread over several rooms.
- Two indoor rooms stand side by side with a door between them, except two rooms of different sides, which get none. Three or more get a 2.1 m corridor.

## Placing gear

Units are ordered by the flow of power, then by side and tag. They fill rows along the long walls. The first row faces south, the second faces it, the third stands back to back with the second. Two facing rows are preferred; more are used only when the room would get longer than 2.5 times its depth. A lineup with two mains stands between the two dry-type transformers that feed it. The three stay in one row, except where they hang on a wall.

Rooms are larger than the least the rules ask for:

| Space | Value | Basis |
| --- | --- | --- |
| End of a row | 1.2 m | typical |
| End of a row beside a double door | 2.1 m | typical, for moving gear |
| Added to an aisle with floor gear | 0.45 m | typical |
| Corridor | 2.1 m | typical |
| Least room depth | 3.0 m | typical |

"Typical" means a value chosen here from common practice, not one taken from a code.

In the data hall the racks stand front to front. The cold aisle is at least 1.22 m (48 in, the recommended aisle in the NIH guide, figure 2). The hot aisle is at least 1.2 m (typical). An aisle that a double door opens to across the rows is 1.95 m wide (typical). Air handlers stand on the end walls and PDUs and RPPs along the walls, A at one end and B at the other.

In the yards:

| Space | Value | Basis |
| --- | --- | --- |
| Unit to building | 3.05 m | 10 ft of level area in front of a pad-mounted unit and to combustible walls, doors and windows, in one utility standard. NFPA 37 4.1.4 asks for 5 ft from an engine to openings and combustible walls |
| Power pole to building | 0.7 of the height of the pole | typical; a person can step back far enough to see the whole pole |
| Unit to fence | 1.5 m, or its working space | typical |
| Unit to the fence with the gate | 1.9 m, or its working space | typical, the free way behind a gate |
| Between two generators | the working space of the one that faces the other, or what the catalogue asks for | typical; the maker's airflow data rules |

Long generators stand with their end to the building.

The 3D view puts two boards with the tag on every power pole, at 3.4 m. They are typical and carry nothing that the document does not say. The plate of the pole itself has the size of a hand.

## Normal and emergency gear in one room

When a lineup that only the utility feeds stands in one room with a lineup that only generators feed, a note names both and says what to check: rules for emergency systems may ask for a separate room, for example NFPA 110 for a level 1 system. The plan does not know which class a system has, so it does not decide. Text in `room` puts them in rooms of their own.

Rooms are then set in bands from north to south, with a corridor between two bands. The arrangement with the least area, weighed by its shape and by rooms that are not near the gear that feeds them, wins. Electrical rooms prefer the band next to the yards. Rooms in one band have the same depth, so that walls line up.

## Doors

Every room has a door to the corridor or to open ground, and gates lead out of the yards. Electrical, medium-voltage and UPS rooms and data halls get two, at opposite ends of the room or on opposite walls where there is a free wall. When large gear has only one entrance, a note says so. Doors are single (0.915 m) or double (1.83 m) and 2.13 m high.

No unit stands in the way of a door. Over the whole width of the leaves the floor is free for 1.83 m straight on, inside and outside: a person who leaves meets no cabinet, and gear on a cart can turn. The depth is typical and no code asks for it. A room gets the depth and the aisles for this before its doors are placed. When a wall has no such place, the end wall of the room is tried, then a single door in the place of a double one. Only when none of them fits is 1 m accepted, and never less. Working space is kept as before and may overlap the way of a door.

A data hall takes its racks in through the double door from the corridor. Its way out to open ground is a single door for people.

## Conductors

- `internal`: both ends are in the same unit.
- `underground`: one end is outdoors, or both ends enter from below. Runs lie 0.9 m or more under the ground and come up on the outside wall next to the unit they feed. The depth is typical.
- `busway`: the document asks for it, or a lineup in the same room has 3000 A or more on both ends. A busway that the document asks for stays one on its way to another room.
- `tray`: everything else. Conductors rise from the port to a tray, follow the trays and drop to the next port.

Trays run over each row, over the row ends and along the corridor. They start 0.45 m above the tallest indoor unit, and each side has its own trays at its own height, 0.35 m apart. They cross walls at right angles, above the doors. What feeds a unit on the roof comes through the deck or up the outside of the wall, always behind the units, so that nothing crosses the way in front of them. A tray is wide enough for one conductor per 90 mm, up to 0.9 m. This is a drawing rule. It is not a fill or ampacity calculation.

A route starts at the load port of the supply and ends at the line port of the load. A transfer switch, a UPS or a load with two feeds has several line ports. The route takes the one that matches the terminal the connection lands on.

## Start

A visitor starts on free floor in the main electrical room, eyes at 1.65 m, looking at the lineup with the highest rating at an angle, with as little as possible in the way.

## Known limits

- Rooms are rectangles on one floor. Site shape, structure, ducts, pipes and stairs are not considered.
- Fire ratings, battery limits, ventilation, noise, flood level and seismic bracing are not checked.
- The plan has no information about door swing or hardware. The drawing shows leaves opening towards the way out.
- A route has one `kind`, also when part of it is in the ground and part on a wall or over the gear.
- A data hall is as deep as its air handlers need, so many air handlers with few racks leave open floor.
- Gear rows can leave open floor when a small electrical room shares a band with a deep plant room.

## Sources

- NFPA 70, first revision draft for the 2026 edition (NEC Code-Making Panel 1): Tables 110.26(A)(1) and 110.34(A), grounded walls, 110.31. <https://docinfofiles.nfpa.org/files/AboutTheCodes/70/70_A2025_NEC_P01_FD_PrelimFR.pdf>
- 29 CFR 1910.303 (2023). <https://www.govinfo.gov/content/pkg/CFR-2023-title29-vol5/pdf/CFR-2023-title29-vol5-sec1910-303.pdf>
- International Code Council, electrical rooms, quoting NEC 110.26(C) and 110.33 and IBC 1006.2.2.2. <https://iccsafe.org/wp-content/uploads/IBC-10_1-9-15-2017-electrical-rooms.pdf>
- SLAC, working space for electrical equipment. <https://www-group.slac.stanford.edu/esh/eshmanual/references/electricalReqEquipSpace.pdf>
- NFPA 37 4.1.4, as quoted by the North Carolina Office of State Fire Marshal. <https://ncosfm.gov/fuel-gas/3013-3rd-party-listing-requirement-generator-clearance-reduction/open>
- NV Energy PE0010U, clearances for pad-mounted equipment. <https://www.nvenergy.com/business/newconstruction/newconstructionN/standards/electric_standards/images/SECTION_6/PE0010U.pdf>
- NIH, Sustainable Data Center Design Guide (2013). <https://orf.od.nih.gov/TechnicalResources/Documents/NIH%20Sustainable%20Data%20Center%20Design%20Guide_508.pdf>
- US Department of Energy, Best Practices Guide for Energy-Efficient Data Center Design, hot and cold aisles. <https://www.energy.gov/sites/default/files/2024-07/best-practice-guide-data-center-design.pdf>
