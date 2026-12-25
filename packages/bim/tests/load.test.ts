import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { V3 } from '@openline3d/core';
import { anchorsOf, BuildingError, loadBuilding, matchTags, writeIfc, type Building, type TagMatch } from '../src/index';
import { Collector, type ElementMeta } from '../src/load/merge';
import { checkIfc } from '../src/load/ifc-read';
import { fromDataUrl, pictureSize } from '../src/load/picture-size';
import { dropBroken } from '../src/load/step-scan';
import { bytes, doc, planOf, sample } from './helpers';
import { busy, SLOW } from '../../../tools/testing/pace';

const ifc = (body: string, schema = 'IFC4') =>
  bytes(
    `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('','',(''),(''),'','','');\nFILE_SCHEMA(('${schema}'));\nENDSEC;\nDATA;\n${body}\nENDSEC;\nEND-ISO-10303-21;\n`,
  );

/** One 2 x 1 x 3 (z up) box per place, in the given unit and schema. */
function boxes(places: { name: string; at: V3; dir?: [number, number]; cls?: string; tag?: string }[], opt: { unit?: string; k?: number; schema?: string; psets?: string } = {}) {
  const k = opt.k ?? 1;
  let id = 100;
  const lines = [
    `#1=${opt.unit ?? 'IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)'};`,
    `#2=IFCUNITASSIGNMENT((#1));`,
    `#3=IFCCARTESIANPOINT((0.,0.,0.));`,
    `#4=IFCAXIS2PLACEMENT3D(#3,$,$);`,
    `#5=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-5,#4,$);`,
    `#6=IFCPROJECT('0000000000000000000001',$,'Works',$,$,$,$,(#5),#2);`,
    `#7=IFCLOCALPLACEMENT($,#4);`,
    `#8=IFCBUILDINGSTOREY('0000000000000000000002',$,'Level 1',$,$,#7,$,$,.ELEMENT.,0.);`,
    `#9=IFCRELAGGREGATES('0000000000000000000003',$,$,$,#6,(#8));`,
    `#10=IFCDIRECTION((0.,0.,1.));`,
    `#11=IFCCARTESIANPOINT((0.,0.));`,
    `#12=IFCAXIS2PLACEMENT2D(#11,$);`,
    `#13=IFCRECTANGLEPROFILEDEF(.AREA.,$,#12,${(2 * k).toFixed(4)},${(1 * k).toFixed(4)});`,
    `#14=IFCEXTRUDEDAREASOLID(#13,#4,#10,${(3 * k).toFixed(4)});`,
    `#15=IFCSHAPEREPRESENTATION(#5,'Body','SweptSolid',(#14));`,
    `#16=IFCPRODUCTDEFINITIONSHAPE($,$,(#15));`,
  ];
  const all: number[] = [];
  for (const p of places) {
    const n = id;
    id += 10;
    lines.push(
      `#${n}=IFCCARTESIANPOINT((${p.at.map((v) => (v * k).toFixed(4)).join(',')}));`,
      `#${n + 1}=IFCDIRECTION((${(p.dir ?? [1, 0]).map((v) => v.toFixed(9)).join(',')},0.));`,
      `#${n + 2}=IFCAXIS2PLACEMENT3D(#${n},#10,#${n + 1});`,
      `#${n + 3}=IFCLOCALPLACEMENT(#7,#${n + 2});`,
      `#${n + 4}=${p.cls ?? 'IFCBUILDINGELEMENTPROXY'}('1${String(n).padStart(21, '0')}',$,'${p.name}',$,$,#${n + 3},#16,${p.tag ? `'${p.tag}'` : '$'},$);`,
    );
    all.push(n + 4);
  }
  lines.push(`#20=IFCRELCONTAINEDINSPATIALSTRUCTURE('0000000000000000000004',$,$,$,(${all.map((x) => `#${x}`).join(',')}),#8);`);
  return ifc(lines.join('\n') + (opt.psets ?? ''), opt.schema);
}
const near = (a: readonly number[], b: readonly number[], d = 1e-3) => a.forEach((v, i) => expect(Math.abs(v - b[i]!)).toBeLessThan(d));

describe('IFC', () => {
  it('turns z up into y up and keeps metres', async () => {
    const b = await loadBuilding(boxes([{ name: 'MSB', at: [5, 7, 1] }]), 'a.ifc');
    const e = b.elements[0]!;
    expect(b.name).toBe('Works');
    expect(e).toMatchObject({ name: 'MSB', type: 'IfcBuildingElementProxy', level: 'Level 1' });
    near(e.size, [2, 3, 1]);
    near(e.center, [5, 2.5, -7]);
    expect(b.offset).toEqual([0, 0, 0]);
    expect(b.stats).toMatchObject({ drawCalls: 1, triangles: 12 });
  });
  it.each([
    ['millimetres', 'IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)', 1000],
    [
      'feet',
      "IFCCONVERSIONBASEDUNIT(#21,.LENGTHUNIT.,'FOOT',#22);\n#21=IFCDIMENSIONALEXPONENTS(1,0,0,0,0,0,0);\n#22=IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(0.3048),#23);\n#23=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)",
      1 / 0.3048,
    ],
  ])('reads %s', async (_n, unit, k) => {
    const b = await loadBuilding(boxes([{ name: 'MSB', at: [5, 7, 1] }], { unit, k }), 'a.ifc');
    near(b.elements[0]!.size, [2, 3, 1], 2e-3);
    near(b.elements[0]!.center, [5, 2.5, -7], 2e-3);
  });
  it('moves a building with survey coordinates, says so, and stays exact', async () => {
    const at: V3 = [512345.678, 5412345.25, 312];
    const b = await loadBuilding(
      boxes([
        { name: 'A', at },
        { name: 'B', at: [at[0] + 10, at[1], at[2]] },
      ]),
      'a.ifc',
    );
    expect(b.notes.join(' ')).toContain('far from its origin');
    near(
      b.elements[0]!.center.map((v, i) => v + b.offset[i]!),
      [at[0], at[2] + 1.5, -at[1]],
    );
    near(b.elements[0]!.size, [2, 3, 1]);
    expect(Math.max(...b.bounds.max.map(Math.abs))).toBeLessThan(20);
    const mesh = b.object.children[0]!.children[0] as THREE.Mesh;
    mesh.geometry.computeBoundingBox();
    near(mesh.geometry.boundingBox!.max.toArray(), b.bounds.max);
  });
  it('leaves out one stray element', async () => {
    const b = await loadBuilding(
      boxes([
        { name: 'A', at: [0, 0, 0] },
        { name: 'B', at: [4, 0, 0] },
        { name: 'Marker', at: [900000, 0, 0] },
      ]),
      'a.ifc',
    );
    expect(b.elements.map((e) => e.name)).toEqual(['A', 'B']);
    expect(b.notes.join(' ')).toContain('Marker');
  });
  it('hides openings', async () => {
    const b = await loadBuilding(
      boxes([
        { name: 'A', at: [0, 0, 0] },
        { name: 'void', at: [0, 0, 0], cls: 'IFCOPENINGELEMENT' },
      ]),
      'a.ifc',
    );
    expect(b.elements.map((e) => e.name)).toEqual(['A']);
  });
  it('gives a turned element its own box, and a front', async () => {
    const a = Math.PI / 6;
    const b = await loadBuilding(boxes([{ name: 'A', at: [3, 4, 0], dir: [Math.cos(a), Math.sin(a)] }]), 'a.ifc');
    const e = b.elements[0]!;
    near(e.turned!.size, [2, 3, 1]);
    expect(e.turned!.rotY).toBeCloseTo(a, 5);
    const m: TagMatch = { id: 'A', element: e.id, score: 1, why: '' };
    near(anchorsOf(b, [m]).A!.normal, [Math.sin(a), 0, Math.cos(a)]);
  });
  it('believes the front a file of ours states, and measures the free space in any other', async () => {
    const room = sample('commercial-service');
    const plan = planOf(room);
    const text = writeIfc(plan, room);
    const at = async (ifc: string) => {
      const b = await loadBuilding(bytes(ifc), 'own.ifc');
      const e = b.elements.find((x) => x.name === 'ATS-1')!;
      // a wall right in front: free space would say the other side
      const wall = new THREE.Mesh(new THREE.BoxGeometry(...((e.front![0] ? [0.1, 3, 4] : [4, 3, 0.1]) as [number, number, number])));
      wall.position.set(e.center[0] + e.front![0] * (e.size[0] / 2 + 0.2), 1.5, e.center[2] + e.front![2] * (e.size[2] / 2 + 0.2));
      b.object.add(wall);
      const n = anchorsOf(b, [{ id: 'X', element: e.id, score: 1, why: '' }]).X!.normal;
      return { known: e.frontKnown ?? false, facing: n[0] * e.front![0] + n[2] * e.front![2] };
    };
    expect(await at(text)).toEqual({ known: true, facing: expect.closeTo(1, 6) });
    const other = await at(text.replaceAll("'OpenLine_Equipment'", "'Pset_Other'"));
    expect(other.known).toBe(false);
    expect(other.facing).toBeLessThan(0.5);
  });
  it('reads tags from properties, but not the panel that feeds the element', async () => {
    const psets = `
#30=IFCPROPERTYSINGLEVALUE('Mark',$,IFCTEXT('LP-1'),$);
#31=IFCPROPERTYSINGLEVALUE('Panel',$,IFCTEXT('MSB'),$);
#32=IFCPROPERTYSINGLEVALUE('Supply From',$,IFCTEXT('XFMR-9'),$);
#33=IFCPROPERTYSINGLEVALUE('Comments',$,IFCTEXT('N/A'),$);
#34=IFCPROPERTYSET('0000000000000000000005',$,'Identity Data',$,(#30,#31,#32,#33));
#35=IFCRELDEFINESBYPROPERTIES('0000000000000000000006',$,$,$,(#104),#34);`;
    const b = await loadBuilding(boxes([{ name: 'Panel:225 A:99', at: [0, 0, 0], tag: '99' }], { psets }), 'a.ifc');
    expect(b.elements[0]!.texts).toEqual(['Panel:225 A:99', '99', 'LP-1']);
    expect(b.elements[0]!.sources).toEqual(['Name', 'Tag', 'Mark']);
  });
  it('picks, hides and frees', async () => {
    const b = await loadBuilding(
      boxes([
        { name: 'A', at: [0, 0, 0] },
        { name: 'B', at: [0, 4, 0] },
      ]),
      'a.ifc',
    );
    b.object.updateMatrixWorld(true);
    const ray = new THREE.Raycaster(new THREE.Vector3(0, 1.5, 10), new THREE.Vector3(0, 0, -1));
    const names = () => ray.intersectObject(b.object, true).map((h) => b.elementAt(h)?.name);
    expect(names()).toEqual(['A', 'B']);
    const hit = ray.intersectObject(b.object, true)[0]!;
    expect(hit.distance).toBeCloseTo(9.5, 4);
    expect(hit.face!.normal.z).toBeCloseTo(1, 5);
    // a ray that starts to count inside A meets the back of it
    ray.near = 10;
    expect(names()).toEqual(['A', 'B']);
    expect(ray.intersectObject(b.object, true)[0]!.distance).toBeCloseTo(10.5, 4);
    ray.near = 11;
    expect(names()).toEqual(['B']);
    ray.near = 0;
    b.setVisible([b.elements[0]!.id], false);
    expect(names()).toEqual(['B']);
    // what a section spares is marked on its own vertices, also while it is hidden
    const mesh = b.object.children[0]!.children[0] as THREE.Mesh;
    /** share of marked corners of the near and of the far element; a file may hold corners that no triangle uses */
    const spared = () => {
      const g = mesh.geometry;
      const [at, flag] = [g.getAttribute('position'), g.getAttribute('aWhole')];
      const of = (far: boolean) => Array.from({ length: at.count }, (_, i) => i).filter((i) => at.getZ(i) < -2 === far);
      return [of(false), of(true)].map((list) => Math.round((list.filter((i) => flag.getX(i) === 1).length / list.length) * 5) / 5);
    };
    b.keepWhole!([b.elements[0]!.id]);
    expect(spared()).toEqual([1, 0]);
    b.keepWhole!([b.elements[1]!.id]);
    expect(spared()).toEqual([0, 1]);
    b.setVisible([b.elements[0]!.id], true);
    expect(names()).toEqual(['A', 'B']);
    b.dispose();
    expect(b.object.children).toHaveLength(0);
    expect(mesh.geometry.getAttribute('position')).toBeUndefined();
  });
  it('draws the rest as boxes when a model is too large', async () => {
    const b = await loadBuilding(
      boxes([
        { name: 'A', at: [0, 0, 0] },
        { name: 'B', at: [4, 0, 0] },
      ]),
      'a.ifc',
      { maxTriangles: 12 },
    );
    expect(b.elements).toHaveLength(2);
    expect(b.notes.join(' ')).toContain('1 element is drawn as a plain box');
  });
});

describe('files that are wrong', () => {
  const text = (e: unknown) => {
    expect(e).toBeInstanceOf(BuildingError);
    return (e as Error).message;
  };
  const fail = (data: ArrayBuffer, name: string, o = {}) => loadBuilding(data, name, o).then(() => 'loaded', text);
  const good = writeIfc(planOf(sample('commercial-service')), sample('commercial-service'));
  it('says what is wrong in plain words', async () => {
    expect(await fail(new ArrayBuffer(0), 'a.ifc')).toBe('The file is empty.');
    expect(await fail(bytes('hello world'), 'a.ifc')).toContain('not an IFC file');
    expect(await fail(bytes('PK\u0003\u0004zip'), 'a.ifczip')).toContain('Unzip it');
    expect(await fail(bytes('<?xml version="1.0"?><ifcXML/>'), 'a.ifcxml')).toContain('ifcXML');
    expect(await fail(bytes('binary'), 'plant.rvt')).toContain('RVT');
    expect(await fail(bytes('x'), 'a.glb')).toContain('not a GLB');
    expect(await fail(ifc(''), 'a.ifc')).toContain('no building elements');
    expect(await fail(ifc('', 'IFC9'), 'a.ifc')).toMatch(/could not be read|no building/);
    expect(await fail(bytes('ISO-10303-21;' + 'x'.repeat(5000)), 'a.ifc', { maxBytes: 1000 })).toContain('The limit is');
  });
  it('survives a file that is cut off', async () => {
    for (const part of [0.2, 0.5, 0.83, 0.97]) {
      const r = await loadBuilding(bytes(good.slice(0, Math.floor(good.length * part))), 'cut.ifc').then((b) => b.notes.join(' '), text);
      expect(r).toMatch(/cut off|no building|shape|could not be read/);
    }
  });
  it.each([
    [6, 7, "(),#$9*;'A"],
    [40, 2024, "(),#$*;'A.0123456789"],
  ])('opens or refuses each of %i randomly damaged files', async (files, start, signs) => {
    let seed = start;
    const next = (n: number) => Math.floor(((seed = (seed * 48271) % 2147483647) / 2147483647) * n);
    for (let k = 0; k < files; k++) {
      const chars = [...good];
      for (let i = 0; i < 60; i++) chars[600 + next(chars.length - 700)] = signs[next(signs.length)]!;
      await loadBuilding(bytes(chars.join('')), 'noise.ifc').then((b) => b.dispose(), text);
    }
  });
  it('finds the data of a file that has the same word in its header', async () => {
    const all = (await loadBuilding(bytes(good), 'a.ifc')).elements.length;
    for (const header of ["FILE_DESCRIPTION(('Imported DATA; revised'),", "/* it's no DATA; */ FILE_DESCRIPTION((''),"]) {
      const file = good.replace(/FILE_DESCRIPTION\(\(.*?\),/, header);
      expect(file).not.toBe(good);
      expect((await loadBuilding(bytes(file), 'a.ifc')).elements).toHaveLength(all);
    }
    // a text that never ends does not hide the data
    expect(dropBroken(new TextEncoder().encode("HEADER;\nFILE_NAME('x);\nENDSEC;\nDATA;\n#1=IFCX();\nENDSEC;"))).toMatchObject({ dropped: 0 });
  });
  it('does not go round in circles', async () => {
    const loop = boxes([{ name: 'A', at: [0, 0, 0] }], { psets: `\n#40=IFCRELAGGREGATES('0000000000000000000007',$,$,$,#104,(#104));` });
    expect((await loadBuilding(loop, 'a.ifc')).elements).toHaveLength(1);
  });
  it('leaves out damaged lines, which would make web-ifc run on for ever', async () => {
    expect(dropBroken(new TextEncoder().encode(good))).toMatchObject({ dropped: 0 });
    const all = await loadBuilding(bytes(good), 'a.ifc');
    const harm: [RegExp, string][] = [
      [/IFCSTYLEDITEM\(#(\d)(\d+),/, 'IFCSTYLEDITEM(#$1,$2,'], // one attribute too many
      [/IFCCARTESIANPOINT\(\((-?[\d.]+),/, 'IFCCARTESIANPOINT(($1,('], // a bracket that never closes
      [/\n#102=/, '\n#103='], // a number used twice, and one that is gone
      [/IFCPROPERTYSINGLEVALUE\('Tag'/, "IFCPROPERTYSINGLEVALUE('Tag"], // a quote that never closes
    ];
    for (const [from, to] of harm) {
      const bad = good.replace(from, to);
      expect(bad).not.toBe(good);
      const b = await loadBuilding(bytes(bad), 'a.ifc');
      expect(b.notes.join(' ')).toMatch(/damaged and w/);
      expect(b.elements.length).toBeGreaterThan(all.elements.length * 0.9);
    }
    await expect(loadBuilding(bytes(good.replace('IFCUNITASSIGNMENT((', 'IFCUNITASSIGNMENT(((')), 'a.ifc')).rejects.toThrow(/which units it uses/);
  });
  it('stops when it is told to', async () => {
    const stop = new AbortController();
    const p = loadBuilding(boxes(Array.from({ length: 400 }, (_, i) => ({ name: `E${i}`, at: [i * 3, 0, 0] as V3 }))), 'a.ifc', {
      signal: stop.signal,
      onProgress: (d) => d > 0.1 && stop.abort(),
    });
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
  });
});

// ------------------------------------------------------------------ GLB

const cube = new THREE.BoxGeometry(1, 1, 1).toNonIndexed().getAttribute('position').array as Float32Array;
function glb(json: Record<string, unknown>, bin: Uint8Array = new Uint8Array(cube.buffer)): ArrayBuffer {
  const full = {
    asset: { version: '2.0' },
    scene: 0,
    buffers: [{ byteLength: bin.byteLength }],
    bufferViews: [{ buffer: 0, byteLength: bin.byteLength }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 36, type: 'VEC3', min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.2, 0.4, 0.6, 1] } }],
    ...json,
  };
  const head = new TextEncoder().encode(JSON.stringify(full).padEnd(Math.ceil(JSON.stringify(full).length / 4) * 4 + 4));
  const pad = head.length % 4 ? 4 - (head.length % 4) : 0;
  const out = new Uint8Array(12 + 8 + head.length + pad + 8 + bin.length).fill(0x20);
  const v = new DataView(out.buffer);
  [0x46546c67, 2, out.length, head.length + pad, 0x4e4f534a].forEach((x, i) => v.setUint32(i * 4, x, true));
  out.set(head, 20);
  v.setUint32(20 + head.length + pad, bin.length, true);
  v.setUint32(24 + head.length + pad, 0x004e4942, true);
  out.set(bin, 28 + head.length + pad);
  return out.buffer;
}
const scenes = [{ nodes: [0] }];

describe('GLB', () => {
  it('names elements after nodes, with extras, levels and parts', async () => {
    const b = await loadBuilding(
      glb({
        scenes,
        nodes: [
          { name: 'Level 1', children: [1, 3] },
          {
            name: 'Switchboard [882133]',
            translation: [2, 1, 0],
            scale: [3, 2, 1],
            children: [2],
            extras: { 'Identity Data': { Mark: 'MSB-A' }, 'Supply From': 'XFMR-A', Category: 'Electrical Equipment' },
          },
          { name: 'Mesh_12', mesh: 0 },
          { name: 'Pump 3', mesh: 0, translation: [8, 0.5, 0] },
        ],
      }),
      'plant.glb',
    );
    expect(b.elements.map((e) => [e.id, e.level, e.type])).toEqual([
      ['Switchboard [882133]', 'Level 1', 'Electrical Equipment'],
      ['Pump 3', 'Level 1', 'Node'],
    ]);
    expect(b.elements[0]!.texts).toEqual(['Switchboard [882133]', 'MSB-A']);
    near(b.elements[0]!.size, [3, 2, 1]);
    near(b.elements[0]!.center, [2, 1, 0]);
    expect(b.stats.drawCalls).toBe(1);
    const m = matchTags(doc([{ id: 'MSB-A', type: 'panel' }]), b.elements);
    expect(m.matches[0]!.element).toBe('Switchboard [882133]');
  });
  it('gives every element an id of its own, also when a name looks like one that was made up', async () => {
    const nodes = ['Pump', 'Pump', 'Pump (2)', 'Pump'].map((name, i) => ({ name, mesh: 0, translation: [3 * i, 0, 0] }));
    const b = await loadBuilding(glb({ scenes: [{ nodes: [0, 1, 2, 3] }], nodes }), 'a.glb');
    expect(b.elements.map((e) => e.name)).toEqual(['Pump', 'Pump', 'Pump (2)', 'Pump']);
    expect(b.elements.map((e) => e.id)).toEqual(['Pump', 'Pump (2)', 'Pump (2) (2)', 'Pump (3)']);
  });
  it('keeps the tag of a part without a name, and folds a part without either', async () => {
    const nodes = [
      { name: 'Electrical room', children: [1, 2, 3] },
      { name: 'Mesh_1', mesh: 0, extras: { Mark: 'MSB-A' } },
      { name: 'Mesh_2', mesh: 0, translation: [3, 0, 0], extras: { Mark: 'MSB-B' } },
      { name: 'Mesh_3', mesh: 0, translation: [6, 0, 0], extras: { colour: 'grey' } },
    ];
    const b = await loadBuilding(glb({ scenes, nodes }), 'a.glb');
    expect(b.elements.map((e) => e.texts)).toEqual([['Electrical room'], ['MSB-A'], ['MSB-B']]);
    // the same tag on the whole and on its part is one element
    const same = [{ name: 'Switchboard', children: [1], extras: { Mark: 'MSB-A' } }, nodes[1]];
    expect((await loadBuilding(glb({ scenes, nodes: same }), 'a.glb')).elements).toHaveLength(1);
  });
  it('opens the scene that the file selects when it has another', async () => {
    const two = {
      scenes: [{ nodes: [0] }, { nodes: [1] }],
      nodes: [
        { name: 'A', mesh: 0 },
        { name: 'B', mesh: 0 },
      ],
    };
    for (const [scene, name] of [
      [0, 'A'],
      [1, 'B'],
    ] as const)
      expect((await loadBuilding(glb({ ...two, scene }), 'a.glb')).elements.map((e) => e.name)).toEqual([name]);
  });
  it('sees millimetres and z up', async () => {
    const nodes = [{ name: 'ATS-1', mesh: 0, scale: [900, 600, 2000], translation: [0, 0, 1000] }];
    const b = await loadBuilding(glb({ scenes, nodes }), 'a.glb', { up: 'z' });
    near(b.elements[0]!.size, [0.9, 2, 0.6]);
    near(b.elements[0]!.center, [0, 1, 0]);
    expect(b.notes.join(' ')).toContain('millimetres');
  });
  it('never follows a link out of the file', async () => {
    const was = globalThis.fetch;
    const asked: string[] = [];
    globalThis.fetch = ((u: unknown) => {
      asked.push(String(u instanceof Request ? u.url : u));
      return Promise.reject(new Error('no network'));
    }) as typeof fetch;
    try {
      const nodes = [{ name: 'ATS-1', mesh: 0 }];
      const b = await loadBuilding(
        glb({
          scenes,
          nodes,
          images: [{ uri: 'https://example.com/a.png' }],
          textures: [{ source: 0 }],
          materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
        }),
        'a.glb',
      );
      expect(b.notes.join(' ')).toContain('pictures are missing');
      await expect(loadBuilding(glb({ scenes, nodes, buffers: [{ byteLength: 432, uri: 'https://example.com/a.bin' }] }), 'a.glb')).rejects.toThrow('one GLB file');
    } finally {
      globalThis.fetch = was;
    }
    expect(asked).toEqual([]);
  });
  it('rejects damaged files with a reason', async () => {
    const nodes = [{ name: 'A', mesh: 0 }];
    const whole = glb({ scenes, nodes });
    await expect(loadBuilding(whole.slice(0, whole.byteLength - 40), 'a.glb')).rejects.toThrow('ends too early');
    await expect(
      loadBuilding(
        glb({
          scenes,
          nodes: [
            { name: 'A', children: [1] },
            { name: 'B', children: [0] },
          ],
        }),
        'a.glb',
      ),
    ).rejects.toThrow('proper tree');
    await expect(loadBuilding(glb({ scenes, nodes, accessors: [{ bufferView: 0, componentType: 5126, count: 9e9, type: 'VEC3' }] }), 'a.glb')).rejects.toThrow(
      'longer than its data',
    );
    await expect(loadBuilding(glb({ scenes, nodes, accessors: [{ bufferView: 0, componentType: 5126, count: 999, type: 'VEC3' }] }), 'a.glb')).rejects.toThrow(BuildingError);
    await expect(loadBuilding(glb({ scenes, nodes, extensionsRequired: ['KHR_draco_mesh_compression'] }), 'a.glb')).rejects.toThrow('Draco');
    await expect(loadBuilding(glb({ scenes, nodes: [{ name: 'A' }] }), 'a.glb')).rejects.toThrow('no shapes');
    for (const wrong of [{ buffers: { byteLength: 4 } }, { nodes: [null] }, { buffers: [{ uri: 5 }] }])
      await expect(loadBuilding(glb({ scenes, nodes, ...wrong }), 'a.glb')).rejects.toThrow(BuildingError);
    expect((await loadBuilding(glb({ scenes: [{ name: 7, nodes: [0] }], nodes: [{ name: 5, mesh: 0 }] }), 'a.glb')).elements).toHaveLength(1);
  });
});

describe('a GLB with surface pictures', () => {
  // Node unpacks no pictures: what the loader sees is a picture of one point
  const start = () => {
    vi.stubGlobal('self', globalThis);
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
    vi.stubGlobal('createImageBitmap', () => Promise.resolve({ width: 1, height: 1, close: () => undefined }));
  };
  afterEach(() => vi.unstubAllGlobals());
  const png = new Uint8Array(33);
  [0x89504e47, 0x0d0a1a0a, 13, 0x49484452, 1, 1].forEach((x, i) => new DataView(png.buffer).setUint32(4 * i, x));
  const load = (nodes: unknown[], more = {}, options = {}) =>
    loadBuilding(
      glb({
        scenes: [{ nodes: [0, 1].slice(0, nodes.length) }],
        nodes,
        meshes: [0, 1].map((material) => ({ primitives: [{ attributes: { POSITION: 0 }, material }] })),
        images: [{ uri: `data:image/png;base64,${Buffer.from(png).toString('base64')}` }],
        textures: [{ source: 0 }],
        materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }, {}],
        ...more,
      }),
      'a.glb',
      options,
    );
  const meshes = (b: Building) => {
    const out: THREE.Mesh[] = [];
    b.object.traverse((o) => void ((o as THREE.Mesh).isMesh && out.push(o as THREE.Mesh)));
    return out;
  };
  const front = { name: 'Front', mesh: 0 };
  const back = { name: 'Back', mesh: 0, translation: [0, 0, -4] };

  it('draws them on their own, hides them from a ray, and marks each place for a section', async () => {
    start();
    const b = await load([front, back]);
    expect(meshes(b)).toHaveLength(2);
    expect(b.stats).toMatchObject({ drawCalls: 2, triangles: 24 });
    b.object.updateMatrixWorld(true);
    const ray = new THREE.Raycaster(new THREE.Vector3(0, 0, 10), new THREE.Vector3(0, 0, -1));
    const names = () => [...new Set(ray.intersectObject(b.object, true).map((h) => b.elementAt(h)!.name))];
    expect(names()).toEqual(['Front', 'Back']);
    b.setVisible(['Front'], false);
    expect(names()).toEqual(['Back']);
    b.keepWhole!(['Front']);
    expect(meshes(b).map((m) => m.geometry.getAttribute('aWhole').getX(0))).toEqual([1, 0]);
  });
  it('draws a plain part of a shape with a picture once', async () => {
    start();
    const b = await load(
      [
        { ...front, children: [1] },
        { ...back, name: 'Child', mesh: 1 },
      ],
      { scenes },
    );
    expect(meshes(b)).toHaveLength(2);
    expect(b.stats).toMatchObject({ drawCalls: 2, triangles: 24 });
  });
  it('draws a plain box instead when the model is too large', async () => {
    start();
    const b = await load([front], {}, { maxTriangles: 0 });
    expect(b.notes.join(' ')).toContain('1 element is drawn as a plain box');
    expect(meshes(b)).toHaveLength(1);
    expect(b.stats).toMatchObject({ drawCalls: 1, triangles: 12 });
  });
});

describe('files that ask for more than they hold', () => {
  const nodes = [{ name: 'A', mesh: 0 }];
  const points = { componentType: 5126, count: 60_000_000, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 1] };
  const load = (more: Record<string, unknown>) => loadBuilding(glb({ scenes, nodes, ...more }), 'a.glb');
  it('refuses lists of points without data before it makes room for them', async () => {
    const t = busy();
    await expect(load({ accessors: Array(8).fill(points) })).rejects.toThrow('has no data');
    await expect(load({ accessors: [{ ...points, bufferView: 0 }] })).rejects.toThrow('longer than its data');
    await expect(load({ bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 4e9 }] })).rejects.toThrow('longer than the file');
    await expect(
      load({ bufferViews: [{ buffer: 0, byteLength: 36, extensions: { EXT_meshopt_compression: { buffer: 0, byteLength: 36, byteStride: 256, count: 1e9 } } }] }),
    ).rejects.toThrow('million numbers');
    expect(busy() - t).toBeLessThan(1000 * SLOW);
  });
  it('refuses one shape drawn a hundred million times over', async () => {
    const often = { mesh: 0, extensions: { EXT_mesh_gpu_instancing: { attributes: { TRANSLATION: 0 } } } };
    const meshes = [{ primitives: Array(100).fill({ attributes: { POSITION: 0 } }) }];
    await expect(load({ meshes, nodes: Array(1000).fill(often) })).rejects.toThrow('130 million corners. The limit is 120 million');
  });
  it('refuses a list that is too long, parts in parts without end, and a description that is one deep hole', async () => {
    await expect(load({ nodes: Array(500_000).fill({ mesh: 0 }) })).rejects.toThrow('500,000 nodes. The limit is 400,000');
    const chain = Array.from({ length: 2000 }, (_, i) => ({ name: `n${i}`, ...(i < 1999 ? { children: [i + 1] } : { mesh: 0 }) }));
    await expect(load({ nodes: chain })).rejects.toThrow('300 deep');
    const deep = `{"asset":{"version":"2.0"},"extras":${'['.repeat(1e6)}${']'.repeat(1e6)}}`;
    await expect(loadBuilding(new TextEncoder().encode(deep).buffer as ArrayBuffer, 'a.gltf')).rejects.toThrow('100 deep');
  });
  it('reads the size of a picture before anything unpacks it', () => {
    const png = new Uint8Array(33);
    new DataView(png.buffer).setUint32(0, 0x89504e47);
    new DataView(png.buffer).setUint32(16, 30_000);
    new DataView(png.buffer).setUint32(20, 30_000);
    expect(pictureSize(png)).toEqual({ w: 30_000, h: 30_000 });
    expect(pictureSize(fromDataUrl(`data:image/png;base64,${Buffer.from(png).toString('base64')}`))).toEqual({ w: 30_000, h: 30_000 });
    expect(pictureSize(fromDataUrl('data:image/png,abc'))).toBeNull();
  });
  it('gets through millions of empty lines and comments in an IFC, also after a broken line', () => {
    const t = busy();
    const enc = new TextEncoder();
    const blank = '\n'.repeat(1e6);
    const { bytes, dropped } = dropBroken(enc.encode(`DATA;\n&& junk${blank}x${blank}#1=IFCX();\nENDSEC;`));
    expect(dropped).toBe(1);
    expect(new TextDecoder().decode(bytes)).toContain('#1=IFCX();');
    // a number above 32 bits would be read as another line
    expect(dropBroken(enc.encode('DATA;\n#4294967297=IFCX();\n#1=IFCX(#4294967297);\nENDSEC;')).dropped).toBe(2);
    expect(() => checkIfc(enc.encode(`${'/**/'.repeat(1000)}X`))).toThrow('not an IFC file');
    expect(() => checkIfc(enc.encode(`${'/* a */ '.repeat(100)}ISO-10303-21;`))).not.toThrow();
    expect(busy() - t).toBeLessThan(3000 * SLOW);
  });
});

