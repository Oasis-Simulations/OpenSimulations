/** Collects the parts of one lineup: a static batch, its prints and screens, and what moves. */
import type { Model, PlacedUnit, Section } from '@openline3d/core';
import { Batch } from '@openline3d/scene-kit';
import { lineupProps, lineupRating, lineupSources, type LineupProps } from './arrange';
import { keyLock, meter, meterDisplay, METER, namePlate } from './instruments';
import type { Built, Display, Live } from './live';
import { lcd, print } from './prints';
import { Sheet } from './sheet';
import { base, cover, endPanel, leaf, liftingBolts, louvres, rearCovers, roof, screw, shell } from './steel';

const DARK = { bg: '#17191c', fg: '#f2f3f1' } as const;

export class Maker {
  readonly b = new Batch();
  readonly tags = new Sheet(2600);
  readonly screens = new Sheet(3000, 0.62);
  readonly w: number;
  readonly h: number;
  readonly d: number;
  /** front plane */
  readonly zf: number;
  readonly p: LineupProps;
  readonly sections: Section[];
  /** devices that the document ties together with a key interlock */
  readonly locked: ReadonlySet<string>;
  /** ties that the document transfers by itself */
  readonly auto: ReadonlySet<string>;
  /** right edge of the plate that names the lineup */
  private titled = -Infinity;
  private displays: Display[] = [];
  private lives: ((q: Batch, live: ReadonlyMap<string, Live>) => void)[] = [];

  constructor(
    readonly unit: PlacedUnit,
    readonly model: Model,
  ) {
    [this.w, this.h, this.d] = unit.size;
    this.zf = this.d / 2;
    this.p = lineupProps(unit);
    this.sections = unit.sections ?? [];
    this.locked = new Set(model.doc.interlocks.flatMap((k) => k.ids));
    this.auto = new Set(model.doc.automation.map((a) => a.tie));
  }

  node(id: string) {
    return this.model.nodes.get(id)!;
  }
  /** Left and right edge of a section. */
  edges(i: number): [number, number] {
    const l = this.p.xs[i]!;
    return [l, l + this.sections[i]!.width];
  }
  show(x: Display, sw: number, sh: number): string {
    if (!this.displays.some((y) => y.key === x.key)) {
      this.displays.push(x);
      this.screens.tile(x.key, sw, sh, lcd(null));
    }
    return x.key;
  }
  /** Draw with (x, y) of the front plane as the origin. */
  at(x: number, y: number, draw: (b: Batch) => void) {
    this.b.push([x, y, this.zf]);
    draw(this.b);
    this.b.pop();
  }
  /** Draw the moving part of a device, round (x, y) of the front plane, each time its state changes. */
  live(id: string, x: number, y: number, draw: (q: Batch, l: Live) => void) {
    this.lives.push((q, live) => {
      const l = live.get(id);
      if (!l) return;
      q.push([x, y, this.zf]);
      draw(q, l);
      q.pop();
    });
  }
  /** `battery`: the meter stays lit without a source and reads zero. */
  meterAt(id: string, x: number, y: number, battery = false) {
    const key = this.show(meterDisplay(id, this.model, this.node(id).tag, battery), METER.sw, METER.sh);
    this.at(x, y, (b) => meter(b, this.screens, key));
  }
  lockAt(id: string, x: number, y: number) {
    if (this.locked.has(id)) this.at(x, y, keyLock);
  }

