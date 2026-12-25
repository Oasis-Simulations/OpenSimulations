import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sample } from '../../layout/tests/room-cases';
import { compact, tilesAsJpeg, type Compact } from '../src/export/compact';
import { sceneForFile } from '../src/export/glb';
import { exportLabels, zipped } from '../src/export/labels';
import { setMarks, type Studio } from '../src/export/studio';
import { mergeable } from '../src/units/batch';
import { View } from '../src/view';
import { placeOf } from './fixtures';

describe('a shape for a file', () => {
  const g = new THREE.TorusKnotGeometry(1.7, 0.4, 60, 12).translate(12, 3, -40);

  it('keeps every point within a tenth of a millimetre, and every normal within a degree', () => {
    const c = compact(g, true, new Map());
    const box = new THREE.Box3().setFromBufferAttribute(g.attributes.position as THREE.BufferAttribute);
    const out = new THREE.Box3().setFromBufferAttribute(c.geometry.attributes.position as THREE.BufferAttribute);
    for (const k of ['min', 'max'] as const) expect(out[k].multiplyScalar(c.scale).add(c.center).distanceTo(box[k])).toBeLessThan(1e-4);
    const [a, b] = [new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < g.index!.count; i += 7) {
      const [p, q] = [g.index!.getX(i), c.geometry.index!.getX(i)];
      a.fromBufferAttribute(g.attributes.position!, p);
      b.fromBufferAttribute(c.geometry.attributes.position!, q).multiplyScalar(c.scale).add(c.center);
      expect(a.distanceTo(b)).toBeLessThan(1e-4);
      a.fromBufferAttribute(g.attributes.normal!, p);
      b.fromBufferAttribute(c.geometry.attributes.normal!, q).normalize();
      expect(a.angleTo(b)).toBeLessThan(0.0175);
    }
  });
  it('takes less than half the room, and none for a second copy somewhere else', () => {
    const size = (x: THREE.BufferGeometry) => [...Object.values(x.attributes), ...(x.index ? [x.index] : [])].reduce((n, a) => n + a.array.byteLength, 0);
    const seen = new Map<string, Compact>();
    const flat = g.toNonIndexed();
    const one = compact(flat, true, seen);
    expect(size(one.geometry)).toBeLessThan(size(flat) / 4);
    const two = compact(g.clone().translate(0, 0, 8), true, seen);
    expect(two.geometry.index!.count).toBe(one.geometry.index!.count);
    const same = compact(flat.clone(), true, seen);
    expect(same.geometry).toBe(one.geometry);
    expect(compact(new THREE.BoxGeometry(1, 1, 1), true, seen).geometry).not.toBe(one.geometry);
  });
  it('writes the coordinates of a surface that repeats by the metre', () => {
    const wall = new THREE.PlaneGeometry(6, 3).translate(10, 1.5, 0);
    const uv = compact(wall, true, new Map(), 1.5).geometry.attributes.uv!;
    const u = Array.from({ length: uv.count }, (_, i) => uv.getX(i));
    expect(Math.max(...u) - Math.min(...u)).toBeCloseTo(4);
  });
});

it('writes tiled surfaces as JPEG and leaves sheets of labels sharp, then puts the textures back', () => {
  const tile = new THREE.Texture();
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping;
  const label = new THREE.Texture();
  const mesh = tile.clone();
  const back = tilesAsJpeg([new THREE.MeshStandardMaterial({ map: tile, normalMap: label }), new THREE.MeshStandardMaterial({ map: mesh, transparent: true })]);
  expect([tile, label, mesh].map((t) => t.userData.mimeType)).toEqual(['image/jpeg', undefined, undefined]);
  back();
  expect(tile.userData.mimeType).toBeUndefined();
});

