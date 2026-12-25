/** What the kit keeps for the next unit that asks, and what it lets go of. */
import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { fakeCanvas, painted } from '../../equipment/tests/canvas';
import { ansi61, Batch, built, lampMaterial, Parts, plateMaterial, signMaterial } from '../src';
import { Shelf } from '../src/shelf';
import { disposals, stage } from './stage';

beforeAll(fakeCanvas);
let end = async () => {};
afterEach(() => end());

describe('a shelf', () => {
  const shelf = (spare: number) => {
    const freed: string[] = [];
    const s = new Shelf<{ key: string }>(
      spare,
      (x) => [x],
      (x) => void freed.push(x.key),
    );
    return { s, freed, get: (key: string) => s.get(key, () => ({ key })) };
  };
  it('keeps the last ones that were asked for', () => {
    const { freed, get } = shelf(2);
    const a = get('a');
    get('b');
    expect(get('a')).toBe(a);
    get('c');
    expect(freed).toEqual(['b']);
    expect(get('a')).toBe(a);
  });
  it('never lets go of what is on show, and counts how many show it', async () => {
    const { s, freed, get } = shelf(1);
    const a = get('a');
    const ends = [s.hold(a), s.hold(a)];
    for (const k of 'bcde') get(k);
    expect(freed).toEqual(['b', 'c', 'd']);
    ends[0]!();
    ends[0]!();
    get('f');
    expect(get('a')).toBe(a);
    ends[1]!();
    await Promise.resolve();
    expect(freed).not.toContain('a');
    get('g');
    expect(freed).toContain('a');
  });
  it('frees nothing while one room takes the place of another', async () => {
    const { s, freed, get } = shelf(1);
    const all = [...'abcdef'].map((k) => {
      const x = get(k);
      return [x, s.hold(x)] as const;
    });
    for (const [, stop] of all) stop();
    for (const [x] of all) s.hold(x);
    await Promise.resolve();
    expect(freed).toEqual([]);
  });
  it('takes back what it let go of between the render and the mount, or frees it later', () => {
    const { s, freed, get } = shelf(1);
    const a = get('a');
    get('b');
    expect(freed).toEqual(['a']);
    const stop = s.hold(a);
    expect(get('a')).toBe(a);
    stop();
    const late = get('b');
    get('c');
    const other = get('b');
    expect(other).not.toBe(late);
    freed.length = 0;
    s.hold(late)();
    expect(freed).toEqual(['b']);
    expect(get('b')).toBe(other);
  });
});

describe('merged parts', () => {
  const box = new THREE.BoxGeometry();
  /** A cabinet with a finish that all share and a label sheet of its own. */
  const cabinet = (tag: string) =>
    built(`kept-test|${tag}`, (b) => {
      b.add(box, ansi61());
      b.add(box, new THREE.MeshStandardMaterial({ map: new THREE.Texture() }));
    });
  const others = (n: number, name: string) => {
    for (let i = 0; i < n; i++) cabinet(`${name}-${i}`);
  };

  it('stay for as long as one of two viewers shows them, and go after that when enough others came', async () => {
    const parts = cabinet('TX1');
    const sheet = parts[1]!.material as THREE.MeshStandardMaterial;
    const gone = disposals(parts[0]!.geometry, parts[1]!.geometry, sheet, sheet.map!, ansi61());
    const one = await stage(<Parts parts={parts} />);
    // a part of the list is enough
    const two = await stage(<Parts parts={parts.slice(1)} />);
    end = async () => (await one.end(), await two.end());
    others(100, 'first');
    expect(cabinet('TX1')).toBe(parts);
    await one.show(null);
    others(100, 'second');
    expect(cabinet('TX1')).toBe(parts);
    expect(gone).toEqual([0, 0, 0, 0, 0]);
    await two.show(null);
    // going back to the document before is still quick
    others(10, 'third');
    expect(cabinet('TX1')).toBe(parts);
    others(100, 'fourth');
    expect(gone).toEqual([1, 1, 1, 1, 0]);
    expect(cabinet('TX1')).not.toBe(parts);
  });
  it('have all of their shapes, also when two of one finish are stored in different ways', () => {
    const small = new THREE.BoxGeometry();
    const uv = small.getAttribute('uv');
    small.setAttribute(
      'uv',
      new THREE.BufferAttribute(
        Uint16Array.from(uv.array, (v) => v * 65535),
        2,
        true,
      ),
    );
    const finish = new THREE.MeshStandardMaterial();
    const parts = new Batch().add(box, finish).add(small, finish, [2, 0, 0], undefined, undefined, true).add(box, finish, [4, 0, 0]).build();
    expect(parts.map((p) => [p.material === finish, p.shadow, p.geometry.index!.count / 3])).toEqual([
      [true, true, 24],
      [true, true, 12],
    ]);
  });
});

describe('printed faces', () => {
  it('with other lines are other faces, also when a line has a bar in it', () => {
    painted.length = 0;
    expect(plateMaterial(['A|B', 'C'], 0.2, 0.1)).not.toBe(plateMaterial(['A', 'B|C'], 0.2, 0.1));
    expect(painted).toEqual(['A|B', 'C', 'A', 'B|C']);
    expect(signMaterial('NOTICE', ['A|B', 'C'], 0.2, 0.1)).not.toBe(signMaterial('NOTICE', ['A', 'B|C'], 0.2, 0.1));
    expect(plateMaterial(['A', 'B|C'], 0.2, 0.1)).toBe(plateMaterial(['A', 'B|C'], 0.2, 0.1));
  });
  it('go when enough others came', () => {
    const first = plateMaterial(['TX1'], 0.2, 0.1);
    const gone = disposals(first, first.map!);
    for (let i = 0; i < 100; i++) plateMaterial([`other ${i}`], 0.2, 0.1);
    expect(gone).toEqual([1, 1]);
    expect(plateMaterial(['TX1'], 0.2, 0.1)).not.toBe(first);
  });
});

it('a lamp that is lit without light is not the lamp that is off', () => {
  const off = lampMaterial('#ff0000', false);
  const lit = lampMaterial('#ff0000', true, 0);
  expect(lit).not.toBe(off);
  expect(lit.color.r).toBeGreaterThan(off.color.r);
});