  /** Depth of a section. Its front stands in the plane of all fronts. */
  depthOf(i: number) {
    return this.p.depths?.[i] ?? this.d;
  }
  /**
   * Body, base channel and roof of one section. `besideBolts` keeps the removable conduit plate of an
   * end section clear of the lifting bolts, which hold on to the frame.
   */
  frame(i: number, cable = Math.min(0.62, this.d * 0.36), besideBolts = false) {
    const [l, r] = this.edges(i);
    const d = this.depthOf(i);
    const clear = (end: boolean) => (besideBolts && end ? 0.125 - this.p.trim : 0);
    this.b.push([0, 0, (this.d - d) / 2]);
    shell(this.b, l, r, this.p.base, this.h, d);
    base(this.b, l, r, this.p.base, d);
    roof(this.b, l + clear(i === 0), r - clear(i === this.sections.length - 1), this.h, d, cable);
    this.b.pop();
  }
  /** Bolted rear covers with lift handles, for gear that is worked on from behind. */
  rearDoors(i: number, hv = false) {
    const [l, r] = this.edges(i);
    this.rear(this.d, () => {
      rearCovers(this.b, -r, -l, this.p.base, this.h, 0);
      const y = this.p.base + (this.h - this.p.base) * 0.86;
      print(this.b, hv ? 'danger-hv' : 'danger', [-(l + r) / 2, y, 0.001], hv ? 0.26 : 0.2);
      namePlate(this.b, this.tags, [`${this.unit.tag}  SECTION ${i + 1}`, 'REAR'], 0.2, 0.05, [-(l + r) / 2, this.p.base + (this.h - this.p.base) * 0.4, 0]);
    });
  }
  /** Plain bolted sheets, for gear that stands against a wall. */
  rearSheets(i: number, vents = true) {
    const [l, r] = this.edges(i);
    this.rear(this.depthOf(i), () => {
      const mid = this.p.base + (this.h - this.p.base) / 2;
      cover(this.b, -r, -l, this.p.base, mid, 0);
      cover(this.b, -r, -l, mid, this.h, 0);
      if (vents && r - l > 0.5) for (const y of [this.p.base + 0.14, this.h - 0.14]) louvres(this.b, -(l + r) / 2, y, (r - l) * 0.55, 5, 0);
    });
  }
  /** Draw on the back of a section of depth `d`: x runs the other way. */
  rear(d: number, draw: () => void) {
    this.b.push([0, 0, this.zf - d], [0, Math.PI, 0]);
    draw();
    this.b.pop();
  }
  /** Both end panels. `joints` are the seams, as distances from the front face. */
  ends(joints: readonly number[], bolts = true) {
    const { b, h, w } = this;
    for (const side of [-1, 1] as const) {
      const d = this.depthOf(side < 0 ? 0 : this.sections.length - 1);
      const z0 = (this.d - d) / 2;
      b.push([side * (w / 2), 0, z0], [0, (side * Math.PI) / 2, 0]);
      endPanel(
        b,
        d,
        0.004,
        h - 0.001,
        this.p.trim,
        joints.map((j) => side * (j - d / 2)).sort((a, c) => a - c),
      );
      b.pop();
      if (bolts) for (const z of d > 1.2 ? [-d / 2 + 0.75, d / 2 - 0.09] : [-d / 2 + 0.09, d / 2 - 0.09]) liftingBolts(b, side * (w / 2 - 0.09), z0 + z, h);
    }
  }
  /** The plate that names the lineup: tag, class and rating, supply. */
  title(what: string, x: number, y: number, w: number, h = 0.082) {
    const src = lineupSources(this.model, this.unit.ids);
    this.titled = x + w / 2;
    namePlate(
      this.b,
      this.tags,
      [this.unit.tag, `${what}  ${lineupRating(this.model, this.unit.assembly, this.unit.ids[0]!)}`.trim(), src.length ? `FED FROM ${src.join(', ')}` : ''],
      w,
      h,
      [x, y, this.zf],
      { ...DARK, first: 0.46 },
    );
  }
  /** Plates of the buses, each over its own bus and clear of the title. A single bus that has the lineup's own tag needs none, and a bus without room gets none. */
  busPlates(y: number, w = 0.24, h = 0.05) {
    const { buses } = this.p;
    const first = this.sections[0]!.width;
    let taken = this.titled;
    buses.forEach((bus, i) => {
      if (buses.length < 2 && this.node(bus.id).tag === this.unit.tag) return;
      const from = Math.max(bus.x0, taken + 0.02) + w / 2;
      const to = Math.min(bus.x1, this.w / 2) - w / 2;
      if (from > to) return;
      const x = Math.min(to, Math.max(from, i ? bus.x1 - w / 2 - 0.08 : bus.x0 + first + w / 2 + 0.08));
      taken = x + w / 2;
      namePlate(this.b, this.tags, [this.node(bus.id).tag, lineupRating(this.model, undefined, bus.id)], w, h, [x, y, this.zf]);
    });
  }
  /** Plate with the tag, the name and the rating of a device. */
  devicePlate(id: string, x: number, y: number, w: number, h: number, last: string) {
    const n = this.node(id);
    namePlate(this.b, this.tags, [n.tag, (n.node.name ?? '').toUpperCase(), last], w, h, [x, y, this.zf], { first: 0.48 });
  }
  /** One line of text, for a breaker too low for a full plate. */
  smallPlate(text: string, x: number, y: number, w: number, h: number) {
    namePlate(this.b, this.tags, [text], w, h, [x, y, this.zf]);
  }
  /** A flat filler with a screw at each side. */
  filler(x0: number, x1: number, y0: number, y1: number) {
    leaf(this.b, x0, x1, y0, y1, this.zf);
    const y = (y0 + y1) / 2;
    screw(this.b, x0 + 0.016, y, this.zf, 0.0055);
    screw(this.b, x1 - 0.016, y, this.zf, 0.0055);
  }

  done(): Built {
    return {
      parts: this.b.build(),
      tags: this.tags.finish(),
      screens: this.screens.finish(),
      displays: this.displays,
      build: (q, live) => this.lives.forEach((f) => f(q, live)),
    };
  }
}
