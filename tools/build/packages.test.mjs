// What a stranger gets is decided in the package.json files. These rules hold them together.
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { at, readJson, readText, walk } from './files.mjs';
import { inOrder, overridesOf, packageNames, sameButCase } from './packages.mjs';

const names = packageNames();
const json = Object.fromEntries(names.map((n) => [n, readJson(at('packages', n, 'package.json'))]));
const sources = (n) => walk(at('packages', n, 'src'), (f) => /\.tsx?$/.test(f) && !/\.test\./.test(f));
const imported = (n) =>
  new Set(
    sources(n)
      .flatMap((f) => ts.preProcessFile(readText(f), true, true).importedFiles.map((i) => i.fileName))
      .filter((s) => !s.startsWith('.'))
      .map((s) => s.split('/', s.startsWith('@') ? 2 : 1).join('/')),
  );
const EMBED = at('docs/EMBED.md');
const readme = (n) => at('packages', n, 'README.md');
/** The first block of code of a page that is marked as TypeScript. */
const firstExample = (text) => /```tsx?\n([\s\S]*?)```/.exec(text)?.[1] ?? '';
/** The commands that docs/EMBED.md gives for one place. */
const linesOf = (text, where) => [...text.matchAll(/```sh\n# (.*)\n([\s\S]*?)```/g)].find((m) => m[1] === where)?.[2] ?? '';

describe('packages', () => {
  it('are built after what they need', () => {
    const order = inOrder(names);
    expect(order).toHaveLength(names.length);
    for (const n of names)
      for (const d of Object.keys(json[n].dependencies)) if (d.startsWith('@openline3d/')) expect(order.indexOf(d.slice(12)), `${d} before ${n}`).toBeLessThan(order.indexOf(n));
  });
  it.each(names)('%s gives a stranger the entry points that we use', (n) => {
    const p = json[n];
    // `catalog.ts` with its ending is for imports inside this repository only
    const ours = Object.keys(p.exports).filter((k) => k !== './catalog.ts');
    expect(Object.keys(p.publishConfig.exports).sort()).toEqual(ours.sort());
    for (const x of Object.values(p.publishConfig.exports).flatMap((v) => (typeof v === 'string' ? [v] : Object.values(v))))
      expect(x).toMatch(/^\.\/(dist|assets)\/|^\.\/package\.json$/);
    expect(p.files).toContain('dist');
  });
  it.each(names)('%s lists every package that its source imports, and no other', (n) => {
    const p = json[n];
    const listed = new Set([...Object.keys(p.dependencies ?? {}), ...Object.keys(p.peerDependencies ?? {})]);
    const used = imported(n);
    expect([...used].filter((x) => !listed.has(x))).toEqual([]);
    // drei and fiber ask for react-dom, so whoever has them has to ask for it as well
    expect([...listed].filter((x) => !used.has(x) && !x.startsWith('@types/') && x !== 'react-dom' && x !== 'react')).toEqual([]);
  });
  it('leave react, three and fiber to the host, all with the same range', () => {
    const ranges = {};
    for (const n of names) {
      for (const shared of ['react', 'react-dom', 'three', '@react-three/fiber', '@types/react', '@types/three'])
        expect(json[n].dependencies[shared], `${shared} in ${n}`).toBeUndefined();
      for (const [k, v] of Object.entries(json[n].peerDependencies ?? {})) (ranges[k] ??= new Set()).add(v);
    }
    for (const [k, v] of Object.entries(ranges)) expect([...v], k).toHaveLength(1);
  });
  it('have no two files that differ only in upper and lower case', () => {
    expect(sameButCase(['/a/Merge.tsx', '/a/merge.ts', '/a/other.ts'])).toEqual(['/a/merge.ts']);
    for (const n of names) expect(sameButCase(sources(n)), n).toEqual([]);
  });
});

describe('the app of a stranger', () => {
  it('takes its second page from docs/EMBED.md', () => {
    const example = firstExample(readText(EMBED));
    expect(example).toContain("from '@openline3d/viewer'");
    expect(example).toMatch(/export function [A-Z]/);
  });
});

describe('the first page that a stranger sees', () => {
  it.each(names)('%s has a README with an example of itself and a way to the docs', (n) => {
    const text = readText(readme(n));
    expect(text.startsWith(`# @openline3d/${n}\n`)).toBe(true);
    expect(firstExample(text)).toContain(`from '@openline3d/${n}'`);
    expect(text).toMatch(/\]\(\.\.\/\.\.\/docs\/[A-Z-]+\.md\)/);
  });
  it('names all nine files and the versions, for npm and for pnpm', () => {
    const page = readText(EMBED);
    expect(linesOf(page, 'in this repository')).toContain('--pack ../my-app/vendor');
    for (const tool of ['npm', 'pnpm']) expect(linesOf(page, `in your app, with ${tool}`), tool).toMatch(/\.\/vendor\/\*\.tgz react@19 react-dom@19 three@0\.185 /);
    const file = overridesOf(Object.fromEntries(names.map((n) => [`@openline3d/${n}`, `/x/vendor/openline3d-${n}-0.1.0.tgz`])), './vendor');
    expect(file.split('\n').filter((l) => l.includes('file:./vendor/openline3d-'))).toHaveLength(names.length);
  });
});