describe('packing', () => {
  it('turns normals with the shape, and keeps a mirrored shape right side out', () => {
    const meta: ElementMeta[] = [{ id: 'a', name: 'a', type: '', texts: [], sources: [], level: -1, parent: -1 }];
    // one triangle in the xy plane that faces +z, turned so that +z becomes +y, and mirrored in x
    const m = [-1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1];
    const c = new Collector(10);
    c.add(0, [0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 1], 6, [0, 1, 2], m, [1, 1, 1, 1]);
    const out = c.finish(meta).meshes[0]!;
    const [a, b, d] = [0, 1, 2].map((k) => new THREE.Vector3().fromArray(out.position, out.index[k]! * 3)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const face = b.sub(a).cross(d.sub(a)).normalize();
    expect([...out.normal.slice(0, 3)]).toEqual([0, 127, 0]);
    expect(face.y).toBeCloseTo(1);
  });
  it('takes nothing from a shape with a point that is no number, not even its size', () => {
    const meta = ['a', 'b'].map((id): ElementMeta => ({ id, name: id, type: '', texts: [], sources: [], level: -1, parent: -1 }));
    const c = new Collector(10);
    const add = (e: number, far: number) =>
      c.add(
        e,
        [0, 0, 0, far, 0, 0, NaN, 1, 0].map((v) => (far === 1 && v !== v ? 0 : v)),
        3,
        [0, 1, 2],
        new THREE.Matrix4().elements,
        [1, 1, 1, 1],
      );
    add(0, 9);
    add(1, 1);
    add(1, 9);
    expect(c.finish(meta).elements.map((e) => [e.id, e.size])).toEqual([['b', [1, 1, 0]]]);
  });
});