describe('the scene for a file', () => {
  afterEach(() => vi.unstubAllGlobals());
  const box = (material: THREE.Material | THREE.Material[], name = '') => Object.assign(new THREE.Mesh(new THREE.BoxGeometry(), material), { name });
  const group = (name: string, ...children: THREE.Object3D[]) => Object.assign(new THREE.Group(), { name }).add(...children);
  const plain = () => new THREE.MeshStandardMaterial();
  const meshes = (o: THREE.Object3D) => {
    const out: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] = [];
    o.traverse((q) => q instanceof THREE.Mesh && out.push(q));
    return out;
  };

  it('has every unit once, whatever its tag, and nothing of ours but the plant', () => {
    const tags = ['marks', 'floor-marks', 'sky', 'building', 'units', 'lid'];
    // two parts, or the group and its mesh become one node
    const units = tags.map((tag) => group(tag, box(plain()), box(plain())));
    units[4]!.children[0]!.visible = false;
    const scene = new THREE.Scene().add(group('marks', box(plain())), box(plain(), 'sky'), group('units', ...units));
    const { out } = sceneForFile(scene, 100);
    expect(out.children.map((o) => o.name)).toEqual(['units']);
    expect(out.children[0]!.children.map((o) => [o.name, meshes(o).length])).toEqual(tags.map((tag) => [tag, tag === 'units' ? 1 : 2]));
  });
  it('has the roof that the camera took away, and not what a model hides', () => {
    const [front, own] = [plain(), plain()];
    front.userData.byCamera = true;
    for (const m of [front, own]) Object.assign(m, { visible: false, transparent: true, opacity: 0 });
    const { out } = sceneForFile(new THREE.Scene().add(group('site', box(front), box(own))), 100);
    expect(meshes(out)).toHaveLength(1);
    expect(meshes(out)[0]!.material).toMatchObject({ visible: true, transparent: false, opacity: 1 });
    // the room goes on as it was
    expect(front).toMatchObject({ visible: false, transparent: true, opacity: 0 });
  });
  it('keeps every finish of a mesh with several, on its own faces', () => {
    const six = ['#f00', '#0f0', '#00f', '#ff0', '#0ff', '#f0f'].map((color) => new THREE.MeshStandardMaterial({ color }));
    six[0]!.visible = false;
    const { out } = sceneForFile(new THREE.Scene().add(group('units', group('U', box(six)))), 100);
    expect(meshes(out).map((m) => m.material.color.getHexString())).toEqual(six.slice(1).map((m) => m.color.getHexString()));
    for (const m of meshes(out)) expect([m.geometry.index!.count, m.geometry.attributes.position!.count]).toEqual([6, 4]);
  });
  it('puts holes into the picture of the colour, where a file can hold them', () => {
    const drawn: ImageData[] = [];
    vi.stubGlobal('document', {
      createElement: () => ({
        getContext: () => ({
          drawImage: () => undefined,
          getImageData: () => ({ data: new Uint8ClampedArray([0, 0, 0, 255, 90, 255, 90, 255]) }),
          putImageData: (d: ImageData) => drawn.push(d),
        }),
      }),
    });
    const alphaMap = new THREE.Texture({ width: 2, height: 1 } as HTMLImageElement);
    alphaMap.wrapS = alphaMap.wrapT = THREE.RepeatWrapping;
    alphaMap.repeat.set(3, 2);
    const link = () => new THREE.MeshStandardMaterial({ alphaMap, transparent: true });
    const { out, materials } = sceneForFile(new THREE.Scene().add(group('site', box(link()), box(link()))), 100);
    const [a, b] = meshes(out);
    // a hole, and a wire in full colour
    expect(drawn.map((d) => [...d.data])).toEqual([[255, 255, 255, 0, 255, 255, 255, 255]]);
    expect(a!.geometry.attributes.uv).toBeDefined();
    const { map } = a!.material;
    expect([a!.material.alphaMap, map!.repeat.toArray(), map!.colorSpace]).toEqual([null, [3, 2], THREE.SRGBColorSpace]);
    expect(b!.material.map!.source).toBe(map!.source);
    tilesAsJpeg(materials);
    expect(map!.userData.mimeType).toBeUndefined();
    expect(alphaMap.image).toEqual({ width: 2, height: 1 });
  });
});

it('hides the marks for a picture and not a unit that is called marks', () => {
  const [marks, unit] = [new THREE.Group(), new THREE.Group()];
  marks.name = unit.name = 'marks';
  const units = new THREE.Group().add(unit);
  units.name = 'units';
  const back = setMarks(new THREE.Scene().add(marks, units), false);
  expect([marks.visible, unit.visible]).toEqual([false, true]);
  back();
  expect(marks.visible).toBe(true);
});

describe('pictures with labels', () => {
  afterEach(() => vi.unstubAllGlobals());
  /** a room with one unit, a camera and a card that draws nothing */
  const studio = (each: (view: View) => void) => {
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 0));
    const { model, plan, space, all } = placeOf(sample('commercial-service'));
    const host = plan.units.find((u) => !space.room(u.room)!.outdoor)!.key;
    const view = new View();
    const gl = {
      domElement: { toBlob: (f: (b: Blob) => void) => f(new Blob(['x'])) },
      getRenderTarget: () => null,
      setRenderTarget() {},
      getClearColor: (c: THREE.Color) => c,
      getClearAlpha: () => 1,
      setClearColor() {},
      render() {},
      readRenderTargetPixels() {},
    };
    const state = {
      gl,
      scene: new THREE.Scene(),
      camera: new THREE.PerspectiveCamera(),
      setSize() {},
      setDpr() {},
      size: { width: 9, height: 6 },
      viewport: { dpr: 1 },
      advance: () => each(view),
    };
    const place = { plan, space, targets: all.filter((t) => t.host === host), fixtures: [], water: [], building: null };
    return { view, host, s: { get: () => state, view, place, model: () => model } as unknown as Studio };
  };

  it('show a unit that stood aside for the camera before, which then stands aside again', async () => {
    let gone = 0;
    const { view, host, s } = studio((v) => (gone += v.gone.size));
    const away = new Set([host]);
    view.away = away;
    expect((await exportLabels(s)).images).toBeGreaterThan(0);
    expect(gone).toBe(0);
    expect(view.away).toBe(away);
  });
  it('stop when they are told to after the last one was taken', async () => {
    const { view, s } = studio(() => undefined);
    const stop = new AbortController();
    const seen: number[] = [];
    const onProgress = (done: number) => {
      seen.push(done);
      // the zip counts as one more
      if (seen.length === Math.round(1 / seen[0]!) - 1) stop.abort();
    };
    const run = exportLabels(s, { signal: stop.signal, onProgress });
    await expect(run).rejects.toThrow(/abort/i);
    expect(seen).not.toContain(1);
    expect(view.frozen).toBe(false);
  });
  it('leave nothing behind on a signal that outlives them', async () => {
    const { signal } = new AbortController();
    const [on, off] = [vi.spyOn(signal, 'addEventListener'), vi.spyOn(signal, 'removeEventListener')];
    expect((await zipped({ a: new Uint8Array([1]) }, signal)).length).toBeGreaterThan(0);
    expect(off.mock.calls.map((c) => c[1])).toEqual(on.mock.calls.map((c) => c[1]));
    await expect(zipped({}, AbortSignal.abort())).rejects.toThrow(/abort/i);
  });
});

it('does not merge a part that a unit took out of the picture through its layers', () => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  expect(mergeable(m)).toBe(true);
  m.layers.set(3);
  expect(mergeable(m)).toBe(false);
});
